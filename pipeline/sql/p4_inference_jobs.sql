-- Apply once in the team's Supabase SQL editor before starting the DGX worker.
-- Only service_role may read/write jobs. A web route must authenticate users
-- before it inserts a job; never expose the service-role key in browser code.
create table if not exists public.p4_inference_jobs (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('dna', 'jigsaw')),
  split text not null default 'dev' check (split = 'dev'),
  rule_id text not null,
  revised_rule text not null check (char_length(revised_rule) between 1 and 4000),
  limit_texts integer check (limit_texts between 1 and 5000),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'completed', 'failed')),
  worker_id text,
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create index if not exists p4_inference_jobs_queue_idx
  on public.p4_inference_jobs (created_at) where status = 'queued';

alter table public.p4_inference_jobs enable row level security;
revoke all on public.p4_inference_jobs from anon, authenticated;
grant all on public.p4_inference_jobs to service_role;
