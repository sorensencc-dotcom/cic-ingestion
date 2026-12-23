import { Proposal as CanonicalDSLProposal, ProposalDelta } from './ProposalTypes';

/**
 * Unified Proposal type: re-exports the canonical MAAL DSL Proposal
 * while preserving optional `proposal_id` alias compatibility for legacy callers.
 */
export type Proposal = CanonicalDSLProposal & {
  readonly proposal_id?: string;
};

export type { ProposalDelta } from './ProposalTypes';

export class ProposalBuilder {
  private proposalId = '';
  private submittedBy = 'system';
  private deltas: ProposalDelta[] = [];
  private rationale = '';
  private submittedAt: number = Date.now();
  private targetRegime?: string;

  withProposalId(id: string): this {
    this.proposalId = id;
    return this;
  }

  withSubmittedBy(author: string): this {
    this.submittedBy = author;
    return this;
  }

  withDeltas(deltas: ProposalDelta[]): this {
    this.deltas = deltas;
    return this;
  }

  withRationale(rationale: string): this {
    this.rationale = rationale;
    return this;
  }

  withSubmittedAt(timestamp: number): this {
    this.submittedAt = timestamp;
    return this;
  }

  withTargetRegime(regime: string): this {
    this.targetRegime = regime;
    return this;
  }

  build(): Proposal {
    return {
      proposalId: this.proposalId,
      proposal_id: this.proposalId,
      submittedBy: this.submittedBy,
      deltas: this.deltas,
      rationale: this.rationale,
      submittedAt: this.submittedAt,
      ...(this.targetRegime !== undefined ? { targetRegime: this.targetRegime } : {}),
    };
  }
}
