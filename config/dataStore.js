const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { connectDB } = require('./db');
const { DATA_DIR } = require('./storagePaths');
const { demoPassword, hosted } = require('./session');
const sql = require('./sqlStore');
const { confirmationStatus } = require('./donationStatus');

const localFile = path.join(DATA_DIR, 'local_db.json');
let pool;
let localDB;
let ready;
let localWrites = Promise.resolve();

function saveLocal(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const temp = localFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(temp, localFile);
  localDB = data;
}

async function initialize() {
  pool = await connectDB();
  if (!pool) {
    if (fs.existsSync(localFile)) localDB = JSON.parse(fs.readFileSync(localFile, 'utf8'));
    else saveLocal(require('./initialSeed').getInitialData());
    for (const name of sql.collections) localDB[name] ||= [];
    return;
  }
  await sql.createTables(pool);
  const admin = await repos.users.findOne({ role: 'admin', status_verifikasi: 'approved' });
  const password = process.env.ADMIN_INITIAL_PASSWORD;
  if (admin && (!hosted || !await bcrypt.compare(demoPassword, admin.password))) return;
  if (!password || password === demoPassword || password.trim().length < 8 || Buffer.byteLength(password) > 72) {
    throw new Error('Siapkan ADMIN_INITIAL_PASSWORD pribadi (8–72 byte) untuk admin SQL pertama.');
  }
  const hash = await bcrypt.hash(password, 10);
  if (admin) {
    await repos.users.findByIdAndUpdate(admin._id, { password: hash });
    return;
  }
  try {
    await repos.users.create({
      nama_lengkap: 'Administrator Sekolah', role: 'admin', status_verifikasi: 'approved',
      asal_pendaftaran: 'sekolah', password: hash,
      email: (process.env.ADMIN_INITIAL_EMAIL || 'admin@smapgri2jombang.sch.id').trim().toLowerCase(),
    });
  } catch (error) {
    // Dua proses server dapat menyiapkan database kosong secara bersamaan.
    if (error.code !== 'ER_DUP_ENTRY' || !await repos.users.findOne({ role: 'admin' })) throw error;
  }
}

function initStore() {
  if (!ready) {
    ready = initialize().catch(error => {
      ready = null;
      throw error;
    });
  }
  return ready;
}

function matches(row, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (key === '$or') return value.some(term => matches(row, term));
    if (value instanceof RegExp) return value.test(row[key] || '');
    return row[key] === value;
  });
}

async function read(db, name, filter, lock = false) {
  const rows = pool ? await sql.readRows(db, name, filter, lock) : db[name];
  return rows.filter(row => matches(row, filter));
}

function mutate(action) {
  if (pool) return sql.transaction(pool, action);
  // Satu perubahan atomik, termasuk bila penyimpanan JSON lokal gagal.
  const result = localWrites.then(async () => {
    const snapshot = structuredClone(localDB);
    const value = await action(snapshot);
    saveLocal(snapshot);
    return value;
  });
  localWrites = result.catch(() => {});
  return result;
}

function newRow(data) {
  const now = new Date();
  return { ...data, _id: data._id || randomBytes(12).toString('hex'),
    createdAt: data.createdAt || now, updatedAt: data.updatedAt || now };
}

async function write(db, name, row, insert) {
  if (pool) {
    await sql.writeRow(db, name, row, insert);
  } else {
    const list = db[name];
    if (name === 'users' && list.some(u => u._id !== row._id &&
        (u.email === row.email || (row.nisn && u.nisn === row.nisn)))) {
      throw Object.assign(new Error('Email atau NISN sudah digunakan.'), { code: 'ER_DUP_ENTRY' });
    }
    if (insert) list.unshift(row);
    else list[list.findIndex(item => item._id === row._id)] = row;
  }
  return row;
}

function updatedRow(current, changes) {
  const { $inc, $push, ...fields } = changes;
  const row = { ...current, ...fields, _id: current._id, createdAt: current.createdAt, updatedAt: new Date() };
  for (const [key, value] of Object.entries($inc || {})) row[key] = (current[key] || 0) + value;
  for (const [key, value] of Object.entries($push || {})) row[key] = [...(current[key] || []), value];
  return row;
}

function createRepo(name) {
  return {
    async find(filter = {}, sort = { createdAt: -1 }) {
      const rows = await read(pool || localDB, name, filter);
      const keys = Object.entries(sort || {});
      return rows.sort((a, b) => {
        for (const [key, direction] of keys) {
          const left = key === 'createdAt' ? Date.parse(a[key]) : a[key];
          const right = key === 'createdAt' ? Date.parse(b[key]) : b[key];
          if (left > right) return direction;
          if (left < right) return -direction;
        }
        return 0;
      });
    },
    async findOne(filter) {
      return (await this.find(filter))[0] || null;
    },
    async findById(id) {
      return id ? this.findOne({ _id: id }) : null;
    },
    async countDocuments(filter) {
      return (await this.find(filter)).length;
    },
    create(data) {
      return mutate(db => write(db, name, newRow(data), true));
    },
    findByIdAndUpdate(id, changes, { role } = {}) {
      return mutate(async db => {
        const [row] = await read(db, name, { _id: id }, true);
        if (!row || (role && row.role !== role)) return null;
        if (name === 'donations' && row.status === 'archived') return null;
        return write(db, name, updatedRow(row, changes), false);
      });
    },
    findByIdAndDelete(id, { role, actorId } = {}) {
      if (name === 'donations') throw new Error('Data donasi tidak dapat dihapus.');
      return mutate(async db => {
        if (name === 'users') {
          // Periksa admin yang masih aktif di dalam transaksi penghapusan.
          const admins = await read(db, name, { role: 'admin', status_verifikasi: 'approved' }, true);
          if (!admins.some(a => a._id === actorId) || actorId === id) return null;
        }
        const [row] = await read(db, name, { _id: id }, true);
        if (!row || (role && row.role !== role)) return null;
        if (pool) await sql.deleteRow(db, name, id);
        else {
          db[name] = db[name].filter(item => item._id !== id);
          if (name === 'users') db.tracerStudies = db.tracerStudies.filter(t => t.user_id !== id);
        }
        return row;
      });
    },
  };
}

const repos = Object.fromEntries(sql.collections.map(name => [name, createRepo(name)]));

function saveTracer(id, status, answers) {
  return mutate(async db => {
    const [user] = await read(db, 'users', { _id: id }, true);
    if (!user || user.role !== 'alumni' || user.status_verifikasi !== 'approved') return null;
    await write(db, 'users', updatedRow(user, status), false);
    const [existing] = await read(db, 'tracerStudies', { user_id: id }, true);
    const { nama_lengkap, nisn, tahun_lulus, jurusan } = user;
    const data = { ...answers, user_id: id, nama_lengkap, nisn, tahun_lulus, jurusan };
    return write(db, 'tracerStudies', existing ? updatedRow(existing, data) : newRow(data), !existing);
  });
}

// Indeks sama dengan tautan bukti. Entri selalu ditambahkan di akhir dan tidak pernah dihapus.
repos.donations.reviewConfirmation = function (id, index, status) {
  return mutate(async db => {
    const [program] = await read(db, 'donations', { _id: id }, true);
    const entry = program?.donatur?.[index];
    if (!entry) return null;
    const previous = confirmationStatus(entry);
    if (previous === status) return { status, terkumpul: program.terkumpul };
    if (previous === 'rejected' || !['verified', 'rejected'].includes(status)) {
      return { conflict: true };
    }

    // Saldo awal program lama bisa lebih besar dari rincian yang tersedia.
    // Hanya ubah selisih untuk transaksi ini, di bawah kunci baris yang sama.
    const amount = Number(entry.nominal);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Nominal donasi tidak valid.');
    const delta = status === 'verified' ? amount : previous === 'verified' ? -amount : 0;
    const terkumpul = Math.max(0, Number(program.terkumpul || 0) + delta);
    if (!Number.isSafeInteger(terkumpul)) throw new Error('Total donasi di luar batas angka aman.');
    const donatur = program.donatur.slice();
    donatur[index] = { ...entry, status };
    await write(db, 'donations', updatedRow(program, { donatur, terkumpul }), false);
    return { status, terkumpul };
  });
};

repos.donations.isLegacyProof = async function (kind, key) {
  if (!/^[\w.-]+$/.test(key)) return false;
  const ref = kind === 'local'
    ? new RegExp('^/uploads/' + key.replace(/\./g, '\\.') + '$', 'i')
    : new RegExp('^/(?:api/)?(?:media|upload)/' + key.replace(/\./g, '\\.') + '$');
  const programs = await this.find();
  return programs.some(d => (d.donatur || []).some(row =>
    ref.test(row.bukti_transfer || '') || (kind === 'telegram' &&
      (row.telegram_file_id === key || row.bukti_transfer === 'telegram:' + key))));
};

module.exports = { initStore, saveTracer, ...repos };
