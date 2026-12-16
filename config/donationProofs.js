const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { DATA_DIR, UPLOAD_DIR } = require('./storagePaths');
const { hosted } = require('./session');
const { telegramConfigured, uploadToStorage, deleteTelegramMessage, getTelegramFileStream } = require('./telegram');

const proofDir = path.join(DATA_DIR, 'donation-proofs');
const formats = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };
const fileTypes = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf',
  webp: 'image/webp', gif: 'image/gif' };
async function saveProof(file) {
  const name = randomBytes(12).toString('hex') + '.' + formats[file.mimetype];
  if (telegramConfigured || hosted) {
    const saved = await uploadToStorage(file.buffer, name, file.mimetype, { privateFile: true });
    return { ref: 'telegram:' + saved.fileId, messageId: saved.messageId };
  }
  await fs.promises.mkdir(proofDir, { recursive: true, mode: 0o700 });
  await fs.promises.writeFile(path.join(proofDir, name), file.buffer, { flag: 'wx', mode: 0o600 });
  return { ref: 'private:' + name };
}

function locateProof(row) {
  const ref = row.bukti_transfer || '';
  const telegram = /^telegram:([\w-]+)$/.exec(ref);
  if (telegram) return { kind: 'telegram', key: telegram[1] };
  const stored = /^private:([a-f0-9]{24}\.(?:jpg|png|pdf))$/.exec(ref);
  if (stored) return { kind: 'private', key: stored[1] };
  // Hanya baca lokasi yang dihasilkan oleh versi portal sebelumnya.
  const local = /^\/uploads\/(\d+-\d+\.(?:jpe?g|png|webp|gif|pdf))$/i.exec(ref);
  if (local) return { kind: 'local', key: local[1] };
  const media = /^\/(?:api\/)?(?:media|upload)\/([\w-]+)$/.exec(ref);
  const fileId = row.telegram_file_id || media?.[1];
  return fileId && /^[\w-]+$/.test(fileId) ? { kind: 'telegram', key: fileId } : null;
}

async function openProof(location) {
  const { kind, key } = location;
  if (kind === 'telegram') {
    const { stream, contentType, extension } = await getTelegramFileStream(key);
    const mime = contentType.split(';')[0].trim().toLowerCase();
    const ext = Object.keys(fileTypes).find(k => fileTypes[k] === mime)
      || (Object.hasOwn(fileTypes, extension) ? extension : 'bin');
    return { stream, ext };
  }
  const ext = path.extname(key).slice(1).toLowerCase();
  const handle = await fs.promises.open(path.join(kind === 'private' ? proofDir : UPLOAD_DIR, key), 'r');
  return { stream: handle.createReadStream(), ext };
}

async function discardProof({ ref, messageId }) {
  if (messageId) return deleteTelegramMessage(messageId);
  const location = locateProof({ bukti_transfer: ref });
  if (location?.kind === 'private') return fs.promises.unlink(path.join(proofDir, location.key));
}

module.exports = { formats, fileTypes, saveProof, locateProof, openProof, discardProof };
