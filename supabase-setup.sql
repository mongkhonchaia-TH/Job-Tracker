-- =====================================================================
--  Job Tracker : ไฟล์ตั้งค่าฐานข้อมูล Supabase (ฉบับเต็ม)
-- =====================================================================
--  วิธีใช้
--    1. เปิด Supabase Dashboard > SQL Editor > New query
--    2. วางไฟล์นี้ทั้งไฟล์ แล้วกด Run
--
--  ความปลอดภัยของไฟล์นี้
--    - รันซ้ำกี่ครั้งก็ได้ ผลลัพธ์เหมือนเดิม
--    - ไม่ลบตาราง และไม่ลบข้อมูลใบงาน/แชทที่มีอยู่
--      (ยกเว้นงานล้างข้อมูลอัตโนมัติในข้อ 10 ซึ่งลบเฉพาะ "การแจ้งเตือน
--       ที่เก่ากว่า 2 วัน" และ "รายชื่อคนออนไลน์ที่หายไปเกิน 1 วัน"
--       ซึ่งหน้าเว็บไม่ได้ใช้แล้ว และจะทำงานก็ต่อเมื่อเปิด pg_cron ไว้)
--    - ทุกอย่างอยู่ใน transaction เดียว ถ้ามีขั้นไหนผิดพลาด
--      จะยกเลิกทั้งหมด ฐานข้อมูลกลับเป็นเหมือนก่อนรัน
--
--  สิ่งที่ไฟล์นี้ทำ
--    1. สร้าง/ปรับตาราง jobs, chat_messages, online_users, system_alerts
--    2. เติม created_at ที่ว่าง (รองรับทั้งแบบวันเวลาและแบบตัวเลข) และสร้าง index
--    3. ล้าง RLS policy เก่าของ 4 ตารางนี้ แล้วตั้งใหม่ให้เปิดเฉพาะ
--       สิ่งที่หน้าเว็บใช้จริง
--    4. ตั้งสิทธิ์ (GRANT) ให้ตรงกับ policy
--    5. ข้อมูลภายใน (รหัสรีเซ็ต, สำเนาก่อนรีเซ็ต, ตัวนับเลขใบงาน)
--    6. ให้ฐานข้อมูลออกเลขใบงาน (ไม่ซ้ำแม้ส่งพร้อมกัน)
--    7. ฟังก์ชันรีเซ็ตระบบ (ตรวจรหัส, กันเดารหัส, เก็บสำเนา 7 วัน)
--    8. ที่เก็บรูปภาพ (Supabase Storage)
--    9. เปิด Realtime ให้ 4 ตาราง
--   10. (ถ้ามี pg_cron) ตั้งงานล้างข้อมูลขยะอัตโนมัติทุกคืน
--   11. แจ้งเตือนแบบพุช (เด้งบนมือถือแม้ปัดแอปออก) เปิด pg_net และ pg_cron ให้เอง
--   12. ตรวจผลและแสดงสรุปท้ายไฟล์
--   13. ที่ฝากชื่อ/รูปจาก LINE ชั่วคราว (ล็อกอินด้วย LINE บน iPhone แอปหน้าจอโฮม)
--   15. ใครอ่านแชทแล้วบ้าง (แชททีมและแชทในใบงาน)
--   16. แปลนฮอลล์ 3 มิติ (ชื่อบูธ ตำแหน่ง และหลุมของงานที่เปิดอยู่ รีเซ็ตแล้วแปลนหายไปด้วย)
--
--  เปลี่ยนรหัสรีเซ็ต / กู้คืนข้อมูลหลังรีเซ็ต: ดูคำสั่งในข้อ 5 และข้อ 7
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1) ตาราง
--    ทุกตารางใช้รูปแบบเดียวกัน: id (ข้อความ), data (jsonb), created_at
--    id ถูกสร้างจากหน้าเว็บ เช่น job_1733480000000_ab12cd34
-- ---------------------------------------------------------------------
create table if not exists public.jobs (
  id         text primary key,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id         text primary key,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.online_users (
  id         text primary key,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ตาราง online_users แบบเก่า (device_id, name, role, avatar, last_seen) > แบบที่หน้าเว็บใช้ (id, data, created_at)
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'online_users' and column_name = 'device_id')
     and not exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'online_users' and column_name = 'id') then
    alter table public.online_users add column id text;
    update public.online_users set id = device_id;
    alter table public.online_users drop constraint if exists online_users_pkey;
    alter table public.online_users
      drop column device_id,
      drop column if exists name,
      drop column if exists role,
      drop column if exists avatar,
      drop column if exists last_seen;
    alter table public.online_users alter column id set not null;
    alter table public.online_users add primary key (id);
  end if;
end $$;

create table if not exists public.system_alerts (
  id         text primary key,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- กรณีตารางมีอยู่แล้ว (เช่น สร้างเองจาก Table Editor) ปรับให้ครบโดยไม่เปลี่ยนชนิดคอลัมน์เดิม
--   created_at รองรับทั้งแบบวันเวลา (timestamptz) และแบบตัวเลข (bigint เวลาเป็นมิลลิวินาทีหรือวินาที)
--   หน้าเว็บไม่ใช้ created_at แล้ว (เรียงจากเวลาในข้อมูลเอง: createdAt ของใบงาน, timestamp ของแชท)
--   เติมแถวที่ created_at ว่างไว้ให้ตารางครบเท่านั้น
do $$
declare
  t           text;
  src_key     text;
  typ         text;
  has_default boolean;
  is_ms       boolean;
  max_val     numeric;
  now_expr    text;
  src_expr    text;
  null_count  bigint;
begin
  foreach t in array array['jobs', 'chat_messages', 'online_users', 'system_alerts'] loop
    src_key := case t when 'jobs' then 'createdAt' when 'chat_messages' then 'timestamp' else null end;

    -- คอลัมน์ที่ขาด
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = t and column_name = 'data') then
      execute format('alter table public.%I add column data jsonb', t);
    end if;
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = t and column_name = 'created_at') then
      execute format('alter table public.%I add column created_at timestamptz', t);
    end if;

    -- data: ค่าเริ่มต้นเป็น {} (ใช้ได้ทั้ง json และ jsonb)
    execute format('alter table public.%I alter column data set default %L', t, '{}');

    -- created_at: ดูชนิดคอลัมน์จริงก่อน
    select format_type(a.atttypid, a.atttypmod), a.atthasdef
      into typ, has_default
    from pg_attribute a
    where a.attrelid = format('public.%I', t)::regclass
      and a.attname = 'created_at' and not a.attisdropped;

    if typ in ('timestamp with time zone', 'timestamp without time zone') then
      now_expr := 'now()';
      src_expr := case when src_key is null then null
                       else format('case when data->>%L ~ ''^\d{10,13}$'' then to_timestamp((data->>%L)::bigint / 1000.0) end', src_key, src_key) end;
    elsif typ in ('bigint', 'integer', 'numeric') then
      -- เดาหน่วยจากค่าที่มีอยู่: เกิน 1e11 = มิลลิวินาที (แบบ Date.now()) ไม่งั้นเป็นวินาที
      execute format('select max(created_at)::numeric from public.%I', t) into max_val;
      is_ms := typ <> 'integer' and (max_val is null or max_val > 100000000000);
      now_expr := case when is_ms then '(extract(epoch from now()) * 1000)::bigint'
                       else 'extract(epoch from now())::bigint' end;
      src_expr := case when src_key is null then null
                       when is_ms then format('case when data->>%L ~ ''^\d{10,13}$'' then (data->>%L)::bigint end', src_key, src_key)
                       else format('case when data->>%L ~ ''^\d{10,13}$'' then (data->>%L)::bigint / 1000 end', src_key, src_key) end;
    else
      raise warning 'ตาราง % : created_at เป็นชนิด % ซึ่งไม่รู้จัก จึงไม่แตะคอลัมน์นี้ (หน้าเว็บยังใช้งานได้)', t, typ;
      now_expr := null;
    end if;

    if now_expr is not null then
      -- ตั้งค่าเริ่มต้นเฉพาะเมื่อยังไม่มี (ถ้ามีอยู่แล้วใช้ของเดิม)
      if not has_default then
        execute format('alter table public.%I alter column created_at set default %s', t, now_expr);
      end if;
      -- เติมแถวที่ว่าง
      execute format('update public.%I set created_at = coalesce(%s, %s) where created_at is null',
                     t, coalesce(src_expr, 'null'), now_expr);
      execute format('alter table public.%I alter column created_at set not null', t);
    end if;

    -- ต้องมี primary key ที่ id (realtime และการ upsert ต้องใช้)
    if not exists (
      select 1 from pg_constraint
      where conrelid = format('public.%I', t)::regclass and contype = 'p'
    ) then
      execute format('alter table public.%I add primary key (id)', t);
    end if;

    -- data ห้ามว่าง: ตั้ง not null เฉพาะเมื่อไม่มีแถวที่ data ว่างอยู่แล้ว
    execute format('select count(*) from public.%I where data is null', t) into null_count;
    if null_count = 0 then
      execute format('alter table public.%I alter column data set not null', t);
    else
      raise warning 'ตาราง % มี % แถวที่ data ว่าง จึงยังไม่ตั้ง NOT NULL (ข้อมูลไม่ถูกแก้)', t, null_count;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 2) index ของ created_at (หน้าเว็บรุ่นเก่าใช้ รุ่นปัจจุบันเรียงจากเวลาในข้อมูล ตารางเล็กจึงเร็วพอโดยไม่ต้องมี index)
-- ---------------------------------------------------------------------
create index if not exists jobs_created_at_idx          on public.jobs (created_at desc);
create index if not exists chat_messages_created_at_idx on public.chat_messages (created_at desc);

-- ---------------------------------------------------------------------
-- 3) Row Level Security
--    หน้าเว็บใช้ publishable (anon) key และไม่มีระบบล็อกอินของ Supabase
--    จึงต้องเปิดให้ anon อ่าน/เขียนได้ แต่เปิดเฉพาะที่ใช้จริง:
--      jobs           : อ่าน, เพิ่ม, แก้ไข  (ไม่ให้ลบทีละใบ ลบได้ทางปุ่มรีเซ็ตเท่านั้น)
--      chat_messages  : อ่าน, เพิ่ม
--      system_alerts  : อ่าน, เพิ่ม
--      online_users   : อ่าน, เพิ่ม, แก้ไข, ลบ (เข้า/ออกจากระบบ)
--    policy เก่าทั้งหมดของ 4 ตารางนี้จะถูกลบแล้วตั้งใหม่ เพื่อไม่ให้มี
--    policy ซ้ำซ้อนหรือเปิดกว้างเกินที่เหลือค้างอยู่
-- ---------------------------------------------------------------------
do $$
declare
  p record;
begin
  for p in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('jobs', 'chat_messages', 'online_users', 'system_alerts')
  loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

alter table public.jobs          enable row level security;
alter table public.chat_messages enable row level security;
alter table public.online_users  enable row level security;
alter table public.system_alerts enable row level security;

-- jobs
create policy jobs_select on public.jobs
  for select to anon, authenticated using (true);
create policy jobs_insert on public.jobs
  for insert to anon, authenticated with check (jsonb_typeof(data::jsonb) = 'object');
create policy jobs_update on public.jobs
  for update to anon, authenticated using (true) with check (jsonb_typeof(data::jsonb) = 'object');

-- chat_messages
create policy chat_messages_select on public.chat_messages
  for select to anon, authenticated using (true);
create policy chat_messages_insert on public.chat_messages
  for insert to anon, authenticated with check (jsonb_typeof(data::jsonb) = 'object');

-- system_alerts
create policy system_alerts_select on public.system_alerts
  for select to anon, authenticated using (true);
create policy system_alerts_insert on public.system_alerts
  for insert to anon, authenticated with check (jsonb_typeof(data::jsonb) = 'object');

-- online_users
create policy online_users_select on public.online_users
  for select to anon, authenticated using (true);
create policy online_users_insert on public.online_users
  for insert to anon, authenticated with check (jsonb_typeof(data::jsonb) = 'object');
create policy online_users_update on public.online_users
  for update to anon, authenticated using (true) with check (jsonb_typeof(data::jsonb) = 'object');
create policy online_users_delete on public.online_users
  for delete to anon, authenticated using (true);

-- ---------------------------------------------------------------------
-- 4) สิทธิ์ระดับตาราง (ให้ตรงกับ policy ด้านบน)
-- ---------------------------------------------------------------------
revoke all on public.jobs, public.chat_messages, public.online_users, public.system_alerts
  from anon, authenticated;

grant select, insert, update         on public.jobs          to anon, authenticated;
grant select, insert                 on public.chat_messages to anon, authenticated;
grant select, insert                 on public.system_alerts to anon, authenticated;
grant select, insert, update, delete on public.online_users  to anon, authenticated;

grant all on public.jobs, public.chat_messages, public.online_users, public.system_alerts
  to service_role;

-- ---------------------------------------------------------------------
-- 5) ข้อมูลภายในระบบ (schema "private": หน้าเว็บและ Data API มองไม่เห็น)
--    - app_settings   : รหัสรีเซ็ตระบบ
--    - reset_attempts : บันทึกการกดรีเซ็ต (ใช้กันการเดารหัส)
--    - reset_archive  : สำเนาใบงาน/แชทก่อนรีเซ็ตทุกครั้ง เก็บ 7 วัน
--    - job_counters   : ตัวนับเลขใบงาน (แยกแบบรูปภาพ/แบบพิมพ์)
--
--    ** เปลี่ยนรหัสรีเซ็ต ** (ค่าเริ่มต้นคือ 9999) รันคำสั่งนี้ใน SQL Editor:
--      update private.app_settings set value = 'รหัสใหม่' where key = 'reset_pin';
--    รันไฟล์นี้ซ้ำจะไม่เปลี่ยนรหัสที่ตั้งไว้แล้ว
-- ---------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.app_settings (
  key   text primary key,
  value text not null
);
insert into private.app_settings (key, value) values ('reset_pin', '9999')
on conflict (key) do nothing;

create table if not exists private.reset_attempts (
  id bigserial primary key,
  at timestamptz not null default now(),
  ok boolean not null
);

create table if not exists private.reset_archive (
  id         bigserial primary key,
  reset_at   timestamptz not null,
  table_name text not null,
  row_data   jsonb not null
);
create index if not exists reset_archive_reset_at_idx on private.reset_archive (reset_at);

create table if not exists private.job_counters (
  mode       text primary key,
  last_value integer not null default 0
);

-- ตั้งตัวนับให้ต่อจากเลขใบงานที่มีอยู่แล้ว (ไม่ย้อนเลขที่ใช้ไปแล้ว)
insert into private.job_counters (mode, last_value)
select case when data->>'jobMode' = 'photo' then 'photo' else 'text' end,
       max((data->>'seqNumber')::int)
from public.jobs
where data->>'seqNumber' ~ '^\d{1,9}$'
group by 1
on conflict (mode) do update
  set last_value = greatest(private.job_counters.last_value, excluded.last_value);

-- ---------------------------------------------------------------------
-- 6) เลขใบงานไม่ซ้ำ
--    ฐานข้อมูลออกเลขให้ตอนบันทึกใบงานใหม่ แม้หลายเครื่องส่งพร้อมกันก็ไม่ซ้ำ
--    (หน้าเว็บแสดงเลขชั่วคราวทันที แล้วเปลี่ยนเป็นเลขจริงเมื่อบันทึกเสร็จ)
-- ---------------------------------------------------------------------
create or replace function private.assign_job_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_data jsonb := coalesce(new.data::jsonb, '{}'::jsonb);
  v_mode text  := case when v_data->>'jobMode' = 'photo' then 'photo' else 'text' end;
  v_n    integer;
begin
  -- ตอนกู้คืนข้อมูล (private.restore_last_reset) ใช้เลขเดิม ไม่ออกเลขใหม่
  if current_setting('jobtracker.restoring', true) = 'on' then
    return new;
  end if;

  insert into private.job_counters as c (mode, last_value) values (v_mode, 1)
  on conflict (mode) do update set last_value = c.last_value + 1
  returning c.last_value into v_n;

  v_data := v_data || jsonb_build_object(
    'seqNumber', v_n,
    'jobLabel', case when v_mode = 'photo' then 'ใบงานที่ ' || v_n else 'ใบงานพิมพ์ครั้งที่ ' || v_n end
  );
  new.data := v_data;
  return new;
end;
$$;

drop trigger if exists jobs_assign_number on public.jobs;
create trigger jobs_assign_number
  before insert on public.jobs
  for each row execute function private.assign_job_number();

-- ---------------------------------------------------------------------
-- 7) ฟังก์ชันรีเซ็ตระบบ (ปุ่ม "รีเซ็ตระบบ" ในหน้าเว็บเรียกใช้)
--    - ตรวจรหัสที่ฐานข้อมูล (หน้าเว็บไม่รู้รหัส)
--    - ใส่รหัสผิด 5 ครั้งใน 10 นาที: ล็อก 10 นาที
--    - เก็บสำเนาใบงานและแชทไว้ใน private.reset_archive ก่อนลบ (เก็บ 7 วัน)
--    - ล้างใบงาน แชททีม การแจ้งเตือน แปลนฮอลล์ 3 มิติ (ข้อ 16) และเริ่มนับเลขใบงานใหม่ที่ 1
--    - รหัสเดียวกันนี้ใช้เปิดหน้าตั้งค่าแปลน (ข้อ 16) ใส่ผิดรวมกันครบ 5 ครั้งก็ล็อกเหมือนกัน
--    ผลลัพธ์: 'ok' | 'invalid_pin' | 'locked'
--
--    ** กู้คืนใบงาน แชท และแปลนจากการรีเซ็ตครั้งล่าสุด ** (รันใน SQL Editor):
--      select private.restore_last_reset();
--    (ได้ข้อมูลกลับมาพร้อมเลขใบงานเดิม แล้วกดรีเฟรชหน้าเว็บ)
-- ---------------------------------------------------------------------
-- ตรวจรหัส (ใช้ร่วมกันระหว่างรีเซ็ตกับตั้งค่าแปลน): ผิด 5 ครั้งใน 10 นาที = ล็อก 10 นาที
create or replace function private.pin_check(p_pin text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_pin   text;
  v_fails integer;
begin
  -- เรียกแบบอ่านอย่างเดียว (GET) จดครั้งที่ผิดไม่ได้ จึงไม่ตรวจให้เลย ไม่อย่างนั้นจะลองเดารหัสได้ไม่จำกัดครั้ง
  if current_setting('transaction_read_only')::boolean then
    return 'locked';
  end if;
  perform pg_advisory_xact_lock(hashtext('pin_check')); -- ส่งมาพร้อมกันหลายครั้ง ให้ตรวจทีละครั้ง จะได้นับครบ
  select count(*) into v_fails
  from private.reset_attempts
  where not ok and at > clock_timestamp() - interval '10 minutes';
  if v_fails >= 5 then
    return 'locked';
  end if;

  select value into v_pin from private.app_settings where key = 'reset_pin';
  if v_pin is null or p_pin is distinct from v_pin then
    insert into private.reset_attempts (ok) values (false);
    return 'invalid_pin';
  end if;
  return 'ok';
end;
$$;
revoke all on function private.pin_check(text) from public, anon, authenticated;

drop function if exists public.reset_all_workspace_data();
drop function if exists public.reset_all_workspace_data(text);

create function public.reset_all_workspace_data(p_pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_check text;
  v_now   timestamptz := now();
begin
  v_check := private.pin_check(p_pin);
  if v_check <> 'ok' then
    return v_check;
  end if;

  insert into private.reset_archive (reset_at, table_name, row_data)
  select v_now, 'jobs', to_jsonb(j) from public.jobs j;
  insert into private.reset_archive (reset_at, table_name, row_data)
  select v_now, 'chat_messages', to_jsonb(m) from public.chat_messages m;
  insert into private.reset_archive (reset_at, table_name, row_data)
  select v_now, 'event_plans', to_jsonb(p) from public.event_plans p;

  delete from public.system_alerts where true;
  delete from public.chat_messages where true;
  delete from public.jobs where true;
  delete from private.job_counters where true;
  delete from public.event_plans where true;

  insert into private.reset_attempts (ok) values (true);
  delete from private.reset_attempts where at < v_now - interval '1 day';
  delete from private.reset_archive where reset_at < v_now - interval '7 days';
  return 'ok';
end;
$$;

revoke all on function public.reset_all_workspace_data(text) from public;
grant execute on function public.reset_all_workspace_data(text) to anon, authenticated, service_role;

-- กู้คืนจากสำเนาล่าสุด (ใช้ใน SQL Editor เท่านั้น หน้าเว็บเรียกไม่ได้)
create or replace function private.restore_last_reset()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_at    timestamptz;
  v_jobs  integer;
  v_chats integer;
begin
  select max(reset_at) into v_at from private.reset_archive;
  if v_at is null then
    return 'ไม่มีสำเนาให้กู้คืน';
  end if;

  perform set_config('jobtracker.restoring', 'on', true);
  insert into public.jobs
  select r.* from private.reset_archive a,
       jsonb_populate_record(null::public.jobs, a.row_data) r
  where a.table_name = 'jobs' and a.reset_at = v_at
  on conflict (id) do nothing;
  get diagnostics v_jobs = row_count;

  insert into public.chat_messages
  select r.* from private.reset_archive a,
       jsonb_populate_record(null::public.chat_messages, a.row_data) r
  where a.table_name = 'chat_messages' and a.reset_at = v_at
  on conflict (id) do nothing;
  get diagnostics v_chats = row_count;
  perform set_config('jobtracker.restoring', 'off', true);

  -- แปลนฮอลล์: เอากลับมาเฉพาะตอนที่ยังไม่มีแปลนใหม่
  insert into public.event_plans
  select r.* from private.reset_archive a,
       jsonb_populate_record(null::public.event_plans, a.row_data) r
  where a.table_name = 'event_plans' and a.reset_at = v_at
  on conflict (id) do nothing;

  -- ตัวนับต่อจากเลขสูงสุดที่กู้คืนมา
  insert into private.job_counters (mode, last_value)
  select case when data->>'jobMode' = 'photo' then 'photo' else 'text' end,
         max((data->>'seqNumber')::int)
  from public.jobs
  where data->>'seqNumber' ~ '^\d{1,9}$'
  group by 1
  on conflict (mode) do update
    set last_value = greatest(private.job_counters.last_value, excluded.last_value);

  return format('กู้คืนจากสำเนาเวลา %s: ใบงาน %s ใบ, แชท %s ข้อความ', v_at, v_jobs, v_chats);
end;
$$;

revoke all on function private.restore_last_reset() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 8) ที่เก็บรูปภาพ (Supabase Storage, bucket "job-media")
--    รูปในใบงาน/แชทถูกอัปโหลดเป็นไฟล์ ใบงานเก็บแค่ลิงก์ (ฐานข้อมูลเล็กและโหลดเร็ว)
--    - ใครก็เปิดดูรูปได้ถ้ามีลิงก์ (เหมือนเดิมที่ใครมีลิงก์เว็บก็เห็นใบงาน)
--    - อัปโหลดได้เฉพาะไฟล์รูป ไม่เกิน 5 MB
--    - ลบได้เฉพาะไฟล์ที่เก่ากว่า 7 วัน (ตอนรีเซ็ต หน้าเว็บล้างโฟลเดอร์รูปที่เก่ากว่า 14 วันให้เอง
--      รูปโปรไฟล์ในโฟลเดอร์ avatars ไม่ถูกลบ)
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'ไม่พบ Supabase Storage: ข้ามการตั้งค่าที่เก็บรูป';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('job-media', 'job-media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

  drop policy if exists job_media_select on storage.objects;
  drop policy if exists job_media_insert on storage.objects;
  drop policy if exists job_media_delete on storage.objects;

  create policy job_media_select on storage.objects
    for select to anon, authenticated using (bucket_id = 'job-media');
  create policy job_media_insert on storage.objects
    for insert to anon, authenticated with check (bucket_id = 'job-media');
  create policy job_media_delete on storage.objects
    for delete to anon, authenticated
    using (bucket_id = 'job-media' and created_at < now() - interval '7 days');
end $$;

-- ---------------------------------------------------------------------
-- 9) Realtime
--    หน้าเว็บฟังการเปลี่ยนแปลงของทั้ง 4 ตาราง
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  if (select puballtables from pg_publication where pubname = 'supabase_realtime') then
    return; -- publication ครอบคลุมทุกตารางอยู่แล้ว
  end if;

  foreach t in array array['jobs', 'chat_messages', 'online_users', 'system_alerts'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 10) ล้างข้อมูลขยะอัตโนมัติ (ไม่บังคับ)
--    - การแจ้งเตือนเก่ากว่า 2 วัน (หน้าเว็บใช้แค่ตอนเกิดขึ้นสด ไม่ได้อ่านย้อนหลัง)
--    - รายชื่อคนออนไลน์ที่ไม่ได้ส่งสัญญาณเกิน 1 วัน (เช่น ปิดเครื่องไปเฉยๆ)
--    ใบงานและแชทจะไม่ถูกแตะ
--    ตั้งเวลาให้รันทุกคืน 03:17 เวลาไทย (20:17 UTC) เฉพาะเมื่อเปิด pg_cron ไว้
--    (Dashboard > Database > Extensions > pg_cron) ถ้ายังไม่เปิด เปิดแล้วรันไฟล์นี้ซ้ำได้
-- ---------------------------------------------------------------------
create or replace function public.cleanup_workspace_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  -- การแจ้งเตือนเก่ากว่า 2 วัน (ดูจากเวลา timestamp ในข้อมูล)
  delete from public.system_alerts
  where data->>'timestamp' ~ '^\d{1,15}$'
    and (data->>'timestamp')::bigint < now_ms - 2 * 86400000;

  -- รายชื่อออนไลน์ที่ไม่ได้ส่งสัญญาณเกิน 1 วัน (ดูจาก lastSeen ในข้อมูล)
  delete from public.online_users
  where data->>'lastSeen' ~ '^\d{1,15}$'
    and (data->>'lastSeen')::bigint < now_ms - 86400000;
end;
$$;

revoke all on function public.cleanup_workspace_data() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'job-tracker-cleanup') then
      perform cron.unschedule('job-tracker-cleanup');
    end if;
    perform cron.schedule('job-tracker-cleanup', '17 20 * * *', 'select public.cleanup_workspace_data()');
  else
    raise notice 'ไม่ได้เปิด pg_cron: ข้ามการตั้งเวลาล้างข้อมูลอัตโนมัติ (ระบบอื่นทำงานปกติ)';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 11) แจ้งเตือนแบบพุช (เด้งบนมือถือแม้ปัดแอปออกแล้ว)
--    - แต่ละเครื่องที่กด "เปิดการแจ้งเตือน" ถูกเก็บใน private.push_subscriptions
--      (หน้าเว็บบันทึก/ลบได้ผ่านฟังก์ชันเท่านั้น อ่านรายชื่อไม่ได้)
--    - เมื่อมีใบงานใหม่ / รับงาน / ปิดงาน / ยกเลิกใบงาน / แชทในใบงาน / กดตามงาน / แชททีม
--      ฐานข้อมูลจดเหตุการณ์ไว้
--      ใน private.push_events แล้วเรียกตัวส่ง (Edge Function "send-push")
--    - ทุก 1 นาที (pg_cron) ตรวจงานนัดหมายที่อีก 15 นาทีถึงเวลา และงานที่ล่าช้าเกิน 30 นาที
--    - เหตุการณ์เดียวกันส่งได้ครั้งเดียว (กันส่งซ้ำ) และไม่ส่งของเก่าเกิน 30 นาที
--      (เช่น ตอนกู้คืนข้อมูลหลังรีเซ็ต จะไม่เด้งย้อนหลัง)
--    - ถ้าการแจ้งเตือนมีปัญหา การบันทึกใบงานและแชทยังทำงานปกติ
--    ค่าที่ตัวส่งใช้ เก็บใน private.app_settings (หน้าเว็บอ่านไม่ได้):
--      push_function_url  = 'https://<project-ref>.supabase.co/functions/v1/send-push'
--      push_vapid_public  = คีย์สาธารณะ (ต้องตรงกับ PUSH_PUBLIC_KEY ใน index.html)
--      push_vapid_private = คีย์ลับคู่กัน (ห้ามใส่ในหน้าเว็บ)
--    รันไฟล์นี้ซ้ำจะไม่ลบค่าที่ตั้งไว้แล้ว
-- ---------------------------------------------------------------------
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

insert into private.app_settings (key, value) values
  ('push_function_url', ''),
  ('push_vapid_public', ''),
  ('push_vapid_private', ''),
  ('push_vapid_subject', 'https://mongkhonchaia-th.github.io')
on conflict (key) do nothing;

create table if not exists private.push_subscriptions (
  endpoint   text primary key,
  p256dh     text not null,
  auth       text not null,
  user_name  text not null default '',
  user_role  text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists private.push_events (
  id         bigserial primary key,
  kind       text not null,
  ref        text not null,
  actor      text not null default '',
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  unique (kind, ref)
);
create index if not exists push_events_created_at_idx on private.push_events (created_at);

-- หน้าเว็บเรียก: บันทึกเครื่องนี้ให้รับแจ้งเตือน (ชื่อ/กลุ่มงานล่าสุดของคนที่ล็อกอิน)
create or replace function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_name text, p_role text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 1000
     or coalesce(length(p_p256dh), 0) not between 20 and 200
     or coalesce(length(p_auth), 0) not between 8 and 100 then
    return 'invalid';
  end if;
  insert into private.push_subscriptions (endpoint, p256dh, auth, user_name, user_role, updated_at)
  values (p_endpoint, p_p256dh, p_auth, left(coalesce(p_name, ''), 100), left(coalesce(p_role, ''), 50), now())
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth,
        user_name = excluded.user_name, user_role = excluded.user_role, updated_at = now();
  -- กันตารางโตไม่จำกัด: เก็บไว้ไม่เกิน 500 เครื่องล่าสุด
  delete from private.push_subscriptions
  where endpoint in (select endpoint from private.push_subscriptions order by updated_at desc offset 500);
  return 'ok';
end;
$$;

-- หน้าเว็บเรียก: เลิกรับแจ้งเตือนที่เครื่องนี้ (กดปิด หรือออกจากระบบ)
create or replace function public.delete_push_subscription(p_endpoint text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.push_subscriptions where endpoint = p_endpoint;
  return 'ok';
end;
$$;

revoke all on function public.save_push_subscription(text, text, text, text, text) from public;
revoke all on function public.delete_push_subscription(text) from public;
grant execute on function public.save_push_subscription(text, text, text, text, text) to anon, authenticated;
grant execute on function public.delete_push_subscription(text) to anon, authenticated;

-- จดเหตุการณ์ (ครั้งเดียวต่อเหตุการณ์) แล้วเรียกตัวส่ง
create or replace function private.push_queue(p_kind text, p_ref text, p_actor text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id  bigint;
  v_url text;
begin
  insert into private.push_events (kind, ref, actor)
  values (p_kind, p_ref, coalesce(p_actor, ''))
  on conflict (kind, ref) do nothing
  returning id into v_id;
  if v_id is null then
    return;
  end if;
  select value into v_url from private.app_settings where key = 'push_function_url';
  if coalesce(v_url, '') = '' then
    return;
  end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('event_id', v_id),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 10000
  );
end;
$$;

-- ใบงาน: ใบใหม่ / รับงาน / ปิดงาน / ยกเลิก / แชทในใบงาน
create or replace function private.push_on_job_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d      jsonb := coalesce(new.data::jsonb, '{}'::jsonb);
  o      jsonb;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  n_new  int;
  n_old  int;
begin
  begin
    if current_setting('jobtracker.restoring', true) = 'on' then
      return null;
    end if;
    if tg_op = 'INSERT' then
      if coalesce(d->>'status', '') in ('งานเสร็จแล้ว', 'ยกเลิกใบงาน') then
        return null;
      end if;
      if d->>'createdAt' ~ '^\d{1,15}$' and (d->>'createdAt')::bigint < now_ms - 30 * 60000 then
        return null;
      end if;
      perform private.push_queue('job_new', new.id, d->>'createdBy');
    else
      o := coalesce(old.data::jsonb, '{}'::jsonb);
      if (d->>'status') is distinct from (o->>'status') then
        if d->>'status' = 'กำลังทำ' then
          perform private.push_queue('job_accepted', new.id, d->>'acceptedBy');
        elsif d->>'status' = 'งานเสร็จแล้ว' then
          perform private.push_queue('job_done', new.id, d->>'completedBy');
        elsif d->>'status' = 'ยกเลิกใบงาน' then
          -- ยกเลิก > กู้คืน > ยกเลิกอีกครั้ง ก็แจ้งใหม่ (ดูจากเวลาที่ยกเลิก)
          perform private.push_queue('job_cancelled', new.id || ':' || coalesce(d->>'cancelledAt', ''), d->>'cancelledBy');
        end if;
      end if;
      -- แชทในใบงาน: ข้อความที่คนพิมพ์มีช่องรูป (image) ส่วนบันทึกอัตโนมัติ (แก้ไข/ยกเลิก/กู้คืน) ไม่มี
      n_new := case when jsonb_typeof(d->'notes') = 'array' then jsonb_array_length(d->'notes') else 0 end;
      n_old := case when jsonb_typeof(o->'notes') = 'array' then jsonb_array_length(o->'notes') else 0 end;
      if n_new > n_old and (d->'notes'->(n_new - 1)) ? 'image' then
        perform private.push_queue('job_note', new.id || ':' || n_new, d->'notes'->(n_new - 1)->>'sender');
      end if;
    end if;
  exception when others then
    raise warning 'push_on_job_change: %', sqlerrm;
  end;
  return null;
end;
$$;

-- แชททีม: ข้อความใหม่
create or replace function private.push_on_chat_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d      jsonb := coalesce(new.data::jsonb, '{}'::jsonb);
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  begin
    if current_setting('jobtracker.restoring', true) = 'on' then
      return null;
    end if;
    if d->>'timestamp' ~ '^\d{1,15}$' and (d->>'timestamp')::bigint < now_ms - 30 * 60000 then
      return null;
    end if;
    perform private.push_queue('chat', new.id, d->>'sender');
  exception when others then
    raise warning 'push_on_chat_insert: %', sqlerrm;
  end;
  return null;
end;
$$;

-- ปุ่ม "ตามงาน": หน้าเว็บบันทึกลง system_alerts
create or replace function private.push_on_alert_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d      jsonb := coalesce(new.data::jsonb, '{}'::jsonb);
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  begin
    if d->>'timestamp' ~ '^\d{1,15}$' and (d->>'timestamp')::bigint < now_ms - 30 * 60000 then
      return null;
    end if;
    perform private.push_queue('followup', new.id, d->>'sender');
  exception when others then
    raise warning 'push_on_alert_insert: %', sqlerrm;
  end;
  return null;
end;
$$;

drop trigger if exists alerts_push_notify on public.system_alerts;
create trigger alerts_push_notify
  after insert on public.system_alerts
  for each row execute function private.push_on_alert_insert();

drop trigger if exists jobs_push_notify on public.jobs;
create trigger jobs_push_notify
  after insert or update of data on public.jobs
  for each row execute function private.push_on_job_change();

drop trigger if exists chat_push_notify on public.chat_messages;
create trigger chat_push_notify
  after insert on public.chat_messages
  for each row execute function private.push_on_chat_insert();

-- ทุก 1 นาที: งานนัดหมายอีก 15 นาทีถึงเวลา / งานล่าช้าเกิน 30 นาที (ใช้เวลาไทย)
--   ล่าช้า = เลยเวลาเริ่ม (เวลานัด หรือเวลาส่งใบงาน) เกิน 30 นาที เหมือนในหน้าเว็บ
create or replace function private.push_queue_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r       record;
  d       jsonb;
  now_ms  bigint := (extract(epoch from now()) * 1000)::bigint;
  v_created bigint;
  v_date  text;
  v_time  text;
  v_sched bigint;
  v_base  bigint;
begin
  for r in
    select id, data::jsonb as d from public.jobs
    where coalesce(data->>'status', '') not in ('งานเสร็จแล้ว', 'ยกเลิกใบงาน')
  loop
    begin
      d := r.d;
      v_created := case when d->>'createdAt' ~ '^\d{1,15}$' then (d->>'createdAt')::bigint end;
      v_sched := null;
      if d->>'category' = 'งานนัดหมาย' and d->>'scheduledTime' ~ '^\d{1,2}:\d{2}' then
        v_time := substring(d->>'scheduledTime' from '^\d{1,2}:\d{2}');
        v_date := nullif(d->>'scheduledDate', '');
        if v_date is null and v_created is not null then
          v_date := to_char(to_timestamp(v_created / 1000.0) at time zone 'Asia/Bangkok', 'YYYY-MM-DD');
        end if;
        if v_date ~ '^\d{4}-\d{1,2}-\d{1,2}$' then
          v_sched := (extract(epoch from ((v_date || ' ' || v_time)::timestamp at time zone 'Asia/Bangkok')) * 1000)::bigint;
        end if;
      end if;

      -- อีก 15 นาทีถึงเวลานัด (เฉพาะงานที่ส่งมาก่อนช่วง 15 นาทีนั้น)
      if v_sched is not null and now_ms >= v_sched - 15 * 60000 and now_ms < v_sched
         and (v_created is null or v_created <= v_sched - 15 * 60000) then
        perform private.push_queue('sched_soon', r.id || ':' || v_sched, '');
      end if;

      -- ล่าช้าเกิน 30 นาที (เฉพาะที่เพิ่งเลย ไม่เกิน 15 นาที กันเด้งงานเก่าค้างทีเดียวเยอะ)
      v_base := coalesce(v_sched, v_created);
      if v_base is not null and now_ms > v_base + 30 * 60000 and now_ms <= v_base + 45 * 60000 then
        perform private.push_queue('overdue', r.id || ':' || v_base, '');
      end if;
    exception when others then
      raise warning 'push_queue_reminders %: %', r.id, sqlerrm;
    end;
  end loop;

  -- ทุกต้นชั่วโมง: ลบประวัติเหตุการณ์เก่ากว่า 3 วัน และบันทึกการรันตั้งเวลาเก่ากว่า 1 วัน
  if extract(minute from now()) = 0 then
    delete from private.push_events where created_at < now() - interval '3 days';
    begin
      delete from cron.job_run_details where end_time < now() - interval '1 day';
    exception when others then
      null;
    end;
  end if;
end;
$$;

-- ตัวส่ง (Edge Function) เรียก: รับเหตุการณ์ไปส่ง (ครั้งเดียว) พร้อมข้อมูลที่ต้องใช้
--   ไม่ส่งรูปภาพออกไป ส่งแค่ข้อความ
create or replace function public.push_take_event(p_event_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e       private.push_events;
  v_job   jsonb;
  v_chat  jsonb;
  v_alert jsonb;
  v_note  jsonb;
  v_subs  jsonb;
  v_n     int;
begin
  update private.push_events set sent_at = now()
  where id = p_event_id and sent_at is null
  returning * into e;
  if not found then
    return null;
  end if;
  if e.kind = 'chat' then
    select jsonb_build_object(
             'sender', data->>'sender', 'role', data->>'role', 'text', data->>'text',
             'hasImage', coalesce(data->>'image', '') <> '', 'timestamp', data->>'timestamp')
      into v_chat
      from public.chat_messages where id = e.ref;
  elsif e.kind = 'followup' then
    select jsonb_build_object(
             'sender', data->>'sender', 'message', data->>'message', 'jobId', data->>'jobId',
             'jobLabel', data->>'jobLabel', 'booth', data->>'booth')
      into v_alert
      from public.system_alerts where id = e.ref;
    select (data::jsonb - 'images' - 'closeImages' - 'notes') || jsonb_build_object('id', id)
      into v_job
      from public.jobs where id = v_alert->>'jobId';
  else
    select (data::jsonb - 'images' - 'closeImages' - 'notes') || jsonb_build_object('id', id)
      into v_job
      from public.jobs where id = split_part(e.ref, ':', 1);
    if e.kind = 'job_note' and split_part(e.ref, ':', 2) ~ '^\d{1,6}$' then
      v_n := split_part(e.ref, ':', 2)::int;
      select jsonb_build_object(
               'sender', n->>'sender', 'text', n->>'text', 'hasImage', coalesce(n->>'image', '') <> '')
        into v_note
        from public.jobs, lateral (select data::jsonb->'notes'->(v_n - 1) as n) x
        where id = split_part(e.ref, ':', 1);
    end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'endpoint', endpoint, 'p256dh', p256dh, 'auth', auth, 'name', user_name, 'role', user_role)), '[]'::jsonb)
    into v_subs
    from private.push_subscriptions;
  return jsonb_build_object(
    'id', e.id, 'kind', e.kind, 'ref', e.ref, 'actor', e.actor,
    'age_ms', (extract(epoch from (now() - e.created_at)) * 1000)::bigint,
    'job', v_job, 'chat', v_chat, 'alert', v_alert, 'note', v_note, 'subs', v_subs,
    'vapid', (select jsonb_build_object(
                'publicKey', max(value) filter (where key = 'push_vapid_public'),
                'privateKey', max(value) filter (where key = 'push_vapid_private'),
                'subject', max(value) filter (where key = 'push_vapid_subject'))
              from private.app_settings));
end;
$$;

-- ตัวส่งเรียก: ลบเครื่องที่เลิกรับแจ้งเตือนไปแล้ว (บริการแจ้งเตือนตอบว่าไม่มีแล้ว)
create or replace function public.push_drop_subscriptions(p_endpoints text[])
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.push_subscriptions where endpoint = any(p_endpoints);
$$;

revoke all on function public.push_take_event(bigint) from public, anon, authenticated;
revoke all on function public.push_drop_subscriptions(text[]) from public, anon, authenticated;
grant execute on function public.push_take_event(bigint) to service_role;
grant execute on function public.push_drop_subscriptions(text[]) to service_role;
revoke all on function private.push_queue(text, text, text) from public, anon, authenticated;
revoke all on function private.push_queue_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'job-tracker-push-reminders') then
    perform cron.unschedule('job-tracker-push-reminders');
  end if;
  perform cron.schedule('job-tracker-push-reminders', '* * * * *', 'select private.push_queue_reminders()');
end $$;

-- ---------------------------------------------------------------------
-- 13) ล็อกอินด้วย LINE บน iPhone (แอปบนหน้าจอโฮม)
--    iPhone ส่งผลการยืนยันของ LINE กลับไปที่ Safari ไม่ใช่แอปบนหน้าจอโฮม
--    หน้า LINE จึงฝาก "ชื่อ + ลิงก์รูปโปรไฟล์" ไว้ที่นี่ด้วยรหัสสุ่มที่แอปสร้าง
--    แล้วแอปมารับไป (รับแล้วลบทันที, ที่ไม่มีใครรับจะถูกลบเองหลัง 15 นาที)
-- ---------------------------------------------------------------------
create table if not exists private.line_handoff (
  token      text primary key,
  name       text not null default '',
  picture    text not null default '',
  created_at timestamptz not null default now()
);

create or replace function public.line_handoff_put(p_token text, p_name text, p_picture text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{20,64}$' then
    return 'invalid';
  end if;
  delete from private.line_handoff where created_at < now() - interval '15 minutes';
  insert into private.line_handoff (token, name, picture)
  values (p_token, left(coalesce(p_name, ''), 100),
          case when coalesce(p_picture, '') ~ '^https://' then left(p_picture, 500) else '' end)
  on conflict (token) do update
    set name = excluded.name, picture = excluded.picture, created_at = now();
  -- กันตารางโต: เก็บไม่เกิน 200 รายการล่าสุด
  delete from private.line_handoff
  where token in (select token from private.line_handoff order by created_at desc offset 200);
  return 'ok';
end;
$$;

create or replace function public.line_handoff_take(p_token text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  delete from private.line_handoff
  where token = p_token and created_at > now() - interval '15 minutes'
  returning jsonb_build_object('name', name, 'picture', picture);
$$;

revoke all on table private.line_handoff from public, anon, authenticated;
revoke all on function public.line_handoff_put(text, text, text) from public;
revoke all on function public.line_handoff_take(text) from public;
grant execute on function public.line_handoff_put(text, text, text) to anon, authenticated;
grant execute on function public.line_handoff_take(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 14) ลบของเก่าที่หน้าเว็บไม่ได้ใช้แล้ว (จากระบบรุ่นแรก) รันซ้ำได้ ไม่แตะใบงาน แชท รูป
--    - ดัชนีซ้ำ (เหลือตัวที่ข้อ 3 สร้าง) และดัชนีของคอลัมน์เก่าที่ไม่เคยถูกใช้
--    - ปุ่มรีเซ็ตแบบเก่า reset_all: ใครก็เรียกได้ ลบทุกอย่างทันที ไม่มีสำเนาสำรอง ไม่ล็อกเมื่อใส่ PIN ผิด
--      (หน้าเว็บใช้ reset_all_workspace_data ในข้อ 7 แทน) พร้อม PIN เก่า (app_secrets) และตัวนับเลขแบบเก่า
--    - ตารางแชทในใบงานแบบเก่า job_chats (แชทในใบงานเก็บอยู่ในใบงานแล้ว)
-- ---------------------------------------------------------------------
drop index if exists public.idx_jobs_created_at;
drop index if exists public.idx_chat_messages_created_at;
drop index if exists public.idx_jobs_status;
drop index if exists public.idx_jobs_ticket_no;
drop index if exists public.idx_jobs_updated_at;
drop index if exists public.idx_chat_messages_job_id;
drop function if exists public.reset_all(text);
drop function if exists public.check_reset_pin(text);
drop function if exists public.next_job_seq(text);
drop table if exists public.app_secrets;
drop table if exists public.job_counters;
drop table if exists public.job_chats;

-- ---------------------------------------------------------------------
-- 15) ใครอ่านแชทแล้วบ้าง (แชททีมและแชทในใบงาน)
--    - หนึ่งแถวต่อหนึ่งคนต่อหนึ่งแชท เก็บแค่ "อ่านถึงไหน" ไม่เก็บทีละข้อความ (ตารางเล็กมาก)
--        thread = 'team'     : upto = เวลาของข้อความล่าสุดที่อ่าน (มิลลิวินาที)
--        thread = id ใบงาน   : upto = จำนวนข้อความในใบงานที่อ่านแล้ว
--        thread = '_since'   : upto = วันที่เริ่มเก็บข้อมูลนี้ (ข้อความก่อนหน้านั้นไม่รู้ว่าใครอ่าน)
--    - หน้าเว็บอ่านตารางได้อย่างเดียว บันทึกได้ผ่านฟังก์ชัน mark_chat_reads เท่านั้น
--    - ไม่เปิด Realtime ให้ตารางนี้ (หน้าเว็บส่งสดกันเองแบบรวมเป็นชุด ประหยัดโควต้า)
-- ---------------------------------------------------------------------
create table if not exists public.chat_reads (
  thread     text   not null,
  name       text   not null,
  role       text   not null default '',
  upto       bigint not null,
  updated_at bigint not null,
  primary key (thread, name)
);
create index if not exists chat_reads_updated_at_idx on public.chat_reads (updated_at desc);

insert into public.chat_reads (thread, name, upto, updated_at)
values ('_since', '', (extract(epoch from clock_timestamp()) * 1000)::bigint, 9007199254740991)
on conflict (thread, name) do nothing;

alter table public.chat_reads enable row level security;
drop policy if exists chat_reads_select on public.chat_reads;
create policy chat_reads_select on public.chat_reads
  for select to anon, authenticated using (true);
revoke all on public.chat_reads from anon, authenticated;
grant select on public.chat_reads to anon, authenticated;
grant all on public.chat_reads to service_role;

create or replace function public.mark_chat_reads(p_name text, p_role text, p_reads jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now  bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if v_name = '' or length(v_name) > 100
     or p_reads is null or jsonb_typeof(p_reads) <> 'object' or length(p_reads::text) > 8000 then
    return 'invalid';
  end if;

  -- เครื่องที่ข้อมูลเก่ากว่าดึงกลับไปเป็น "ยังไม่อ่าน" ไม่ได้ และรับเฉพาะแชททีมกับใบงานที่มีจริง
  insert into public.chat_reads as r (thread, name, role, upto, updated_at)
  select e.key, v_name, left(coalesce(p_role, ''), 60),
         least(trunc(e.value::text::numeric), case when e.key = 'team' then v_now + 86400000 else 10000 end)::bigint,
         v_now
  from (select key, value from jsonb_each(p_reads) where jsonb_typeof(value) = 'number' order by key) e
  where e.value::text::numeric >= 1
    and (e.key = 'team' or exists (select 1 from public.jobs j where j.id = e.key))
  on conflict (thread, name) do update
    set upto = excluded.upto, role = excluded.role, updated_at = excluded.updated_at
    where r.upto < excluded.upto;
  return 'ok';
end;
$$;

revoke all on function public.mark_chat_reads(text, text, jsonb) from public;
grant execute on function public.mark_chat_reads(text, text, jsonb) to anon, authenticated, service_role;

-- ใบงาน/แชททีมถูกลบ (ปุ่มรีเซ็ตระบบ): ลบรายการอ่านของแชทนั้นตามไปด้วย
create or replace function private.forget_chat_reads()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.chat_reads r
  where (r.thread = 'team' and not exists (select 1 from public.chat_messages))
     or (r.thread not in ('team', '_since') and not exists (select 1 from public.jobs j where j.id = r.thread));
  return null;
end;
$$;
revoke all on function private.forget_chat_reads() from public, anon, authenticated;
drop trigger if exists forget_chat_reads on public.jobs;
create trigger forget_chat_reads after delete on public.jobs
  for each statement execute function private.forget_chat_reads();
drop trigger if exists forget_chat_reads on public.chat_messages;
create trigger forget_chat_reads after delete on public.chat_messages
  for each statement execute function private.forget_chat_reads();

-- ---------------------------------------------------------------------
-- 16) แปลนฮอลล์ 3 มิติ
--    หัวหน้า/เจ้าของใส่แปลน (DWG/DXF) กับ Excel ของงาน หน้าเว็บอ่านไฟล์ในเครื่องนั้นเอง ไม่ส่งไฟล์ขึ้นมา
--    ที่เก็บในฐานข้อมูลมีแค่ชื่อบูธ ตำแหน่ง ขนาด และหลุม
--    - event_plans แถว 'plan' คือแปลนที่ใช้อยู่ แถว 'files' คือรายการแบบติดตั้ง/แบบหลุมไฟของแต่ละบูธ
--      ทุกเครื่องอ่านได้อย่างเดียว ตัวรูปของแบบอยู่ใน Storage (bucket job-media) ในแถวเก็บแค่ที่อยู่ไฟล์
--    - private.event_plan_history เก็บแบบร่างของแปลนที่ใช้อยู่ (ไว้แก้ทีหลัง) และแปลนก่อนหน้า 30 วัน
--    - เปิดหน้าตั้งค่าและบันทึกต้องใส่รหัสเดียวกับรีเซ็ต (ตรวจที่ฐานข้อมูล)
--    - รีเซ็ตระบบลบแปลนด้วย (ข้อ 7)
-- ---------------------------------------------------------------------
create table if not exists public.event_plans (
  id         text primary key,
  data       jsonb not null,
  created_at bigint not null
);
alter table public.event_plans drop constraint if exists event_plans_id_check;
alter table public.event_plans add constraint event_plans_id_check check (id in ('plan', 'files'));
alter table public.event_plans enable row level security;
drop policy if exists event_plans_select on public.event_plans;
create policy event_plans_select on public.event_plans for select to anon, authenticated using (true);
revoke all on public.event_plans from anon, authenticated;
grant select on public.event_plans to anon, authenticated;
grant all on public.event_plans to service_role;

create table if not exists private.event_plan_history (
  id       text primary key,                -- รหัสแปลน (data->>'id')
  saved_at timestamptz not null default now(),
  data     jsonb not null,
  draft    jsonb
);
alter table private.event_plan_history enable row level security;
revoke all on private.event_plan_history from public, anon, authenticated;

-- เปิดหน้าตั้งค่า: {"status":"ok","id":รหัสแปลนที่ใช้อยู่|null,"draft":แบบร่าง|null} | {"status":"invalid_pin"|"locked"}
create or replace function public.open_event_plan(p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_check text;
  v_id    text;
  v_draft jsonb;
begin
  v_check := private.pin_check(p_pin);
  if v_check <> 'ok' then
    return jsonb_build_object('status', v_check);
  end if;
  select data->>'id' into v_id from public.event_plans where id = 'plan';
  select draft into v_draft from private.event_plan_history where id = v_id;
  return jsonb_build_object('status', 'ok', 'id', v_id, 'draft', v_draft);
end;
$$;

-- บันทึกแปลน: p_base = รหัสแปลนที่เปิดมาแก้ (null = ตอนนั้นยังไม่มีแปลน) ถ้ามีคนบันทึกไปก่อนแล้วตอบ 'conflict'
-- ผลลัพธ์: 'ok' | 'invalid_pin' | 'locked' | 'invalid' | 'conflict'
create or replace function public.save_event_plan(p_pin text, p_base text, p_plan jsonb, p_draft jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_check text;
  v_now   text;
begin
  v_check := private.pin_check(p_pin);
  if v_check <> 'ok' then
    return v_check;
  end if;

  if jsonb_typeof(p_plan) is distinct from 'object'
     or coalesce(p_plan->>'id', '') !~ '^plan_[a-z0-9_]{1,40}$'
     or jsonb_typeof(p_plan->'ev') is distinct from 'object'
     or jsonb_typeof(p_plan->'ev'->'booths') is distinct from 'array'
     or jsonb_array_length(p_plan->'ev'->'booths') not between 1 and 3000
     or octet_length(p_plan::text) > 1048576
     or (p_draft is not null and (jsonb_typeof(p_draft) <> 'object' or octet_length(p_draft::text) > 2097152)) then
    return 'invalid';
  end if;

  perform pg_advisory_xact_lock(hashtext('event_plans')); -- สองเครื่องกดบันทึกพร้อมกัน ให้ทำทีละเครื่อง
  select data->>'id' into v_now from public.event_plans where id = 'plan';
  if v_now = p_plan->>'id' then
    return 'ok'; -- เน็ตหลุดตอนรอคำตอบแล้วส่งซ้ำ: บันทึกไปแล้ว
  end if;
  if v_now is distinct from p_base then
    return 'conflict';
  end if;

  insert into private.event_plan_history (id, data, draft) values (p_plan->>'id', p_plan, p_draft)
  on conflict (id) do update set data = excluded.data, draft = excluded.draft, saved_at = now(); -- เคยบันทึกแล้วรีเซ็ตไป ส่งซ้ำอีกครั้ง
  insert into public.event_plans (id, data, created_at)
  values ('plan', p_plan, (extract(epoch from now()) * 1000)::bigint)
  on conflict (id) do update set data = excluded.data, created_at = excluded.created_at;
  delete from private.event_plan_history
  where saved_at < now() - interval '30 days' and id <> p_plan->>'id';
  return 'ok';
end;
$$;

revoke all on function public.open_event_plan(text) from public;
revoke all on function public.save_event_plan(text, text, jsonb, jsonb) from public;
grant execute on function public.open_event_plan(text) to anon, authenticated, service_role;
grant execute on function public.save_event_plan(text, text, jsonb, jsonb) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 12) ตรวจผล
-- ---------------------------------------------------------------------
do $$
declare
  t text;
  problems text := '';
begin
  foreach t in array array['jobs', 'chat_messages', 'online_users', 'system_alerts'] loop
    if not (select relrowsecurity from pg_class where oid = format('public.%I', t)::regclass) then
      problems := problems || format(' [%s: RLS ไม่ได้เปิด]', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t) then
      problems := problems || format(' [%s: ไม่มี policy]', t);
    end if;
    if not (
      (select puballtables from pg_publication where pubname = 'supabase_realtime')
      or exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t)
    ) then
      problems := problems || format(' [%s: ไม่ได้เปิด realtime]', t);
    end if;
  end loop;

  if not (select relrowsecurity from pg_class where oid = 'public.event_plans'::regclass) then
    problems := problems || ' [event_plans: RLS ไม่ได้เปิด]';
  end if;

  if problems <> '' then
    raise exception 'ตั้งค่าไม่ครบ:%', problems;
  end if;
end $$;

-- ให้ Data API (PostgREST) โหลดรายชื่อฟังก์ชันและสิทธิ์ใหม่ทันที
notify pgrst, 'reload schema';

commit;

-- สรุปผล (แสดงเป็นตารางในแท็บ Results)
select
  c.relname                                         as "ตาราง",
  c.relrowsecurity                                  as "เปิด RLS",
  (select count(*) from pg_policies p
    where p.schemaname = 'public' and p.tablename = c.relname) as "จำนวน policy",
  exists (select 1 from pg_publication_tables r
    where r.pubname = 'supabase_realtime' and r.schemaname = 'public' and r.tablename = c.relname)
  or coalesce((select puballtables from pg_publication where pubname = 'supabase_realtime'), false)
                                                    as "เปิด Realtime",
  pg_size_pretty(pg_total_relation_size(c.oid))     as "ขนาด"
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('jobs', 'chat_messages', 'online_users', 'system_alerts')
order by c.relname;
