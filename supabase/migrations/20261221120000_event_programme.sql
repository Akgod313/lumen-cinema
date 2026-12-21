create table lumen.events (
 id text primary key, "companyId" text not null references lumen.companies(id),
 details jsonb not null check ((details->>'minutes')::int between 5 and 720),
 revision integer not null default 1
);
create index event_company on lumen.events("companyId");
create table lumen.performances (
 id text primary key, "hallId" text not null references lumen.halls(id),
 "eventId" text not null references lumen.events(id),
 start bigint not null, ends bigint not null check (ends>start),
 tiers jsonb not null check (jsonb_array_length(tiers) between 1 and 8),
 unique("hallId",start)
);
create index performance_event on lumen.performances("eventId");
alter table lumen.admissions add column category text;
alter table lumen.events enable row level security;
alter table lumen.performances enable row level security;
revoke all on lumen.events,lumen.performances from public,anon,authenticated;

create or replace function lumen.dispatch(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 result jsonb;
 room lumen.halls;
 item lumen.events;
 tier jsonb;
 show_start bigint;
 show_end bigint;
 cid text := coalesce(p->>'companyId','lumen');
 access_level text;
 now_ms bigint := floor(extract(epoch from now())*1000);
begin
 if not exists(select from lumen.api_keys where hash=encode(extensions.digest(
   current_setting('request.headers',true)::jsonb->>'x-lumen-key','sha256'),'hex')) then
   raise insufficient_privilege;
 end if;
 if op in ('library','saveEvent','discardEvent','scheduleEvent','unschedule','managedRooms','overview','breakdown','pricing','add','remove','team','invite','revokeAccess','publish') then
   select permission into access_level from lumen.workspace_access where workspace=cid and member=p->>'actor'
     order by case permission when 'owner' then 0 else 1 end limit 1;
   if access_level is null
     or (access_level='analyst' and op not in ('managedRooms','overview'))
     or (access_level<>'owner' and op in ('team','invite','revokeAccess','publish'))
   then raise insufficient_privilege; end if;
 end if;
 case op
 when 'calendar' then
   if not exists(select from lumen.companies where id=cid and published)
      and not exists(select from lumen.workspace_access where workspace=cid and member=p->>'actor')
     then raise insufficient_privilege; end if;
   select jsonb_agg(jsonb_build_object('slot',s,'details',e.details)) into result
     from lumen.performances s join lumen.events e on e.id=s."eventId"
     where e."companyId"=cid and (not p ? 'hallId' or s."hallId"=p->>'hallId');
 when 'library' then
   select jsonb_agg(e) into result from lumen.events e where e."companyId"=cid;
 when 'saveEvent' then
   if (p->>'editing')::boolean then
     perform 1 from lumen.events where id=p->>'id' and "companyId"=cid for update;
     with changed as (update lumen.events e set details=p->'details',revision=revision+1
       where id=p->>'id' and "companyId"=cid and revision=(p->>'revision')::int
       and not exists(select from lumen.performances where "eventId"=e.id) returning id)
     select jsonb_agg(changed) into result from changed;
   else
     insert into lumen.events(id,"companyId",details) values(p->>'id',cid,p->'details');
     result=jsonb_build_array(jsonb_build_object('id',p->>'id'));
   end if;
 when 'discardEvent' then
   perform 1 from lumen.events where id=p->>'id' and "companyId"=cid for update;
   with removed as (delete from lumen.events e where id=p->>'id' and "companyId"=cid
     and not exists(select from lumen.performances where "eventId"=e.id) returning id)
   select jsonb_agg(removed) into result from removed;
 when 'scheduleEvent' then
   -- Serialize schedule edits against bookings and other edits in this hall.
   select * into room from lumen.halls where id=p->>'hallId' and "companyId"=cid for update;
   if not found then return '[]'::jsonb; end if;
   select * into item from lumen.events where id=p->>'eventId' and "companyId"=cid and revision=(p->>'revision')::int for share;
   if not found then return '[]'::jsonb; end if;
   show_start=(p->>'start')::bigint;
   show_end=show_start+60000*(item.details->>'minutes')::int;
   if show_start<=now_ms or show_start%60000<>0 or show_start>now_ms+31622400000
     or exists(select from lumen.performances s where s."hallId"=room.id and s.start<show_end and s.ends>show_start)
     or exists(select from lumen.admissions a where a."hallId"=room.id and category is null and a.start<show_end and a.start+10800000>show_start)
     then return '[]'::jsonb; end if;
   insert into lumen.performances values(p->>'id',room.id,item.id,show_start,show_end,p->'tiers');
   result=jsonb_build_array(jsonb_build_object('id',p->>'id'));
 when 'unschedule' then
   select h.* into room from lumen.halls h join lumen.performances s on s."hallId"=h.id
     where s.id=p->>'id' and h."companyId"=cid for update of h;
   with removed as (delete from lumen.performances s where s.id=p->>'id' and s."hallId"=room.id and s.start>now_ms
    and not exists(select from lumen.admissions a where a."hallId"=s."hallId" and a.start=s.start) returning id)
   select jsonb_agg(removed) into result from removed;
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
   if p->>'performanceId' is not null then
     select t into tier from lumen.performances s cross join lateral jsonb_array_elements(s.tiers) t
      where s.id=p->>'performanceId' and s."hallId"=room.id and s.start=(p->>'start')::bigint
      and s."eventId"=p->>'movieId' and t->>'name'=p->>'category';
     if not found then raise foreign_key_violation; end if;
   elsif room."companyId"<>'lumen' or p->>'category' is not null
      or (exists(select from lumen.performances where "hallId"=room.id)
        and not exists(select from lumen.admissions where "hallId"=room.id and start=(p->>'start')::bigint and "movieId"=p->>'movieId' and category is null))
     then raise foreign_key_violation; end if;
   -- Hold a shared lock through insertion so a pricing change cannot split a booking.
   if coalesce((room.pricing->>'version')::int,0)<>coalesce((p->>'version')::int,0)
      or ((room.pricing is not null or tier is not null) and exists (
        select from jsonb_array_elements_text(p->'seats') s
        where (p->'seatPrices'->>s)::int is distinct from
          coalesce((tier->>'price')::int,lumen.seat_price(room.price,room.pricing,s,(p->>'start')::bigint))
      )) then raise unique_violation; end if;
   if jsonb_array_length(p->'seats') not between 1 and 10 or exists(
    select from jsonb_array_elements_text(p->'seats') s where ascii(s)-65>=room.rows or substr(s,2)::int>room.cols
     or (room.layout is not null and substr(s,2)::int>jsonb_array_length(room.layout -> (ascii(s)-65)))
   ) then raise check_violation; end if;
   insert into lumen.admissions("hallId",start,seat,"bookingId","bookedAt","movieId",price,"userId",category)
    select room.id,(p->>'start')::bigint,s,p->>'bookingId',(p->>'bookedAt')::bigint,p->>'movieId',
      coalesce((tier->>'price')::int,lumen.seat_price(room.price,room.pricing,s,(p->>'start')::bigint)),p->>'userId',tier->>'name'
    from jsonb_array_elements_text(p->'seats') s order by s;
 when 'tickets' then
   select jsonb_agg(jsonb_build_object('ticket',a,'listing',e.details,'hall',h,'venue',jsonb_build_object('name',c.name,'city',c.city)) order by a."bookedAt" desc)
    into result from lumen.admissions a join lumen.halls h on a."hallId"=h.id join lumen.companies c on c.id=h."companyId" left join lumen.events e on e.id=a."movieId" and e."companyId"=h."companyId"
     where a."userId"=p->>'userId' and (p ? 'includeEvents' or category is null);
 when 'overview' then
   select jsonb_agg(c) into result from (select "hallId",start,"movieId",count(*) as count,
    count(distinct "bookingId") as bookings,sum(price) as revenue from lumen.admissions where (p ? 'includeEvents' or category is null) and "hallId" in (select id from lumen.halls where "companyId"=cid) group by 1,2,3) c;
 when 'breakdown' then
   select jsonb_agg(c order by c."bookedAt" desc) into result from (
    select seat,category,case when cid='lumen' then u.name else '' end as name,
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
     and not exists(select from lumen.admissions where "hallId"=p->>'id')
     and not exists(select from lumen.performances where "hallId"=p->>'id') returning id)
   select jsonb_agg(removed) into result from removed;
 else raise invalid_parameter_value;
 end case;
 return coalesce(result,'[]'::jsonb);
end $$;
