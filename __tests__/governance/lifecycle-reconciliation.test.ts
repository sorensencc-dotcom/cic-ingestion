import { describe, it, expect } from '@jest/globals';
import {
  ProposalBuilder,
} from '../../src/core/maal/codesign/Proposal';
import { ProposalValidationEngineImpl } from '../../src/core/maal/codesign/ProposalValidationEngineImpl';
import {
  GovernanceEngine,
  CanaryEngine,
  PromotionEngine,
  GovernanceLog,
  normalizeProposalId,
  normalizeCanaryDecision,
  toLegacyPromotionDecision,
  toRolloutDecision,
} from '../../src/governance/index';
import { Phase5SnapshotCapture } from '../../src/governance/snapshot-capture';
import { RollbackExecutor } from '../../src/governance/rollback-executor';
import { Phase7ConfigRollback } from '../../src/rollback/config-rollback';
import { Phase7FeatureFlagRollback } from '../../src/rollback/featureflag-rollback';
import { HealthCheckGate } from '../../src/rollback/health-check-gate';
import { BridgeOrchestrator as OrchestratorBridge } from '../../src/orchestrator/BridgeOrchestrator';
import { MAALRouter } from '../../src/core/maal/MAALRouter';

describe('Root Ontological Issue #1: Proposal/Canary/Governance Lifecycle Reconciliation', () => {
  it('unifies ProposalBuilder with canonical ProposalTypes and normalizes proposal IDs', () => {
    const built = new ProposalBuilder()
      .withProposalId('prop-canon-1')
      .withSubmittedBy('tester')
      .withRationale('canonical test')
      .withDeltas([
        {
          type: 'constraint',
          constraintId: 'c1',
          action: 'modify',
          constraintType: 'latency',
          bounds: { min: 10, max: 1000 },
        },
      ])
      .build();

    expect(built.proposalId).toBe('prop-canon-1');
    expect(normalizeProposalId(built)).toBe('prop-canon-1');
    expect(normalizeProposalId({ proposal_id: 'prop-snake-1' })).toBe('prop-snake-1');
    expect(normalizeCanaryDecision('grow')).toBe('promote');
    expect(normalizeCanaryDecision('rollback_hard')).toBe('rollback');
    expect(toLegacyPromotionDecision('promote')).toBe('promoted');
    expect(toRolloutDecision('promote', true)).toBe('promote_all');
  });

  it('delegates orchestrator BridgeOrchestrator validation/governance cleanly', () => {
    const bridge = new OrchestratorBridge({ maalRouter: {} as MAALRouter });
    const autoApprovedProposal = new ProposalBuilder()
      .withProposalId('prop-bridge-1')
      .withSubmittedBy('spl')
      .withDeltas([
        {
          type: 'simulator',
          simulatorId: 'sim-1',
          observationWindow: 1000,
        },
      ])
      .build();

    const submitRes = bridge.submitProposal(autoApprovedProposal);
    const valRes = bridge.validateProposal(autoApprovedProposal);
    const govRes = bridge.governanceReview(autoApprovedProposal);

    expect(submitRes.isOk).toBe(true);
    expect(valRes.isOk).toBe(true);
    expect(govRes.isOk).toBe(true);

    const manualProposal = new ProposalBuilder()
      .withProposalId('prop-bridge-2')
      .withSubmittedBy('spl')
      .withDeltas([
        {
          type: 'constraint',
          constraintId: 'lat-1',
          action: 'modify',
          constraintType: 'latency',
          bounds: { min: 0, max: 1000 },
        },
      ])
      .build();

    const manualGovRes = bridge.governanceReview(manualProposal);
    expect(manualGovRes.isErr).toBe(true);
    expect(manualGovRes.unwrapErr()?.code).toBe('MANUAL_APPROVAL_REQUIRED');
  });

  it('validates ConstraintDelta bounds against matching constraintType unit only', () => {
    const validator = new ProposalValidationEngineImpl();
    const latencyProposal = new ProposalBuilder()
      .withProposalId('prop-lat-valid')
      .withSubmittedBy('tester')
      .withDeltas([
        {
          type: 'constraint',
          constraintId: 'lat-ceiling',
          action: 'modify',
          constraintType: 'latency',
          bounds: { min: 50, max: 1000 }, // > maxCostPerTask (0.10), < maxLatencyPerTask (5000)
        },
      ])
      .build();

    const result = validator.validate(latencyProposal);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('evaluates CanaryResult latency_p99_ms without conflating it with latency_delta', () => {
    const promotion = new PromotionEngine();

    const promoteRecord = promotion.decide({
      proposal_id: 'prop-p99-pass',
      decision: 'promote',
      metrics: { error_rate: 0.01, cost_delta: 0.001, latency_p99_ms: 250 },
      observed_at: new Date(),
    });
    expect(promoteRecord.decision).toBe('promote');
    expect(promoteRecord.phase_next).toBe(5);

    const holdRecord = promotion.decide({
      proposal_id: 'prop-p99-hold',
      decision: 'hold',
      metrics: { error_rate: 0.01, cost_delta: 0.001, latency_p99_ms: 700 },
      observed_at: new Date(),
    });
    expect(holdRecord.decision).toBe('hold');
    expect(holdRecord.phase_next).toBe(4);

    const rollbackRecord = promotion.decide({
      proposal_id: 'prop-p99-rb',
      decision: 'rollback',
      metrics: { error_rate: 0.01, cost_delta: 0.001, latency_p99_ms: 1200 },
      observed_at: new Date(),
    });
    expect(rollbackRecord.decision).toBe('rollback');
    expect(rollbackRecord.phase_next).toBe(4);
  });

  it('shares Phase 5 snapshot capture keys and schemas with Phase 7 rollback engines', async () => {
    const capture = new Phase5SnapshotCapture();
    capture.capturePreDeploymentSnapshot(
      'prop-snap-1',
      'var-snap-1',
      { servicePort: 8080, mode: 'fast' },
      { enable_v2: true }
    );

    const etcdStore = new Map<string, Record<string, unknown>>();
    const configRollback = new Phase7ConfigRollback(capture.asConfigRegistryClient(), {
      put: async (key, value) => {
        etcdStore.set(key, value);
        return { succeeded: true, revision: 1 };
      },
      get: async (key) => etcdStore.get(key),
    });

    const flagStore = new Map<string, any>();
    const flagRollback = new Phase7FeatureFlagRollback(capture.asFeatureFlagRegistry(), {
      updateFlag: async (name, state) => {
        flagStore.set(name, state);
      },
      getFlag: async (name) => flagStore.get(name),
    });

    const configRes = await configRollback.restoreConfigSnapshot('prop-snap-1', 'var-snap-1');
    const flagRes = await flagRollback.restoreFeatureFlagSnapshot('prop-snap-1', 'var-snap-1');

    expect(configRes).toEqual({ success: true });
    expect(flagRes).toEqual({ success: true });
  });

  it('enforces strict HealthCheckGate validator defaults when strict=true', async () => {
    const gate = new HealthCheckGate({
      strict: true,
      configValidator: { check: async () => ({ passed: true }) },
      flagValidator: { check: async () => ({ passed: true }) },
    });

    const res = await gate.validateRollback('p1', 'v1', [
      { step_name: 'phase6_state_store_rollback', executed_at: 1, success: true },
      { step_name: 'phase6_database_rollback', executed_at: 2, success: true },
      { step_name: 'phase6_cache_rollback', executed_at: 3, success: true },
      { step_name: 'phase7_config_rollback', executed_at: 4, success: true },
      { step_name: 'phase7_feature_flag_rollback', executed_at: 5, success: true },
    ]);

    expect(res.passed).toBe(false);
    expect(res.checks.state_store_consistent?.reason).toBe('state_store_validator_missing');
    expect(res.checks.database_consistent?.reason).toBe('database_validator_missing');
  });

  it('executes RollbackExecutor reentrantly without instance proposal/variant cross-talk', async () => {
    const seenConfigCalls: Array<{ proposalId: string; variantId: string }> = [];
    const seenFlagCalls: Array<{ proposalId: string; variantId: string }> = [];

    const mockConfigRollback = {
      restoreConfigSnapshot: async (proposalId: string, variantId: string) => {
        await new Promise((r) => setTimeout(r, proposalId === 'prop-A' ? 20 : 5));
        seenConfigCalls.push({ proposalId, variantId });
        return { success: true };
      },
    } as unknown as Phase7ConfigRollback;

    const mockFlagRollback = {
      restoreFeatureFlagSnapshot: async (proposalId: string, variantId: string) => {
        await new Promise((r) => setTimeout(r, proposalId === 'prop-A' ? 20 : 5));
        seenFlagCalls.push({ proposalId, variantId });
        return { success: true };
      },
    } as unknown as Phase7FeatureFlagRollback;

    const executor = new RollbackExecutor(undefined, undefined, mockConfigRollback, mockFlagRollback);

    const targets = [
      { target_id: 'cfg-1', type: 'config' as const, resource_name: 'cfg', version_to_revert: '1' },
      { target_id: 'flg-1', type: 'feature_flag' as const, resource_name: 'flg', version_to_revert: '1' },
    ];

    const [resA, resB] = await Promise.all([
      executor.executeRollback('rb-A', 'prop-A', 'var-A', targets),
      executor.executeRollback('rb-B', 'prop-B', 'var-B', targets),
    ]);

    expect(resA.overall_status).toBe('success');
    expect(resB.overall_status).toBe('success');
    expect(seenConfigCalls).toContainEqual({ proposalId: 'prop-A', variantId: 'var-A' });
    expect(seenConfigCalls).toContainEqual({ proposalId: 'prop-B', variantId: 'var-B' });
    expect(seenFlagCalls).toContainEqual({ proposalId: 'prop-A', variantId: 'var-A' });
    expect(seenFlagCalls).toContainEqual({ proposalId: 'prop-B', variantId: 'var-B' });
  });

  it('uses deterministic/injectable telemetry for GovernanceEngine, CanaryEngine, and GovernanceLog', () => {
    const fixedClock = () => new Date('2026-01-01T00:00:00.000Z');
    const gov = new GovernanceEngine({
      clock: fixedClock,
      policy: {
        evaluate: (p) => ({
          decision: p.orchestration_cost <= 0.05 ? 'approved' : 'rejected',
          reason: p.orchestration_cost <= 0.05 ? 'Within budget' : 'Over budget',
        }),
      },
    });

    const proposal = {
      proposal_id: 'prop-det-1',
      source_entry_id: 'entry-1',
      profile: 'filesystem',
      lane: 'fast',
      orchestration_cost: 0.02,
      created_at: '2026-01-01T00:00:00.000Z',
      version: '1.0.0',
    };

    const approval = gov.review(proposal);
    expect(approval.decision).toBe('approved');
    expect(approval.reviewed_at).toBe('2026-01-01T00:00:00.000Z');

    const canary = new CanaryEngine(
      { collect: () => ({ error_rate: 0.03, cost_delta: 0.001, latency_p99_ms: 200 }) },
      fixedClock
    );
    const canaryRes = canary.execute(proposal, approval);
    expect(canaryRes.decision).toBe('hold');

    const log = new GovernanceLog();
    for (const cost of [0.01, 0.02, 0.03, 0.04, 0.10]) {
      log.record({
        proposal_id: `p-${cost}`,
        phase: 4,
        timestamp: fixedClock(),
        governance_decision: 'approved',
        heal_decision: 'promote',
        reason: 'ok',
        carried_to_phase: 5,
        orchestration_cost: cost,
      });
    }

    const dist = log.getCostDistribution();
    expect(dist.p50).toBe(0.03);
    expect(dist.p75).toBe(0.04);
    expect(dist.p95).toBe(0.10);
  });
});
