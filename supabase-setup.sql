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
--    2. เติม created_at ที่ว่าง (รองรับทั้งแบบวันเวลาและแบบตัวเลข) และสร้าง index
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

-- กรณีตารางมีอยู่แล้ว (เช่น สร้างเองจาก Table Editor) ปรับให้ครบโดยไม่เปลี่ยนชนิดคอลัมน์เดิม
--   created_at รองรับทั้งแบบวันเวลา (timestamptz) และแบบตัวเลข (bigint เวลาเป็นมิลลิวินาทีหรือวินาที)
--   หน้าเว็บใช้ created_at แค่เรียงลำดับ ล่าสุดก่อน แถวที่ created_at ว่างจะเรียงผิดที่
--   จึงเติมให้จากเวลาในข้อมูลเอง (createdAt ของใบงาน, timestamp ของแชท)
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
-- 2) index ให้โหลดรายการล่าสุดเร็ว (ใช้ได้กับ created_at ทุกชนิด)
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
-- 5) ฟังก์ชันรีเซ็ตระบบ (ปุ่ม "รีเซ็ตระบบ" ในหน้าเว็บเรียกใช้)
--    ล้างใบงาน แชททีม และการแจ้งเตือนทั้งหมด
--    ใช้ DELETE ... WHERE true (ไม่ใช้ TRUNCATE เพราะต้องล็อกทั้งตาราง
--    จึงอาจรอนานจนหมดเวลาขณะมีคนใช้งาน และ realtime ไม่ส่งสัญญาณให้)
--    ทุกเครื่องได้รับการลบผ่าน realtime และสัญญาณรีเซ็ตจากหน้าเว็บ
--    พื้นที่ดิสก์จะถูกคืนโดย autovacuum ของ Supabase เอง
-- ---------------------------------------------------------------------
drop function if exists public.reset_all_workspace_data();

create function public.reset_all_workspace_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.system_alerts where true;
  delete from public.chat_messages where true;
  delete from public.jobs where true;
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
