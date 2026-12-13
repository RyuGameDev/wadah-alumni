const jwt = require('jsonwebtoken');
const { users } = require('../config/dataStore');

const { JWT_SECRET, sessionStamp } = require('../config/session');

async function authenticatedUser(token) {
  const decoded = jwt.verify(token, JWT_SECRET);
  const user = await users.findById(decoded.id);
  if (!user || user.status_verifikasi !== 'approved' || decoded.role !== user.role ||
      decoded.session !== sessionStamp(user)) return null;
  return user;
}

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Akses ditolak. Token otentikasi tidak ditemukan.',
      });
    }

    const token = authHeader.split(' ')[1];
    const user = await authenticatedUser(token);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Pengguna tidak ditemukan atau sesi telah berakhir.',
      });
    }

    res.set('Cache-Control', 'private, no-store');
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Token otentikasi tidak valid atau telah kedaluwarsa.',
    });
  }
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak. Fitur ini hanya untuk Administrator sekolah.',
      });
    }
    next();
  });
}

module.exports = {
  authenticatedUser,
  requireAuth,
  requireAdmin,
};
