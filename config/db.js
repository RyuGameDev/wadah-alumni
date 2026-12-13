const mysql = require('mysql2/promise');
const { hosted } = require('./session');

let pool;

async function connectDB() {
  if (pool) return pool;
  const { DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD, DB_SSL } = process.env;
  if (!hosted && !DB_HOST && !DB_NAME && !DB_USER && !DB_PASSWORD) return null;
  if (!DB_HOST || !DB_NAME || !DB_USER || (hosted && !DB_PASSWORD)) {
    throw new Error('Lengkapi DB_HOST, DB_NAME, DB_USER, dan DB_PASSWORD untuk database SQL.');
  }
  const candidate = mysql.createPool({
    host: DB_HOST, port: Number(DB_PORT || 3306), database: DB_NAME,
    user: DB_USER, password: DB_PASSWORD, charset: 'utf8mb4', timezone: 'Z',
    connectionLimit: 5, connectTimeout: 10000,
    ssl: DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
  });
  try {
    await candidate.query('SELECT 1');
    pool = candidate;
    return pool;
  } catch (error) {
    await candidate.end();
    throw error;
  }
}

async function closeDB() {
  if (pool) await pool.end();
  pool = undefined;
}

module.exports = { connectDB, closeDB };
