-- Transactional activity journal. Free text is restricted to the ticket conversation.
create table lumen.activity(
 id bigint generated always as identity primary key,
 "companyId" text not null references lumen.companies(id),
 "bookingId" text references lumen.passes("bookingId"),
 kind text not null, at bigint not null, actor text, topic text,
 body text check(length(body) between 1 and 600), unread integer not null default 0
);
create index activity_venue on lumen.activity("companyId",id);
create index activity_ticket on lumen.activity("bookingId",id);
alter table lumen.activity enable row level security;
revoke all on lumen.activity from public,anon,authenticated;

create function lumen.log_activity() returns trigger language plpgsql set search_path='' as $$
declare
 row_data jsonb := case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 cid text := row_data->>'companyId';
 by_staff text;
begin
 if tg_table_name='companies' then cid=row_data->>'id';
 elsif tg_table_name='performances' then
   select "companyId" into cid from lumen.halls where id=row_data->>'hallId';
   if cid is null then return null; end if;
 elsif tg_argv[0]='cancelled' and row_data->>'cancelledBy'<>row_data->>'userId' then by_staff=row_data->>'cancelledBy';
 elsif tg_argv[0]='admitted' then by_staff=row_data->>'checkedBy';
 end if;
 insert into lumen.activity("companyId","bookingId",kind,at,actor,unread)
 values(cid,row_data->>'bookingId',tg_argv[0],floor(extract(epoch from now())*1000),by_staff,(tg_table_name='passes')::int);
 return null;
end $$;
revoke all on function lumen.log_activity() from public,anon,authenticated;
create trigger log_confirmed after insert on lumen.passes for each row execute function lumen.log_activity('confirmed');
create trigger log_cancelled after update of "cancelledAt" on lumen.passes for each row when (new."cancelledAt" is not null and old."cancelledAt" is null) execute function lumen.log_activity('cancelled');
create trigger log_admitted after update of "checkedAt" on lumen.passes for each row when (new."checkedAt" is not null and old."checkedAt" is null) execute function lumen.log_activity('admitted');
create trigger log_opened after update of published on lumen.companies for each row when (new.published and not old.published) execute function lumen.log_activity('opened');
create trigger log_paused after update of published on lumen.companies for each row when (old.published and not new.published) execute function lumen.log_activity('paused');
create trigger log_branding after update of revision on lumen.companies for each row when (new.revision<>old.revision) execute function lumen.log_activity('branding');
create trigger log_invited after insert on lumen.staff for each row execute function lumen.log_activity('invited');
create trigger log_joined after update of "userId" on lumen.staff for each row when (new."userId" is not null and old."userId" is null) execute function lumen.log_activity('joined');
create trigger log_revoked after delete on lumen.staff for each row execute function lumen.log_activity('revoked');
create trigger log_issued after insert on lumen.gifts for each row execute function lumen.log_activity('issued');
create trigger log_voided after update of voided on lumen.gifts for each row when (new.voided is not null and old.voided is null) execute function lumen.log_activity('voided');
create trigger log_hallAdded after insert on lumen.halls for each row execute function lumen.log_activity('hallAdded');
create trigger log_hallRemoved after delete on lumen.halls for each row execute function lumen.log_activity('hallRemoved');
create trigger log_priced after update of pricing on lumen.halls for each row execute function lumen.log_activity('priced');
create trigger log_scheduled after insert on lumen.performances for each row execute function lumen.log_activity('scheduled');
create trigger log_unscheduled after delete on lumen.performances for each row execute function lumen.log_activity('unscheduled');

-- Keep the established booking dispatcher unchanged. The new procedures
-- use the same server key and repeat membership checks in the database.
create function lumen.operations(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 cid text := p->>'companyId';
 who text := p->>'actor';
 bid text := p->>'bookingId';
 action text := p->>'kind';
 now_ms bigint := floor(extract(epoch from now())*1000);
 result jsonb;
 ticket lumen.passes%rowtype;
 prior lumen.activity%rowtype;
begin
 if not exists(select from lumen.api_keys where hash=encode(extensions.digest(
  current_setting('request.headers',true)::jsonb->>'x-lumen-key','sha256'),'hex')) then
  raise insufficient_privilege;
 end if;
 if cid is not null or op in ('caseAudit','caseQueue','caseCounts') then
  if not exists(select from lumen.workspace_access where workspace=cid and member=who
   and (permission='owner' or (permission='manager' and op<>'caseAudit'))) then
   raise insufficient_privilege;
  end if;
 end if;
 if op in ('caseAccess','caseThread','casePost') then
   select * into ticket from lumen.passes b where b."bookingId"=bid and
    ((cid is null and b."userId"=who) or b."companyId"=cid) for update;
   if not found then return '[]'; end if;
   select * into prior from lumen.activity where "bookingId"=bid and body is not null order by id desc limit 1;
   if cid is not null and prior.id is null then return '[]'; end if;
 end if;
 case op
 when 'caseAccess' then
    result=jsonb_build_array(jsonb_build_object('bookingId',bid,'start',ticket.start));
 when 'caseThread' then
    select jsonb_agg(r order by r.id) into result from
     (select id,kind,at,topic,body from lumen.activity where "bookingId"=bid) r;
 when 'casePost' then
    if coalesce(prior.id,0) is distinct from (p->>'last')::bigint
     or (cid is null and (action is distinct from 'request' or prior.kind='request'))
     or (cid is not null and (action not in ('answer','resolved') or prior.kind is distinct from 'request' or prior.topic is distinct from p->>'topic'))
     or p->>'body' is null or p->>'topic' is null then return '[]'; end if;
    with saved as (insert into lumen.activity("companyId","bookingId",kind,at,actor,topic,body,unread)
      values(ticket."companyId",bid,action,now_ms,case when cid is not null then who end,p->>'topic',p->>'body',(cid is not null)::int)
      returning id) select jsonb_agg(saved) into result from saved;
 when 'caseUnread' then
    select jsonb_agg(jsonb_build_object('bookingId',b."bookingId")) into result
     from lumen.passes b where b."userId"=who and exists(select from lumen.activity m where m."bookingId"=b."bookingId" and m.unread=1);
 when 'caseRead' then
    update lumen.activity a set unread=0 where a."bookingId"=bid and a.id<=(p->>'through')::bigint and a.unread=1
      and exists(select from lumen.passes b where b."bookingId"=bid and b."userId"=who);
 when 'caseQueue' then
    select jsonb_agg(r order by r.id desc) into result from (
     select distinct on (a."bookingId") a.id,a."bookingId",b.start,a.kind,a.topic,a.at from lumen.activity a
     join lumen.passes b on a."bookingId"=b."bookingId"
     where a."companyId"=cid and a.body is not null order by a."bookingId",a.id desc) r;
 when 'caseCounts' then
    select jsonb_agg(r) into result from (select kind,count(*) as n from lumen.activity where "companyId"=cid and at>now_ms-86400000 group by kind) r;
 when 'caseAudit' then
    select jsonb_agg(r order by r.id desc) into result from (
     select a.id,a."bookingId",a.kind,a.at,
      case when a.actor is not null then coalesce((select 'Staff · ' || right(s.id,6) from lumen.staff s where s."companyId"=a."companyId" and s."userId"=a.actor),'Venue team') end as staff
     from lumen.activity a where a."companyId"=cid and (p->>'before' is null or a.id<(p->>'before')::bigint)
     order by a.id desc limit 51) r;
 else raise invalid_parameter_value;
 end case;
 return coalesce(result,'[]'::jsonb);
end $$;
revoke all on function lumen.operations(text,jsonb) from public,anon,authenticated;
grant execute on function lumen.operations(text,jsonb) to anon;
create or replace function public.lumen_api(op text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$
 select case when op in ('caseAccess','caseThread','casePost','caseUnread','caseRead','caseQueue','caseCounts','caseAudit')
  then lumen.operations(op,p) else lumen.dispatch(op,p) end
$$;
