-- =========================================================
-- ALAWA — skema database Supabase (satu database untuk semua toko)
-- Jalankan di Supabase: SQL Editor -> New query -> tempel semua -> Run.
-- Aman dijalankan ulang (memakai "if not exists" / "or replace").
--
-- Hemat egress:
--   * pembeli membaca katalog dari GitHub Pages (bukan dari Supabase);
--   * dashboard hanya mengambil baris yang berubah (kolom rev);
--   * foto tidak disimpan di sini.
-- =========================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- Tabel ----------
create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'extra' check (kind in ('main', 'trial', 'extra')),
  settings jsonb not null default '{}'::jsonb,   -- profil toko (publik)
  meta jsonb not null default '{}'::jsonb,       -- kategori, kategori biaya, nomor urut pesanan
  rev timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index if not exists stores_one_main on public.stores (kind) where kind = 'main';
create unique index if not exists stores_one_trial on public.stores (kind) where kind = 'trial';

-- rahasia toko (token GitHub, kunci pesanan online): hanya owner & admin
create table if not exists public.store_secrets (
  store_id uuid primary key references public.stores (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  rev timestamptz not null default now()
);

create table if not exists public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  username text not null,
  name text not null default '',
  role text not null check (role in ('owner', 'admin', 'staff')),
  created_at timestamptz not null default now()
);
create unique index if not exists members_username on public.members (lower(username));
create index if not exists members_store on public.members (store_id);

-- semua isi toko: satu baris per produk / pesanan / pengeluaran / dst.
create table if not exists public.records (
  store_id uuid not null references public.stores (id) on delete cascade,
  kind text not null check (kind in ('products', 'orders', 'expenses', 'incomes', 'stockMoves', 'resellers', 'activity')),
  id text not null,
  data jsonb,
  deleted boolean not null default false,
  rev timestamptz not null default now(),
  primary key (store_id, kind, id)
);
create index if not exists records_rev on public.records (store_id, rev);

-- hash password lama (sebelum pindah ke Supabase); dipakai sekali saat login pertama lalu dihapus
create table if not exists public.legacy_passwords (
  user_id uuid primary key references auth.users (id) on delete cascade,
  sha text not null
);

-- ---------- rev = waktu server setiap kali baris berubah ----------
create or replace function public.touch_rev() returns trigger language plpgsql as $$
begin new.rev := clock_timestamp(); return new; end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records for each row execute function public.touch_rev();
drop trigger if exists stores_touch on public.stores;
create trigger stores_touch before insert or update on public.stores for each row execute function public.touch_rev();
drop trigger if exists secrets_touch on public.store_secrets;
create trigger secrets_touch before insert or update on public.store_secrets for each row execute function public.touch_rev();

-- ---------- Helper hak akses ----------
create or replace function public.my_store() returns uuid language sql stable security definer set search_path = public as $$
  select store_id from members where user_id = auth.uid() $$;
create or replace function public.my_role() returns text language sql stable security definer set search_path = public as $$
  select role from members where user_id = auth.uid() $$;
create or replace function public.is_main_owner() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m join stores s on s.id = m.store_id
                 where m.user_id = auth.uid() and m.role = 'owner' and s.kind = 'main') $$;
-- admin: produk & pesanan (stok ikut pesanan, mitra dari Google Sheet), tanpa keuangan & tanpa hapus
-- staff: hanya stok/produk, pesanan (status) & catatan aktivitas; hapus hanya owner
create or replace function public.can_write(p_kind text, p_deleted boolean) returns boolean language sql stable security definer set search_path = public as $$
  select case my_role()
    when 'owner' then true
    when 'admin' then p_kind in ('products', 'orders', 'stockMoves', 'resellers', 'activity') and (not p_deleted or p_kind = 'activity')
    when 'staff' then p_kind in ('products', 'orders', 'stockMoves', 'activity') and (not p_deleted or p_kind = 'activity')
    else false end $$;

-- ---------- Row Level Security ----------
alter table public.stores enable row level security;
alter table public.store_secrets enable row level security;
alter table public.members enable row level security;
alter table public.records enable row level security;
alter table public.legacy_passwords enable row level security;  -- tanpa policy = tidak bisa dibaca siapa pun

drop policy if exists stores_select on public.stores;
create policy stores_select on public.stores for select to authenticated using (id = my_store());
drop policy if exists stores_update on public.stores;
create policy stores_update on public.stores for update to authenticated
  using (id = my_store() and my_role() in ('owner', 'admin')) with check (id = my_store());

drop policy if exists secrets_select on public.store_secrets;
create policy secrets_select on public.store_secrets for select to authenticated using (store_id = my_store() and my_role() in ('owner', 'admin'));
drop policy if exists secrets_insert on public.store_secrets;
create policy secrets_insert on public.store_secrets for insert to authenticated with check (store_id = my_store() and my_role() in ('owner', 'admin'));
drop policy if exists secrets_update on public.store_secrets;
create policy secrets_update on public.store_secrets for update to authenticated
  using (store_id = my_store() and my_role() in ('owner', 'admin')) with check (store_id = my_store());

drop policy if exists members_select on public.members;
create policy members_select on public.members for select to authenticated using (store_id = my_store());

drop policy if exists records_select on public.records;
create policy records_select on public.records for select to authenticated using (store_id = my_store());
drop policy if exists records_insert on public.records;
create policy records_insert on public.records for insert to authenticated with check (store_id = my_store() and can_write(kind, deleted));
drop policy if exists records_update on public.records;
create policy records_update on public.records for update to authenticated
  using (store_id = my_store()) with check (store_id = my_store() and can_write(kind, deleted));

-- ---------- Akun (dibuat lewat fungsi, bukan pendaftaran bebas) ----------
create or replace function public._new_auth_user(p_password text) returns uuid
language plpgsql security definer set search_path = public, extensions, auth as $$
declare v uuid := gen_random_uuid(); v_email text := v::text || '@alawa.local';
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v, 'authenticated', 'authenticated', v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v, v::text, jsonb_build_object('sub', v::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  return v;
end $$;

create or replace function public._check_username(p_username text, p_except uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_username), '') = '' then raise exception 'Username wajib diisi'; end if;
  if exists (select 1 from members where lower(username) = lower(trim(p_username)) and user_id is distinct from p_except) then
    raise exception 'Username sudah dipakai';
  end if;
end $$;

-- username -> email login (dipanggil sebelum login)
create or replace function public.login_email(p_username text) returns text
language sql stable security definer set search_path = public, auth as $$
  select u.email from members m join auth.users u on u.id = m.user_id where lower(m.username) = lower(trim(p_username)) $$;

-- login pertama akun lama: cocokkan hash lama, lalu jadikan password Supabase
create or replace function public.claim_legacy(p_username text, p_password text) returns boolean
language plpgsql security definer set search_path = public, extensions, auth as $$
declare v uuid;
begin
  select l.user_id into v from legacy_passwords l join members m on m.user_id = l.user_id
   where lower(m.username) = lower(trim(p_username))
     and l.sha = encode(extensions.digest('alawa::' || p_password, 'sha256'), 'hex');
  if v is null then return false; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = v;
  delete from legacy_passwords where user_id = v;
  return true;
end $$;

-- pertama kali: buat toko utama + akun owner (hanya bisa sekali)
create or replace function public.setup_main(p_name text, p_username text, p_password text, p_settings jsonb default '{}'::jsonb, p_meta jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_store uuid; v_user uuid;
begin
  if exists (select 1 from stores where kind = 'main') then raise exception 'Toko utama sudah ada'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'Password minimal 6 karakter'; end if;
  perform _check_username(p_username);
  insert into stores (kind, settings, meta) values ('main', coalesce(p_settings, '{}'::jsonb), coalesce(p_meta, '{}'::jsonb)) returning id into v_store;
  v_user := _new_auth_user(p_password);
  insert into members (user_id, store_id, username, name, role) values (v_user, v_store, trim(p_username), trim(p_name), 'owner');
  return v_store;
end $$;

create or replace function public._can_manage(p_store uuid) returns boolean language sql stable security definer set search_path = public as $$
  select is_main_owner() or (my_role() = 'owner' and my_store() = p_store) $$;

-- tambah akun. p_new_store = true + role owner -> toko baru yang kosong (profil & kategori disalin)
create or replace function public.create_member(p_name text, p_username text, p_password text, p_role text, p_new_store boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_store uuid := my_store(); v_user uuid; s stores%rowtype;
begin
  if my_role() is distinct from 'owner' then raise exception 'Hanya owner yang bisa menambah akun'; end if;
  if p_role not in ('owner', 'admin', 'staff') then raise exception 'Peran tidak dikenal'; end if;
  -- toko mitra: hanya 1 owner (tidak bisa membuat owner / toko baru)
  if p_role = 'owner' and coalesce((select settings ->> 'partnerStore' from stores where id = v_store), '') = 'true' then raise exception 'Akun mitra hanya boleh punya 1 owner'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'Password minimal 6 karakter'; end if;
  perform _check_username(p_username);
  if p_new_store and p_role = 'owner' then
    select * into s from stores where id = v_store;
    insert into stores (kind, settings, meta)
    values ('extra', (s.settings - 'shareSlug' - 'orderApi' - 'orderApiOwn' - 'partnerNext') || case when s.settings ? 'partnerNext' then '{"partnerStore": true}'::jsonb else '{}'::jsonb end, jsonb_build_object('categories', coalesce(s.meta -> 'categories', '[]'::jsonb), 'expenseCategories', coalesce(s.meta -> 'expenseCategories', '[]'::jsonb), 'orderSeq', 1))
    returning id into v_store;
  end if;
  v_user := _new_auth_user(p_password);
  insert into members (user_id, store_id, username, name, role) values (v_user, v_store, trim(p_username), trim(p_name), p_role);
  return v_user;
end $$;

-- ubah akun (nama / username / peran / password). Diri sendiri: nama & password.
create or replace function public.update_member(p_user uuid, p_name text default null, p_username text default null, p_role text default null, p_password text default null)
returns void language plpgsql security definer set search_path = public, extensions, auth as $$
declare m members%rowtype;
begin
  select * into m from members where user_id = p_user;
  if not found then raise exception 'Akun tidak ditemukan'; end if;
  if not (_can_manage(m.store_id) or (p_user = auth.uid() and p_username is null and p_role is null)) then raise exception 'Tidak punya akses'; end if;
  if p_username is not null then perform _check_username(p_username, p_user); end if;
  if p_role is not null and p_role not in ('owner', 'admin', 'staff') then raise exception 'Peran tidak dikenal'; end if;
  if p_role = 'owner' and m.role <> 'owner' and coalesce((select settings ->> 'partnerStore' from stores where id = m.store_id), '') = 'true' then raise exception 'Akun mitra hanya boleh punya 1 owner'; end if;
  update members set name = coalesce(trim(p_name), name), username = coalesce(trim(p_username), username), role = coalesce(p_role, role) where user_id = p_user;
  if p_password is not null then
    if length(p_password) < 6 then raise exception 'Password minimal 6 karakter'; end if;
    update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = p_user;
    delete from legacy_passwords where user_id = p_user;
  end if;
end $$;

-- owner toko utama: pindahkan akun admin / staff gudang ke toko (owner) lain
create or replace function public.move_member(p_user uuid, p_store uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m members%rowtype;
begin
  if not is_main_owner() then raise exception 'Hanya owner toko utama'; end if;
  select * into m from members where user_id = p_user;
  if not found then raise exception 'Akun tidak ditemukan'; end if;
  if m.role = 'owner' then raise exception 'Akun owner tidak bisa dipindah'; end if;
  if not exists (select 1 from stores where id = p_store) then raise exception 'Toko tidak ditemukan'; end if;
  update members set store_id = p_store where user_id = p_user;
end $$;

-- hapus akun; toko tambahan tanpa owner ikut terhapus
create or replace function public.delete_member(p_user uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
declare m members%rowtype; k text;
begin
  select * into m from members where user_id = p_user;
  if not found then return; end if;
  if p_user = auth.uid() then raise exception 'Tidak bisa menghapus akun sendiri'; end if;
  if not _can_manage(m.store_id) then raise exception 'Tidak punya akses'; end if;
  delete from auth.users where id = p_user;
  select kind into k from stores where id = m.store_id;
  if k <> 'main' and not exists (select 1 from members where store_id = m.store_id and role = 'owner') then
    delete from stores where id = m.store_id;
  end if;
end $$;

-- owner toko utama: daftar toko lain beserta akunnya (tabel Pengguna)
create or replace function public.list_other_stores() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'kind', s.kind,
    'partner', coalesce(s.settings ->> 'partnerStore', s.settings ->> 'partnerNext', '') = 'true',
    'users', (select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'name', m.name, 'username', m.username, 'role', m.role) order by m.created_at), '[]'::jsonb) from members m where m.store_id = s.id),
    'products', (select count(*) from records r where r.store_id = s.id and r.kind = 'products' and not r.deleted),
    'orders', (select count(*) from records r where r.store_id = s.id and r.kind = 'orders' and not r.deleted)
  ) order by s.created_at), '[]'::jsonb)
  from stores s where is_main_owner() and s.kind <> 'main' $$;

-- toko lain memakai koneksi GitHub toko utama untuk link katalognya (owner saja)
create or replace function public.main_github() returns jsonb
language sql stable security definer set search_path = public as $$
  select x.data -> 'github' from store_secrets x join stores s on s.id = x.store_id
   where s.kind = 'main' and my_role() = 'owner' $$;

-- nomor urut pesanan berikutnya (atomik: dua admin bersamaan tidak dapat nomor sama)
create or replace function public.next_order_seq() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if my_role() not in ('owner', 'admin') then raise exception 'Tidak punya akses'; end if;
  update stores set meta = jsonb_set(meta, '{orderSeq}', to_jsonb(coalesce((meta ->> 'orderSeq')::int, 1) + 1))
   where id = my_store() returning (meta ->> 'orderSeq')::int - 1 into n;
  return n;
end $$;

-- ---------- Pindah data dari browser (sekali, oleh owner toko utama) ----------
create or replace function public.import_store(p_kind text, p_settings jsonb, p_meta jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not is_main_owner() then raise exception 'Hanya owner toko utama'; end if;
  if p_kind not in ('trial', 'extra') then raise exception 'Jenis toko tidak dikenal'; end if;
  if p_kind = 'trial' then select id into v from stores where kind = 'trial'; end if;
  if v is null then insert into stores (kind, settings, meta) values (p_kind, p_settings, p_meta) returning id into v; end if;
  return v;
end $$;

create or replace function public.import_member(p_store uuid, p_name text, p_username text, p_role text, p_sha text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not is_main_owner() then raise exception 'Hanya owner toko utama'; end if;
  if exists (select 1 from members where lower(username) = lower(trim(p_username))) then return null; end if;
  v := _new_auth_user(encode(extensions.gen_random_bytes(18), 'base64'));
  insert into members (user_id, store_id, username, name, role) values (v, p_store, trim(p_username), trim(p_name), p_role);
  insert into legacy_passwords (user_id, sha) values (v, p_sha);
  return v;
end $$;

create or replace function public.import_records(p_store uuid, p_rows jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_main_owner() then raise exception 'Hanya owner toko utama'; end if;
  insert into records (store_id, kind, id, data)
  select p_store, r ->> 'kind', r ->> 'id', r -> 'data' from jsonb_array_elements(p_rows) r
  on conflict (store_id, kind, id) do update set data = excluded.data, deleted = false;
end $$;

-- ---------- Izin tabel (project baru tidak memberi izin otomatis) ----------
-- Tetap dibatasi Row Level Security di atas; anon (belum login) tidak dapat akses tabel.
grant usage on schema public to anon, authenticated;
revoke all on public.stores, public.store_secrets, public.members, public.records, public.legacy_passwords from anon;
grant select, update on public.stores to authenticated;
grant select, insert, update on public.store_secrets to authenticated;
grant select on public.members to authenticated;
grant select, insert, update on public.records to authenticated;
revoke all on public.legacy_passwords from authenticated;

-- ---------- Hak menjalankan fungsi ----------
revoke all on function public._new_auth_user(text) from public, anon, authenticated;
revoke all on function public._check_username(text, uuid) from public, anon, authenticated;
revoke all on function public.touch_rev() from public, anon, authenticated;
grant execute on function public.login_email(text) to anon, authenticated;
grant execute on function public.claim_legacy(text, text) to anon, authenticated;
grant execute on function public.setup_main(text, text, text, jsonb, jsonb) to anon, authenticated;
revoke all on function public.create_member(text, text, text, text, boolean) from public, anon;
grant execute on function public.create_member(text, text, text, text, boolean) to authenticated;
revoke all on function public.update_member(uuid, text, text, text, text) from public, anon;
grant execute on function public.update_member(uuid, text, text, text, text) to authenticated;
revoke all on function public.move_member(uuid, uuid) from public, anon;
grant execute on function public.move_member(uuid, uuid) to authenticated;
revoke all on function public.delete_member(uuid) from public, anon;
grant execute on function public.delete_member(uuid) to authenticated;
revoke all on function public.list_other_stores() from public, anon;
grant execute on function public.list_other_stores() to authenticated;
revoke all on function public.main_github() from public, anon;
grant execute on function public.main_github() to authenticated;
revoke all on function public.next_order_seq() from public, anon;
grant execute on function public.next_order_seq() to authenticated;
revoke all on function public.import_store(text, jsonb, jsonb) from public, anon;
grant execute on function public.import_store(text, jsonb, jsonb) to authenticated;
revoke all on function public.import_member(uuid, text, text, text, text) from public, anon;
grant execute on function public.import_member(uuid, text, text, text, text) to authenticated;
revoke all on function public.import_records(uuid, jsonb) from public, anon;
grant execute on function public.import_records(uuid, jsonb) to authenticated;

-- fungsi sementara untuk pengujian dihapus (tidak ada fungsi penghapus data di database)
drop function if exists public.dev_wipe(text);

-- ---------- Pesanan online tanpa Google Sheet + bukti bayar ke Google Drive brand ----------
-- Diisi & dibaca HANYA oleh Edge Function "drive" (supabase/functions/drive). Tanpa policy = tidak bisa
-- dibaca lewat website / login biasa; token Google tiap brand tidak pernah keluar dari server.
create table if not exists public.web_stores (
  store_id uuid primary key references public.stores (id) on delete cascade,
  order_key text not null,
  seq int not null default 0
);
create table if not exists public.web_orders (
  "row" bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id) on delete cascade,
  kind text not null default 'order' check (kind in ('order', 'partner')),
  code text,
  data jsonb not null,
  status text not null default 'Pending',
  payment text not null default 'Belum Bayar',
  courier text not null default '',
  resi text not null default '',
  proof text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists web_orders_code on public.web_orders (store_id, code) where code is not null;
create index if not exists web_orders_store on public.web_orders (store_id, kind, "row");
create table if not exists public.drive_links (
  store_id uuid primary key references public.stores (id) on delete cascade,
  email text not null default '',
  refresh_token text not null,
  folder_id text not null default '',
  created_at timestamptz not null default now()
);
alter table public.web_stores enable row level security;
alter table public.web_orders enable row level security;
alter table public.drive_links enable row level security;

-- nomor urut WEB-0001 per toko (atomik)
create or replace function public.web_next_seq(p_store uuid) returns int
language sql security definer set search_path = public as $$
  insert into web_stores (store_id, order_key, seq) values (p_store, encode(extensions.gen_random_bytes(20), 'hex'), 1)
  on conflict (store_id) do update set seq = web_stores.seq + 1
  returning seq $$;
revoke all on function public.web_next_seq(uuid) from public, anon, authenticated;
