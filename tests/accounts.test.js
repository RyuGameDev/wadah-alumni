const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

test('Pendaftaran mandiri, pengelolaan sekolah, dan privasi direktori', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'grida-accounts-'));
  const useSql = process.env.GRIDA_TEST_SQL === '1';
  if (useSql) {
    assert.equal(process.env.DB_HOST, '127.0.0.1');
    assert.match(process.env.DB_NAME, /^grida_[a-f0-9]{8}$/);
  } else {
    Object.assign(process.env, { DB_HOST: '', DB_NAME: '', DB_USER: '', DB_PASSWORD: '' });
  }
  Object.assign(process.env, {
    DOTENV_CONFIG_PATH: path.join(root, 'no-env'), PORTAL_STORAGE_DIR: root,
    NODE_ENV: 'test', VERCEL: '', JWT_SECRET: randomBytes(32).toString('hex'),
    TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '',
  });
  const app = require('../server');
  const { closeDB } = require('../config/db');
  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await closeDB();
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function call(method, url, expected, token, data) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + url,
      { method, headers, body: JSON.stringify(data) });
    const result = await response.json();
    assert.equal(response.status, expected, method + ' ' + url + ' ' + result.message);
    assert.doesNotMatch(JSON.stringify(result), /"password":|\$2[aby]\$/);
    return result;
  }
  const login = (identifier, password, status = 200) =>
    call('POST', '/auth/login', status, null, { identifier, password });
  const admin = useSql ? await login(process.env.ADMIN_INITIAL_EMAIL, process.env.ADMIN_INITIAL_PASSWORD)
    : await login('admin@smapgri2jombang.sch.id', 'admin123');
  const key = admin.token;
  const accounts = '/admin/accounts';
  const registered = {
    nama_lengkap: 'Pemohon Uji', nisn: '0000000008', email: 'pemohon@example.invalid', password: 'Sandi-Uji1',
    tahun_lulus: 2022, no_telepon: '089111234567', role: 'admin', status_verifikasi: 'approved', asal_pendaftaran: 'sekolah',
  };
  let applicant, member, student, otherAdmin;
  await t.test('Pendaftar tidak bisa memilih hak admin atau langsung masuk', async () => {
    const submitted = await call('POST', '/auth/register', 201, null, registered);
    assert.equal(submitted.status_verifikasi, 'pending');
    assert.ok(!submitted.token);
    await login(registered.email, registered.password, 403);
    const dashboard = await call('GET', '/admin/dashboard', 200, key);
    applicant = dashboard.data.recent_pending.find(a => a.email === registered.email);
    assert.equal(applicant.role, 'alumni');
    assert.equal(applicant.asal_pendaftaran, 'mandiri');
    assert.equal(applicant.no_telepon, registered.no_telepon);
    await call('GET', '/alumni/' + applicant._id, 404, key);
    await call('PUT', '/admin/alumni/' + admin.user._id + '/verify', 404, key, { status_verifikasi: 'rejected' });
    await call('DELETE', '/admin/alumni/' + admin.user._id, 404, key);
  });
  await t.test('Nomor tersedia di panel admin, terlindungi di API anggota dan direktori', async () => {
    await call('PUT', '/admin/alumni/' + applicant._id + '/verify', 200, key, { status_verifikasi: 'approved' });
    member = await login(registered.nisn, registered.password);
    const result = await call('GET', '/alumni', 200, member.token);
    assert.ok(result.data.some(a => a._id === applicant._id));
    const detail = await call('GET', '/alumni/' + applicant._id, 200, member.token);
    const profile = await call('PUT', '/auth/profile', 200, member.token, { bio: 'Profil uji' });
    for (const item of [result, detail, member, profile, await call('GET', '/auth/me', 200, member.token)]) {
      assert.doesNotMatch(JSON.stringify(item), /no_telepon|089111234567/);
    }
    const list = await call('GET', accounts, 200, key);
    assert.equal(list.data.find(u => u._id === applicant._id).no_telepon, registered.no_telepon);
    await call('GET', accounts, 401);
    await call('POST', accounts, 403, member.token, registered);
    await call('PUT', accounts + '/' + applicant._id, 403, member.token, { role: 'admin' });
    await call('DELETE', accounts + '/' + applicant._id, 403, member.token);
  });
  await t.test('Berita hanya dapat dihapus admin, lowongan juga bisa dihapus oleh pemosting', async () => {
    const article = await call('POST', '/news', 201, key, { judul: 'Berita uji', ringkasan: 'Ringkasan', konten: 'Isi' });
    const url = '/news/' + article.data._id;
    await call('DELETE', url, 401);
    await call('DELETE', url, 403, member.token);
    await call('DELETE', url, 200, key);
    await call('GET', '/news/' + article.data.slug, 404);

    const job = { posisi: 'Staf', perusahaan: 'Contoh', lokasi: 'Jombang', deskripsi: 'Deskripsi',
      kualifikasi: 'Alumni', kontak_lamaran: 'kontak@example.invalid', author_id: admin.user._id };
    const created = (await call('POST', '/careers', 201, member.token, job)).data;
    const own = '/careers/' + created._id;
    assert.equal(created.author_id, member.user._id);
    await call('DELETE', own, 401);
    await call('DELETE', own, 200, member.token);
    await call('GET', own, 404);
    const another = (await call('POST', '/careers', 201, member.token, job)).data;
    await call('DELETE', '/careers/' + another._id, 200, key);
    const adminJob = (await call('POST', '/careers', 201, key, job)).data;
    await call('DELETE', '/careers/' + adminJob._id, 403, member.token);
    const legacy = await require('../config/dataStore').careers.create({
      ...job, status: 'buka', author_id: null, diposting_oleh: created.diposting_oleh,
    });
    await call('DELETE', '/careers/' + legacy._id, 403, member.token);
    await call('DELETE', '/careers/' + legacy._id, 200, key);
  });
  await t.test('Akun siswa langsung aktif, tidak masuk statistik lulusan, dan dapat diubah setelah lulus', async () => {
    const body = { role: 'siswa', nama_lengkap: 'Siswa Uji', nisn: '0000000009',
      email: 'siswa@example.invalid', password: 'Sandi-Siswa1' };
    const before = (await call('GET', '/alumni/stats/summary', 200)).data.total_alumni;
    student = (await call('POST', accounts, 201, key, body)).data;
    assert.equal(student.asal_pendaftaran, 'sekolah');
    assert.equal(student.status_verifikasi, 'approved');
    const logged = await login(body.nisn, body.password);
    await call('GET', '/alumni/' + student._id, 404, member.token);
    await call('POST', '/alumni/tracer', 403, logged.token, { status_saat_ini: 'Bekerja' });
    assert.equal((await call('GET', '/alumni/stats/summary', 200)).data.total_alumni, before);
    await call('POST', accounts, 409, key, { ...body, email: 'lain@example.invalid' });
    await call('PUT', accounts + '/' + student._id, 409, key, { email: registered.email });
    await call('PUT', accounts + '/' + student._id, 200, key, { nama_lengkap: 'Nama Baru', password: 'Sandi-Baru1' });
    await call('GET', '/auth/me', 401, logged.token);
    await login(body.email, body.password, 400);
    const changed = await login(body.email, 'Sandi-Baru1');
    assert.equal(changed.user.nama_lengkap, 'Nama Baru');
    await call('PUT', accounts + '/' + student._id, 200, key, { role: 'alumni', tahun_lulus: 2025 });
    await call('GET', '/auth/me', 401, changed.token);
    await call('GET', '/alumni/' + student._id, 200, member.token);
    await call('DELETE', accounts + '/' + student._id, 200, key);
    await login(body.email, 'Sandi-Baru1', 400);
  });
  await t.test('Admin dapat mengelola admin lain dan sesi lama berakhir setelah perubahan sandi', async () => {
    const body = { role: 'admin', nama_lengkap: 'Admin Uji', email: 'petugas@example.invalid', password: 'Sandi-Admin1' };
    otherAdmin = (await call('POST', accounts, 201, key, body)).data;
    const auth = await login(body.email, body.password);
    await call('GET', accounts, 200, auth.token);
    await call('DELETE', accounts + '/' + admin.user._id, 409, key);
    await call('PUT', accounts + '/' + otherAdmin._id, 200, key, { password: 'Sandi-Admin2', email: 'wakil@example.invalid' });
    await call('GET', accounts, 401, auth.token);
    const newer = await login('wakil@example.invalid', 'Sandi-Admin2');
    await call('DELETE', accounts + '/' + otherAdmin._id, 200, key);
    await call('GET', accounts, 401, newer.token);
  });
  await t.test('Pengisian ulang tracer konsisten, penolakan mencabut akses, penghapusan membersihkan respons', async () => {
    const data = { status_saat_ini: 'Bekerja', data_kerja: { nama_perusahaan: 'Tempat uji' } };
    const saves = await Promise.all([1, 2].map(() => call('POST', '/alumni/tracer', 200, member.token, data)));
    assert.equal(saves[0].data._id, saves[1].data._id);
    const record = await call('GET', '/alumni/tracer/me', 200, member.token);
    assert.equal(record.data.data_kerja.nama_perusahaan, data.data_kerja.nama_perusahaan);
    await call('PUT', '/admin/alumni/' + applicant._id + '/verify', 200, key, { status_verifikasi: 'rejected' });
    await call('GET', '/auth/me', 401, member.token);
    await call('GET', '/alumni/' + applicant._id, 404, key);
    await call('DELETE', accounts + '/' + applicant._id, 200, key);
    assert.equal(await require('../config/dataStore').tracerStudies.findOne({ user_id: applicant._id }), null);
  });
});
