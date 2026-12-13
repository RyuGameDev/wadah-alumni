require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const { connectDB, closeDB } = require('../config/db');
const { collections, createTables, transaction, readRows, writeRow } = require('../config/sqlStore');

// Terima ekspor JSON biasa dan Extended JSON dari mongoexport --jsonArray.
function readExport(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''), (_key, value) => {
    if (value && typeof value === 'object') {
      if (value.$oid) return value.$oid;
      if (value.$date) return new Date(value.$date);
      if (value.$numberLong) return Number(value.$numberLong);
    }
    return value;
  });
}

function loadSource(source) {
  if (!source) throw new Error('Masukkan lokasi ekspor JSON atau folder koleksi.');
  if (fs.statSync(source).isFile()) return readExport(source);
  const data = {};
  for (const name of collections) {
    const aliases = { gallery: 'galleries', tracerStudies: 'tracerstudies' };
    const filename = [name, aliases[name]].filter(Boolean)
      .map(key => path.join(source, key + '.json')).find(file => fs.existsSync(file));
    if (filename) data[name] = readExport(filename);
  }
  return data;
}

async function importData() {
  const data = loadSource(process.argv[2]);
  if (!collections.some(name => Array.isArray(data[name]) && data[name].length)) {
    throw new Error('Ekspor tidak memuat data portal.');
  }
  const pool = await connectDB();
  if (!pool) throw new Error('Lengkapi konfigurasi SQL sebelum mengimpor.');
  await createTables(pool);
  await transaction(pool, async db => {
    for (const name of collections) {
      if ((await readRows(db, name, {}, true)).length) {
        throw new Error('Impor memerlukan tabel portal kosong. Data yang sudah ada dilindungi.');
      }
      const rows = data[name] ?? [];
      if (!Array.isArray(rows)) throw new Error('Format koleksi tidak sesuai: ' + name);
      for (const row of rows) {
        if (!row._id || typeof row._id !== 'string') throw new Error('ID tidak valid di ' + name);
        if (name === 'users') {
          row.email = row.email.trim().toLowerCase();
          row.nisn = row.nisn?.trim() || null;
          row.status_verifikasi ||= row.role === 'admin' ? 'approved' : 'pending';
        }
        if (name === 'donations' && row.donatur?.some(d => d.bukti_transfer?.startsWith('private:'))) {
          throw new Error('Pindahkan bukti privat lama ke Telegram dan perbarui referensinya sebelum impor.');
        }
        row.createdAt ||= new Date();
        row.updatedAt ||= row.createdAt;
        await writeRow(db, name, row, true);
      }
    }
  });
  console.log('Impor SQL selesai. ID dan rujukan berkas Telegram dipertahankan.');
}

importData().catch(error => {
  console.error('Impor gagal:', error.code || error.message);
  process.exitCode = 1;
}).finally(closeDB);
