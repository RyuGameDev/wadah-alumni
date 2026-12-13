const router = require('express').Router();
const { users } = require('../config/dataStore');
const { adminView, accountFields, accountError } = require('../config/accounts');

// Dipasang setelah requireAdmin di routes/admin.js.
router.get('/', async (_req, res) => {
  try {
    const accounts = await users.find();
    res.json({ success: true, data: accounts.map(adminView) });
  } catch (error) {
    accountError(res, error);
  }
});

router.post('/', async (req, res) => {
  try {
    const fields = await accountFields(req.body, req.body.role);
    const account = await users.create({
      ...fields, asal_pendaftaran: 'sekolah', status_verifikasi: 'approved',
    });
    res.status(201).json({ success: true, message: 'Akun sekolah berhasil dibuat.', data: adminView(account) });
  } catch (error) {
    accountError(res, error);
  }
});

router.put('/:id', async (req, res) => {
  try {
    const current = await users.findById(req.params.id);
    if (!current) return res.status(404).json({ success: false, message: 'Akun tidak ditemukan.' });
    const role = req.body.role ?? current.role;
    if (role !== current.role && !(current.role === 'siswa' && role === 'alumni')) {
      return res.status(400).json({ success: false, message: 'Perubahan jenis akun hanya untuk kelulusan siswa.' });
    }
    const fields = await accountFields(req.body, role, current);
    const account = await users.findByIdAndUpdate(current._id, fields, { role: current.role });
    if (!account) return res.status(409).json({ success: false, message: 'Akun sudah berubah. Muat ulang daftar.' });
    res.json({ success: true, message: 'Perubahan akun disimpan.', data: adminView(account) });
  } catch (error) {
    accountError(res, error);
  }
});

router.delete('/:id', async (req, res) => {
  try {
    if (req.params.id === req.user._id) {
      return res.status(409).json({ success: false, message: 'Gunakan akun admin lain untuk menghapus akun ini.' });
    }
    const deleted = await users.findByIdAndDelete(req.params.id, { actorId: req.user._id });
    if (!deleted) return res.status(404).json({ success: false, message: 'Akun tidak ditemukan.' });
    res.json({ success: true, message: 'Akun dihapus.' });
  } catch (error) {
    accountError(res, error);
  }
});

module.exports = router;
