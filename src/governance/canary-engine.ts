import { Proposal } from './proposal-validator';
import { GovernanceDecision } from './governance-engine';
import { GovernanceDecision as CoreGovernanceDecision } from '../core/maal/governance/GovernanceDecisions';
import { CanaryDecisionStatus, PromotionAction } from './contracts';

/**
 * Canary telemetry sample collected for a cohort observation window.
 */
export interface CanaryTelemetrySample {
  error_rate: number; // 0.0–1.0
  cost_delta: number; // percentage (e.g., 0.002 = 0.2%)
  latency_p99_ms: number;
}

export interface CanaryTelemetryProvider {
  collect(
    proposal: Proposal,
    approval: GovernanceDecision | CoreGovernanceDecision
  ): CanaryTelemetrySample;
}

/**
 * Result of canary execution: metrics and decision
 */
export interface CanaryResult {
  proposal_id: string;
  decision: PromotionAction;
  metrics: CanaryTelemetrySample;
  observed_at: Date;
}

/**
 * Backward compatibility: old-style flat CanaryMetrics interface
 * @deprecated Use CanaryResult instead
 */
export interface CanaryMetrics {
  proposal_id: string;
  cohort_step: number;
  cohort_size: number;
  observation_window_minutes: number;
  cost_delta: number;
  latency_delta: number;
  correctness_delta: number;
  error_rate: number;
  task_success_rate: number;
  decision: Exclude<CanaryDecisionStatus, 'hold'>;
  collected_at: string;
}

const DEFAULT_TELEMETRY_PROVIDER: CanaryTelemetryProvider = {
  collect: () => ({
    error_rate: 0.01,
    cost_delta: 0.001,
    latency_p99_ms: 250,
  }),
};

/**
 * CanaryEngine: Execute deterministic canary tests for approved proposals.
 * Accepts an injectable CanaryTelemetryProvider (or explicit telemetry sample)
 * and falls back to a deterministic baseline sample when none is provided.
 */
export class CanaryEngine {
  private readonly telemetryProvider: CanaryTelemetryProvider;
  private readonly clock: () => Date;

  constructor(
    telemetryProvider: CanaryTelemetryProvider = DEFAULT_TELEMETRY_PROVIDER,
    clock: () => Date = () => new Date()
  ) {
    this.telemetryProvider = telemetryProvider;
    this.clock = clock;
  }

  execute(
    proposal: Proposal,
    approval: GovernanceDecision | CoreGovernanceDecision,
    telemetryOverride?: CanaryTelemetrySample
  ): CanaryResult {
    const sample = telemetryOverride ?? this.telemetryProvider.collect(proposal, approval);
    const decision = this.determineDecision(
      sample.error_rate,
      sample.cost_delta,
      sample.latency_p99_ms
    );

    return {
      proposal_id: proposal.proposal_id,
      decision,
      metrics: {
        error_rate: sample.error_rate,
        cost_delta: sample.cost_delta,
        latency_p99_ms: sample.latency_p99_ms,
      },
      observed_at: this.clock(),
    };
  }

  /**
   * Determine canary decision based on metrics:
   * - Rollback: error_rate >= 0.05 || cost_delta >= 0.005 || latency_p99_ms >= 1000
   * - Promote:  error_rate < 0.02  && cost_delta < 0.002  && latency_p99_ms < 500
   * - Hold:     ambiguous intermediate band
   */
  private determineDecision(
    errorRate: number,
    costDelta: number,
    latencyP99Ms: number
  ): PromotionAction {
    if (errorRate >= 0.05 || costDelta >= 0.005 || latencyP99Ms >= 1000) {
      return 'rollback';
    }

    if (errorRate < 0.02 && costDelta < 0.002 && latencyP99Ms < 500) {
      return 'promote';
    }

    return 'hold';
  }
}
