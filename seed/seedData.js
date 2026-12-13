require('dotenv').config();
const { initStore } = require('../config/dataStore');
const { closeDB } = require('../config/db');

initStore()
  .then(() => console.log('Penyimpanan portal siap digunakan.'))
  .catch(error => {
    console.error('Gagal menyiapkan penyimpanan:', error.message);
    process.exitCode = 1;
  })
  .finally(closeDB);
