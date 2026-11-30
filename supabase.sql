create table if not exists public.passport_flights (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 origin text not null, destination text not null, country text not null, date date not null,
 km numeric not null default 0 check(km>=0), minutes integer not null default 0 check(minutes>=0), cost numeric not null default 0 check(cost>=0), regular numeric not null default 0 check(regular>=0)
);
alter table public.passport_flights enable row level security;
create policy "Own flights" on public.passport_flights for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
