import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

export function ensureDir(dirPath) {
  if (!existsSync(dirPath)) {
    mkdirSync(dirPath, { recursive: true });
  }
}

export function readJsonSafe(filePath, fallback = null) {
  if (!existsSync(filePath)) return fallback;
  try {
    const raw = readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeJsonAtomic(filePath, data) {
  ensureDir(dirname(filePath));
  const payload = JSON.stringify(data, null, 2) + '\n';
  const tmpPath = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmpPath, payload, 'utf8');
  try {
    renameSync(tmpPath, filePath);
  } catch (err) {
    // Windows fallback when target is briefly locked
    try {
      writeFileSync(filePath, payload, 'utf8');
    } finally {
      try { unlinkSync(tmpPath); } catch {}
    }
    if (!existsSync(filePath)) throw err;
  }
}

export function writeFileAtomic(filePath, bufferOrText) {
  ensureDir(dirname(filePath));
  const tmpPath = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmpPath, bufferOrText);
  try {
    renameSync(tmpPath, filePath);
  } catch {
    try {
      writeFileSync(filePath, bufferOrText);
    } finally {
      try { unlinkSync(tmpPath); } catch {}
    }
  }
}
