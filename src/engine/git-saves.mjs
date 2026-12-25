import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

function runGit(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 8000,
  }).trim();
}

export function inspectGitRepo(cwd) {
  try {
    if (!existsSync(join(cwd, '.git'))) {
      const top = runGit(cwd, ['rev-parse', '--show-toplevel']);
      if (!top) return { available: false, branch: null, head: null };
    }
    const branch = runGit(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
    const head = runGit(cwd, ['rev-parse', '--short', 'HEAD']);
    return { available: true, branch, head };
  } catch {
    return { available: false, branch: null, head: null };
  }
}

/**
 * Optionally commits save/data changes into the local Git repository (best-effort, never fails gameplay).
 */
export function commitSaveCheckpoint(cwd, message, pathsToStage = ['data']) {
  const info = inspectGitRepo(cwd);
  if (!info.available) {
    return { committed: false, reason: 'not-a-git-repo' };
  }
  try {
    runGit(cwd, ['add', '--', ...pathsToStage]);
    const status = runGit(cwd, ['status', '--porcelain', '--', ...pathsToStage]);
    if (!status) {
      return { committed: false, reason: 'clean', head: info.head };
    }
    runGit(cwd, ['commit', '-m', message]);
    const head = runGit(cwd, ['rev-parse', '--short', 'HEAD']);
    return { committed: true, head, branch: info.branch };
  } catch (err) {
    return { committed: false, reason: err?.message || 'git-commit-failed' };
  }
}
