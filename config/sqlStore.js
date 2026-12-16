// Nama tabel dan kolom hanya berasal dari skema internal ini.
const schemas = {
  users: {
    nama_lengkap: 'VARCHAR(255) NOT NULL', nisn: 'VARCHAR(32) UNIQUE',
    email: 'VARCHAR(254) NOT NULL UNIQUE', password: 'VARCHAR(255) NOT NULL',
    no_telepon: 'VARCHAR(50)', tahun_lulus: 'SMALLINT', jurusan: 'VARCHAR(150)',
    role: 'VARCHAR(16) NOT NULL', status_verifikasi: 'VARCHAR(16) NOT NULL',
    asal_pendaftaran: 'VARCHAR(20)', catatan_verifikasi: 'TEXT', foto_profil: 'TEXT',
    alamat: 'TEXT', bio: 'TEXT', linkedin: 'TEXT', instagram: 'TEXT',
    status_saat_ini: 'VARCHAR(150)', nama_instansi_terkini: 'TEXT', jabatan_atau_prodi: 'TEXT',
  },
  tracerStudies: {
    user_id: 'VARCHAR(64) NOT NULL UNIQUE', nisn: 'VARCHAR(32)', nama_lengkap: 'VARCHAR(255)',
    tahun_lulus: 'SMALLINT', jurusan: 'VARCHAR(150)', status_saat_ini: 'VARCHAR(150)',
    data_kuliah: 'JSON', data_kerja: 'JSON', data_wirausaha: 'JSON', umpan_balik: 'JSON',
  },
  news: {
    judul: 'TEXT', slug: 'VARCHAR(500) NOT NULL UNIQUE', kategori: 'VARCHAR(100)',
    ringkasan: 'TEXT', konten: 'LONGTEXT', cover_image: 'TEXT', telegram_file_id: 'TEXT',
    author: 'VARCHAR(255)', views: 'BIGINT',
  },
  donations: {
    judul: 'TEXT', deskripsi: 'LONGTEXT', target_nominal: 'BIGINT', terkumpul: 'BIGINT',
    cover_image: 'TEXT', telegram_file_id: 'TEXT', batas_waktu: 'DATETIME(3)',
    status: 'VARCHAR(40)', rekening_tujuan: 'JSON', donatur: 'JSON',
  },
  careers: {
    posisi: 'TEXT', perusahaan: 'TEXT', lokasi: 'TEXT', tipe_pekerjaan: 'TEXT',
    rentang_gaji: 'TEXT', deskripsi: 'LONGTEXT', kualifikasi: 'LONGTEXT',
    kontak_lamaran: 'TEXT', logo_perusahaan: 'TEXT', status: 'VARCHAR(40)', diposting_oleh: 'TEXT',
    author_id: 'VARCHAR(64)',
  },
  forums: {
    judul: 'TEXT', kategori: 'TEXT', konten: 'LONGTEXT', author_id: 'VARCHAR(64)',
    author_nama: 'TEXT', author_angkatan: 'TEXT', author_foto: 'TEXT', lampiran_gambar: 'TEXT',
    telegram_file_id: 'TEXT', upvotes_count: 'BIGINT', komentar: 'JSON',
  },
  gallery: {
    judul: 'TEXT', kategori: 'TEXT', deskripsi: 'LONGTEXT', gambar_url: 'TEXT',
    telegram_file_id: 'TEXT', tanggal_kegiatan: 'VARCHAR(100)',
  },
  banners: {
    judul: 'TEXT', subjudul: 'TEXT', gambar_url: 'TEXT', telegram_file_id: 'TEXT',
    urutan: 'INT', is_active: 'BOOLEAN',
  },
};

const collections = Object.keys(schemas);
const quote = name => '`' + name + '`';
const table = name => quote('portal_' + (name === 'tracerStudies' ? 'tracer_studies' : name));

for (const name of collections) {
  schemas[name] = {
    _id: 'VARCHAR(64) PRIMARY KEY', ...schemas[name],
    createdAt: 'DATETIME(3) NOT NULL', updatedAt: 'DATETIME(3) NOT NULL',
  };
}

async function createTables(pool) {
  for (const [name, schema] of Object.entries(schemas)) {
    const columns = Object.entries(schema).map(([key, type]) => quote(key) + ' ' + type);
    if (name === 'users') columns.push('INDEX directory (role, status_verifikasi, tahun_lulus)');
    if (name === 'tracerStudies') {
      columns.push('FOREIGN KEY (user_id) REFERENCES portal_users (_id) ON DELETE CASCADE');
    }
    await pool.query('CREATE TABLE IF NOT EXISTS ' + table(name) + ' (' + columns.join(', ') +
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
  }
  // Lowongan lama hanya menyimpan nama tampilan. Pemiliknya tidak bisa ditebak dari nama.
  const [authors] = await pool.query("SHOW COLUMNS FROM portal_careers LIKE 'author_id'");
  if (!authors.length) {
    try {
      await pool.query('ALTER TABLE portal_careers ADD COLUMN author_id VARCHAR(64) NULL');
    } catch (err) {
      if (err.code !== 'ER_DUP_FIELDNAME') throw err;
    }
  }
}

async function transaction(pool, action) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await action(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function encode(type, value) {
  if (value == null) return null;
  if (type === 'JSON') return JSON.stringify(value);
  if (type.startsWith('DATETIME')) return new Date(value);
  return value;
}

async function writeRow(db, name, row, insert) {
  const schema = schemas[name];
  const keys = Object.keys(schema).filter(key => insert || key !== '_id');
  const values = keys.map(key => encode(schema[key], row[key]));
  if (insert) {
    const fields = keys.map(quote).join(', ');
    const placeholders = keys.map(() => '?').join(', ');
    await db.execute(`INSERT INTO ${table(name)} (${fields}) VALUES (${placeholders})`, values);
  } else {
    const changes = keys.map(key => quote(key) + ' = ?').join(', ');
    await db.execute(`UPDATE ${table(name)} SET ${changes} WHERE _id = ?`, [...values, row._id]);
  }
}

async function readRows(db, name, filter, lock = false) {
  const terms = [];
  const values = [];
  for (const [key, value] of Object.entries(filter)) {
    if (!Object.hasOwn(schemas[name], key) || value == null || typeof value === 'object') continue;
    terms.push(quote(key) + ' = ?');
    values.push(value);
  }
  let sql = 'SELECT * FROM ' + table(name);
  if (terms.length) sql += ' WHERE ' + terms.join(' AND ');
  if (lock) sql += ' FOR UPDATE';
  const [rows] = await db.execute(sql, values);
  for (const row of rows) {
    for (const [key, type] of Object.entries(schemas[name])) {
      if (type === 'JSON' && typeof row[key] === 'string') row[key] = JSON.parse(row[key]);
      if (type === 'BOOLEAN') row[key] = Boolean(row[key]);
    }
  }
  return rows;
}

async function deleteRow(db, name, id) {
  await db.execute('DELETE FROM ' + table(name) + ' WHERE _id = ?', [id]);
}

module.exports = { collections, createTables, transaction, readRows, writeRow, deleteRow };
