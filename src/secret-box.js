'use strict';

const crypto = require('crypto');

function encryptionKey() {
  const master = String(process.env.SITE_ENCRYPTION_KEY || '').trim();
  if (master.length < 32) throw Object.assign(new Error('Configure SITE_ENCRYPTION_KEY com pelo menos 32 caracteres.'), { status: 503 });
  return crypto.createHash('sha256').update(master).digest();
}

function encryptSensitive(value) {
  const key = encryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${ciphertext.toString('base64url')}`;
}

function decryptSensitive(value) {
  const [version, ivText, tagText, ciphertextText] = String(value || '').split(':');
  if (version !== 'v1' || !ivText || !tagText || !ciphertextText) throw new Error('Credencial criptografada inválida.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertextText, 'base64url')), decipher.final()]).toString('utf8');
}

module.exports = { encryptSensitive, decryptSensitive };
