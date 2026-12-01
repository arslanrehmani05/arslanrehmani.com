-- Booking system. Run once in the Supabase SQL editor (project shared by arslanrehmani.com and the ops app).
-- Public visitors never touch these tables directly: the site's API routes use the service-role key.
-- The owner (you) reads and writes through the ops app, signed in with Supabase Auth.
-- Nothing is hard deleted: bookings are cancelled, event types are deactivated.

create extension if not exists btree_gist;

-- One row of settings. owner_id is the Supabase Auth user allowed to manage everything (set at the bottom).
create table if not exists booking_settings (
  id int primary key default 1 check (id = 1),
  owner_id uuid,
  owner_tz text not null default 'Asia/Karachi',     -- the time zone your weekly hours are written in
  display_name text not null default 'Arslan Rehmani',
  owner_email text not null default 'arslan@arslanrehmani.com',
  feed_token text not null default encode(gen_random_bytes(24), 'hex'),  -- secret in the calendar subscription URL
  busy_feeds jsonb not null default '[]'::jsonb,      -- [{ "id": "...", "name": "iPhone", "url": "https://..." }]
  updated_at timestamptz not null default now()
);
insert into booking_settings (id) values (1) on conflict do nothing;

create table if not exists event_types (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null,
  description text not null default '',
  duration_min int not null check (duration_min between 5 and 480),
  buffer_before_min int not null default 0 check (buffer_before_min between 0 and 240),
  buffer_after_min int not null default 0 check (buffer_after_min between 0 and 240),
  min_notice_min int not null default 720 check (min_notice_min >= 0),   -- 12 hours
  max_days_ahead int not null default 45 check (max_days_ahead between 1 and 365),
  slot_step_min int not null default 30 check (slot_step_min between 5 and 240),
  max_per_day int check (max_per_day is null or max_per_day > 0),
  location_kind text not null default 'video' check (location_kind in ('video', 'phone', 'in_person', 'custom')),
  location_value text not null default '',              -- meeting link, phone number or place; shown only after booking
  question text not null default '',                     -- optional extra question for the guest
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Weekly hours, written in booking_settings.owner_tz. weekday 0 = Sunday ... 6 = Saturday. Several rows per day are allowed.
create table if not exists availability_rules (
  id uuid primary key default gen_random_uuid(),
  weekday int not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  check (end_time > start_time)
);

-- Exceptions for one date: windows = [] means closed that day, otherwise [{ "start": "10:00", "end": "13:00" }].
create table if not exists day_overrides (
  day date primary key,
  windows jsonb not null default '[]'::jsonb,
  note text not null default ''
);

create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),
  event_type_id uuid not null references event_types(id),
  start_at timestamptz not null,
  end_at timestamptz not null,
  block_start timestamptz not null,   -- start_at minus the event's buffer before
  block_end timestamptz not null,     -- end_at plus the event's buffer after
  guest_name text not null,
  guest_email text not null,
  guest_tz text not null default 'UTC',
  notes text not null default '',
  answer text not null default '',
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  manage_token text not null unique default encode(gen_random_bytes(24), 'hex'),
  rescheduled_from uuid references bookings(id),
  cancelled_at timestamptz,
  cancelled_by text check (cancelled_by in ('guest', 'owner')),
  email_sent boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (end_at > start_at),
  -- The database itself refuses two confirmed bookings whose blocks overlap, even if two people click at the same moment.
  constraint no_overlapping_bookings exclude using gist (tstzrange(block_start, block_end) with &&) where (status = 'confirmed' and deleted_at is null)
);
create index if not exists bookings_start_idx on bookings (start_at);
create index if not exists bookings_email_idx on bookings (lower(guest_email));

-- Your own blocks and personal events (shown in the iPhone feed and they block booking times).
create table if not exists calendar_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  all_day boolean not null default false,
  blocks_booking boolean not null default true,
  location text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (end_at > start_at)
);
create index if not exists calendar_events_start_idx on calendar_events (start_at);

-- Row level security: only the owner. There is deliberately NO policy for the anon role.
alter table booking_settings enable row level security;
alter table event_types enable row level security;
alter table availability_rules enable row level security;
alter table day_overrides enable row level security;
alter table bookings enable row level security;
alter table calendar_events enable row level security;

create or replace function is_booking_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from booking_settings where id = 1 and owner_id is not null and owner_id = auth.uid());
$$;

do $$
declare t text;
begin
  foreach t in array array['booking_settings', 'event_types', 'availability_rules', 'day_overrides', 'bookings', 'calendar_events'] loop
    execute format('drop policy if exists owner_all on %I', t);
    execute format('create policy owner_all on %I for all to authenticated using (is_booking_owner()) with check (is_booking_owner())', t);
  end loop;
end $$;

-- Starting point (edit it in the app). The event type is inactive, so nothing is public until you switch it on.
insert into event_types (slug, title, description, duration_min, buffer_after_min, active, sort)
values ('intro', 'Intro conversation', 'A short call about how your operation runs today and where the friction is.', 30, 10, false, 0)
on conflict (slug) do nothing;

insert into availability_rules (weekday, start_time, end_time)
select d, '14:00', '20:00' from generate_series(1, 5) d
where not exists (select 1 from availability_rules);

-- FINAL STEP: make yourself the owner. Create the user first in Supabase -> Authentication -> Users (email + password),
-- then run this with your email:
-- update booking_settings set owner_id = (select id from auth.users where email = 'arslan@arslanrehmani.com') where id = 1;
