import { emit, getGovernedRoots, loadIntegrityManifest, scan, sha256 } from './_runtime.js';
export function run(): void {
  const m = loadIntegrityManifest();
  const expected = new Set(m.canonical_files ?? []);
  const roots = getGovernedRoots(m);
  const actual = roots.flatMap((root) => scan(root));
  const drift = actual.filter((p) => !expected.has(p));
  const hashes = m.hashes ?? {};
  const hashDrift = Object.keys(hashes).filter((p) => actual.includes(p) && sha256(p) !== hashes[p]).map((p) => `HASH:${p}`);
  const all = [...drift, ...hashDrift];
  emit({ drift_auto_patcher: { status: all.length ? 'FAIL' : 'PASS', roots, drift: all } }, all.length > 0);
}
if (process.argv[1]?.endsWith('drift_auto_patcher.ts')) run();
