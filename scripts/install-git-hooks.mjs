import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

let gitDir;
try {
  gitDir = execFileSync('git', ['rev-parse', '--git-dir'], { cwd: repoRoot, encoding: 'utf8' }).trim();
} catch {
  process.exit(0);
}

const hooksDir = path.join(repoRoot, '.githooks');
if (!fs.existsSync(path.join(hooksDir, 'pre-commit'))) {
  console.warn('Warning: .githooks/pre-commit not found; skipping hooksPath configuration.');
  process.exit(0);
}

try {
  fs.chmodSync(path.join(hooksDir, 'pre-commit'), 0o755);
} catch {
  // chmod is a no-op or unsupported on some Windows filesystems
}

execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: repoRoot });
console.log('Configured git core.hooksPath to .githooks.');
