#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)));
const repoRoot = resolve(__dirname, '..');
const targetDir = join(homedir(), '.gemini', 'config', 'plugins', 'agy-tavern');

const INCLUDE = [
  'plugin.json',
  'package.json',
  'README.md',
  'assets',
  'bin',
  'data',
  'rules',
  'scripts',
  'sidecars',
  'skills',
  'src',
];

mkdirSync(join(homedir(), '.gemini', 'config', 'plugins'), { recursive: true });
if (existsSync(targetDir)) {
  rmSync(targetDir, { recursive: true, force: true });
}
mkdirSync(targetDir, { recursive: true });

for (const rel of INCLUDE) {
  const src = join(repoRoot, rel);
  if (!existsSync(src)) continue;
  cpSync(src, join(targetDir, rel), { recursive: true, force: true });
}

process.stdout.write(`Installed AGY Tavern to ${targetDir}\n`);
