-- Phase 4/5 Forward-Only Migration: Canonical Governance Reconciliation
-- Reconciles proposal supertype, lifecycle statuses, and decision enums
-- without modifying committed migrations 001-016 or 017_lineage_edges.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'canonical_proposal_type') THEN
    CREATE TYPE canonical_proposal_type AS ENUM (
      'regime',
      'constraint',
      'fallback',
      'reward',
      'simulator'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'canonical_lifecycle_status') THEN
    CREATE TYPE canonical_lifecycle_status AS ENUM (
      'submitted',
      'validated',
      'approved',
      'rejected',
      'expired',
      'canary_running',
      'promoted',
      'rolled_back',
      'held'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'canonical_governance_decision') THEN
    CREATE TYPE canonical_governance_decision AS ENUM (
      'pending',
      'approved',
      'rejected',
      'expired'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'canonical_promotion_action') THEN
    CREATE TYPE canonical_promotion_action AS ENUM (
      'promote',
      'rollback',
      'hold',
      'continue',
      'idle'
    );
  END IF;
END $$;

-- Canonical Proposal Supertype (append-only registry)
CREATE TABLE IF NOT EXISTS canonical_proposals (
  id BIGSERIAL PRIMARY KEY,
  proposal_id TEXT UNIQUE NOT NULL,
  proposal_type canonical_proposal_type NOT NULL,
  submitted_by TEXT NOT NULL,
  lifecycle_status canonical_lifecycle_status NOT NULL DEFAULT 'submitted',
  governance_decision canonical_governance_decision NOT NULL DEFAULT 'pending',
  promotion_action canonical_promotion_action,
  rationale TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_canonical_proposals_proposal_id ON canonical_proposals(proposal_id);
CREATE INDEX IF NOT EXISTS idx_canonical_proposals_lifecycle_status ON canonical_proposals(lifecycle_status);
CREATE INDEX IF NOT EXISTS idx_canonical_proposals_governance_decision ON canonical_proposals(governance_decision);
CREATE INDEX IF NOT EXISTS idx_canonical_proposals_created_at ON canonical_proposals(created_at DESC);

CREATE OR REPLACE FUNCTION canonical_proposals_immutable()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'canonical_proposals: append-only table. Updates/deletes forbidden.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS canonical_proposals_immutable_trigger ON canonical_proposals;
CREATE TRIGGER canonical_proposals_immutable_trigger
BEFORE UPDATE OR DELETE ON canonical_proposals
FOR EACH ROW EXECUTE FUNCTION canonical_proposals_immutable();

-- Reconciliation view unifying legacy regime_proposals and governance_approvals
-- into the canonical lifecycle/decision vocabulary.
CREATE OR REPLACE VIEW v_canonical_proposals AS
SELECT
  rp.proposal_id,
  COALESCE(ga.proposal_type, 'regime') AS proposal_type,
  rp.submitted_by,
  CASE
    WHEN rp.canary_promoted_at IS NOT NULL THEN 'promoted'
    WHEN rp.canary_rolled_back_at IS NOT NULL THEN 'rolled_back'
    WHEN rp.canary_assigned_at IS NOT NULL THEN 'canary_running'
    WHEN COALESCE(ga.governance_status, rp.governance_status) = 'approved' THEN 'approved'
    WHEN COALESCE(ga.governance_status, rp.governance_status) = 'rejected' THEN 'rejected'
    WHEN rp.validation_status = 'valid' THEN 'validated'
    ELSE 'submitted'
  END AS lifecycle_status,
  CASE
    WHEN ga.expires_at IS NOT NULL AND ga.expires_at < CURRENT_TIMESTAMP AND COALESCE(ga.governance_status, rp.governance_status) = 'pending' THEN 'expired'
    ELSE COALESCE(ga.governance_status, rp.governance_status, 'pending')
  END AS governance_decision,
  rp.rationale,
  rp.created_at
FROM regime_proposals rp
LEFT JOIN governance_approvals ga ON ga.proposal_id = rp.proposal_id;
