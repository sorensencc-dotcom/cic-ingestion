import { MAALRouter } from '../core/maal/MAALRouter';
import { BridgeOrchestrator as MaalBridgeOrchestrator } from '../core/maal/BridgeOrchestrator';
import { Proposal as CanonicalDSLProposal } from '../core/maal/codesign/ProposalTypes';
import { CanaryTelemetry } from '../core/maal/canary/CanaryTelemetry';
import { Result, Ok, Err } from '../core/maal/support/Result';
import { normalizeProposalId } from '../governance/contracts';
import {
  Phase4Hooks,
  Phase4HookProposal,
  ProposalAccepted,
  ProposalError,
  ValidationPassed,
  ValidationError,
  GovernanceApproved,
  GovernanceRejected,
  PromotionSuccess,
  RollbackApplied,
  RollbackError,
  CanaryError,
} from '../core/maal/support/Phase4Types';

export interface MAARLRouterDependency {
  maalRouter: MAALRouter;
}

// Re-export Phase 4 types for BridgeOrchestrator users
export type {
  Phase4Hooks,
  Phase4HookProposal,
  ProposalAccepted,
  ProposalError,
  ValidationPassed,
  ValidationError,
  GovernanceApproved,
  GovernanceRejected,
  PromotionSuccess,
  RollbackApplied,
  RollbackError,
  CanaryError,
} from '../core/maal/support/Phase4Types';

function toDSLProposal(proposal: Phase4HookProposal): CanonicalDSLProposal {
  const id = normalizeProposalId(proposal as any);
  return {
    proposalId: id,
    submittedBy: (proposal as any).submittedBy ?? 'orchestrator',
    deltas: Array.isArray((proposal as any).deltas) ? (proposal as any).deltas : [],
    rationale: (proposal as any).rationale ?? '',
    submittedAt:
      typeof (proposal as any).submittedAt === 'number'
        ? (proposal as any).submittedAt
        : Date.now(),
    targetRegime: (proposal as any).targetRegime,
  };
}

/**
 * BridgeOrchestrator: Integrates Phase 4 DSL/validation/governance/canary with Phase 1/3 MAAL/SPL.
 * Implements Phase4Hooks for proposal workflow and delegates default validation/governance
 * checks to the canonical MAAL BridgeOrchestrator.
 */
export class BridgeOrchestrator implements Phase4Hooks {
  private readonly maalBridge: MaalBridgeOrchestrator;

  constructor(private deps: MAARLRouterDependency & { hooks?: Partial<Phase4Hooks> }) {
    this.maalBridge = new MaalBridgeOrchestrator();
  }

  submitProposal(proposal: Phase4HookProposal): Result<ProposalAccepted, ProposalError> {
    if (this.deps.hooks?.submitProposal) {
      return this.deps.hooks.submitProposal(proposal);
    }

    const proposalId = normalizeProposalId(proposal as any);
    if (!proposalId) {
      return new Err({ code: 'INVALID_PROPOSAL_ID', message: 'Proposal ID is required' });
    }

    return new Ok({
      proposal_id: proposalId,
      received_at: new Date(),
    });
  }

  validateProposal(proposal: Phase4HookProposal): Result<ValidationPassed, ValidationError> {
    if (this.deps.hooks?.validateProposal) {
      return this.deps.hooks.validateProposal(proposal);
    }

    const dslProposal = toDSLProposal(proposal);
    const validationRes = this.maalBridge.validateProposal(dslProposal);
    if (validationRes.isErr) {
      const err = validationRes.unwrapErr()!;
      return new Err({ code: err.code, message: err.message });
    }

    const validation = validationRes.unwrap()!;
    if (!validation.valid) {
      return new Err({
        code: 'VALIDATION_FAILED',
        message: validation.errors.map((e) => e.message).join('; '),
      });
    }

    return new Ok({
      proposal_id: dslProposal.proposalId,
      validated_at: new Date(),
    });
  }

  governanceReview(proposal: Phase4HookProposal): Result<GovernanceApproved, GovernanceRejected> {
    if (this.deps.hooks?.governanceReview) {
      return this.deps.hooks.governanceReview(proposal);
    }

    const dslProposal = toDSLProposal(proposal);
    const validationRes = this.maalBridge.validateProposal(dslProposal);
    if (validationRes.isErr) {
      const err = validationRes.unwrapErr()!;
      return new Err({ code: err.code, message: err.message });
    }

    const reviewRes = this.maalBridge.governanceReview(dslProposal, validationRes.unwrap()!);
    if (reviewRes.isErr) {
      const err = reviewRes.unwrapErr()!;
      return new Err({ code: err.code, message: err.message });
    }

    const decision = reviewRes.unwrap()!;
    if (!decision.approved) {
      return new Err({
        code: decision.requiresManualApproval ? 'MANUAL_APPROVAL_REQUIRED' : 'GOVERNANCE_REJECTED',
        message: decision.reason,
      });
    }

    return new Ok({
      proposal_id: dslProposal.proposalId,
      approved_at: new Date(),
    });
  }

  executeCanary(proposal: Phase4HookProposal): Result<CanaryTelemetry, CanaryError> {
    if (this.deps.hooks?.executeCanary) {
      return this.deps.hooks.executeCanary(proposal);
    }

    const proposalId = normalizeProposalId(proposal as any);
    return new Ok({
      telemetry_id: `telemetry-${proposalId}`,
      proposal_id: proposalId,
      cohort_step: 0,
      cohort_size: 0.01,
      observation_window: {
        start: new Date(),
        end: new Date(),
        duration_minutes: 30,
      },
      metrics: {
        cost_delta: 0,
        latency_delta: 0,
        correctness_delta: 0,
        divergence: 0,
        error_rate: 0.01,
        task_success_rate: 0.99,
      },
      decision: 'continue',
      collected_at: new Date(),
      recorded_at: new Date(),
    });
  }

  promoteOrRollback(
    proposal_id: string,
    telemetry: CanaryTelemetry
  ): Result<PromotionSuccess, RollbackApplied | RollbackError> {
    if (this.deps.hooks?.promoteOrRollback) {
      return this.deps.hooks.promoteOrRollback(proposal_id, telemetry);
    }

    if (telemetry.decision === 'rollback' || telemetry.metrics.error_rate >= 0.05) {
      return new Err({
        proposal_id,
        rolled_back_at: new Date(),
      });
    }

    return new Ok({
      proposal_id,
      promoted_at: new Date(),
    });
  }
}
