"""Give back drafts that were locked when generating them again failed

A failed attempt now returns to the draft it would have replaced. These failed before that.

Revision ID: 0011
Revises: 0010
"""

from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        WITH unlocked AS (
            UPDATE proposals p SET status = 'IN_REVIEW', version = version + 1,
                failure = failure || '{"draft_kept": true}'::jsonb
            WHERE status = 'GENERATION_FAILED'
              AND EXISTS (SELECT FROM proposal_contents c WHERE c.proposal_id = p.id)
            RETURNING id
        )
        INSERT INTO audit_log (event, proposal_id, from_status, to_status, correlation_id, details)
        SELECT 'draft.unlocked', id, 'GENERATION_FAILED', 'IN_REVIEW', 'migration-0011', '{}'::jsonb FROM unlocked
        """
    )


def downgrade() -> None:
    """Nothing to undo: both statuses were allowed before."""
