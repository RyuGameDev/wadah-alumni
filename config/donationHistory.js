const { locateProof } = require('./donationProofs');
const { confirmationStatus, isVerified, statusLabels } = require('./donationStatus');

function historyRows(programs) {
  const rows = programs.flatMap(p => (p.donatur || []).map((entry, index) => ({
    programId: p._id, index, program: p.judul, nama: entry.nama, angkatan: entry.angkatan,
    nominal: entry.nominal, status: confirmationStatus(entry), tanggal: entry.tanggal,
    bukti: locateProof(entry) ? `/api/admin/donations/${p._id}/proofs/${index}` : null,
  })));
  const time = row => Date.parse(row.tanggal) || 0;
  return rows.reverse().sort((a, b) => time(b) - time(a));
}

function totalReceived(programs) {
  return programs.reduce((total, p) => total + Number(p.terkumpul || 0), 0);
}

function exportHistory(rows) {
  const writeExcel = require('write-excel-file/node');
  const headers = ['Tanggal (WIB)', 'Program', 'Donatur', 'Angkatan', 'Nominal (Rp)',
    'Status', 'Disetujui (Rp)', 'Bukti transfer'];
  const data = [headers.map(value => ({
    value, fontWeight: 'bold', textColor: '#FFFFFF', backgroundColor: '#144894', height: 26, alignVertical: 'center',
  }))];
  // Teks donatur tetap berupa teks meski diawali "=". Bukti tetap di panel privat.
  const text = value => ({ type: String, value: String(value || '—').slice(0, 32767), wrap: true });
  const amount = value => ({ type: Number, value: Number(value || 0), format: '#,##0' });
  for (const row of rows) {
    const time = Date.parse(row.tanggal);
    // Excel tidak menyimpan zona waktu. Ekspor waktu yang sama dengan tampilan WIB.
    const date = Number.isFinite(time)
      ? { type: Date, value: new Date(time + 7 * 3600000), format: 'dd/mm/yyyy hh:mm' }
      : text('—');
    data.push([
      date, text(row.program), text(row.nama), text(row.angkatan), amount(row.nominal),
      text(statusLabels[row.status]), amount(isVerified(row) ? row.nominal : 0),
      text(row.bukti ? 'Terlampir' : 'Tidak dilampirkan'),
    ]);
  }
  return writeExcel(data, {
    sheet: 'Riwayat Donasi', stickyRowsCount: 1, orientation: 'landscape',
    autoFilter: { from: { row: 1, column: 1 }, to: { row: data.length, column: headers.length } },
    columns: [23, 44, 28, 22, 19, 18, 19, 23].map(width => ({ width })),
  }).toBuffer();
}

module.exports = { historyRows, totalReceived, exportHistory };
