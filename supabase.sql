-- Run in Supabase SQL editor. Existing flights are preserved.
create table if not exists public.passport_items (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('plan','favorite','bucket','diary','boarding','reminder','profile')),
 data jsonb not null check(octet_length(data::text)<=2900000), created_at timestamptz default now());
alter table public.passport_items enable row level security;
create policy v12_own_items on public.passport_items for all to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
grant select,insert,update,delete on public.passport_items to authenticated;
create unique index if not exists v12_profile_unique on public.passport_items(user_id) where kind='profile';
create table if not exists public.passport_public (
 user_id uuid primary key references auth.users(id) on delete cascade, nickname text not null check(length(nickname) between 1 and 60), home text not null default '', public_profile boolean not null default false, ranking boolean not null default false);
alter table public.passport_public enable row level security;
create policy v12_public_read on public.passport_public for select to anon,authenticated using(public_profile or ranking or auth.uid()=user_id);
create policy v12_public_write on public.passport_public for all to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);
grant select on public.passport_public to anon,authenticated;
grant insert,update,delete on public.passport_public to authenticated;
create table if not exists public.passport_posts(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade, nickname text not null check(length(nickname)<=60), body text not null check(length(body) between 1 and 1000), created_at timestamptz default now());
alter table public.passport_posts enable row level security;
create policy v12_posts_read on public.passport_posts for select to authenticated using(true);
create policy v12_posts_insert on public.passport_posts for insert to authenticated with check(auth.uid()=user_id);
create policy v12_posts_delete on public.passport_posts for delete to authenticated using(auth.uid()=user_id);
grant select,insert,delete on public.passport_posts to authenticated;
create table if not exists public.passport_reports(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,post_id uuid not null references public.passport_posts(id) on delete cascade,unique(user_id,post_id));
alter table public.passport_reports enable row level security;
create policy v12_report on public.passport_reports for insert to authenticated with check(auth.uid()=user_id);
grant insert on public.passport_reports to authenticated;
create or replace function public.passport_leaderboard() returns table(nickname text,flights bigint) language sql stable security definer set search_path='' as $$ select p.nickname,count(f.id) from public.passport_public p left join public.passport_flights f on f.user_id=p.user_id where p.ranking group by p.user_id,p.nickname order by count(f.id) desc limit 100 $$;
revoke all on function public.passport_leaderboard() from public;
grant execute on function public.passport_leaderboard() to authenticated;
