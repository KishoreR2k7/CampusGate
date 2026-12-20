import crypto from 'node:crypto';
import { env } from '../config/env.js';

function resolveAes256Key(keyOverride) {
  const raw = String(keyOverride || env.mcpTokenKey || env.jwtSecret || '');
  // If exact 64-char hex is supplied, use raw 32 bytes; otherwise derive 32 bytes via SHA-256
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function encryptTokenValue(plaintext, keyOverride) {
  if (plaintext === null || plaintext === undefined || plaintext === '') return null;
  const key = resolveAes256Key(keyOverride);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptTokenValue(encoded, keyOverride) {
  if (!encoded) return null;
  const parts = String(encoded).split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted token format');
  }
  const key = resolveAes256Key(keyOverride);
  const iv = Buffer.from(parts[1], 'base64');
  const authTag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}
