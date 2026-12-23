import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '').replaceAll('\\', '/');
export const json = (value: unknown): string => JSON.stringify(value);
export function required(paths: string[]): string[] { return paths.filter((p) => !existsSync(join(ROOT, p))); }
export function emit(result: unknown, failed: boolean): never { process.stdout.write(`${json(result)}\n`); process.exit(failed ? 1 : 0); }
export function scan(relative: string): string[] {
  const root = resolve(ROOT, relative);
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((e) => e.isDirectory() ? scan(join(relative, e.name)) : [join(relative, e.name).replaceAll('\\', '/')]);
}
export interface IntegrityManifest {
  version?: string;
  canonical_directories?: string[];
  canonical_files?: string[];
  canonical_script_locations?: string[];
  hashes?: Record<string, string>;
}

export function loadIntegrityManifest(): IntegrityManifest {
  return loadJson('repo_integrity_manifest.json') as IntegrityManifest;
}

export function getGovernedRoots(manifest: IntegrityManifest, subset?: string[]): string[] {
  const scriptDirs = new Set(manifest.canonical_script_locations ?? []);
  const canonicalDirs = (manifest.canonical_directories ?? []).filter((d) => !scriptDirs.has(d));
  if (subset) {
    const allowed = new Set(canonicalDirs);
    return subset.filter((d) => allowed.has(d));
  }
  return canonicalDirs;
}

export function loadJson(relative: string): unknown { return JSON.parse(readFileSync(join(ROOT, relative), 'utf8')); }
export function sha256(relative: string): string { return createHash('sha256').update(readFileSync(join(ROOT, relative))).digest('hex'); }
export function runTool(step: string, timeout = 120000): { step: string; status: 'PASS' | 'FAIL'; result: unknown } {
  const result = spawnSync(process.execPath, ['--loader', 'ts-node/esm', join(ROOT, 'tools', step)], { cwd: ROOT, encoding: 'utf8', timeout });
  let parsed: unknown = result.status === 0 && !result.error ? { status: 'PASS', output: 'SILENT_PASS' } : { error: result.error?.message ?? 'NO_JSON_OUTPUT' };
  try { if (result.stdout?.trim()) parsed = JSON.parse(result.stdout.trim()); } catch { parsed = { error: 'NON_JSON_OUTPUT', stdout: result.stdout?.trim() ?? '' }; }
  return { step, status: result.status === 0 ? 'PASS' : 'FAIL', result: parsed };
}
