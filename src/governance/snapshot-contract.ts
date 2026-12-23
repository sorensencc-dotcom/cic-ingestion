/**
 * Shared Phase 5 <-> Phase 7 Snapshot Contract
 *
 * Canonicalizes snapshot registry keys, checksum computation, and schemas
 * across Phase5SnapshotCapture, Phase7ConfigRollback, and Phase7FeatureFlagRollback.
 */

import * as crypto from 'crypto';

export interface ConfigSnapshot {
  proposalId: string;
  variantId: string;
  configState: Record<string, unknown>;
  checksum: string;
  etcdRevision: number;
  timestamp: number;
}

export interface FlagState {
  name: string;
  enabled: boolean;
  strategies: Array<{ name: string; parameters?: Record<string, string> }>;
  variants?: Array<{ name: string; weight: number }>;
}

export interface FeatureFlagSnapshot {
  proposalId: string;
  variantId: string;
  flags: Record<string, FlagState>;
  timestamp: number;
}

export interface DeploymentSnapshot {
  proposal_id: string;
  variant_id: string;
  proposalId?: string;
  variantId?: string;
  config_snapshot: Record<string, any>;
  feature_flags_snapshot: Record<string, boolean>;
  config_checksum?: string;
  captured_at: number;
}

export function deploymentSnapshotKey(proposalId: string, variantId: string): string {
  return `${proposalId}:${variantId}`;
}

export function configSnapshotKey(proposalId: string, variantId: string): string {
  return `proposal:${proposalId}:${variantId}:config`;
}

export function featureFlagSnapshotKey(proposalId: string, variantId: string): string {
  return `proposal:${proposalId}:${variantId}:flags`;
}

export function computeConfigChecksum(configState: Record<string, unknown>): string {
  const serialized = JSON.stringify(configState, Object.keys(configState).sort());
  return crypto.createHash('sha256').update(serialized).digest('hex');
}
