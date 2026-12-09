"""auth.users: a password set before the email is confirmed is dropped on confirmation

Supabase's /signup takes an email and a password from anyone with the publishable
key. An attacker could sign up with a student's email and a password of their own;
the account waits unconfirmed, and when the student later confirms it (the signup
email, a magic link, Εγγραφή), the attacker's password still works. The app itself
never sends a password before the email is verified (LoginForm sets it afterwards,
on /password), so any password present at the first confirmation came from someone
who hadn't proved they own the email: this trigger empties it, and GoTrue then
treats the account as having no password.

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-07
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UPGRADE_SQL = """
create function public.drop_unverified_password()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  new.encrypted_password := '';
  return new;
end;
$$;

revoke execute on function public.drop_unverified_password() from public, anon, authenticated;

create trigger on_auth_user_email_confirmed
  before update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null
        and coalesce(old.encrypted_password, '') <> '')
  execute function public.drop_unverified_password();
"""

DOWNGRADE_SQL = """
drop trigger if exists on_auth_user_email_confirmed on auth.users;
drop function if exists public.drop_unverified_password();
"""


def upgrade() -> None:
    op.execute(UPGRADE_SQL)


def downgrade() -> None:
    op.execute(DOWNGRADE_SQL)
