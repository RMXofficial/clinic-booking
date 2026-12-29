-- Runs as the database owner. The web app connects as clinic_app, which owns nothing.
create extension if not exists btree_gist;

-- Who is asking. Set per transaction by src/server/db.ts; empty when nothing is set.
create function app_user() returns uuid language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
create function app_role() returns text language sql stable
  as $$ select coalesce(current_setting('app.role', true), '') $$;

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  password_hash text not null,
  role text not null check (role in ('patient', 'doctor', 'admin')),
  created_at timestamptz not null default now()
);

create table patients (
  id uuid primary key references users (id),
  full_name text not null check (length(full_name) between 1 and 100),
  phone text not null check (length(phone) between 5 and 30)
);

create table doctors (
  id uuid primary key references users (id),
  display_name text not null,
  specialty text not null,
  slot_minutes integer not null check (slot_minutes between 5 and 240),
  price_cents integer not null check (price_cents > 0)
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user on sessions (user_id);

create table login_attempts (
  key text not null,
  at timestamptz not null default now()
);
create index login_attempts_key on login_attempts (key, at);

create table working_hours (
  id bigint generated always as identity primary key,
  doctor_id uuid not null references doctors (id),
  weekday integer not null check (weekday between 1 and 7),
  start_minute integer not null check (start_minute >= 0),
  end_minute integer not null check (end_minute <= 1440),
  check (start_minute < end_minute),
  constraint working_hours_no_overlap exclude using gist (
    doctor_id with =, weekday with =, int4range(start_minute, end_minute) with &&
  )
);

create table appointments (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references doctors (id),
  patient_id uuid not null references patients (id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'confirmed', 'cancelled')),
  hold_expires_at timestamptz not null default now() + interval '15 minutes',
  price_cents integer not null check (price_cents > 0),
  reason text not null check (length(reason) between 1 and 500),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  check (starts_at < ends_at),
  -- The guarantee behind R4. tstzrange is half-open, so back-to-back visits are fine.
  constraint appointments_doctor_no_overlap exclude using gist (
    doctor_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (status <> 'cancelled'),
  constraint appointments_patient_no_overlap exclude using gist (
    patient_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (status <> 'cancelled')
);
create index appointments_doctor on appointments (doctor_id, starts_at);
create index appointments_patient on appointments (patient_id, starts_at);

create table payments (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references appointments (id),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'EUR',
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'refund_due')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payments_appointment on payments (appointment_id, created_at);
create unique index payments_one_active on payments (appointment_id)
  where status in ('pending', 'paid');

create table webhook_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_role text not null,
  actor_id uuid,
  action text not null,
  entity_id uuid not null
);

-- Owner-rights helpers. Each returns or changes only what is described here.

-- Occupied times of a doctor, without saying who booked them.
create function busy_ranges(doctor uuid, from_time timestamptz, to_time timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.starts_at, a.ends_at from appointments a
  where a.doctor_id = doctor and a.starts_at < to_time and a.ends_at > from_time
    and (a.status = 'confirmed' or (a.status = 'pending_payment' and a.hold_expires_at > now()))
$$;

-- Cancels unpaid holds that ran out, so that they stop blocking the time.
create function release_expired_holds(doctor uuid, patient uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  update appointments set status = 'cancelled', cancelled_at = now()
  where id in (
    select id from appointments
    where status = 'pending_payment' and hold_expires_at <= now()
      and (doctor_id = doctor or patient_id = patient)
    order by id for update
  )
$$;

create function mark_refund_due() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update payments set status = 'refund_due', updated_at = now()
  where appointment_id = new.id and status = 'paid';
  return null;
end $$;
create trigger appointments_cancelled after update of status on appointments
  for each row when (new.status = 'cancelled' and old.status <> 'cancelled')
  execute function mark_refund_due();

-- Privileges: only what the app needs.
revoke all on function app_user(), app_role(), busy_ranges(uuid, timestamptz, timestamptz),
  release_expired_holds(uuid, uuid), mark_refund_due() from public;
grant usage on schema public to clinic_app;
grant execute on function app_user(), app_role(),
  busy_ranges(uuid, timestamptz, timestamptz), release_expired_holds(uuid, uuid) to clinic_app;
grant select, insert on users, patients to clinic_app;
grant select on doctors to clinic_app;
grant select, insert, delete on sessions, login_attempts, working_hours to clinic_app;
grant select, insert, update (status, cancelled_at) on appointments to clinic_app;
grant select, insert, update (status, updated_at) on payments to clinic_app;
grant select, insert on webhook_events to clinic_app;
grant insert on audit_log to clinic_app;

-- Row-level security: no matching policy means no rows.
alter table users enable row level security;
alter table patients enable row level security;
alter table doctors enable row level security;
alter table sessions enable row level security;
alter table login_attempts enable row level security;
alter table working_hours enable row level security;
alter table appointments enable row level security;
alter table payments enable row level security;
alter table webhook_events enable row level security;
alter table audit_log enable row level security;

create policy system_all on users for all using (app_role() = 'system');
create policy system_all on sessions for all using (app_role() = 'system');
create policy system_all on login_attempts for all using (app_role() = 'system');
create policy system_all on webhook_events for all using (app_role() = 'system');
create policy write_only on audit_log for insert with check (app_role() <> '');

create policy read_all on doctors for select using (true);
create policy read_all on working_hours for select using (true);
create policy admin_insert on working_hours for insert with check (app_role() = 'admin');
create policy admin_delete on working_hours for delete using (app_role() = 'admin');

create policy read_scoped on appointments for select using (
  app_role() in ('admin', 'system')
  or (app_role() = 'patient' and patient_id = app_user())
  or (app_role() = 'doctor' and doctor_id = app_user())
);
create policy patient_books on appointments for insert with check (
  app_role() = 'patient' and patient_id = app_user() and status = 'pending_payment'
);
create policy patient_cancels on appointments for update
  using (app_role() = 'patient' and patient_id = app_user()) with check (status = 'cancelled');
create policy admin_cancels on appointments for update
  using (app_role() = 'admin') with check (status = 'cancelled');
create policy system_updates on appointments for update using (app_role() = 'system');

create policy read_scoped on patients for select using (
  app_role() in ('admin', 'system')
  or (app_role() = 'patient' and id = app_user())
  or (app_role() = 'doctor' and exists (
    select 1 from appointments a where a.patient_id = patients.id and a.doctor_id = app_user()
  ))
);
create policy system_inserts on patients for insert with check (app_role() = 'system');

create policy read_scoped on payments for select using (
  app_role() in ('admin', 'system')
  or (app_role() = 'patient' and exists (
    select 1 from appointments a where a.id = appointment_id and a.patient_id = app_user()
  ))
);
create policy patient_starts on payments for insert with check (
  app_role() = 'patient' and status = 'pending' and exists (
    select 1 from appointments a where a.id = appointment_id and a.patient_id = app_user()
  )
);
create policy system_updates on payments for update using (app_role() = 'system');
