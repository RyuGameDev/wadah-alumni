const path = require('path');
const os = require('os');

const root = process.env.PORTAL_STORAGE_DIR || (process.env.VERCEL ? os.tmpdir() : path.join(__dirname, '..'));
module.exports = {
  DATA_DIR: path.join(root, 'data'),
  UPLOAD_DIR: path.join(root, 'uploads'),
};
