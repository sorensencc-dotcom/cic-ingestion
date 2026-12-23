import { emit, getGovernedRoots, loadIntegrityManifest, required, scan, sha256 } from './_runtime.js';
export function run(): void {
  const m = loadIntegrityManifest();
  const declared = new Set<string>(m.canonical_files ?? []);
  const roots = getGovernedRoots(m, ['lineage', 'quarantine']);
  const actual = roots.flatMap((root) => scan(root));
  const rootSet = new Set(roots);
  const inScopedRoot = (f: string) => roots.some((r) => f.startsWith(`${r}/`)) || rootSet.has(f);
  const hashes = m.hashes ?? {};
  const violations = [
    ...actual.filter((f) => !declared.has(f)).map((f) => `UNDECLARED:${f}`),
    ...[...declared].filter((f) => inScopedRoot(f) && required([f]).length > 0).map((f) => `DELETED:${f}`),
    ...Object.keys(hashes).filter((f) => actual.includes(f) && sha256(f) !== hashes[f]).map((f) => `RENAMED_OR_MUTATED:${f}`),
  ];
  emit({ lineage_lock: { status: violations.length ? 'FAIL' : 'PASS', roots, violations } }, violations.length > 0);
}
if (process.argv[1]?.endsWith('lineage_lock.ts')) run();
