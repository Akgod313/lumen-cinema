create table lumen.waitlist(
 "userId" text not null references lumen.users(id) on delete cascade,
 "hallId" text not null references lumen.halls(id) on delete cascade,
 start bigint not null, "performanceId" text references lumen.performances(id) on delete cascade,
 title text not null,capacity int not null check(capacity>0),primary key("userId","hallId",start)
);
create index waiting_show on lumen.waitlist("hallId",start);
create table lumen.gifts(
 code text primary key,"companyId" text not null references lumen.companies(id),
 percent integer not null check(percent between 1 and 90),issued bigint not null,voided bigint
);
create index venue_gifts on lumen.gifts("companyId",issued);
alter table lumen.passes add column rating int check(rating between 1 and 5),
 add column feedback text check(feedback in ('Seats','Sound','Service','Cleanliness','Show')),
 add column gift text references lumen.gifts(code);
create unique index active_gift on lumen.passes(gift) where "cancelledAt" is null;
alter table lumen.waitlist enable row level security;
alter table lumen.gifts enable row level security;
revoke all on lumen.waitlist,lumen.gifts from public,anon,authenticated;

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
 venue lumen.companies;
 pct integer := 0;
 cutoff integer;
 savings integer;
 gift_code text;
 offer_label text;
 seats_total int;
 now_ms bigint := floor(extract(epoch from now())*1000);
begin
 if not exists(select from lumen.api_keys where hash=encode(extensions.digest(
   current_setting('request.headers',true)::jsonb->>'x-lumen-key','sha256'),'hex')) then
   raise insufficient_privilege;
 end if;
 if op in ('audience','finance','admit','findPass','staffCancel','library','saveEvent','discardEvent','scheduleEvent','unschedule','managedRooms','overview','breakdown','pricing','add','remove','team','invite','revokeAccess','publish','readBrand','saveBrand','issueGift','voidGift','giftList') then
   select permission into access_level from lumen.workspace_access where workspace=cid and member=p->>'actor'
     order by case permission when 'owner' then 0 else 1 end limit 1;
   if access_level is null
     or (access_level='analyst' and op not in ('managedRooms','overview','audience'))
     or (access_level<>'owner' and op in ('team','invite','revokeAccess','publish','readBrand','saveBrand','issueGift','voidGift','giftList'))
   then raise insufficient_privilege; end if;
 end if;
 case op
 when 'waitJoin' then
   select h.* into room from lumen.halls h join lumen.companies c on c.id=h."companyId"
    where h.id=p->>'hallId' and c.published for update of h;
   if not found or (p->>'start')::bigint<=now_ms then return '[]'::jsonb; end if;
   seats_total=coalesce((select sum(jsonb_array_length(r)) from jsonb_array_elements(room.layout) r),room.rows*room.cols);
   if (select count(*) from lumen.admissions a where a."hallId"=room.id and a.start=(p->>'start')::bigint)
    +coalesce((select sum(jsonb_array_length(x.seats)) from lumen.holds x where x."hallId"=room.id and x.start=(p->>'start')::bigint and x.expires>now_ms and x."userId"<>p->>'userId'),0)<seats_total then return '[]'::jsonb; end if;
   with added as (insert into lumen.waitlist("userId","hallId",start,"performanceId",title,capacity)
    values(p->>'userId',room.id,(p->>'start')::bigint,p->>'performanceId',p->>'title',seats_total)
    on conflict do nothing returning "hallId") select jsonb_agg(added) into result from added;
 when 'waitLeave' then
   delete from lumen.waitlist where "userId"=p->>'userId' and "hallId"=p->>'hallId' and start=(p->>'start')::bigint;
 when 'myWaits' then
   select jsonb_agg(r order by r.start) into result from (
    select w."hallId",w.start,w.title,h.name as hall,c.name as venue,c.id as "companyId",c.slug,
     w.capacity-(select count(*) from lumen.admissions a where a."hallId"=w."hallId" and a.start=w.start)
     -coalesce((select sum(jsonb_array_length(x.seats)) from lumen.holds x where x."hallId"=w."hallId" and x.start=w.start and x.expires>now_ms and x."userId"<>w."userId"),0) as free
    from lumen.waitlist w join lumen.halls h on w."hallId"=h.id join lumen.companies c on c.id=h."companyId"
    where w."userId"=p->>'userId' and w.start>now_ms and c.published and (w."performanceId" is not null
     or not exists(select from lumen.performances s where s."hallId"=w."hallId")
     or exists(select from lumen.admissions a where a."hallId"=w."hallId" and a.start=w.start and a.category is null))
   ) r;
 when 'upNext' then
   select jsonb_build_array(jsonb_build_object('soon',count(*))) into result from lumen.passes
    where "userId"=p->>'userId' and start>now_ms and start<=now_ms+86400000 and "cancelledAt" is null and "checkedAt" is null;
 when 'rate' then
   with updated as (update lumen.passes set rating=(p->>'rating')::int,feedback=p->>'topic'
     where "bookingId"=p->>'bookingId' and "userId"=p->>'userId' and "checkedAt" is not null and "cancelledAt" is null and ends<=now_ms returning rating)
   select jsonb_agg(updated) into result from updated;
 when 'club' then
   select jsonb_agg(r) into result from (select c.revision,
    (select count(distinct start) from lumen.passes where "companyId"=cid and "userId"=p->>'userId' and "checkedAt" is not null and ends<=now_ms) as visits
    from lumen.companies c where c.id=cid and c.published and c.brand->>'club'='true') r;
 when 'issueGift' then
   with added as (insert into lumen.gifts(code,"companyId",percent,issued) values(p->>'code',cid,(p->>'percent')::int,now_ms) returning code)
    select jsonb_agg(added) into result from added;
 when 'giftList' then
   select jsonb_agg(r order by r.issued desc) into result from (
    select g.code,g.percent,g.issued,g.voided,(exists(select from lumen.passes b where b.gift=g.code and b."cancelledAt" is null))::int as used
     from lumen.gifts g where g."companyId"=cid) r;
 when 'voidGift' then
   perform 1 from lumen.gifts where code=p->>'code' and "companyId"=cid for update;
   with changed as (update lumen.gifts g set voided=now_ms where g.code=p->>'code' and g."companyId"=cid and g.voided is null
     and not exists(select from lumen.passes b where b.gift=g.code and b."cancelledAt" is null) returning code)
    select jsonb_agg(changed) into result from changed;
 when 'giftQuote' then
   select jsonb_agg(r) into result from (select g.percent,c.revision from lumen.gifts g join lumen.companies c on c.id=g."companyId"
    where g.code=p->>'code' and c.id=cid and c.published and g.voided is null and not exists(select from lumen.passes b where b.gift=g.code and b."cancelledAt" is null)) r;
 when 'audience' then
   select jsonb_build_array(jsonb_build_object('customers',count(distinct b."userId"),'visits',count(*),'reviews',count(b.rating),'average',avg(b.rating),
    'repeat',(select count(*) from (select "userId" from lumen.passes where "companyId"=cid and "checkedAt" is not null and ends<=now_ms group by "userId" having count(distinct start)>1) t),
    'waiting',(select count(*) from lumen.waitlist w join lumen.halls h on h.id=w."hallId" where h."companyId"=cid and w.start>now_ms),
    'seats',count(*) filter(where b.feedback='Seats'),'sound',count(*) filter(where b.feedback='Sound'),
    'service',count(*) filter(where b.feedback='Service'),'cleanliness',count(*) filter(where b.feedback='Cleanliness'),'show',count(*) filter(where b.feedback='Show')))
    into result from lumen.passes b where b."companyId"=cid and b."checkedAt" is not null and b.ends<=now_ms;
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
     or exists(select from lumen.holds where "hallId"=room.id and "performanceId" is null and expires>now_ms)
     or exists(select from lumen.performances s where s."hallId"=room.id and s.start<show_end and s.ends>show_start)
     or exists(select from lumen.admissions a where a."hallId"=room.id and category is null and a.start<show_end and a.start+10800000>show_start)
     then return '[]'::jsonb; end if;
   insert into lumen.performances values(p->>'id',room.id,item.id,show_start,show_end,p->'tiers');
   result=jsonb_build_array(jsonb_build_object('id',p->>'id'));
 when 'unschedule' then
   select h.* into room from lumen.halls h join lumen.performances s on s."hallId"=h.id
     where s.id=p->>'id' and h."companyId"=cid for update of h;
   with removed as (delete from lumen.performances s where s.id=p->>'id' and s."hallId"=room.id and s.start>now_ms
    and not exists(select from lumen.holds x where x."performanceId"=s.id and x.expires>now_ms)
    and not exists(select from lumen.admissions a where a."hallId"=s."hallId" and a.start=s.start) returning id)
   select jsonb_agg(removed) into result from removed;
 when 'workspaces' then
   select jsonb_agg(w order by w.name) into result from (
     select distinct on (c.id) c.id,c.name,c.city,c.published,c.slug,a.permission as role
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
 when 'readBrand' then
   select jsonb_agg(c) into result from (select slug,brand,offers,revision from lumen.companies where id=cid) c;
 when 'saveBrand' then
   with updated as (
     update lumen.companies set slug=p->>'slug',brand=p->'brand',offers=p->'offers',revision=revision+1
      where id=cid and revision=(p->>'revision')::int and (slug is null or slug=p->>'slug')
      returning revision
   ) select jsonb_agg(updated) into result from updated;
 when 'offer' then
   select jsonb_agg(jsonb_build_object('offers',jsonb_build_array(o),'revision',c.revision)) into result
     from lumen.companies c cross join lateral jsonb_array_elements(c.offers) o
     where c.id=cid and c.published and o->>'code'=p->>'code';
 when 'publicCompany' then
   select jsonb_agg(c) into result from (select id,name,city,published,slug,brand,revision from lumen.companies
    where (case when p->>'slug' is null then id=cid else slug=p->>'slug' end) and published) c;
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
   select jsonb_agg(c) into result from (select "hallId",start,count(*) as count,0 as held
    from lumen.admissions where start>now_ms and "hallId" in (select id from lumen.halls where "companyId"=cid) group by 1,2
    union all select "hallId",start,0,sum(jsonb_array_length(seats)) from lumen.holds
    where p ? 'includeHeld' and expires>now_ms and "userId" is distinct from p->>'userId'
     and "hallId" in (select id from lumen.halls where "companyId"=cid) group by 1,2) c;
 when 'seats' then
   select jsonb_agg(jsonb_build_object('seat',seat)) into result from lumen.admissions
    where "hallId"=p->>'hallId' and start=(p->>'start')::bigint
     and exists(select from lumen.halls h join lumen.companies c on h."companyId"=c.id where h.id=p->>'hallId' and c.published);
 when 'book','hold' then
   select h.* into room from lumen.halls h join lumen.companies c on c.id=h."companyId" where h.id=p->>'hallId' and c.published for update of h for share of c;
   now_ms=floor(extract(epoch from clock_timestamp())*1000);
   if not found or (p->>'start')::bigint<=now_ms then raise foreign_key_violation; end if;
   -- All allocations in one hall serialize on its row, including legacy clients.
   if exists(select from lumen.holds x where x."hallId"=room.id and x.start=(p->>'start')::bigint
     and x.expires>now_ms and x.id is distinct from p->>'holdId'
     and exists(select from jsonb_array_elements_text(p->'seats') s where x.seats ? s))
   then
     if op='hold' then return '[]'::jsonb; end if;
     raise unique_violation;
   end if;
   if op='hold' then
     if exists(select from lumen.admissions a where a."hallId"=room.id and a.start=(p->>'start')::bigint
        and (p->'seats') ? a.seat)
        or (p->>'performanceId' is not null and not exists(select from lumen.performances
          where "hallId"=room.id and start=(p->>'start')::bigint and id=p->>'performanceId'))
        or (p->>'performanceId' is null and (room."companyId"<>'lumen' or
          (exists(select from lumen.performances where "hallId"=room.id) and
          not exists(select from lumen.admissions a where a."hallId"=room.id and a.start=(p->>'start')::bigint and a.category is null))))
     then return '[]'::jsonb; end if;
     with acquired as (
       insert into lumen.holds as existing("userId",id,"hallId",start,"performanceId",seats,expires)
       values(p->>'userId',p->>'id',room.id,(p->>'start')::bigint,p->>'performanceId',p->'seats',least(now_ms+300000,(p->>'start')::bigint))
       on conflict ("userId") do update set id=excluded.id,"hallId"=excluded."hallId",start=excluded.start,
       "performanceId"=excluded."performanceId",seats=excluded.seats,expires=excluded.expires
       where existing.expires<=now_ms returning id,expires,seats
     ) select jsonb_agg(acquired) into result from acquired;
     return coalesce(result,'[]'::jsonb);
   end if;
   if p->>'holdId' is not null then
     delete from lumen.holds where id=p->>'holdId' and "userId"=p->>'userId' and "hallId"=room.id
       and start=(p->>'start')::bigint and expires>now_ms and seats=p->'seats'
       and "performanceId" is not distinct from p->>'performanceId';
     if not found then raise unique_violation; end if;
   end if;
   if p->>'performanceId' is not null then
     select t into tier from lumen.performances s cross join lateral jsonb_array_elements(s.tiers) t
      where s.id=p->>'performanceId' and s."hallId"=room.id and s.start=(p->>'start')::bigint
      and s."eventId"=p->>'movieId' and t->>'name'=p->>'category';
     if not found then raise foreign_key_violation; end if;
   elsif room."companyId"<>'lumen' or p->>'category' is not null
      or (exists(select from lumen.performances where "hallId"=room.id)
        and not exists(select from lumen.admissions where "hallId"=room.id and start=(p->>'start')::bigint and "movieId"=p->>'movieId' and category is null))
     then raise foreign_key_violation; end if;
   -- The shared company lock acquired above keeps the offer and cancellation rules stable.
   select * into venue from lumen.companies where id=room."companyId";
   if venue.revision<>coalesce((p->>'revision')::int,0) then raise unique_violation; end if;
   offer_label=p->>'promo';
   if offer_label='@MEMBER' then
     if venue.brand->>'club' is distinct from 'true' or
      (select count(distinct start) from lumen.passes where "companyId"=venue.id and "userId"=p->>'userId' and "checkedAt" is not null and ends<=now_ms)<5 then raise unique_violation; end if;
     pct=10; offer_label='Member rate';
   elsif left(offer_label,2)='G.' then
     gift_code=offer_label;
     select percent into pct from lumen.gifts g where g."companyId"=venue.id and g.code=gift_code and g.voided is null for update;
     if not found then raise unique_violation; end if;
     offer_label='Gift voucher';
   elsif offer_label is not null then
     select (o->>'percent')::integer into pct from jsonb_array_elements(venue.offers) o
      where o->>'code'=p->>'promo' and (o->>'through'='' or o->>'through'>=to_char(clock_timestamp() at time zone 'Asia/Kolkata','YYYY-MM-DD'));
     if pct is null or pct not between 1 and 90 then raise unique_violation; end if;
   end if;
   if coalesce((room.pricing->>'version')::int,0)<>coalesce((p->>'version')::int,0)
      or ((room.pricing is not null or tier is not null or pct>0) and exists (
        select from jsonb_array_elements_text(p->'seats') s
        where (p->'seatPrices'->>s)::int is distinct from
          greatest(1,(coalesce((tier->>'price')::int,lumen.seat_price(room.price,room.pricing,s,(p->>'start')::bigint))*(100-pct)+50)/100)
      )) then raise unique_violation; end if;
   if jsonb_array_length(p->'seats') not between 1 and 10 or exists(
    select from jsonb_array_elements_text(p->'seats') s where ascii(s)-65>=room.rows or substr(s,2)::int>room.cols
     or (room.layout is not null and substr(s,2)::int>jsonb_array_length(room.layout -> (ascii(s)-65)))
   ) then raise check_violation; end if;
   insert into lumen.admissions("hallId",start,seat,"bookingId","bookedAt","movieId",price,"userId",category)
    select room.id,(p->>'start')::bigint,s,p->>'bookingId',(p->>'bookedAt')::bigint,p->>'movieId',
      greatest(1,(coalesce((tier->>'price')::int,lumen.seat_price(room.price,room.pricing,s,(p->>'start')::bigint))*(100-pct)+50)/100),p->>'userId',tier->>'name'
    from jsonb_array_elements_text(p->'seats') s order by s;
   insert into lumen.passes("bookingId","userId","companyId",start,ends)
    values(p->>'bookingId',p->>'userId',room."companyId",(p->>'start')::bigint,
     coalesce((select ends from lumen.performances where id=p->>'performanceId'),
      (p->>'start')::bigint+60000*(case p->>'movieId' when 'dune' then 166 when 'batman' then 176 when 'interstellar' then 169 when 'spider' then 140 else 180 end)));
   delete from lumen.waitlist where "userId"=p->>'userId' and "hallId"=room.id and start=(p->>'start')::bigint;
   if venue.brand is not null or pct>0 then
     cutoff=coalesce((venue.brand->>'cutoff')::integer,0);
     if pct>0 then
       select sum(coalesce((tier->>'price')::int,lumen.seat_price(room.price,room.pricing,s,(p->>'start')::bigint))-a.price) into savings from lumen.admissions a
        cross join lateral (select a.seat as s) j where a."bookingId"=p->>'bookingId';
     end if;
     update lumen.passes set gift=gift_code,terms=jsonb_strip_nulls(jsonb_build_object('brand',venue.brand,'promo',offer_label,'discount',savings,
       'until',case when cutoff<0 then 0 else start-60000::bigint*cutoff end))
       where "bookingId"=p->>'bookingId';
   end if;
   if p->'attempt' is not null then
     if p->>'holdId' is null or (p->'attempt'->>'amount')::integer is distinct from
       (select sum(price) from lumen.admissions where "bookingId"=p->>'bookingId')
     then raise unique_violation; end if;
     insert into lumen."testPayments"(id,"companyId","bookingId","holdId",outcome,method,amount,at,title,hall)
     values(p->'attempt'->>'id',room."companyId",p->>'bookingId',p->>'holdId','sale',p->'attempt'->>'method',
      (p->'attempt'->>'amount')::integer,now_ms,p->'attempt'->>'title',room.name);
   end if;
 when 'testDecline' then
   with logged as (
    insert into lumen."testPayments"(id,"companyId","holdId",outcome,method,amount,at,title,hall)
     select p->>'id',h."companyId",x.id,'decline',p->>'method',(p->>'amount')::integer,now_ms,p->>'title',h.name
     from lumen.holds x join lumen.halls h on h.id=x."hallId"
     where x.id=p->>'holdId' and x."userId"=p->>'userId' and x.expires>now_ms
       and x."hallId"=p->>'hallId' and x.start=(p->>'start')::bigint and x.seats=p->'seats'
     on conflict ("holdId",outcome) do nothing returning id
   ) select jsonb_agg(logged) into result from logged;
 when 'finance' then
   select jsonb_agg(r order by r.at desc) into result from (
     select t.id,t."bookingId",t.outcome,t.method,t.amount,t.at,t.title,t.hall,b."cancelledAt" as refund,
       coalesce((select sum(a.price) from lumen.admissions a where a."bookingId"=t."bookingId"),0) as allocated
     from lumen."testPayments" t left join lumen.passes b on b."bookingId"=t."bookingId"
     where t."companyId"=cid and
       ((t.at>=(p->>'from')::bigint and t.at<(p->>'until')::bigint)
       or (b."cancelledAt">=(p->>'from')::bigint and b."cancelledAt"<(p->>'until')::bigint))
   ) r;
 when 'heldSeats' then
   select jsonb_agg(jsonb_build_object('elsewhere',case when x."hallId"=p->>'hallId' and x.start=(p->>'start')::bigint then 0 else 1 end,'seats',x.seats,'expires',x.expires,'id',
     case when x."userId"=p->>'userId' then x.id end)) into result
     from lumen.holds x where ((x."hallId"=p->>'hallId' and x.start=(p->>'start')::bigint) or x."userId"=p->>'userId') and x.expires>now_ms;
 when 'release' then
   delete from lumen.holds where id=p->>'id' and "userId"=p->>'userId';
 when 'cancelled' then
   select jsonb_agg(jsonb_build_object('snapshot',snapshot,'cancelledAt',"cancelledAt")) into result
     from lumen.passes where "userId"=p->>'userId' and "cancelledAt" is not null;
 when 'cancel','staffCancel' then
   -- Both admission and cancellation compete to update the same pass.
   with changed as (
    update lumen.passes set "cancelledAt"=now_ms,"cancelledBy"=p->>'actor',snapshot=(p->'snapshot')-'entryCode'
    where "bookingId"=p->>'bookingId' and "checkedAt" is null and "cancelledAt" is null and start>now_ms
     and ((op='cancel' and "userId"=p->>'actor' and coalesce((terms->>'until')::bigint,start)>now_ms) or (op='staffCancel' and "companyId"=cid))
    returning "bookingId" as id
   ) select jsonb_agg(changed) into result from changed;
   if result is not null then delete from lumen.admissions where "bookingId"=p->>'bookingId'; end if;
 when 'admit' then
   with admitted as (
    update lumen.passes set "checkedAt"=now_ms,"checkedBy"=p->>'actor'
     where code=p->>'code' and "companyId"=cid and "checkedAt" is null and "cancelledAt" is null
       and start<=now_ms+3600000 and ends>now_ms
     returning "bookingId","checkedAt"
   ) select jsonb_agg(admitted) into result from admitted;
 when 'tickets','findPass' then
   select jsonb_agg(jsonb_build_object('ticket',a,'listing',e.details,'hall',h,
     'payment',(select jsonb_build_object('id',t.id,'method',t.method,'amount',t.amount)
        from lumen."testPayments" t where t."bookingId"=b."bookingId"),
     'entryCode',case when op='tickets' and p ? 'includeEntry' and b."checkedAt" is null and b.ends>now_ms then b.code end,
     'rating',case when op='tickets' then b.rating end,'feedback',case when op='tickets' then b.feedback end,'terms',b.terms,'checkedAt',b."checkedAt",'ends',b.ends,
     'venue',jsonb_build_object('name',c.name,'city',c.city)) order by a."bookedAt" desc)
    into result from lumen.admissions a join lumen.passes b on b."bookingId"=a."bookingId"
    join lumen.halls h on a."hallId"=h.id join lumen.companies c on c.id=h."companyId"
    left join lumen.events e on e.id=a."movieId" and e."companyId"=h."companyId"
    where (op='tickets' and a."userId"=p->>'userId' and (p ? 'includeEvents' or category is null)
           and (not p ? 'bookingId' or a."bookingId"=p->>'bookingId'))
       or (op='findPass' and h."companyId"=cid and (b.code=p->>'code' or a."bookingId"=p->>'bookingId'));
 when 'overview' then
   select jsonb_agg(c) into result from (select "hallId",start,"movieId",count(*) as count,
    count(distinct "bookingId") as bookings,sum(price) as revenue from lumen.admissions where (p ? 'includeEvents' or category is null) and "hallId" in (select id from lumen.halls where "companyId"=cid) group by 1,2,3) c;
 when 'breakdown' then
   select jsonb_agg(c order by c."bookedAt" desc) into result from (
    select seat,category,(select b."checkedAt" from lumen.passes b where b."bookingId"=a."bookingId") as "checkedAt",case when cid='lumen' then u.name else '' end as name,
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
     and not exists(select from lumen.performances where "hallId"=p->>'id')
     and not exists(select from lumen.holds where "hallId"=p->>'id' and expires>now_ms) returning id)
   select jsonb_agg(removed) into result from removed;
 else raise invalid_parameter_value;
 end case;
 return coalesce(result,'[]'::jsonb);
end $$;
