import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export const REPO_ROOT = resolve(__dirname, '..', '..');

export function resolveDataDir(overrideDir) {
  if (overrideDir) return resolve(overrideDir);
  if (process.env.AGY_TAVERN_DATA_DIR) return resolve(process.env.AGY_TAVERN_DATA_DIR);
  return join(REPO_ROOT, 'data');
}

export function getDataPaths(overrideDir) {
  const dataDir = resolveDataDir(overrideDir);
  return {
    dataDir,
    configFile: join(dataDir, 'config.json'),
    personasFile: join(dataDir, 'personas.json'),
    lorebookFile: join(dataDir, 'lorebooks', 'default.json'),
    cardsDir: join(dataDir, 'cards'),
    savesDir: join(dataDir, 'saves'),
    wallpapersDir: join(dataDir, 'wallpapers'),
    stageFile: join(dataDir, 'stage-card.html'),
    runtimeFile: join(dataDir, 'runtime.json'),
  };
}

export function sanitizeId(raw, fallback = 'item') {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

export function sanitizeFileName(raw, fallback = 'file') {
  const base = String(raw || '').replace(/[/\\]/g, '').trim();
  const safe = base.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^\.+/, '').slice(0, 80);
  return safe || fallback;
}
