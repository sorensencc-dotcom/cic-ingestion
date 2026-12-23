import { Proposal } from './proposal-validator';
import { CanaryMetrics, CanaryResult } from './canary-engine';
import {
  LegacyPromotionDecisionStatus,
  PromotionAction,
  normalizeCanaryDecision,
  toLegacyPromotionDecision,
} from './contracts';

/**
 * Phase 4 Promotion Decision Record
 * Immutable record of a promotion/rollback/hold decision based on canary metrics
 */
export interface PromotionRecord {
  proposal_id: string;
  decision: PromotionAction;
  phase_next: number;
  recorded_at: Date;
}

/**
 * Backward compatibility interface (deprecated)
 */
export interface PromotionDecision {
  proposal_id: string;
  decision: LegacyPromotionDecisionStatus;
  reason: string;
  executed_at: string;
}

function isCanaryResult(result: CanaryMetrics | CanaryResult): result is CanaryResult {
  return 'metrics' in result && typeof result.metrics === 'object' && result.metrics !== null;
}

/**
 * PromotionEngine: Makes promotion/rollback decisions based on canary metrics
 * Applies Phase 4 heal thresholds to determine if a proposal should be promoted to phase 5
 */
export class PromotionEngine {
  /**
   * Apply heal thresholds to make a promotion decision
   * Promote: error_rate < 2% AND cost_delta < 0.2% AND latency within threshold
   * Rollback: error_rate >= 5% OR cost_delta >= 0.5% OR latency exceeds rollback threshold
   * Hold: else (metrics ambiguous)
   */
  decide(result: CanaryMetrics | CanaryResult): PromotionRecord {
    const decision = this.evaluateMetrics(result);
    const phase_next = this.getNextPhase(decision);

    return {
      proposal_id: result.proposal_id,
      decision,
      phase_next,
      recorded_at: new Date(),
    };
  }

  /**
   * Evaluate canary metrics against heal thresholds.
   * Distinguishes absolute `latency_p99_ms` (CanaryResult) from `latency_delta` (CanaryMetrics).
   */
  private evaluateMetrics(result: CanaryMetrics | CanaryResult): PromotionAction {
    const errorRateThresholdPromote = 0.02; // 2%
    const errorRateThresholdRollback = 0.05; // 5%
    const costDeltaThresholdPromote = 0.002; // 0.2%
    const costDeltaThresholdRollback = 0.005; // 0.5%

    if (isCanaryResult(result)) {
      const { error_rate: errorRate, cost_delta: costDelta, latency_p99_ms: latencyP99Ms } = result.metrics;
      const latencyP99ThresholdPromote = 500; // ms absolute p99
      const latencyP99ThresholdRollback = 1000; // ms absolute p99

      if (
        errorRate >= errorRateThresholdRollback ||
        costDelta >= costDeltaThresholdRollback ||
        latencyP99Ms >= latencyP99ThresholdRollback
      ) {
        return 'rollback';
      }

      if (
        errorRate < errorRateThresholdPromote &&
        costDelta < costDeltaThresholdPromote &&
        latencyP99Ms < latencyP99ThresholdPromote
      ) {
        return 'promote';
      }

      return 'hold';
    }

    const errorRate = result.error_rate;
    const costDelta = result.cost_delta;
    const latencyDelta = result.latency_delta;
    const latencyDeltaThresholdPromote = 100; // ms delta
    const latencyDeltaThresholdRollback = 500; // ms delta

    if (
      errorRate >= errorRateThresholdRollback ||
      costDelta >= costDeltaThresholdRollback ||
      Math.abs(latencyDelta) >= latencyDeltaThresholdRollback
    ) {
      return 'rollback';
    }

    if (
      errorRate < errorRateThresholdPromote &&
      costDelta < costDeltaThresholdPromote &&
      Math.abs(latencyDelta) < latencyDeltaThresholdPromote
    ) {
      return 'promote';
    }

    return 'hold';
  }

  /**
   * Map decision to next phase
   */
  private getNextPhase(decision: PromotionAction): number {
    if (decision === 'promote') {
      return 5; // Advance to phase 5
    }
    // rollback and hold both stay at phase 4
    return 4;
  }

  /**
   * Legacy method for backward compatibility
   */
  promote(
    proposal: Proposal,
    canaryMetrics: CanaryMetrics | CanaryResult
  ): PromotionDecision {
    let action: PromotionAction = 'hold';
    let reason = '';

    const decisionValue = canaryMetrics.decision;
    const errorRate = isCanaryResult(canaryMetrics)
      ? canaryMetrics.metrics.error_rate
      : canaryMetrics.error_rate;

    if (normalizeCanaryDecision(decisionValue) === 'promote') {
      action = 'promote';
      reason = 'Canary metrics passed threshold';
    } else if (errorRate > 0.05) {
      action = 'rollback';
      reason = 'Error rate exceeded threshold';
    } else {
      action = 'hold';
      reason = 'Awaiting next canary observation';
    }

    return {
      proposal_id: proposal.proposal_id,
      decision: toLegacyPromotionDecision(action),
      reason,
      executed_at: new Date().toISOString(),
    };
  }
}
