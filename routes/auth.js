const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { users } = require('../config/dataStore');
const { requireAuth } = require('../middleware/auth');

const { JWT_SECRET, hosted, demoPassword, sessionStamp } = require('../config/session');

const { profileView, validatePassword, accountFields, accountError } = require('../config/accounts');

// @route   POST /api/auth/register
// @desc    Pendaftaran akun alumni baru
router.post('/register', async (req, res) => {
  try {
    const fields = await accountFields(req.body, 'alumni');
    const text = key => typeof req.body[key] === 'string' ? req.body[key].trim() : '';
    await users.create({
      ...fields, asal_pendaftaran: 'mandiri', status_verifikasi: 'pending',
      foto_profil: text('foto_profil'), status_saat_ini: text('status_saat_ini') || 'Melanjutkan Studi',
      nama_instansi_terkini: text('nama_instansi_terkini'),
    });
    res.status(201).json({
      success: true, status_verifikasi: 'pending',
      message: 'Pendaftaran diterima. Anda dapat masuk setelah admin sekolah menyetujui akun Anda.',
    });
  } catch (error) {
    accountError(res, error);
  }
});

// @route   POST /api/auth/login
// @desc    Masuk ke sistem (Alumni / Admin)
router.post('/login', async (req, res) => {
  try {
    const { identifier, password } = req.body;

    if (typeof identifier !== 'string' || !identifier.trim() || typeof password !== 'string' || !password) {
      return res.status(400).json({
        success: false,
        message: 'Mohon masukkan Email/NISN dan Password.',
      });
    }

    const cleanIdentifier = identifier.trim().toLowerCase();

    // Cari berdasarkan email atau NISN
    const user = await users.findOne(cleanIdentifier.includes('@')
      ? { email: cleanIdentifier } : { nisn: identifier.trim() });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'Akun dengan Email atau NISN tersebut tidak ditemukan.',
      });
    }

    const isMatch = !(hosted && user.role === 'admin' && password === demoPassword)
      && await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: 'Password yang Anda masukkan salah.',
      });
    }

    if (user.status_verifikasi !== 'approved') {
      const message = user.status_verifikasi === 'rejected'
        ? 'Pendaftaran ditolak. Hubungi sekolah untuk perbaikan data.'
        : 'Akun Anda masih menunggu persetujuan admin sekolah.';
      return res.status(403).json({ success: false, message });
    }
    const token = jwt.sign(
      { id: user._id, role: user.role, email: user.email, session: sessionStamp(user) },
      JWT_SECRET, { expiresIn: '7d' }
    );
    const safeUser = profileView(user);
    res.set('Cache-Control', 'private, no-store');
    res.json({
      success: true,
      message: `Selamat datang kembali, ${safeUser.nama_lengkap}!`,
      token,
      user: safeUser,
    });
  } catch (err) {
    console.error('Error saat login:', err);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan pada server saat memproses login.',
    });
  }
});

// @route   GET /api/auth/me
// @desc    Ambil profil user yang sedang login
router.get('/me', requireAuth, async (req, res) => {
  const safeUser = profileView(req.user);
  res.json({
    success: true,
    user: safeUser,
  });
});

// @route   PUT /api/auth/profile
// @desc    Pembaruan profil alumni
router.put('/profile', requireAuth, async (req, res) => {
  try {
    const {
      nama_lengkap,
      no_telepon,
      alamat,
      bio,
      linkedin,
      instagram,
      status_saat_ini,
      nama_instansi_terkini,
      jabatan_atau_prodi,
      foto_profil,
    } = req.body;

    const updateFields = {};
    if (nama_lengkap) updateFields.nama_lengkap = nama_lengkap.trim();
    if (no_telepon !== undefined) updateFields.no_telepon = no_telepon.trim();
    if (alamat !== undefined) updateFields.alamat = alamat.trim();
    if (bio !== undefined) updateFields.bio = bio.trim();
    if (linkedin !== undefined) updateFields.linkedin = linkedin.trim();
    if (instagram !== undefined) updateFields.instagram = instagram.trim();
    if (status_saat_ini) updateFields.status_saat_ini = status_saat_ini;
    if (nama_instansi_terkini !== undefined) updateFields.nama_instansi_terkini = nama_instansi_terkini.trim();
    if (jabatan_atau_prodi !== undefined) updateFields.jabatan_atau_prodi = jabatan_atau_prodi.trim();
    if (foto_profil) updateFields.foto_profil = foto_profil;

    const updated = await users.findByIdAndUpdate(req.user._id, updateFields);
    const safeUser = profileView(updated);

    res.json({
      success: true,
      message: 'Profil berhasil diperbarui.',
      user: safeUser,
    });
  } catch (err) {
    console.error('Error update profil:', err);
    res.status(500).json({
      success: false,
      message: 'Gagal memperbarui profil pengguna.',
    });
  }
});

// @route   PUT /api/auth/change-password
// @desc    Ubah password akun
router.put('/change-password', requireAuth, async (req, res) => {
  try {
    const { old_password, new_password } = req.body;
    if (!old_password || !new_password) {
      return res.status(400).json({
        success: false,
        message: 'Mohon lengkapi password lama dan password baru.',
      });
    }

    const isMatch = await bcrypt.compare(old_password, req.user.password);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: 'Password lama Anda tidak sesuai.',
      });
    }

    validatePassword(new_password, req.user.role);
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(new_password, salt);

    await users.findByIdAndUpdate(req.user._id, { password: hashedPassword });

    res.json({
      success: true,
      message: 'Password berhasil diubah. Silakan gunakan password baru pada sesi berikutnya.',
    });
  } catch (err) {
    accountError(res, err);
  }
});

module.exports = router;
