const express = require('express');
const router = express.Router();
const { donations } = require('../config/dataStore');
const { requireAdmin } = require('../middleware/auth');
const multer = require('multer');
const { formats, saveProof, discardProof } = require('../config/donationProofs');
const { MAX_DOCUMENT_BYTES, MAX_PHOTO_BYTES } = require('../config/telegram');
const { unauthenticatedUploadLimiter } = require('../middleware/rateLimiter');

function publicProgram(p) {
  const { _id, judul, deskripsi, target_nominal, terkumpul, cover_image, batas_waktu, status, rekening_tujuan, createdAt } = p;
  return { _id, judul, deskripsi, target_nominal, terkumpul, cover_image, batas_waktu, status,
    rekening_tujuan, createdAt, jumlah_donatur: (p.donatur || []).length };
}

const proofUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1, fields: 7, fieldSize: 8192 },
  fileFilter: (_req, file, cb) => Object.hasOwn(formats, file.mimetype)
    ? cb(null, true) : cb(new Error('Bukti transfer harus berupa JPG, PNG, atau PDF.')),
}).single('bukti');

function readConfirmation(req, res, next) {
  if (!req.is('multipart/form-data')) return next();
  unauthenticatedUploadLimiter(req, res, () => proofUpload(req, res, err => {
    if (err) return res.status(400).json({ success: false, message: err.code === 'LIMIT_FILE_SIZE'
      ? 'Bukti transfer terlalu besar (maksimal 20 MB).' : err.message });
    if (req.file?.mimetype.startsWith('image/') && req.file.size > MAX_PHOTO_BYTES) {
      return res.status(400).json({ success: false, message: 'Ukuran foto maksimal 10 MB.' });
    }
    next();
  }));
}

// @route   GET /api/donations
// @desc    Daftar program donasi alumni
router.get('/', async (req, res) => {
  try {
    const programs = await donations.find({}, { createdAt: -1 });
    const list = programs.filter(program => program.status !== 'archived');
    res.json({
      success: true,
      total: list.length,
      data: list.map(publicProgram),
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Gagal memuat program donasi.',
    });
  }
});

// @route   GET /api/donations/:id
// @desc    Ringkasan publik program donasi
router.get('/:id', async (req, res) => {
  try {
    const item = await donations.findById(req.params.id);
    if (!item || item.status === 'archived') {
      return res.status(404).json({
        success: false,
        message: 'Program donasi tidak ditemukan.',
      });
    }

    res.json({
      success: true,
      data: publicProgram(item),
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Gagal memuat detail donasi.',
    });
  }
});

// @route   POST /api/donations/:id/donate
// @desc    Kirim konfirmasi donasi dari alumni / simpatisan
router.post('/:id/donate', readConfirmation, async (req, res) => {
  let proof = '';
  try {
    const { nama, email, angkatan, nominal, pesan_doa, bukti_transfer, telegram_file_id } = req.body;
    const cleanNominal = typeof nominal === 'number' || typeof nominal === 'string' ? Number(nominal) : NaN;

    if (!Number.isSafeInteger(cleanNominal) || cleanNominal < 10000) {
      return res.status(400).json({
        success: false,
        message: 'Nominal donasi minimal adalah Rp 10.000.',
      });
    }

    if (bukti_transfer || telegram_file_id) {
      return res.status(400).json({ success: false, message: 'Muat ulang halaman dan lampirkan berkas melalui formulir donasi.' });
    }
    const item = await donations.findById(req.params.id);
    if (!item || item.status === 'archived') {
      return res.status(404).json({
        success: false,
        message: 'Program donasi tidak ditemukan.',
      });
    }

    if (req.file) proof = await saveProof(req.file);
    const newDonatur = {
      nama: nama && nama.trim() ? nama.trim() : 'Hamba Allah',
      email: email ? email.trim() : '',
      angkatan: angkatan ? angkatan.trim() : 'Alumni / Simpatisan',
      nominal: cleanNominal,
      pesan_doa: pesan_doa ? pesan_doa.trim() : 'Semoga berkah bagi almamater.',
      bukti_transfer: proof?.ref || '',
      status: 'verified',
      tanggal: new Date(),
    };

    const updated = await donations.findByIdAndUpdate(item._id, {
      $inc: { terkumpul: cleanNominal },
      $push: { donatur: newDonatur },
    });
    if (!updated) throw new Error('Konfirmasi donasi gagal disimpan.');
    proof = '';

    res.json({
      success: true,
      message: 'Alhamdulillah! Konfirmasi donasi Anda berhasil dicatat. Terima kasih banyak atas kepedulian bagi almamater SMA PGRI 2 Jombang.',
      data: publicProgram(updated),
    });
  } catch (err) {
    if (proof) await discardProof(proof).catch(() => {});
    console.error('Error proses donasi:', err);
    res.status(500).json({
      success: false,
      message: 'Gagal memproses konfirmasi donasi.',
    });
  }
});

// @route   POST /api/donations
// @desc    Buat program donasi baru (Admin only)
router.post('/', requireAdmin, async (req, res) => {
  try {
    const { judul, deskripsi, target_nominal, cover_image, batas_waktu, rekening_tujuan, telegram_file_id } = req.body;

    if (!judul || !deskripsi || !target_nominal) {
      return res.status(400).json({
        success: false,
        message: 'Mohon lengkapi Judul, Deskripsi, dan Target Nominal donasi.',
      });
    }

    const created = await donations.create({
      judul: judul.trim(),
      deskripsi: deskripsi.trim(),
      target_nominal: parseInt(target_nominal, 10),
      terkumpul: 0,
      cover_image: cover_image || 'https://images.unsplash.com/photo-1532629345422-7515f3d16bb6?w=800&auto=format&fit=crop&q=80',
      telegram_file_id: telegram_file_id || '',
      batas_waktu: batas_waktu ? new Date(batas_waktu) : new Date(Date.now() + 180 * 86400000),
      status: 'aktif',
      rekening_tujuan: rekening_tujuan || null,
      donatur: [],
    });

    res.status(201).json({
      success: true,
      message: 'Program donasi berhasil dibuat.',
      data: publicProgram(created),
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Gagal membuat program donasi.',
    });
  }
});

// @route   PUT /api/donations/:id
// @desc    Update program donasi (Admin only)
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const allowed = ['judul', 'deskripsi', 'target_nominal', 'cover_image', 'telegram_file_id',
      'batas_waktu', 'status', 'rekening_tujuan'];
    const changes = Object.fromEntries(allowed.filter(key => Object.hasOwn(req.body, key))
      .map(key => [key, req.body[key]]));
    const updated = await donations.findByIdAndUpdate(req.params.id, changes);
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Program donasi tidak ditemukan.' });
    }
    res.json({
      success: true,
      message: 'Program donasi berhasil diperbarui.',
      data: publicProgram(updated),
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal memperbarui donasi.' });
  }
});

// @route   DELETE /api/donations/:id
// @desc    Hapus program donasi (Admin only)
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const deleted = await donations.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Program donasi tidak ditemukan.' });
    }
    res.json({
      success: true,
      message: deleted.status === 'archived'
        ? 'Program diarsipkan. Riwayat tetap tersedia di panel admin.'
        : 'Program donasi berhasil dihapus.',
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Gagal menghapus donasi.' });
  }
});

module.exports = router;
