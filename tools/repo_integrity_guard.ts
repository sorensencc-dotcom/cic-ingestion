import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, emit, loadIntegrityManifest } from './_runtime.js';
export function validate(): void {
  const file = join(ROOT, 'repo_integrity_manifest.json');
  if (!existsSync(file)) emit({ error: 'MANIFEST_MISSING', path: file }, true);
  const m = loadIntegrityManifest();
  const missingDirs = (m.canonical_directories ?? []).filter((d) => !existsSync(join(ROOT, d)));
  const missingFiles = (m.canonical_files ?? []).filter((p) => !existsSync(join(ROOT, p)));
  const missing = [...missingDirs, ...missingFiles];
  emit({ repo_integrity: { status: missing.length ? 'FAIL' : 'PASS', missingDirs, missingFiles, missing } }, missing.length > 0);
}
if (process.argv[1]?.endsWith('repo_integrity_guard.ts')) validate();
