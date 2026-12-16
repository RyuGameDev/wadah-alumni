const express = require('express');
const router = express.Router();
const { users, tracerStudies, news, donations, careers, forums } = require('../config/dataStore');
const { adminView } = require('../config/accounts');
const { requireAdmin } = require('../middleware/auth');
const { pipeline } = require('node:stream/promises');
const { locateProof, openProof, fileTypes } = require('../config/donationProofs');
const { historyRows, totalReceived, exportHistory } = require('../config/donationHistory');

// Seluruh rute admin wajib berstatus Admin
router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); }, requireAdmin);

router.use('/accounts', require('./accounts'));

router.get('/donations/history', async (req, res) => {
  try {
    const pageSize = 20;
    const programs = await donations.find({});
    const rows = historyRows(programs);
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    const page = Math.min(pages, Math.max(1, parseInt(req.query.page, 10) || 1));
    res.json({ success: true, total: rows.length, total_donasi_terkumpul: totalReceived(programs),
      page, pages, data: rows.slice((page - 1) * pageSize, page * pageSize) });
  } catch {
    res.status(500).json({ success: false, message: 'Riwayat donasi belum dapat dimuat.' });
  }
});

router.get('/export/donations', async (_req, res) => {
  try {
    const file = await exportHistory(historyRows(await donations.find()));
    res.attachment('Riwayat-Donasi-SMA-PGRI-2-Jombang.xlsx').send(file);
  } catch {
    res.status(500).json({ success: false, message: 'Riwayat donasi gagal diekspor.' });
  }
});

router.patch('/donations/:id/confirmations/:index', async (req, res) => {
  const { id, index } = req.params;
  const status = req.body?.status;
  if (!/^(0|[1-9]\d*)$/.test(index) || !Number.isSafeInteger(Number(index)) ||
      !['verified', 'rejected'].includes(status)) {
    return res.status(400).json({ success: false, message: 'Konfirmasi atau status tidak valid.' });
  }
  try {
    const result = await donations.reviewConfirmation(id, Number(index), status);
    if (!result) return res.status(404).json({ success: false, message: 'Konfirmasi tidak ditemukan.' });
    if (result.conflict) {
      return res.status(409).json({ success: false, message: 'Konfirmasi ini sudah ditolak. Perbarui riwayat donasi.' });
    }
    res.json({ success: true, data: result, message: status === 'verified'
      ? 'Donasi disetujui dan masuk ke total program.'
      : 'Donasi ditolak. Riwayat dan bukti tetap tersimpan.' });
  } catch {
    res.status(500).json({ success: false, message: 'Status donasi gagal diperbarui.' });
  }
});

router.get('/donations/:id/proofs/:index', async (req, res) => {
  try {
    const program = await donations.findById(req.params.id);
    const row = /^\d+$/.test(req.params.index) && program?.donatur?.[Number(req.params.index)];
    const location = row && locateProof(row);
    const file = location && await openProof(location);
    if (!file) return res.sendStatus(404);
    res.set({
      'Content-Type': fileTypes[file.ext] || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="bukti-transfer.${file.ext}"`,
      'X-Content-Type-Options': 'nosniff',
    });
    await pipeline(file.stream, res);
  } catch {
    if (!res.headersSent) res.sendStatus(404);
  }
});

// @route   GET /api/admin/dashboard
// @desc    Statistik lengkap untuk dashboard admin
router.get('/dashboard', async (req, res) => {
  try {
    const allUsers = await users.find({});
    const alumniList = allUsers.filter(u => u.role === 'alumni');
    const pendingAlumni = alumniList.filter(u => u.status_verifikasi === 'pending');
    const approvedAlumni = alumniList.filter(u => u.status_verifikasi === 'approved');

    const allTracers = await tracerStudies.find({});
    const allNews = await news.find({});
    const allDonations = await donations.find({});
    const allCareers = await careers.find({});
    const allForums = await forums.find({});

    // Hitung persentase status
    let kuliah = 0, kerja = 0, wirausaha = 0, cariKerja = 0, lainnya = 0;
    allTracers.forEach(t => {
      const s = t.status_saat_ini || '';
      if (s.includes('Studi') || s.includes('Kuliah')) kuliah++;
      else if (s.includes('Bekerja')) kerja++;
      else if (s.includes('Wirausaha')) wirausaha++;
      else if (s.includes('Mencari')) cariKerja++;
      else lainnya++;
    });

    res.json({
      success: true,
      data: {
        total_alumni: alumniList.length,
        approved_alumni: approvedAlumni.length,
        pending_alumni: pendingAlumni.length,
        total_tracer_terisi: allTracers.length,
        total_donasi_terkumpul: totalReceived(allDonations),
        total_berita: allNews.length,
        total_loker: allCareers.length,
        total_topik_forum: allForums.length,
        distribusi_status: {
          kuliah,
          kerja,
          wirausaha,
          cari_kerja: cariKerja,
          lainnya,
        },
        recent_pending: pendingAlumni.slice(0, 5).map(adminView),
      },
    });
  } catch (err) {
    console.error('Error saat memuat dashboard admin:', err);
    res.status(500).json({
      success: false,
      message: 'Gagal memuat ringkasan analitik admin.',
    });
  }
});

// @route   GET /api/admin/alumni
// @desc    Daftar seluruh alumni untuk dikelola admin (termasuk status pending)
router.get('/alumni', async (req, res) => {
  try {
    const { status_verifikasi, angkatan, search } = req.query;
    const filter = { role: 'alumni' };

    if (status_verifikasi && status_verifikasi !== 'Semua') {
      filter.status_verifikasi = status_verifikasi;
    }

    if (angkatan) {
      filter.tahun_lulus = parseInt(angkatan, 10);
    }

    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), 'i');
      filter.$or = [
        { nama_lengkap: regex },
        { nisn: regex },
        { email: regex },
      ];
    }

    const items = await users.find(filter, { createdAt: -1 });
    const safeItems = items.map(adminView);

    res.json({
      success: true,
      total: safeItems.length,
      data: safeItems,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Gagal memuat daftar alumni untuk admin.',
    });
  }
});

// @route   PUT /api/admin/alumni/:id/verify
// @desc    Verifikasi status alumni (Setujui / Tolak)
router.put('/alumni/:id/verify', async (req, res) => {
  try {
    const { status_verifikasi, catatan_verifikasi } = req.body;

    if (!['approved', 'rejected', 'pending'].includes(status_verifikasi)) {
      return res.status(400).json({
        success: false,
        message: 'Status verifikasi tidak valid (approved/rejected/pending).',
      });
    }

    const updated = await users.findByIdAndUpdate(req.params.id, {
      status_verifikasi,
      catatan_verifikasi: catatan_verifikasi || '',
    }, { role: 'alumni' });

    if (!updated) {
      return res.status(404).json({ success: false, message: 'Alumni tidak ditemukan.' });
    }

    res.json({
      success: true,
      message: { approved: 'Akun alumni disetujui.', rejected: 'Akses alumni ditolak.',
        pending: 'Akun menunggu pemeriksaan.' }[status_verifikasi],
      data: adminView(updated),
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Gagal memperbarui status verifikasi alumni.',
    });
  }
});

// @route   DELETE /api/admin/alumni/:id
// @desc    Hapus data akun alumni dan tracer studynya
router.delete('/alumni/:id', async (req, res) => {
  try {
    const deleted = await users.findByIdAndDelete(req.params.id, { role: 'alumni', actorId: req.user._id });
    if (!deleted) return res.status(404).json({ success: false, message: 'Alumni tidak ditemukan.' });

    res.json({
      success: true,
      message: 'Akun alumni dan riwayat tracer studynya berhasil dihapus.',
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Gagal menghapus alumni.',
    });
  }
});

// @route   GET /api/admin/export/tracer
// @desc    Export data Tracer Study ke format CSV (Excel Ready)
router.get('/export/tracer', async (req, res) => {
  try {
    const records = await tracerStudies.find({}, { createdAt: -1 });

    const headers = [
      'No',
      'NISN',
      'Nama Lengkap',
      'Tahun Lulus',
      'Jurusan',
      'Status Saat Ini',
      'Kampus / Perguruan Tinggi',
      'Program Studi',
      'Jenjang',
      'Perusahaan / Instansi Kerja',
      'Jabatan',
      'Rentang Gaji',
      'Nama Wirausaha / Bisnis',
      'Kepuasan Pembelajaran (1-5)',
      'Saran untuk Sekolah',
      'Tanggal Pengisian',
    ];

    const escapeCsv = (val) => {
      if (val === undefined || val === null) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const rows = records.map((item, idx) => {
      return [
        idx + 1,
        escapeCsv(item.nisn),
        escapeCsv(item.nama_lengkap),
        escapeCsv(item.tahun_lulus),
        escapeCsv(item.jurusan),
        escapeCsv(item.status_saat_ini),
        escapeCsv(item.data_kuliah?.perguruan_tinggi || '-'),
        escapeCsv(item.data_kuliah?.program_studi || '-'),
        escapeCsv(item.data_kuliah?.jenjang || '-'),
        escapeCsv(item.data_kerja?.nama_perusahaan || '-'),
        escapeCsv(item.data_kerja?.jabatan || '-'),
        escapeCsv(item.data_kerja?.rentang_gaji || '-'),
        escapeCsv(item.data_wirausaha?.nama_usaha || '-'),
        escapeCsv(item.umpan_balik?.kepuasan_pembelajaran || '-'),
        escapeCsv(item.umpan_balik?.saran_untuk_sekolah || '-'),
        escapeCsv(item.createdAt ? new Date(item.createdAt).toISOString().split('T')[0] : '-'),
      ].join(',');
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');

    const filename = `TracerStudy_SMAPGRI2Jombang_${new Date().toISOString().split('T')[0]}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csvContent);
  } catch (err) {
    console.error('Error saat export data tracer study:', err);
    res.status(500).json({
      success: false,
      message: 'Gagal mengekspor data tracer study.',
    });
  }
});

module.exports = router;
