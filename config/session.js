const { createHmac, randomBytes } = require('node:crypto');

const configured = process.env.JWT_SECRET;
const defaults = ['your_jwt_secret_key_here', 'grida_joe_super_secret_jwt_key_2026_smapgri2jombang'];
const JWT_SECRET = configured && !defaults.includes(configured) ? configured : randomBytes(32).toString('hex');
const hosted = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
if (hosted && JWT_SECRET !== configured) {
  throw new Error('Tetapkan JWT_SECRET privat untuk hosting.');
}
const demoPassword = 'admin123';

// Sesi lama berhenti berlaku ketika sandinya diganti.
function sessionStamp(user) {
  return createHmac('sha256', JWT_SECRET).update(String(user.password)).digest('hex');
}

module.exports = { JWT_SECRET, hosted, demoPassword, sessionStamp };
