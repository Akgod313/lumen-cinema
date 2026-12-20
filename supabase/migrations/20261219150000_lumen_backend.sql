create schema lumen;
revoke all on schema lumen from public, anon, authenticated;
create table lumen.api_keys(hash text primary key, created_at timestamptz default now());
create table lumen.users(
 id text primary key, name text not null, email text not null unique check(email=lower(email)),
 role text not null default 'user' check(role in ('admin','user')), password text
);
create table lumen.sessions(
 key text primary key, "userId" text not null references lumen.users(id), expires bigint not null
);
create index on lumen.sessions("userId");
create index on lumen.sessions(expires);
create table lumen.halls(
 id text primary key, name text not null, rows int not null check(rows between 3 and 14),
 cols int not null check(cols between 4 and 20), format text not null check(format in ('IMAX','Dolby Atmos','2D')),
 price int not null check(price between 50 and 5000), rotation int not null default 0 check(rotation between 0 and 4)
);
create unique index hall_name on lumen.halls(lower(name));
create table lumen.admissions(
 "hallId" text references lumen.halls(id) on delete restrict, start bigint,
 seat text check(seat ~ '^[A-N]([1-9]|1[0-9]|20)$'), "bookingId" text not null,
 "bookedAt" bigint not null, "movieId" text not null, price int not null check(price>0),
 "userId" text not null references lumen.users(id), primary key("hallId",start,seat)
);
create index on lumen.admissions("userId","bookedAt" desc);
create index on lumen.admissions(start);
revoke all on all tables in schema lumen from public,anon,authenticated;
alter table lumen.api_keys enable row level security;
alter table lumen.users enable row level security;
alter table lumen.sessions enable row level security;
alter table lumen.halls enable row level security;
alter table lumen.admissions enable row level security;

-- Only the trusted tRPC server can invoke this fixed list of operations.
create function lumen.dispatch(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 result jsonb;
 room lumen.halls;
 now_ms bigint := floor(extract(epoch from now())*1000);
begin
 if not exists(select from lumen.api_keys where hash=encode(extensions.digest(
   current_setting('request.headers',true)::jsonb->>'x-lumen-key','sha256'),'hex')) then
   raise insufficient_privilege;
 end if;
 if op in ('overview','breakdown','add','remove') and not exists(
   select from lumen.users where id=p->>'actor' and role='admin'
 ) then raise insufficient_privilege; end if;
 case op
 when 'account' then
   select jsonb_agg(u) into result from lumen.users u where email=p->>'email';
 when 'register' then
   with added as (insert into lumen.users(id,email,name,password)
     values(p->>'id',p->>'email',p->>'name',p->>'password') on conflict do nothing returning id)
   select jsonb_agg(added) into result from added;
 when 'session' then
   select jsonb_agg(to_jsonb(u)-'password') into result from lumen.sessions s
   join lumen.users u on s."userId"=u.id where s.key=p->>'key' and s.expires>now_ms;
 when 'issue' then
   delete from lumen.sessions where expires<=now_ms;
   insert into lumen.sessions values(p->>'key',p->>'userId',(p->>'expires')::bigint);
 when 'revoke' then
   delete from lumen.sessions where key=p->>'key';
 when 'rooms' then
   select jsonb_agg(h order by name) into result from lumen.halls h where not (p ? 'id') or id=p->>'id';
 when 'counts' then
   select jsonb_agg(c) into result from (select "hallId",start,count(*) as count
    from lumen.admissions where start>now_ms group by 1,2) c;
 when 'seats' then
   select jsonb_agg(jsonb_build_object('seat',seat)) into result from lumen.admissions
    where "hallId"=p->>'hallId' and start=(p->>'start')::bigint;
 when 'book' then
   select * into room from lumen.halls where id=p->>'hallId' for key share;
   if not found or (p->>'start')::bigint<=now_ms then raise foreign_key_violation; end if;
   if jsonb_array_length(p->'seats') not between 1 and 10 or exists(
    select from jsonb_array_elements_text(p->'seats') s where ascii(s)-65>=room.rows or substr(s,2)::int>room.cols
   ) then raise check_violation; end if;
   insert into lumen.admissions("hallId",start,seat,"bookingId","bookedAt","movieId",price,"userId")
    select room.id,(p->>'start')::bigint,s,p->>'bookingId',(p->>'bookedAt')::bigint,p->>'movieId',room.price,p->>'userId'
    from jsonb_array_elements_text(p->'seats') s order by s;
 when 'tickets' then
   select jsonb_agg(jsonb_build_object('ticket',a,'hall',h) order by a."bookedAt" desc)
    into result from lumen.admissions a join lumen.halls h on a."hallId"=h.id where a."userId"=p->>'userId';
 when 'overview' then
   select jsonb_agg(c) into result from (select "hallId",start,"movieId",count(*) as count,
    count(distinct "bookingId") as bookings,sum(price) as revenue from lumen.admissions group by 1,2,3) c;
 when 'breakdown' then
   select jsonb_agg(c order by c."bookedAt" desc) into result from (
    select seat,name,email,"bookedAt","bookingId",price from lumen.admissions a
    join lumen.users u on a."userId"=u.id where "hallId"=p->>'hallId' and start=(p->>'start')::bigint) c;
 when 'add' then
   with added as (insert into lumen.halls(id,name,rows,cols,format,price)
     values(p->>'id',p->>'name',(p->>'rows')::int,(p->>'cols')::int,p->>'format',(p->>'price')::int)
     on conflict do nothing returning id)
   select jsonb_agg(added) into result from added;
 when 'remove' then
   lock table lumen.halls in exclusive mode;
   with removed as (delete from lumen.halls where id=p->>'id' and (select count(*) from lumen.halls)>1
     and not exists(select from lumen.admissions where "hallId"=p->>'id') returning id)
   select jsonb_agg(removed) into result from removed;
 else raise invalid_parameter_value;
 end case;
 return coalesce(result,'[]'::jsonb);
end $$;
create function public.lumen_api(op text,p jsonb) returns jsonb
 language sql security invoker set search_path='' as $$select lumen.dispatch(op,p)$$;
revoke all on function lumen.dispatch(text,jsonb),public.lumen_api(text,jsonb) from public,anon,authenticated;
grant usage on schema lumen to anon;
grant execute on function lumen.dispatch(text,jsonb),public.lumen_api(text,jsonb) to anon;
notify pgrst,'reload schema';
