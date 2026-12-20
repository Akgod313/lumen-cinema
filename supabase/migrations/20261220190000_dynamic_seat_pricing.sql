-- A null pricing configuration keeps every existing hall at its original price.
alter table lumen.halls add column pricing jsonb;

-- Mirror src/lib/pricing.ts at the point of sale. Never reprice sold admissions.
create function lumen.seat_price(base int, cfg jsonb, seat_id text, starts bigint)
returns int language sql stable set search_path='' as $$
 with showtime as (
   select to_timestamp(starts/1000.0) at time zone 'Asia/Kolkata' as stamp
 )
 select coalesce((
   select (r->>'price')::int
   from jsonb_array_elements(cfg->'rules') r cross join showtime
   where r->>'target' in ('*',left(seat_id,1),seat_id)
     and r->>'day' in ('*',to_char(stamp,'FMDay'),to_char(stamp,'YYYY-MM-DD'))
     and r->>'time' in ('*',to_char(stamp,'HH24:MI'))
   order by case r->>'target' when seat_id then 2 when '*' then 0 else 1 end desc,
            case r->>'day' when '*' then 0 when to_char(stamp,'YYYY-MM-DD') then 2 else 1 end desc,
            (r->>'time'<>'*') desc
   limit 1
 ),base)
$$;
revoke all on function lumen.seat_price(int,jsonb,text,bigint) from public,anon,authenticated;

create or replace function lumen.dispatch(op text,p jsonb) returns jsonb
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
 if op in ('overview','breakdown','add','remove','pricing') and not exists(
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
   select * into room from lumen.halls where id=p->>'hallId' for share;
   if not found or (p->>'start')::bigint<=now_ms then raise foreign_key_violation; end if;
   -- Hold a shared lock through insertion so a pricing change cannot split a booking.
   if coalesce((room.pricing->>'version')::int,0)<>coalesce((p->>'version')::int,0)
      or (room.pricing is not null and exists (
        select from jsonb_array_elements_text(p->'seats') s
        where (p->'seatPrices'->>s)::int is distinct from
          lumen.seat_price(room.price,room.pricing,s,(p->>'start')::bigint)
      )) then raise unique_violation; end if;
   if jsonb_array_length(p->'seats') not between 1 and 10 or exists(
    select from jsonb_array_elements_text(p->'seats') s where ascii(s)-65>=room.rows or substr(s,2)::int>room.cols
     or (room.layout is not null and substr(s,2)::int>jsonb_array_length(room.layout -> (ascii(s)-65)))
   ) then raise check_violation; end if;
   insert into lumen.admissions("hallId",start,seat,"bookingId","bookedAt","movieId",price,"userId")
    select room.id,(p->>'start')::bigint,s,p->>'bookingId',(p->>'bookedAt')::bigint,p->>'movieId',
      lumen.seat_price(room.price,room.pricing,s,(p->>'start')::bigint),p->>'userId'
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
 when 'pricing' then
   if jsonb_typeof(p->'rules') is distinct from 'array' or jsonb_array_length(p->'rules')>600
      or coalesce((p->>'price')::int,0) not between 50 and 5000
      or exists (select from jsonb_array_elements(p->'rules') r
         where coalesce((r->>'price')::int,0) not between 50 and 5000
           or not (r ?& array['target','day','time']))
   then raise check_violation; end if;
   with changed as (
     update lumen.halls h set price=(p->>'price')::int,
       pricing=jsonb_build_object('version',(p->>'version')::int+1,'rules',p->'rules')
     where h.id=p->>'id' and coalesce((h.pricing->>'version')::int,0)=(p->>'version')::int
     returning h.id
   ) select jsonb_agg(changed) into result from changed;
 when 'add' then
   with added as (insert into lumen.halls(id,name,rows,cols,format,price,layout)
     values(p->>'id',p->>'name',(p->>'rows')::int,(p->>'cols')::int,p->>'format',(p->>'price')::int,p->'layout')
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
