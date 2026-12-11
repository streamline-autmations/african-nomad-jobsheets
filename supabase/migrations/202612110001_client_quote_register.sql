-- Quote register: every client quote printed or downloaded from a job sheet
-- (African Nomad, NSA print-only, Tuscany) gets a per-company number and is
-- filed here with a snapshot of exactly what was printed, so it can be
-- browsed and reprinted later. Each print/download is logged as an event.
--
-- The NSA print-only quote has its own number range (5001+) and never touches
-- QuickBooks; QBO-numbered NSA quotes stay in nsa_quotes.

create table public.client_quote_counters (
  quote_type text primary key check (quote_type in ('african_nomad', 'nsa', 'tuscany')),
  next_number integer not null check (next_number > 0)
);

insert into public.client_quote_counters (quote_type, next_number) values
  ('tuscany', 1362),
  ('african_nomad', 1),
  ('nsa', 5001);

create table public.client_quotes (
  id uuid primary key default gen_random_uuid(),
  quote_type text not null check (quote_type in ('african_nomad', 'nsa', 'tuscany')),
  quote_number integer not null,
  quote_date date not null,
  -- set null, not cascade: deleting a draft must not erase quotes already sent out.
  job_sheet_id uuid references public.job_sheets(id) on delete set null,
  customer_name text not null default '',
  subtotal numeric(12, 2) not null,
  vat_amount numeric(12, 2) not null,
  total numeric(12, 2) not null,
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  unique (quote_type, quote_number)
);

create index client_quotes_job_sheet_idx on public.client_quotes(job_sheet_id, quote_type);
create index client_quotes_created_at_idx on public.client_quotes(created_at desc);

create table public.client_quote_events (
  id uuid primary key default gen_random_uuid(),
  client_quote_id uuid not null references public.client_quotes(id) on delete cascade,
  kind text not null check (kind in ('print', 'download')),
  created_at timestamptz not null default now()
);

create index client_quote_events_quote_idx on public.client_quote_events(client_quote_id);

-- Same posture as the other tables (no Supabase Auth, anon key): read is open,
-- but numbers are only ever issued by the RPC below, so there is no anon
-- insert/update/delete on quotes or counters. Reprint events may be inserted
-- directly; no update/delete — this is paperwork history.
alter table public.client_quote_counters enable row level security;
alter table public.client_quotes enable row level security;
alter table public.client_quote_events enable row level security;

-- RLS doesn't cover TRUNCATE, so don't rely on Supabase's default table
-- grants: the app (anon) gets exactly what it uses and nothing else.
revoke all on public.client_quote_counters, public.client_quotes, public.client_quote_events
  from anon, authenticated;
grant select on public.client_quotes, public.client_quote_events to anon;
grant insert on public.client_quote_events to anon;

create policy "anon can read client quotes" on public.client_quotes
  for select to anon using (true);
create policy "anon can read client quote events" on public.client_quote_events
  for select to anon using (true);
create policy "anon can insert client quote events" on public.client_quote_events
  for insert to anon with check (true);

-- Issue (or reuse) a quote number and log the print/download in one
-- transaction. The job sheet row lock serialises issues for the same sheet, so
-- two clicks can't both miss the identical-snapshot check; the counter row
-- lock means two people can never get the same number.
create or replace function public.issue_client_quote(
  p_job_sheet_id uuid,
  p_quote_type text,
  p_snapshot jsonb,
  p_kind text
)
returns public.client_quotes
language plpgsql
security definer
set search_path = public
as $$
declare
  sheet_company text;
  quote public.client_quotes;
  issued_number integer;
begin
  if p_kind not in ('print', 'download') then
    raise exception 'unknown quote event kind %', p_kind;
  end if;

  -- The snapshot is what reprints render, so it must be the type being numbered.
  if p_snapshot->>'quoteType' is distinct from p_quote_type then
    raise exception 'snapshot is a % quote, not %', p_snapshot->>'quoteType', p_quote_type;
  end if;

  select c.name into sheet_company
  from public.job_sheets js
  join public.companies c on c.id = js.company_id
  where js.id = p_job_sheet_id
  for update of js;

  if sheet_company is null then
    raise exception 'job_sheet % not found', p_job_sheet_id;
  end if;

  if (p_quote_type = 'tuscany' and sheet_company is distinct from 'Tuscany SA')
     or (p_quote_type in ('african_nomad', 'nsa') and sheet_company is distinct from 'African Nomad') then
    raise exception 'a % quote cannot be issued for a % job sheet', p_quote_type, sheet_company;
  end if;

  select * into quote
  from public.client_quotes
  where job_sheet_id = p_job_sheet_id
    and quote_type = p_quote_type
    and snapshot = p_snapshot
  order by created_at desc
  limit 1;

  if quote.id is null then
    select next_number into issued_number
    from public.client_quote_counters
    where quote_type = p_quote_type
    for update;

    if issued_number is null then
      raise exception 'unknown quote type %', p_quote_type;
    end if;

    update public.client_quote_counters
    set next_number = next_number + 1
    where quote_type = p_quote_type;

    insert into public.client_quotes (
      quote_type, quote_number, quote_date, job_sheet_id, customer_name,
      subtotal, vat_amount, total, snapshot
    ) values (
      p_quote_type,
      issued_number,
      (now() at time zone 'Africa/Johannesburg')::date,
      p_job_sheet_id,
      coalesce(p_snapshot->'fields'->>'customerName', ''),
      (p_snapshot->'totals'->>'subtotal')::numeric,
      (p_snapshot->'totals'->>'vat')::numeric,
      (p_snapshot->'totals'->>'total')::numeric,
      p_snapshot
    )
    returning * into quote;
  end if;

  insert into public.client_quote_events (client_quote_id, kind) values (quote.id, p_kind);

  return quote;
end;
$$;

grant execute on function public.issue_client_quote(uuid, text, jsonb, text) to anon;
