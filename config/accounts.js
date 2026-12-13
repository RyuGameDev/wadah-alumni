const bcrypt = require('bcryptjs');
const { demoPassword } = require('./session');

function adminView({ password, ...account }) {
  return account;
}

function profileView(account) {
  const { no_telepon, ...profile } = adminView(account);
  return profile;
}

function validate(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { status: 400 });
}

function validatePassword(password, role) {
  const min = role === 'admin' ? 8 : 6;
  validate(typeof password === 'string' && password.trim().length >= min && Buffer.byteLength(password) <= 72,
    `Sandi minimal ${min} karakter dan maksimal 72 byte.`);
  validate(role !== 'admin' || password !== demoPassword, 'Gunakan sandi admin pribadi.');
}

// Peran dan jalur verifikasi ditetapkan pemanggil sesuai hak akses, bukan oleh formulir mandiri.
async function accountFields(body, role, current = {}) {
  const source = { ...current, ...body };
  const field = (key, max) => {
    const value = source[key] ?? '';
    validate(typeof value === 'string' && value.trim().length <= max, `Kolom ${key} tidak valid.`);
    return value.trim();
  };
  validate(['siswa', 'alumni', 'admin'].includes(role), 'Pilih jenis akun yang tersedia.');
  const nama_lengkap = field('nama_lengkap', 255);
  const email = field('email', 254).toLowerCase();
  const nisn = field('nisn', 32);
  const no_telepon = field('no_telepon', 50);
  validate(nama_lengkap && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Lengkapi nama dan alamat email yang valid.');
  if (role !== 'admin') validate(/^\d{10}$/.test(nisn), 'NISN harus terdiri dari 10 digit.');
  const data = { nama_lengkap, email, role, no_telepon, nisn: nisn || null };
  if (role !== 'admin') data.jurusan = field('jurusan', 150);
  if (role === 'alumni') {
    const year = Number(source.tahun_lulus);
    validate(Number.isInteger(year) && year >= 1900 && year <= new Date().getFullYear(),
      'Masukkan tahun kelulusan yang valid.');
    data.tahun_lulus = year;
  }
  if (!current._id || (body.password !== undefined && body.password !== '')) {
    validatePassword(body.password, role);
    data.password = await bcrypt.hash(body.password, 10);
  }
  return data;
}

function accountError(res, error) {
  if (error.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ success: false, message: 'Email atau NISN sudah terdaftar.' });
  }
  if (error.status === 400) return res.status(400).json({ success: false, message: error.message });
  console.error('Kesalahan akun:', error.code || error.name);
  return res.status(500).json({ success: false, message: 'Data akun belum dapat diproses.' });
}

module.exports = { adminView, profileView, validatePassword, accountFields, accountError };
