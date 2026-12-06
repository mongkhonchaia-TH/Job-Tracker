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
--   11. ตรวจผลและแสดงสรุปท้ายไฟล์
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
--    - ล้างใบงาน แชททีม การแจ้งเตือน และเริ่มนับเลขใบงานใหม่ที่ 1
--    ผลลัพธ์: 'ok' | 'invalid_pin' | 'locked'
--
--    ** กู้คืนใบงานและแชทจากการรีเซ็ตครั้งล่าสุด ** (รันใน SQL Editor):
--      select private.restore_last_reset();
--    (ได้ข้อมูลกลับมาพร้อมเลขใบงานเดิม แล้วกดรีเฟรชหน้าเว็บ)
-- ---------------------------------------------------------------------
drop function if exists public.reset_all_workspace_data();
drop function if exists public.reset_all_workspace_data(text);

create function public.reset_all_workspace_data(p_pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pin   text;
  v_fails integer;
  v_now   timestamptz := now();
begin
  select count(*) into v_fails
  from private.reset_attempts
  where not ok and at > v_now - interval '10 minutes';
  if v_fails >= 5 then
    return 'locked';
  end if;

  select value into v_pin from private.app_settings where key = 'reset_pin';
  if v_pin is null or p_pin is distinct from v_pin then
    insert into private.reset_attempts (ok) values (false);
    return 'invalid_pin';
  end if;

  insert into private.reset_archive (reset_at, table_name, row_data)
  select v_now, 'jobs', to_jsonb(j) from public.jobs j;
  insert into private.reset_archive (reset_at, table_name, row_data)
  select v_now, 'chat_messages', to_jsonb(m) from public.chat_messages m;

  delete from public.system_alerts where true;
  delete from public.chat_messages where true;
  delete from public.jobs where true;
  delete from private.job_counters where true;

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
-- 11) ตรวจผล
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
