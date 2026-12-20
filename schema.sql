-- Run in Supabase SQL editor.
create table vendors(id uuid primary key default gen_random_uuid(),owner_id uuid references auth.users,name text not null,area text,phone text);
create table kits(id uuid primary key default gen_random_uuid(),vendor_id uuid references vendors not null,name text not null,description text,
 price_per_day int not null,deposit int not null,width_cm int not null default 300,stock int not null default 1,items_replaced int not null default 20,palettes jsonb default '[]');
create table kit_blocks(id uuid primary key default gen_random_uuid(),kit_id uuid references kits on delete cascade,starts date not null,ends date not null);
create table bookings(id uuid primary key default gen_random_uuid(),kit_id uuid references kits not null,host_id uuid references auth.users not null default auth.uid(),
 start_date date not null,end_date date not null,palette text,deposit int not null default 0,damage int not null default 0,refund int not null default 0,
 status text not null default 'reserved' check(status in('reserved','in_transit','with_host','return_pickup','inspection','closed')),created_at timestamptz default now(),check(end_date>=start_date));
create table inspections(id uuid primary key default gen_random_uuid(),booking_id uuid references bookings on delete cascade not null,phase text not null check(phase in('pickup','return')),
 photo_path text not null,missing_clips int not null default 0 check(missing_clips>=0),stain boolean not null default false,created_at timestamptz default now());

create function can_access(b uuid) returns boolean language sql security definer stable as $$
 select exists(select 1 from bookings x join kits k on k.id=x.kit_id join vendors v on v.id=k.vendor_id where x.id=b and (x.host_id=auth.uid() or v.owner_id=auth.uid())) $$;
create function owns_kit(kid uuid) returns boolean language sql security definer stable as $$
 select exists(select 1 from kits k join vendors v on v.id=k.vendor_id where k.id=kid and v.owner_id=auth.uid()) $$;

-- Server-side state machine, roles, availability, damage tiers and refund.
create function guard_booking() returns trigger language plpgsql security definer as $$
declare r inspections; vend boolean; st int; busy int;
begin
 if tg_op='INSERT' then
  select deposit,stock into new.deposit,st from kits where id=new.kit_id;
  new.status:='reserved'; new.host_id:=auth.uid(); new.damage:=0; new.refund:=0;
  if exists(select 1 from kit_blocks where kit_id=new.kit_id and starts<=new.end_date and ends>=new.start_date) then raise exception 'Kit is unavailable on those dates'; end if;
  select count(*) into busy from bookings where kit_id=new.kit_id and status<>'closed' and start_date<=new.end_date and end_date>=new.start_date;
  if busy>=st then raise exception 'Kit is fully booked on those dates'; end if;
  return new; end if;
 if new.status=old.status then new.deposit:=old.deposit;new.damage:=old.damage;new.refund:=old.refund;return new; end if;
 if not ((old.status||'>'||new.status)=any(array['reserved>in_transit','in_transit>with_host','with_host>return_pickup','return_pickup>inspection','inspection>closed']))
 then raise exception 'Illegal transition % -> %',old.status,new.status; end if;
 vend:=owns_kit(old.kit_id);
 if new.status in('in_transit','inspection','closed') and not vend then raise exception 'Only the vendor can do this step'; end if;
 if new.status in('with_host','return_pickup') and old.host_id<>auth.uid() then raise exception 'Only the host can do this step'; end if;
 if new.status='with_host' and not exists(select 1 from inspections where booking_id=old.id and phase='pickup') then raise exception 'Pickup photo required'; end if;
 if new.status='closed' then
  select * into r from inspections where booking_id=old.id and phase='return' order by created_at desc limit 1;
  if not found then raise exception 'Return inspection required'; end if;
  new.damage:=r.missing_clips*50+case when r.stain then 300 else 0 end;   -- normal wear = Rs 0
  new.refund:=greatest(old.deposit-new.damage,0);
 else new.deposit:=old.deposit;new.damage:=old.damage;new.refund:=old.refund; end if;
 new.kit_id:=old.kit_id;new.host_id:=old.host_id;
 return new; end $$;
create trigger bookings_guard before insert or update on bookings for each row execute function guard_booking();

create view impact_ledger with(security_invoker=true) as
 select b.host_id,count(*) filter(where b.status='closed') parties,coalesce(sum(k.items_replaced) filter(where b.status='closed'),0) items_reused,
 coalesce(sum(b.refund) filter(where b.status='closed'),0) refunded from bookings b join kits k on k.id=b.kit_id group by b.host_id;

alter table vendors enable row level security;alter table kits enable row level security;alter table kit_blocks enable row level security;
alter table bookings enable row level security;alter table inspections enable row level security;
create policy v_read on vendors for select using(true);
create policy k_read on kits for select using(true);
create policy kb_read on kit_blocks for select using(true);
create policy kb_w on kit_blocks for all using(owns_kit(kit_id)) with check(owns_kit(kit_id));
create policy b_read on bookings for select using(can_access(id));
create policy b_ins on bookings for insert to authenticated with check(true);
create policy b_upd on bookings for update using(can_access(id));
create policy i_read on inspections for select using(can_access(booking_id));
create policy i_ins on inspections for insert with check(can_access(booking_id));

insert into storage.buckets(id,name,public) values('inspections','inspections',false) on conflict do nothing;
create policy s_ins on storage.objects for insert to authenticated with check(bucket_id='inspections');
create policy s_sel on storage.objects for select to authenticated using(bucket_id='inspections');

-- Seed (link a shop to your vendor login: update vendors set owner_id='<your auth user id>' where name='Sample Tent House')
with v as(insert into vendors(name,area) values('Sample Tent House','Devaraja Mohalla') returning id)
insert into kits(vendor_id,name,description,price_per_day,deposit,width_cm,palettes)
select id,'Birthday Backdrop Kit','Fabric backdrop, balloon arch frame, reusable bunting.',600,1500,300,'[{"name":"Sage","color":"#8AA58A"},{"name":"Terracotta","color":"#C26B4A"},{"name":"Cream","color":"#EDE6D6"}]' from v;
