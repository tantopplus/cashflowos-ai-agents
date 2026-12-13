-- Knowledge Base agent: the files the owner taught it (product decks, price lists).
-- Safe to re-run.
create table if not exists kb_docs (
  id bigserial primary key,
  title text not null,
  filename text not null,
  mime text,
  kind text,
  sha256 text unique,
  storage_path text,
  summary text,
  topics jsonb not null default '[]'::jsonb,
  body text not null default '',
  chars int not null default 0,
  status text not null default 'active' check (status in ('active','replaced','archived')),
  replaced_by bigint references kb_docs(id),
  source text,
  created_at timestamptz not null default now()
);
create index if not exists kb_docs_status_idx on kb_docs(status, created_at desc);
alter table kb_docs enable row level security;

-- Knowledge Base: the owner's teaching ("rules") — answer style, short forms, corrections.
create table if not exists kb_rules (
  id bigserial primary key,
  rule text not null,
  source text,
  created_at timestamptz not null default now()
);
alter table kb_rules enable row level security;
