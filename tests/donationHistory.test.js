const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { unzipSync, strFromU8 } = require('fflate');

test('Konfirmasi donasi, akses admin, dan kerahasiaan bukti', async t => {
  const tempRoot = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(tempRoot, 'grida-history-test-'));
  const useSql = process.env.GRIDA_TEST_SQL === '1';
  if (useSql) {
    assert.equal(process.env.DB_HOST, '127.0.0.1');
    assert.match(process.env.DB_NAME, /^grida_[a-f0-9]{8}$/);
  } else {
    Object.assign(process.env, { DB_HOST: '', DB_USER: '', DB_NAME: '', DB_PASSWORD: '' });
  }
  Object.assign(process.env, {
    DOTENV_CONFIG_PATH: path.join(root, 'no-env'), PORTAL_STORAGE_DIR: root, VERCEL: '', NODE_ENV: 'test',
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
  const { donations, users, initStore } = require('../config/dataStore');
  if (useSql) {
    const admin = initial.users.find(u => u.role === 'admin');
    process.env.ADMIN_INITIAL_EMAIL = admin.email;
    await initStore();
    await users.create(initial.users.find(u => u.role === 'alumni'));
    await donations.create(program);
  }
  const server = await new Promise(resolve => {
    const httpServer = app.listen(0, '127.0.0.1', () => resolve(httpServer));
  });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await require('../config/db').closeDB();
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
  const excel = '/api/admin/export/donations';
  const endpoint = '/api/donations/' + program._id;
  const change = (index, status, token = admin.token) => call(
    `/api/admin/donations/${program._id}/confirmations/${index}`,
    { method: 'PATCH', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }) });
  const totals = async (amount, count) => {
    const p = (await (await call(endpoint)).json()).data;
    const dashboard = await (await call('/api/admin/dashboard', authorized(admin.token))).json();
    assert.equal(p.terkumpul, amount);
    assert.equal(p.jumlah_donatur, count);
    assert.equal(dashboard.data.total_donasi_terkumpul, amount);
  };
  const png = fs.readFileSync(path.join(__dirname, '../public/assets/logo.png'));
  const donor = 'Donatur Uji Privasi';

  await t.test('Riwayat kosong dapat dibuka admin. Tamu dan alumni ditolak', async () => {
    assert.equal((await call(history)).status, 401);
    assert.equal((await call(history, authorized(alumni.token))).status, 403);
    const res = await call(history, authorized(admin.token));
    assert.match(res.headers.get('cache-control'), /no-store/);
    assert.deepEqual((await res.json()).data, []);
    assert.equal((await call(excel)).status, 401);
    assert.equal((await call(excel, authorized(alumni.token))).status, 403);
    assert.equal((await call(excel, authorized(admin.token))).status, 200);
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
      assert.equal(p.jumlah_donatur, 0);
      assert.equal(p.terkumpul, 0);
      assert.ok(!('donatur' in p));
      assert.doesNotMatch(JSON.stringify(p), /Donatur Uji Privasi|contoh@example|bukti_transfer|telegram_file_id|private:/);
    }
  });

  await t.test('Admin dapat mengunduh kembali bukti asli. Peran lain tidak dapat mengunduhnya', async () => {
    const { data } = await (await call(history, authorized(admin.token))).json();
    assert.equal(data[0].nama, donor);
    assert.equal(data[0].program, program.judul);
    assert.equal(data[0].nominal, 25000);
    assert.equal(data[0].status, 'pending');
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

  await t.test('Persetujuan dan penolakan berlaku satu kali meski admin mengirim bersamaan', async () => {
    const proof = (await (await call(history, authorized(admin.token))).json()).data[0].bukti;
    assert.equal((await change(0, 'verified', alumni.token)).status, 403);
    assert.equal((await change(1, 'rejected')).status, 404);
    assert.equal((await change('01', 'verified')).status, 400);
    assert.equal((await change(0, 'deleted')).status, 400);
    await totals(0, 0);
    for (const status of ['verified', 'rejected']) {
      const replies = await Promise.all([change(0, status), change(0, status)]);
      assert.deepEqual(replies.map(r => r.status), [200, 200]);
      if (status === 'verified') await totals(25000, 1);
      else await totals(0, 0);
    }
    assert.equal((await change(0, 'verified')).status, 409);
    const row = (await (await call(history, authorized(admin.token))).json()).data[0];
    assert.equal(row.status, 'rejected');
    assert.equal(row.bukti, proof);
    assert.equal(row.nominal, 25000);
    assert.deepEqual(Buffer.from(await (await call(proof, authorized(admin.token))).arrayBuffer()), png);
    await post(endpoint + '/donate', { nominal: 12345, nama: '=1+2', status: 'verified' });
    await totals(0, 0);
    assert.equal((await change(1, 'rejected')).status, 200);
    await totals(0, 0);
  });

  await t.test('Menolak konfirmasi lama tidak menghapus saldo awal', async () => {
    await donations.findByIdAndUpdate(program._id, { terkumpul: 60000,
      $push: { donatur: { nama: 'Donasi lama', nominal: 20000, tanggal: '2017-08-01', status: 'verified' } } });
    await totals(60000, 1);
    await change(2, 'rejected');
    await change(2, 'rejected');
    await totals(40000, 0);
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
    assert.equal(last.data.at(-1).nama, 'Donasi lama');
    assert.equal(last.data.at(-2).nama, 'Arsip 0');
    assert.equal(first.total, first.data.length + last.data.length);
  });

  await t.test('Excel berisi seluruh riwayat, nominal asli dan status, tanpa isi bukti atau rumus donatur', async () => {
    const res = await call(excel, authorized(admin.token));
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /\.xlsx/);
    assert.match(res.headers.get('content-type'), /spreadsheetml\.sheet/);
    assert.match(res.headers.get('cache-control'), /no-store/);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    const strings = strFromU8(files['xl/sharedStrings.xml']);
    const rows = (await (await call(history, authorized(admin.token))).json()).total;
    assert.equal(sheet.match(/<row /g).length, rows + 1);
    assert.doesNotMatch(sheet, /<f[ >]/);
    assert.match(strings, /=1\+2/);
    for (const label of ['Menunggu', 'Ditolak', 'Disetujui', 'Arsip 0', 'Terbaru', donor]) {
      assert.ok(strings.includes(label));
    }
    assert.doesNotMatch(strings, /private:|telegram:|contoh-media-lama|\/api\/admin|contoh@example/);
    assert.match(sheet, /<v>25000<\/v>/);
    assert.match(sheet, /<c r="G2"[^>]*><v>0<\/v>/);
  });

  await t.test('Program dan konfirmasi tidak bisa dihapus, bukti tetap terlindungi', async () => {
    const auth = authorized(admin.token);
    const before = await (await call(history, auth)).json();
    for (const url of [endpoint, `/api/admin/donations/${program._id}/confirmations/0`]) {
      assert.equal((await call(url, { ...auth, method: 'DELETE' })).status, 404);
    }
    assert.equal((await call(endpoint)).status, 200);
    const edit = await call(endpoint, { method: 'PUT', headers: { ...auth.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ donatur: [], terkumpul: 0 }) });
    assert.equal(edit.status, 200);
    assert.equal((await call('/api/media/contoh-media-lama')).status, 404);
    assert.equal((await call('/uploads/1700000000000-123.pdf')).status, 404);
    assert.deepEqual(await (await call(history, auth)).json(), before);
  });
});
