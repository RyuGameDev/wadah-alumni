const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

test('Konfirmasi donasi, akses admin, dan kerahasiaan bukti', async t => {
  const tempRoot = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(tempRoot, 'grida-history-test-'));
  Object.assign(process.env, {
    DOTENV_CONFIG_PATH: path.join(root, 'no-env'), PORTAL_STORAGE_DIR: root,
    DB_HOST: '', DB_USER: '', DB_NAME: '', DB_PASSWORD: '', VERCEL: '', NODE_ENV: 'test',
    JWT_SECRET: randomBytes(32).toString('hex'), ADMIN_INITIAL_PASSWORD: randomBytes(24).toString('hex'),
    TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '',
  });
  const initial = require('../config/initialSeed').getInitialData();
  initial.users.find(u => u.role === 'admin').password = await require('bcryptjs').hash(process.env.ADMIN_INITIAL_PASSWORD, 10);
  const program = initial.donations[0];
  program.donatur = [];
  program.terkumpul = 0;
  initial.donations = [program];
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, 'data', 'local_db.json'), JSON.stringify(initial));
  const app = require('../server');
  const { donations } = require('../config/dataStore');
  const server = await new Promise(resolve => {
    const httpServer = app.listen(0, '127.0.0.1', () => resolve(httpServer));
  });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    if (path.dirname(root) === tempRoot && path.basename(root).startsWith('grida-history-test-')) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  const call = (url, opts) => fetch('http://127.0.0.1:' + server.address().port + url, opts);
  const post = (url, data) => call(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const user = initial.users.find(u => u.role === 'admin');
  const login = (identifier, password) => post('/api/auth/login', { identifier, password });
  assert.equal((await login(user.email, 'admin123')).status, 400);
  const admin = await (await login(user.email, process.env.ADMIN_INITIAL_PASSWORD)).json();
  const alumni = await (await login(initial.users.find(u => u.role === 'alumni').email, 'alumni123')).json();
  assert.ok(admin.token && alumni.token);
  const authorized = token => ({ headers: { Authorization: 'Bearer ' + token } });
  const history = '/api/admin/donations/history';
  const endpoint = '/api/donations/' + program._id;
  const png = fs.readFileSync(path.join(__dirname, '../public/assets/logo.png'));
  const donor = 'Donatur Uji Privasi';

  await t.test('Riwayat kosong dapat dibuka admin. Tamu dan alumni ditolak', async () => {
    assert.equal((await call(history)).status, 401);
    assert.equal((await call(history, authorized(alumni.token))).status, 403);
    const res = await call(history, authorized(admin.token));
    assert.match(res.headers.get('cache-control'), /no-store/);
    assert.deepEqual((await res.json()).data, []);
  });

  await t.test('Konfirmasi dan halaman publik hanya mengembalikan ringkasan', async () => {
    const form = new FormData();
    form.set('nama', donor);
    form.set('email', 'contoh@example.invalid');
    form.set('angkatan', 'Alumni 2022');
    form.set('nominal', '25000');
    form.set('bukti', new Blob([png], { type: 'image/png' }), 'bukti.png');
    const confirmation = await call(endpoint + '/donate', { method: 'POST', body: form });
    assert.equal(confirmation.status, 200);
    for (const res of [confirmation, await call(endpoint), await call('/api/donations')]) {
      const { data } = await res.json();
      const p = Array.isArray(data) ? data.find(x => x._id === program._id) : data;
      assert.equal(p.jumlah_donatur, 1);
      assert.equal(p.terkumpul, 25000);
      assert.ok(!('donatur' in p));
      assert.doesNotMatch(JSON.stringify(p), /Donatur Uji Privasi|contoh@example|bukti_transfer|telegram_file_id|private:/);
    }
  });

  await t.test('Admin dapat mengunduh kembali bukti asli. Peran lain tidak dapat mengunduhnya', async () => {
    const { data } = await (await call(history, authorized(admin.token))).json();
    assert.equal(data[0].nama, donor);
    assert.equal(data[0].program, program.judul);
    assert.equal(data[0].nominal, 25000);
    const url = data[0].bukti;
    assert.ok(url.startsWith('/api/admin/'));
    assert.equal((await call(url)).status, 401);
    assert.equal((await call(url, authorized(alumni.token))).status, 403);
    const file = await call(url, authorized(admin.token));
    assert.equal(file.status, 200);
    assert.match(file.headers.get('cache-control'), /no-store/);
    assert.match(file.headers.get('content-disposition'), /attachment/);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);
  });

  await t.test('Bukti lama dilindungi tanpa menutup unggahan publik lain', async () => {
    const name = '1700000000000-123.pdf';
    const uploadDir = path.join(root, 'uploads');
    fs.writeFileSync(path.join(uploadDir, name), '%PDF-1.4 contoh');
    fs.writeFileSync(path.join(uploadDir, 'contoh-publik.png'), png);
    await donations.findByIdAndUpdate(program._id, { $push: { donatur: {
      nama: 'Catatan lama', nominal: 10000, tanggal: '2020-01-01', bukti_transfer: '/uploads/' + name,
    } } });
    await donations.findByIdAndUpdate(program._id, { $push: { donatur: {
      nama: 'Berkas lama', nominal: 10000, tanggal: '2020-02-01', telegram_file_id: 'contoh-media-lama',
    } } });
    assert.equal((await call('/uploads/' + name)).status, 404);
    assert.equal((await call('/api/media/contoh-media-lama')).status, 404);
    assert.equal((await call('/uploads/contoh-publik.png')).status, 200);
    const { data } = await (await call(history, authorized(admin.token))).json();
    const legacy = data.find(d => d.nama === 'Catatan lama');
    assert.equal(await (await call(legacy.bukti, authorized(admin.token))).text(), '%PDF-1.4 contoh');
  });

  await t.test('Konfirmasi tanpa lampiran, yang terbaru dan halaman lama tetap dapat dilihat', async () => {
    const normal = await post(endpoint + '/donate', { nominal: 10000, nama: 'Terbaru' });
    assert.equal(normal.status, 200);
    for (let i = 0; i < 20; i++) {
      await donations.findByIdAndUpdate(program._id, { $push: { donatur: {
        nama: 'Arsip ' + i, nominal: 10000, tanggal: new Date(Date.UTC(2018, 0, i + 1)),
      } } });
    }
    const first = await (await call(history, authorized(admin.token))).json();
    const last = await (await call(history + '?page=2', authorized(admin.token))).json();
    assert.equal(first.data[0].nama, 'Terbaru');
    assert.equal(first.data[0].bukti, null);
    assert.equal(first.data.length, 20);
    assert.equal(last.data.at(-1).nama, 'Arsip 0');
    assert.equal(first.total, first.data.length + last.data.length);
  });

  await t.test('Program yang ditutup menyimpan riwayat admin dan perlindungan bukti', async () => {
    const auth = authorized(admin.token);
    const before = await (await call(history, auth)).json();
    assert.equal((await call(endpoint, { ...auth, method: 'DELETE' })).status, 200);
    assert.equal((await call(endpoint)).status, 404);
    assert.deepEqual((await (await call('/api/donations')).json()).data, []);
    assert.equal((await post(endpoint + '/donate', { nominal: 10000 })).status, 404);
    assert.equal((await call('/api/media/contoh-media-lama')).status, 404);
    assert.equal((await call('/uploads/1700000000000-123.pdf')).status, 404);
    assert.deepEqual(await (await call(history, auth)).json(), before);
  });
});
