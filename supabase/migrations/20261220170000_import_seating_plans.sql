-- Existing halls remain rectangular. Store coordinates only, never the uploaded drawing.
alter table lumen.halls add column layout jsonb;
alter table lumen.halls drop constraint halls_cols_check,
 add constraint halls_cols_check check (cols between 4 and 40 and (layout is not null or cols<=20));
alter table lumen.admissions drop constraint admissions_seat_check,
 add constraint admissions_seat_check check (seat ~ '^[A-N]([1-9]|[1-3][0-9]|40)$');
create function lumen.valid_layout(plan jsonb,nrows int,ncols int) returns boolean
 language plpgsql immutable strict set search_path='' as $$
declare
 line jsonb;
 point jsonb;
 last_x int;
 widest int:=0;
begin
 if jsonb_typeof(plan)<>'array' or jsonb_array_length(plan)<>nrows then return false; end if;
 for line in select value from jsonb_array_elements(plan) loop
   if jsonb_typeof(line)<>'array' or jsonb_array_length(line) not between 1 and ncols then return false; end if;
   widest:=greatest(widest,jsonb_array_length(line));
   last_x:=-1;
   for point in select value from jsonb_array_elements(line) loop
     if jsonb_typeof(point)<>'array' or jsonb_array_length(point)<>2
       or jsonb_typeof(point->0)<>'number' or jsonb_typeof(point->1)<>'number'
       or (point->>0) !~ '^[0-9]{1,4}$' or (point->>1) !~ '^[0-9]{1,4}$'
       or (point->>0)::int not between 0 and 6000 or (point->>1)::int not between 0 and 4000
       or (point->>0)::int<=last_x then return false; end if;
     last_x:=(point->>0)::int;
   end loop;
 end loop;
 return widest=ncols;
end $$;
revoke all on function lumen.valid_layout(jsonb,int,int) from public,anon,authenticated;
alter table lumen.halls add constraint halls_layout_check check (layout is null or lumen.valid_layout(layout,rows,cols));

-- Retain the original key and admin checks and verify seat bounds per row.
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
     or (room.layout is not null and substr(s,2)::int>jsonb_array_length(room.layout -> (ascii(s)-65)))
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
