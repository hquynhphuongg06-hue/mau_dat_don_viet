-- PINK ORDER: chạy toàn bộ script này trong Supabase SQL Editor.
-- Tắt đăng ký công khai (Authentication > Settings) và tự tạo tài khoản admin trong Dashboard.

create extension if not exists pgcrypto;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  main_text text not null,
  sub_text text default '',
  ink_color text not null,
  mix_color text not null default 'Không mix màu',
  trim boolean not null default false,
  paper_color text not null,
  due_date date not null,
  notes text default '',
  created_at timestamptz not null default now(),
  completed boolean not null default false,
  main_word_count integer not null default 0,
  main_price integer not null default 0,
  trim_price integer not null default 0,
  rush_price integer not null default 0,
  total_price integer not null default 0
);

alter table public.orders
  add column if not exists exclusive_background boolean not null default false;

-- Đơn đã hoàn thành trước khi cập nhật được xem là đã xác nhận.
alter table public.orders add column if not exists confirmed boolean;
update public.orders set confirmed = completed where confirmed is null;
alter table public.orders alter column confirmed set default false;
alter table public.orders alter column confirmed set not null;

-- Giá được tính lại ở database, không tin giá do trình duyệt gửi lên.
create or replace function public.calculate_order_price()
returns trigger
language plpgsql
as $$
declare
  characters integer;
  words integer;
  cleaned_text text;
  whitespace constant text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
  base_price integer;
  trim_fee integer;
  exclusive_fee integer;
  mix_fee integer := 0;
  mix_colors text[];
  allowed_mix_colors constant text[] := array[
    'Đen','Đỏ','Vàng','Tím','Xanh lá','Xanh biển','Xám','Hồng','Bạc kim','Cam','Trắng','Nâu'
  ];
  rush_fee integer := 0;
  days_left integer;
  hours_left numeric;
  deadline timestamptz;
  placed_at timestamptz;
  recalculate_rush boolean := true;
begin
  -- Dùng lại giá chữ chính của đơn cũ nếu admin chỉ đổi tùy chọn khác.
  if tg_op = 'UPDATE' then
    if new.main_text is not distinct from old.main_text then
      characters := old.main_word_count;
      base_price := old.main_price;
    end if;
  end if;

  if base_price is null then
    cleaned_text := normalize(btrim(new.main_text, whitespace), NFC);
    characters := char_length(cleaned_text);
    if characters = 0 then
      raise exception 'Text chính cần có ít nhất một ký tự';
    end if;
    words := cardinality(regexp_split_to_array(cleaned_text, '[' || whitespace || ']+'));
    if words > 4 then
      raise exception 'Text chính từ 5 chữ trở lên cần liên hệ shop để báo giá';
    elsif words > 1 then
      base_price := 20000 + words * 5000;
    elsif characters <= 3 then
      base_price := 13000;
    else
      base_price := 18000 + greatest(0, characters - 6) * 800;
    end if;
  end if;

  if new.mix_color not in ('Không mix màu', 'gradient') then
    mix_colors := string_to_array(new.mix_color, ', ');
    if cardinality(mix_colors) = 0 or not (mix_colors <@ allowed_mix_colors) then
      raise exception 'Màu mix không hợp lệ';
    end if;
    select count(distinct color)::integer * 5000 into mix_fee
    from unnest(mix_colors) as mix(color);
  end if;

  exclusive_fee := case when new.exclusive_background then 15000 else 0 end;
  trim_fee := case when new.trim then 7000 else 0 end;
  if tg_op = 'UPDATE' then
    rush_fee := old.rush_price;
    recalculate_rush := (new.due_date, new.created_at) is distinct from (old.due_date, old.created_at);
    if new.trim is not distinct from old.trim then
      trim_fee := old.trim_price;
    end if;
    if new.mix_color is not distinct from old.mix_color then
      mix_fee := old.total_price - old.main_price - old.trim_price - old.rush_price
        - case when old.exclusive_background then 15000 else 0 end;
    end if;
  end if;

  if recalculate_rush then
    placed_at := new.created_at;
    days_left := new.due_date - (placed_at at time zone 'Asia/Ho_Chi_Minh')::date;
  
    if days_left < 0 then
      raise exception 'Ngày hoàn không được trước ngày đặt';
    elsif days_left = 0 then
      deadline := (new.due_date + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh';
      hours_left := extract(epoch from (deadline - placed_at)) / 3600.0;
      if hours_left > 18 then rush_fee := 23000;
      elsif hours_left > 12 then rush_fee := 25000;
      elsif hours_left > 10 then rush_fee := 27000;
      elsif hours_left > 6 then rush_fee := 30000;
      elsif hours_left > 4 then rush_fee := 33000;
      else rush_fee := 35000;
      end if;
    elsif days_left = 1 then rush_fee := 20000;
    elsif days_left = 2 then rush_fee := 17000;
    elsif days_left = 3 then rush_fee := 14000;
    elsif days_left = 4 then rush_fee := 10000;
    elsif days_left = 5 then rush_fee := 7000;
    elsif days_left = 6 then rush_fee := 5000;
    else rush_fee := 0;
    end if;
  end if;

  new.main_word_count := characters;
  new.main_price := base_price;
  new.trim_price := trim_fee;
  new.rush_price := rush_fee;
  new.total_price := base_price + mix_fee + trim_fee + exclusive_fee + rush_fee;
  return new;
end;
$$;

drop trigger if exists trg_calculate_order_price on public.orders;
create trigger trg_calculate_order_price
before insert on public.orders
for each row execute function public.calculate_order_price();

drop trigger if exists trg_recalculate_edited_order on public.orders;
create trigger trg_recalculate_edited_order
before update of main_text, mix_color, trim, exclusive_background, created_at, due_date on public.orders
for each row
when ((old.main_text, old.mix_color, old.trim, old.exclusive_background, old.created_at, old.due_date) is distinct from
      (new.main_text, new.mix_color, new.trim, new.exclusive_background, new.created_at, new.due_date))
execute function public.calculate_order_price();

alter table public.orders enable row level security;

-- Khách chỉ được gửi đơn; không có quyền đọc danh sách đơn.
drop policy if exists "Public can submit orders" on public.orders;
create policy "Public can submit orders" on public.orders
for insert to anon, authenticated with check (
  length(trim(customer_name)) > 0 and length(trim(main_text)) > 0
  and confirmed = false
);

-- Tài khoản đã đăng nhập (admin) được xem và cập nhật đơn.
drop policy if exists "Admin can read orders" on public.orders;
create policy "Admin can read orders" on public.orders
for select to authenticated using (true);
drop policy if exists "Admin can update orders" on public.orders;
create policy "Admin can update orders" on public.orders
for update to authenticated using (true) with check (true);

-- Trả mã và giá của đơn vừa gửi, trong khi khách không có quyền đọc bảng orders.
create or replace function public.submit_order(order_details jsonb)
returns table (id uuid, total_price integer)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(btrim(order_details->>'customer_name'), '') = ''
     or coalesce(btrim(order_details->>'main_text'), '') = '' then
    raise exception 'Vui lòng điền tên khách hàng và text chính';
  end if;

  return query
  insert into public.orders as submitted (
    customer_name, main_text, sub_text, ink_color, mix_color, trim, exclusive_background, paper_color, due_date, notes
  ) values (
    btrim(order_details->>'customer_name'),
    btrim(order_details->>'main_text'),
    coalesce(order_details->>'sub_text', ''),
    order_details->>'ink_color',
    coalesce(order_details->>'mix_color', 'Không mix màu'),
    coalesce((order_details->>'trim')::boolean, false),
    coalesce((order_details->>'exclusive_background')::boolean, false),
    order_details->>'paper_color',
    (order_details->>'due_date')::date,
    coalesce(order_details->>'notes', '')
  )
  returning submitted.id, submitted.total_price;
end;
$$;

revoke all on function public.submit_order(jsonb) from public;
grant execute on function public.submit_order(jsonb) to anon, authenticated;

-- Các quyền Data API cho trang quản trị. Giữ RLS bật và tắt đăng ký công khai
-- để chỉ tài khoản do chủ shop tạo mới có quyền quản trị trong dự án này.
grant select on table public.orders to authenticated;
grant update (completed, confirmed) on table public.orders to authenticated;
grant delete on table public.orders to authenticated;

drop policy if exists "Admin can delete orders" on public.orders;
create policy "Admin can delete orders" on public.orders
for delete to authenticated using (true);

-- Hai đơn được lưu trong cùng giao dịch. Nếu một đơn lỗi, cả hai đều được hoàn tác.
create or replace function public.submit_couple_orders(order_details jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  first_receipt record;
  second_receipt record;
begin
  if jsonb_typeof(order_details) is distinct from 'array' then
    raise exception 'Cần gửi đúng hai đơn';
  end if;
  if jsonb_array_length(order_details) <> 2 then
    raise exception 'Cần gửi đúng hai đơn';
  end if;

  select * into strict first_receipt from public.submit_order(order_details->0);
  select * into strict second_receipt from public.submit_order(order_details->1);
  return jsonb_build_array(to_jsonb(first_receipt), to_jsonb(second_receipt));
end;
$$;

revoke all on function public.submit_couple_orders(jsonb) from public;
grant execute on function public.submit_couple_orders(jsonb) to anon, authenticated;

-- Gửi toàn bộ danh sách trong một giao dịch và trả mã đơn theo thứ tự nhập.
create or replace function public.submit_orders(order_details jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(order_details) is distinct from 'array' then
    raise exception 'Danh sách đơn không hợp lệ';
  end if;
  if jsonb_array_length(order_details) = 0 then
    raise exception 'Vui lòng nhập ít nhất một đơn';
  end if;

  return (
    select jsonb_agg(to_jsonb(receipt) order by item.position)
    from jsonb_array_elements(order_details) with ordinality as item(details, position)
    cross join lateral public.submit_order(item.details) as receipt
  );
end;
$$;

revoke all on function public.submit_orders(jsonb) from public;
grant execute on function public.submit_orders(jsonb) to anon, authenticated;

-- Chỉ cấp quyền sửa các cột người quản trị có thể thay đổi từ trang admin.
grant update (customer_name, main_text, sub_text, ink_color, mix_color, trim,
  paper_color, notes, created_at, due_date, completed, exclusive_background) on table public.orders to authenticated;

-- Mã UUID đầy đủ được lưu trên trình duyệt sau khi gửi đơn.
-- Chỉ trả ngày và trạng thái của đúng đơn khớp mã.
create or replace function public.get_order_status(receipt_id uuid)
returns table (created_at timestamptz, due_date date, completed boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select o.created_at, o.due_date, o.completed
  from public.orders o
  where o.id = receipt_id;
$$;

revoke all on function public.get_order_status(uuid) from public;
grant execute on function public.get_order_status(uuid) to anon, authenticated;


-- Xem lại đơn bằng UUID đầy đủ được lưu cùng biên nhận trên trình duyệt.
create or replace function public.get_order_details(receipt_id uuid)
returns table (
  customer_name text, main_text text, sub_text text, ink_color text, mix_color text,
  "trim" boolean, paper_color text, notes text, created_at timestamptz, due_date date,
  completed boolean, total_price integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.customer_name, o.main_text, o.sub_text, o.ink_color, o.mix_color,
    o.trim, o.paper_color, o.notes, o.created_at, o.due_date, o.completed, o.total_price
  from public.orders o
  where o.id = receipt_id;
$$;

revoke all on function public.get_order_details(uuid) from public;
grant execute on function public.get_order_details(uuid) to anon, authenticated;

create or replace function public.get_order_details_v2(receipt_id uuid)
returns table (
  customer_name text, main_text text, sub_text text, ink_color text, mix_color text,
  "trim" boolean, paper_color text, notes text, created_at timestamptz, due_date date,
  completed boolean, total_price integer, exclusive_background boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.customer_name, o.main_text, o.sub_text, o.ink_color, o.mix_color,
    o.trim, o.paper_color, o.notes, o.created_at, o.due_date, o.completed, o.total_price, o.exclusive_background
  from public.orders o
  where o.id = receipt_id;
$$;

revoke all on function public.get_order_details_v2(uuid) from public;
grant execute on function public.get_order_details_v2(uuid) to anon, authenticated;
