/**
 * Phase 5 Snapshot Capture
 *
 * Captures pre-deployment config + feature flag state so Phase 6/7 rollback
 * has a known-good snapshot to restore. Phase 5 must call
 * capturePreDeploymentSnapshot() after variant approval but before deployment.
 *
 * Uses the shared Phase 5 <-> Phase 7 snapshot contract (`snapshot-contract.ts`)
 * so captured snapshots can be consumed directly by Phase7ConfigRollback and
 * Phase7FeatureFlagRollback.
 */

import {
  ConfigSnapshot,
  DeploymentSnapshot,
  FeatureFlagSnapshot,
  FlagState,
  computeConfigChecksum,
  configSnapshotKey,
  deploymentSnapshotKey,
  featureFlagSnapshotKey,
} from './snapshot-contract';

export type { DeploymentSnapshot, ConfigSnapshot, FeatureFlagSnapshot, FlagState };

interface SnapshotRegistry {
  snapshots: Map<string, DeploymentSnapshot>;
  configSnapshots: Map<string, ConfigSnapshot>;
  flagSnapshots: Map<string, FeatureFlagSnapshot>;
}

export class Phase5SnapshotCapture {
  private registry: SnapshotRegistry = {
    snapshots: new Map(),
    configSnapshots: new Map(),
    flagSnapshots: new Map(),
  };

  /**
   * Phase 5 must call this after variant approval but before deployment.
   * Captures current config state + feature flag state in both the unified
   * DeploymentSnapshot form and the Phase 7 ConfigSnapshot / FeatureFlagSnapshot forms.
   */
  capturePreDeploymentSnapshot(
    proposalId: string,
    variantId: string,
    configState: Record<string, any>,
    featureFlagState: Record<string, boolean>,
    etcdRevision = 0
  ): DeploymentSnapshot {
    const capturedAt = Date.now();
    const configCopy = { ...configState };
    const flagsCopy = { ...featureFlagState };
    const checksum = computeConfigChecksum(configCopy);

    const snapshot: DeploymentSnapshot = {
      proposal_id: proposalId,
      variant_id: variantId,
      proposalId,
      variantId,
      config_snapshot: configCopy,
      feature_flags_snapshot: flagsCopy,
      config_checksum: checksum,
      captured_at: capturedAt,
    };

    this.registry.snapshots.set(deploymentSnapshotKey(proposalId, variantId), snapshot);

    this.registry.configSnapshots.set(configSnapshotKey(proposalId, variantId), {
      proposalId,
      variantId,
      configState: configCopy,
      checksum,
      etcdRevision,
      timestamp: capturedAt,
    });

    const flagStates: Record<string, FlagState> = {};
    for (const [name, enabled] of Object.entries(flagsCopy)) {
      flagStates[name] = {
        name,
        enabled,
        strategies: [{ name: 'default' }],
      };
    }

    this.registry.flagSnapshots.set(featureFlagSnapshotKey(proposalId, variantId), {
      proposalId,
      variantId,
      flags: flagStates,
      timestamp: capturedAt,
    });

    return snapshot;
  }

  getSnapshot(proposalId: string, variantId: string): DeploymentSnapshot | undefined {
    return this.registry.snapshots.get(deploymentSnapshotKey(proposalId, variantId));
  }

  getConfigSnapshot(proposalId: string, variantId: string): ConfigSnapshot | undefined {
    return this.registry.configSnapshots.get(configSnapshotKey(proposalId, variantId));
  }

  getFeatureFlagSnapshot(proposalId: string, variantId: string): FeatureFlagSnapshot | undefined {
    return this.registry.flagSnapshots.get(featureFlagSnapshotKey(proposalId, variantId));
  }

  /**
   * Adapter for Phase7ConfigRollback SnapshotRegistryClient.
   */
  asConfigRegistryClient(): { get(key: string): Promise<ConfigSnapshot | undefined> } {
    return {
      get: async (key: string) => this.registry.configSnapshots.get(key),
    };
  }

  /**
   * Adapter for Phase7FeatureFlagRollback SnapshotRegistry.
   */
  asFeatureFlagRegistry(): { get(key: string): FeatureFlagSnapshot | undefined } {
    return {
      get: (key: string) => this.registry.flagSnapshots.get(key),
    };
  }

  hasSnapshot(proposalId: string, variantId: string): boolean {
    return this.getSnapshot(proposalId, variantId) !== undefined;
  }

  snapshotExists(proposalId: string, variantId: string): boolean {
    const snapshot = this.getSnapshot(proposalId, variantId);
    if (!snapshot) return false;

    // Snapshot must contain non-empty config + flag state
    const hasConfig = Object.keys(snapshot.config_snapshot).length > 0;
    const hasFlags = Object.keys(snapshot.feature_flags_snapshot).length > 0;

    return hasConfig && hasFlags;
  }
}
