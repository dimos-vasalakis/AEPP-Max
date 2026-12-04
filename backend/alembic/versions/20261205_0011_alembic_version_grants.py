"""alembic_version: no access through the Data API

Alembic creates its table itself, so it got Supabase's default grants and no RLS:
anyone with the publishable key could change the version, and the features that
check it first (has_migration in core/db.py) would switch off.

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-05
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# The app and Alembic connect as the table's owner, whom neither of these affects.
UPGRADE_SQL = """
alter table public.alembic_version enable row level security;
revoke all on public.alembic_version from anon, authenticated;
"""

DOWNGRADE_SQL = """
grant all on public.alembic_version to anon, authenticated;
alter table public.alembic_version disable row level security;
"""


def upgrade() -> None:
    op.execute(UPGRADE_SQL)


def downgrade() -> None:
    op.execute(DOWNGRADE_SQL)
