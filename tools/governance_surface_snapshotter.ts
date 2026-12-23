import { emit, loadIntegrityManifest, scan } from './_runtime.js';
export function run(): void {
  const m = loadIntegrityManifest();
  const governanceRoot = 'governance';
  const expected = new Set((m.canonical_files ?? []).filter((p) => p.startsWith(`${governanceRoot}/`)));
  const files = scan(governanceRoot);
  const undeclared = files.filter((p) => !expected.has(p));
  const missing = [...expected].filter((p) => !files.includes(p));
  const violations = [...undeclared, ...missing.map((p) => `MISSING:${p}`)];
  emit({ governance_surface_snapshot: { status: violations.length ? 'FAIL' : 'PASS', files, expected: [...expected], violations } }, violations.length > 0);
}
if (process.argv[1]?.endsWith('governance_surface_snapshotter.ts')) run();
