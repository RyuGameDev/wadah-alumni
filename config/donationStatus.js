// Konfirmasi lama tanpa kolom status sudah masuk saldo saat dikirim.
function confirmationStatus(entry) {
  return entry.status || 'verified';
}

function isVerified(entry) {
  return confirmationStatus(entry) === 'verified';
}

const statusLabels = { pending: 'Menunggu', verified: 'Disetujui', rejected: 'Ditolak' };

module.exports = { confirmationStatus, isVerified, statusLabels };
