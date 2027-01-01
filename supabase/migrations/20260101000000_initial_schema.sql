create extension if not exists pgcrypto;

create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 100),
  description text not null default '',
  schedule_days integer[] not null default array[0,1,2,3,4,5,6],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  is_archived boolean not null default false,
  constraint habits_schedule_days_valid check (
    schedule_days <@ array[0,1,2,3,4,5,6] and cardinality(schedule_days) > 0
  )
);

create table if not exists public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  habit_id uuid not null references public.habits(id) on delete cascade,
  log_date date not null,
  status text not null check (status in ('pending','completed','missed')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (habit_id, log_date)
);

create table if not exists public.daily_reflections (
  id uuid primary key default gen_random_uuid(),
  reflection_date date not null unique,
  went_well text not null default '',
  improvement text not null default '',
  mood text not null default '',
  tomorrow_focus text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  id smallint primary key default 1 check (id = 1),
  reminder_enabled boolean not null default false,
  reminder_time time not null default '20:00',
  theme text not null default 'warm',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.app_access (
  id smallint primary key default 1 check (id = 1),
  pin_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.access_sessions (
  token_hash text primary key,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists habit_logs_habit_date_idx on public.habit_logs(habit_id, log_date);
create index if not exists habit_logs_date_idx on public.habit_logs(log_date);
create index if not exists reflections_date_idx on public.daily_reflections(reflection_date);

alter table public.habits enable row level security;
alter table public.habit_logs enable row level security;
alter table public.daily_reflections enable row level security;
alter table public.app_settings enable row level security;
alter table public.app_access enable row level security;
alter table public.access_sessions enable row level security;

insert into public.app_settings(id) values (1) on conflict do nothing;
