// Pratinjau di komputer sendiri tanpa mengakses database atau chat penyimpanan sekolah.
const path = require('node:path');
const { randomBytes } = require('node:crypto');

Object.assign(process.env, {
  NODE_ENV: 'development', VERCEL: '',
  DB_HOST: '', DB_USER: '', DB_NAME: '', DB_PASSWORD: '',
  TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '',
  JWT_SECRET: randomBytes(32).toString('hex'),
  PORTAL_STORAGE_DIR: path.resolve(__dirname, '../data/demo'),
});

const app = require('../server');
const { initStore } = require('../config/dataStore');
const port = Number(process.env.DEMO_PORT || 5000);
initStore().then(() => {
  app.listen(port, '127.0.0.1', () => {
    console.log(`Demo lokal di http://127.0.0.1:${port} dengan data dan lampiran di data/demo.`);
  });
}).catch(error => {
  console.error('Demo lokal gagal dijalankan.', error.message);
  process.exitCode = 1;
});
