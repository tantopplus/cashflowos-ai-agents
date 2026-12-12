-- ============================================================
-- TAN-AI Office — team logins (run ONCE in the Supabase SQL Editor).
-- Safe to re-run: create-if-not-exists / add-column-if-not-exists only.
-- Passwords are stored as scrypt hashes — never readable, not even by the owner.
-- ============================================================

create table if not exists app_users (
  id                    bigint generated always as identity primary key,
  username              text        not null unique,            -- always lowercase
  display_name          text        not null,
  password_hash         text        not null,                   -- scrypt$salt$hash
  role                  text        not null default 'member',  -- owner | member
  status                text        not null default 'pending', -- pending | active | disabled | rejected
  perms                 jsonb       not null default '{}'::jsonb, -- {"cash-in":{"view":true,"edit":false}, ...}
  must_change_password  boolean     not null default false,
  token_version         integer     not null default 0,         -- bump = log this person out everywhere
  failed_attempts       integer     not null default 0,
  locked_until          timestamptz,
  created_at            timestamptz not null default now(),
  last_login_at         timestamptz
);

-- Exactly one owner, ever.
create unique index if not exists app_users_single_owner on app_users ((role)) where role = 'owner';

-- Server-only, like every other table: RLS on with no policies = anon gets nothing.
alter table app_users enable row level security;

-- ONE Victory dealer scope per person (ALL | SS|name | SE|name | CL|cluster)
alter table app_users add column if not exists scope text not null default 'ALL';
