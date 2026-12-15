-- Семейный кошелёк: выполнить целиком в Supabase -> SQL Editor -> New query.
-- Оба телефона входят в ОДИН общий аккаунт Supabase Auth.
-- RLS разрешает доступ только этому аккаунту.

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  type text not null check (type in ('income','expense')),
  created_at timestamptz not null default now()
);

create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key text not null check (key in ('debt','laser')),
  name text not null,
  target_amount numeric(12,2) not null default 0,
  initial_amount numeric(12,2) not null default 0,
  deadline date,
  created_at timestamptz not null default now(),
  unique(user_id,key)
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null check (type in ('income','expense','saving','saving_return')),
  amount numeric(12,2) not null check (amount > 0),
  occurred_on date not null default current_date,
  person text not null check (person in ('user','partner')),
  category_id uuid references public.categories(id) on delete set null,
  goal_key text check (goal_key in ('debt','laser')),
  note text,
  created_at timestamptz not null default now(),
  constraint saving_goal_required check (
    (type in ('saving','saving_return') and goal_key is not null)
    or (type in ('income','expense') and goal_key is null)
  )
);

create index if not exists transactions_user_date_idx
  on public.transactions(user_id, occurred_on desc);

alter table public.categories enable row level security;
alter table public.savings_goals enable row level security;
alter table public.transactions enable row level security;

drop policy if exists "shared account categories" on public.categories;
create policy "shared account categories" on public.categories
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "shared account goals" on public.savings_goals;
create policy "shared account goals" on public.savings_goals
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "shared account transactions" on public.transactions;
create policy "shared account transactions" on public.transactions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.savings_goals to authenticated;
grant select, insert, update, delete on public.transactions to authenticated;
