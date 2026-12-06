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
--      (ยกเว้นงานล้างข้อมูลอัตโนมัติในข้อ 7 ซึ่งลบเฉพาะ "การแจ้งเตือน
--       ที่เก่ากว่า 2 วัน" และ "รายชื่อคนออนไลน์ที่หายไปเกิน 1 วัน"
--       ซึ่งหน้าเว็บไม่ได้ใช้แล้ว และจะทำงานก็ต่อเมื่อเปิด pg_cron ไว้)
--    - ทุกอย่างอยู่ใน transaction เดียว ถ้ามีขั้นไหนผิดพลาด
--      จะยกเลิกทั้งหมด ฐานข้อมูลกลับเป็นเหมือนก่อนรัน
--
--  สิ่งที่ไฟล์นี้ทำ
--    1. สร้าง/ปรับตาราง jobs, chat_messages, online_users, system_alerts
--    2. เติม created_at ที่ว่าง และสร้าง index ให้โหลดรายการเร็ว
--    3. ล้าง RLS policy เก่าของ 4 ตารางนี้ แล้วตั้งใหม่ให้เปิดเฉพาะ
--       สิ่งที่หน้าเว็บใช้จริง
--    4. ตั้งสิทธิ์ (GRANT) ให้ตรงกับ policy
--    5. สร้างฟังก์ชัน reset_all_workspace_data() สำหรับปุ่มรีเซ็ตระบบ
--    6. เปิด Realtime ให้ 4 ตาราง
--    7. (ถ้ามี pg_cron) ตั้งงานล้างข้อมูลขยะอัตโนมัติทุกคืน
--    8. ตรวจผลและแสดงสรุปท้ายไฟล์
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

create table if not exists public.system_alerts (
  id         text primary key,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- กรณีตารางมีอยู่แล้วแต่สร้างไว้ไม่ครบ: เติมคอลัมน์และค่าเริ่มต้นที่ขาด
do $$
declare
  t text;
  null_count bigint;
begin
  foreach t in array array['jobs', 'chat_messages', 'online_users', 'system_alerts'] loop
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = t and column_name = 'data') then
      execute format('alter table public.%I add column data jsonb', t);
    end if;
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = t and column_name = 'created_at') then
      execute format('alter table public.%I add column created_at timestamptz', t);
    end if;
    execute format('alter table public.%I alter column data set default %L::jsonb', t, '{}');
    execute format('alter table public.%I alter column created_at set default now()', t);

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
-- 2) created_at และ index
--    หน้าเว็บเรียงใบงาน/แชทด้วย created_at ล่าสุดก่อน
--    ถ้า created_at ว่าง แถวนั้นจะเรียงผิดที่ จึงเติมจากเวลาในข้อมูลเอง
-- ---------------------------------------------------------------------
update public.jobs
set created_at = coalesce(
  case when data->>'createdAt' ~ '^\d{10,13}$'
       then to_timestamp((data->>'createdAt')::bigint / 1000.0) end,
  now())
where created_at is null;

update public.chat_messages
set created_at = coalesce(
  case when data->>'timestamp' ~ '^\d{10,13}$'
       then to_timestamp((data->>'timestamp')::bigint / 1000.0) end,
  now())
where created_at is null;

update public.online_users  set created_at = now() where created_at is null;
update public.system_alerts set created_at = now() where created_at is null;

alter table public.jobs          alter column created_at set not null;
alter table public.chat_messages alter column created_at set not null;
alter table public.online_users  alter column created_at set not null;
alter table public.system_alerts alter column created_at set not null;

create index if not exists jobs_created_at_idx          on public.jobs (created_at desc);
create index if not exists chat_messages_created_at_idx on public.chat_messages (created_at desc);
create index if not exists system_alerts_created_at_idx on public.system_alerts (created_at);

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
  for insert to anon, authenticated with check (jsonb_typeof(data) = 'object');
create policy jobs_update on public.jobs
  for update to anon, authenticated using (true) with check (jsonb_typeof(data) = 'object');

-- chat_messages
create policy chat_messages_select on public.chat_messages
  for select to anon, authenticated using (true);
create policy chat_messages_insert on public.chat_messages
  for insert to anon, authenticated with check (jsonb_typeof(data) = 'object');

-- system_alerts
create policy system_alerts_select on public.system_alerts
  for select to anon, authenticated using (true);
create policy system_alerts_insert on public.system_alerts
  for insert to anon, authenticated with check (jsonb_typeof(data) = 'object');

-- online_users
create policy online_users_select on public.online_users
  for select to anon, authenticated using (true);
create policy online_users_insert on public.online_users
  for insert to anon, authenticated with check (jsonb_typeof(data) = 'object');
create policy online_users_update on public.online_users
  for update to anon, authenticated using (true) with check (jsonb_typeof(data) = 'object');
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
-- 5) ฟังก์ชันรีเซ็ตระบบ (ปุ่ม "รีเซ็ตระบบ" ในหน้าเว็บเรียกใช้)
--    ล้างใบงาน แชททีม และการแจ้งเตือนทั้งหมด
--    ใช้ TRUNCATE: เร็ว และคืนพื้นที่ดิสก์ทันที
--    หน้าเว็บทุกเครื่องได้รับสัญญาณรีเซ็ตผ่าน realtime broadcast เอง
-- ---------------------------------------------------------------------
drop function if exists public.reset_all_workspace_data();

create function public.reset_all_workspace_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  truncate table public.jobs, public.chat_messages, public.system_alerts;
end;
$$;

revoke all on function public.reset_all_workspace_data() from public;
grant execute on function public.reset_all_workspace_data() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6) Realtime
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
-- 7) ล้างข้อมูลขยะอัตโนมัติ (ไม่บังคับ)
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
  cutoff_ms bigint := (extract(epoch from now()) * 1000)::bigint - 86400000;
begin
  delete from public.system_alerts
  where created_at < now() - interval '2 days';

  delete from public.online_users
  where case when data->>'lastSeen' ~ '^\d{1,15}$'
             then (data->>'lastSeen')::bigint < cutoff_ms
             else created_at < now() - interval '1 day' end;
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
-- 8) ตรวจผล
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

  if problems <> '' then
    raise exception 'ตั้งค่าไม่ครบ:%', problems;
  end if;
end $$;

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
