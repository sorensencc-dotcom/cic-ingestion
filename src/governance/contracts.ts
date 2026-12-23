/**
 * Canonical Governance, Proposal, Decision, and Lifecycle Contracts
 *
 * Single source of truth for status/decision enums and proposal identity
 * across Phase 4 (MAAL / governance), Phase 5 (multi-cohort rollout),
 * and Phase 6/7 (rollback).
 */

export type GovernanceDecisionStatus = 'pending' | 'approved' | 'rejected' | 'expired';

export type PromotionAction = 'promote' | 'rollback' | 'hold';

export type CanaryDecisionStatus = PromotionAction | 'continue';

export type LegacyPromotionDecisionStatus = 'promoted' | 'rolled_back' | 'held';

export type CohortDecisionStatus = PromotionAction | 'idle';

export type RolloutDecisionStatus =
  | 'promote_cohort'
  | 'continue_observing'
  | 'rollback'
  | 'promote_all';

export type ProposalLifecycleStatus =
  | 'submitted'
  | 'validated'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'canary_running'
  | 'promoted'
  | 'rolled_back'
  | 'held';

/**
 * Canonical proposal supertype bridging camelCase MAAL DSL proposals
 * (`proposalId`) and snake_case governance/Phase 5 records (`proposal_id`).
 */
export interface CanonicalProposal {
  readonly proposalId: string;
  readonly proposal_id?: string;
  readonly submittedBy?: string;
  readonly rationale?: string;
  readonly submittedAt?: number | string;
  readonly status?: ProposalLifecycleStatus;
}

export type ProposalRef =
  | { readonly proposalId: string; readonly proposal_id?: string }
  | { readonly proposal_id: string; readonly proposalId?: string };

/**
 * Extract canonical proposal ID from either camelCase (`proposalId`)
 * or snake_case (`proposal_id`) proposal representations.
 */
export function normalizeProposalId(proposal: ProposalRef): string {
  if ('proposalId' in proposal && typeof proposal.proposalId === 'string' && proposal.proposalId.length > 0) {
    return proposal.proposalId;
  }
  if ('proposal_id' in proposal && typeof proposal.proposal_id === 'string' && proposal.proposal_id.length > 0) {
    return proposal.proposal_id;
  }
  return '';
}

/**
 * Normalize any canary decision string into canonical `PromotionAction`.
 */
export function normalizeCanaryDecision(decision: string): PromotionAction {
  switch (decision) {
    case 'promote':
    case 'promoted':
    case 'grow':
    case 'promote_all':
    case 'promote_cohort':
      return 'promote';
    case 'rollback':
    case 'rolled_back':
    case 'rollback_soft':
    case 'rollback_hard':
      return 'rollback';
    case 'hold':
    case 'held':
    case 'pause':
    case 'continue':
    case 'continue_observing':
    case 'idle':
    default:
      return 'hold';
  }
}

/**
 * Map canonical `PromotionAction` to legacy `LegacyPromotionDecisionStatus`.
 */
export function toLegacyPromotionDecision(action: PromotionAction): LegacyPromotionDecisionStatus {
  switch (action) {
    case 'promote':
      return 'promoted';
    case 'rollback':
      return 'rolled_back';
    case 'hold':
      return 'held';
  }
}

/**
 * Map `CohortDecisionStatus` or `PromotionAction` to `RolloutDecisionStatus`.
 */
export function toRolloutDecision(
  decision: CohortDecisionStatus | PromotionAction,
  isFinalCohort = false
): RolloutDecisionStatus {
  switch (decision) {
    case 'promote':
      return isFinalCohort ? 'promote_all' : 'promote_cohort';
    case 'rollback':
      return 'rollback';
    case 'hold':
    case 'idle':
    default:
      return 'continue_observing';
  }
}
