-- Preserve the original business and its admissions. Only explicitly published
-- workspaces can appear on their own customer booking page.
create table lumen.companies(
 id text primary key, name text not null check(length(name) between 2 and 60),
 city text not null check(length(city) between 2 and 55),
 "ownerId" text references lumen.users(id),
 published boolean not null default false,
 check ((id='lumen')=("ownerId" is null))
);
create index company_owner on lumen.companies("ownerId");
insert into lumen.companies (id,name,city,published) values('lumen','Lumen Cinema','Bengaluru',true);
create table lumen.staff(
 id text primary key,"companyId" text not null references lumen.companies(id),
 "userId" text references lumen.users(id),role text not null check(role in ('manager','analyst')),
 label text not null check(length(label) between 2 and 55),
 "inviteHash" text unique,expires bigint not null,
 check (("userId" is null) <> ("inviteHash" is null)), unique("companyId","userId")
);
create index staff_user on lumen.staff("userId");
alter table lumen.halls add column "companyId" text not null default 'lumen' references lumen.companies(id);
create unique index company_hall_name on lumen.halls("companyId",lower(name));
drop index lumen.hall_name;
alter table lumen.companies enable row level security;
alter table lumen.staff enable row level security;
revoke all on lumen.companies,lumen.staff from public,anon,authenticated;

-- A legacy administrator owns only Lumen. No role is inferred from an email.
create view lumen.workspace_access with (security_invoker=true) as
select id as workspace,"ownerId" as member,'owner'::text as permission from lumen.companies where "ownerId" is not null
union all select 'lumen',id,'owner' from lumen.users where role='admin'
union all select "companyId","userId",role from lumen.staff where "userId" is not null;
revoke all on lumen.workspace_access from public,anon,authenticated;

create or replace function lumen.dispatch(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 result jsonb;
 room lumen.halls;
 cid text := coalesce(p->>'companyId','lumen');
 access_level text;
 now_ms bigint := floor(extract(epoch from now())*1000);
begin
 if not exists(select from lumen.api_keys where hash=encode(extensions.digest(
   current_setting('request.headers',true)::jsonb->>'x-lumen-key','sha256'),'hex')) then
   raise insufficient_privilege;
 end if;
 if op in ('managedRooms','overview','breakdown','pricing','add','remove','team','invite','revokeAccess','publish') then
   select permission into access_level from lumen.workspace_access where workspace=cid and member=p->>'actor'
     order by case permission when 'owner' then 0 else 1 end limit 1;
   if access_level is null
     or (access_level='analyst' and op not in ('managedRooms','overview'))
     or (access_level<>'owner' and op in ('team','invite','revokeAccess','publish'))
   then raise insufficient_privilege; end if;
 end if;
 case op
 when 'workspaces' then
   select jsonb_agg(w order by w.name) into result from (
     select distinct on (c.id) c.id,c.name,c.city,c.published,a.permission as role
     from lumen.companies c join lumen.workspace_access a on c.id=a.workspace
     where a.member=p->>'actor' order by c.id,(a.permission='owner') desc
   ) w;
 when 'createCompany' then
   with added as (insert into lumen.companies(id,name,city,"ownerId")
     values(p->>'id',p->>'name',p->>'city',p->>'actor') returning id)
   select jsonb_agg(added) into result from added;
 when 'team' then
   select jsonb_agg(m order by m.label) into result from (
     select s.id,s.label,s.role,s.expires,u.name from lumen.staff s
     left join lumen.users u on u.id=s."userId" where s."companyId"=cid
   ) m;
 when 'invite' then
   with added as (insert into lumen.staff(id,"companyId",role,label,"inviteHash",expires)
     values(p->>'id',cid,p->>'role',p->>'label',p->>'inviteHash',(p->>'expires')::bigint) returning id)
   select jsonb_agg(added) into result from added;
 when 'join' then
   -- One atomic claim. A concurrent redemption cannot reuse the same code.
   perform 1 from lumen.users where id=p->>'actor' for update;
   with claimed as (
     update lumen.staff s set "userId"=p->>'actor',"inviteHash"=null
     where s."inviteHash"=p->>'inviteHash' and s."userId" is null and s.expires>now_ms
       and not exists(select from lumen.workspace_access a where a.workspace=s."companyId" and a.member=p->>'actor')
     returning s."companyId" as id
   ) select jsonb_agg(claimed) into result from claimed;
 when 'revokeAccess' then
   with removed as (delete from lumen.staff where id=p->>'id' and "companyId"=cid returning id)
   select jsonb_agg(removed) into result from removed;
 when 'publish' then
   with changed as (
     update lumen.companies set published=(p->>'published')::boolean
     where id=cid and "ownerId"=p->>'actor' and cid<>'lumen'
       and (not (p->>'published')::boolean or exists(select from lumen.halls where "companyId"=cid))
     returning id
   ) select jsonb_agg(changed) into result from changed;
 when 'publicCompany' then
   select jsonb_agg(c) into result from (select id,name,city,published from lumen.companies where id=cid and published) c;
 when 'managedRooms' then
   select jsonb_agg(h order by h.name) into result from lumen.halls h
    where h."companyId"=cid and (not (p ? 'id') or h.id=p->>'id');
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
   select jsonb_agg(h order by name) into result from lumen.halls h
    where (case when p ? 'id' then h.id=p->>'id' else h."companyId"=cid end)
    and exists(select from lumen.companies c where c.id=h."companyId" and c.published);
 when 'counts' then
   select jsonb_agg(c) into result from (select "hallId",start,count(*) as count
    from lumen.admissions where start>now_ms and "hallId" in (select id from lumen.halls where "companyId"=cid) group by 1,2) c;
 when 'seats' then
   select jsonb_agg(jsonb_build_object('seat',seat)) into result from lumen.admissions
    where "hallId"=p->>'hallId' and start=(p->>'start')::bigint
     and exists(select from lumen.halls h join lumen.companies c on h."companyId"=c.id where h.id=p->>'hallId' and c.published);
 when 'book' then
   select h.* into room from lumen.halls h join lumen.companies c on c.id=h."companyId" where h.id=p->>'hallId' and c.published for share;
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
   select jsonb_agg(jsonb_build_object('ticket',a,'hall',h,'venue',jsonb_build_object('name',c.name,'city',c.city)) order by a."bookedAt" desc)
    into result from lumen.admissions a join lumen.halls h on a."hallId"=h.id join lumen.companies c on c.id=h."companyId" where a."userId"=p->>'userId';
 when 'overview' then
   select jsonb_agg(c) into result from (select "hallId",start,"movieId",count(*) as count,
    count(distinct "bookingId") as bookings,sum(price) as revenue from lumen.admissions where "hallId" in (select id from lumen.halls where "companyId"=cid) group by 1,2,3) c;
 when 'breakdown' then
   select jsonb_agg(c order by c."bookedAt" desc) into result from (
    select seat,case when cid='lumen' then u.name else '' end as name,
      case when cid='lumen' then u.email else '' end as email,"bookedAt","bookingId",price from lumen.admissions a
    join lumen.users u on a."userId"=u.id where "hallId" in (select id from lumen.halls where "companyId"=cid) and "hallId"=p->>'hallId' and start=(p->>'start')::bigint) c;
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
     where h.id=p->>'id' and h."companyId"=cid and coalesce((h.pricing->>'version')::int,0)=(p->>'version')::int
     returning h.id
   ) select jsonb_agg(changed) into result from changed;
 when 'add' then
   with added as (insert into lumen.halls(id,name,rows,cols,format,price,layout,"companyId")
     values(p->>'id',p->>'name',(p->>'rows')::int,(p->>'cols')::int,p->>'format',(p->>'price')::int,p->'layout',cid)
     on conflict do nothing returning id)
   select jsonb_agg(added) into result from added;
 when 'remove' then
   lock table lumen.halls in exclusive mode;
   with removed as (delete from lumen.halls where id=p->>'id' and "companyId"=cid and (select count(*) from lumen.halls where "companyId"=cid)>1
     and not exists(select from lumen.admissions where "hallId"=p->>'id') returning id)
   select jsonb_agg(removed) into result from removed;
 else raise invalid_parameter_value;
 end case;
 return coalesce(result,'[]'::jsonb);
end $$;
