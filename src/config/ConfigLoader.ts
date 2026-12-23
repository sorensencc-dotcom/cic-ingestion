/**
 * Configuration Loader
 * Loads defaults.json + optional override via CIC_CONFIG_PATH env var
 * Returns immutable merged config snapshot
 */

import fs from 'fs';
import path from 'path';

export interface CloudRoutingRuleConfig {
  model: string;
  provider: string;
  max_latency_ms?: number;
  max_tokens?: number;
  priority?: number;
}

export interface CICConfig {
  services: {
    kg: {
      sqlitePath: string;
      ingestBatchSize: number;
      maxLagMs: number;
    };
    torquequery: {
      url: string;
      backfillHours: number;
    };
  };
  cloudRouting?: {
    rules: CloudRoutingRuleConfig[];
  };
}

/**
 * Resolve the cic-ingestion package root deterministically,
 * preferring __dirname-relative paths over process.cwd().
 */
export function resolvePackageRoot(): string {
  const candidates = [
    typeof __dirname !== 'undefined' ? path.resolve(__dirname, '..', '..') : null,
    typeof __dirname !== 'undefined' ? path.resolve(__dirname, '..', '..', '..') : null,
    process.cwd(),
    path.join(process.cwd(), 'cic-ingestion'),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (
      fs.existsSync(path.join(candidate, 'config', 'defaults.json')) &&
      fs.existsSync(path.join(candidate, 'config', 'schema.json'))
    ) {
      return candidate;
    }
  }

  return process.cwd();
}

export function loadConfig(): CICConfig {
  // Load defaults from bundled file relative to package root
  const packageRoot = resolvePackageRoot();
  const defaultsPath = path.join(packageRoot, 'config', 'defaults.json');
  const defaultsContent = fs.readFileSync(defaultsPath, 'utf8');
  const defaults: CICConfig = JSON.parse(defaultsContent);

  // Load optional override from env var
  let override: Partial<CICConfig> = {};
  const overridePath = process.env.CIC_CONFIG_PATH;

  if (overridePath && fs.existsSync(overridePath)) {
    const overrideContent = fs.readFileSync(overridePath, 'utf8');
    override = JSON.parse(overrideContent);
  }

  // Deep merge: override wins
  const merged = deepMerge(defaults, override) as CICConfig;

  // Return immutable snapshot
  return Object.freeze(merged);
}

function deepMerge(target: any, source: any): any {
  if (typeof target !== 'object' || target === null) {
    return source;
  }
  if (typeof source !== 'object' || source === null) {
    return target;
  }

  const result = { ...target };
  for (const key of Object.keys(source)) {
    result[key] = deepMerge(target[key], source[key]);
  }
  return result;
}
