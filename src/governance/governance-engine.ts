import { Proposal } from './proposal-validator';
import { GovernanceDecisionStatus } from './contracts';

export interface GovernanceDecision {
  proposal_id: string;
  decision: Extract<GovernanceDecisionStatus, 'approved' | 'rejected'>;
  reason: string;
  reviewed_at: string;
}

export interface GovernanceReviewPolicy {
  evaluate(proposal: Proposal): {
    decision: Extract<GovernanceDecisionStatus, 'approved' | 'rejected'>;
    reason: string;
  };
}

/**
 * Deterministic FNV-1a hash mapped to [0, 1) so default review outcomes
 * are reproducible per proposal_id without Math.random().
 */
function deterministicScore(proposalId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < proposalId.length; i++) {
    hash ^= proposalId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

export class GovernanceEngine {
  private approvalRate = 0.85; // 85% pass by default
  private readonly policy?: GovernanceReviewPolicy;
  private readonly clock: () => Date;

  constructor(options?: { policy?: GovernanceReviewPolicy; clock?: () => Date }) {
    this.policy = options?.policy;
    this.clock = options?.clock ?? (() => new Date());
  }

  review(proposal: Proposal): GovernanceDecision {
    const reviewedAt = this.clock().toISOString();

    if (this.policy) {
      const result = this.policy.evaluate(proposal);
      return {
        proposal_id: proposal.proposal_id,
        decision: result.decision,
        reason: result.reason,
        reviewed_at: reviewedAt,
      };
    }

    if (proposal.orchestration_cost < 0) {
      return {
        proposal_id: proposal.proposal_id,
        decision: 'rejected',
        reason: 'Failed cost constraints',
        reviewed_at: reviewedAt,
      };
    }

    const decision: Extract<GovernanceDecisionStatus, 'approved' | 'rejected'> =
      deterministicScore(proposal.proposal_id) < this.approvalRate ? 'approved' : 'rejected';

    return {
      proposal_id: proposal.proposal_id,
      decision,
      reason:
        decision === 'approved'
          ? 'Passed governance review'
          : 'Failed cost constraints',
      reviewed_at: reviewedAt,
    };
  }

  setApprovalRate(rate: number): void {
    this.approvalRate = Math.max(0, Math.min(1, rate));
  }
}
