begin;
insert into lumen.api_keys(hash) values(encode(extensions.digest('temporary-test','sha256'),'hex'));
set local role anon;
do $$
declare
 b jsonb := '{"hallId":"smoke","start":4102444800000,"movieId":"dune","userId":"demo","bookingId":"mock","bookedAt":123456,"seats":["A1","A2"]}';
 h jsonb := '{"actor":"admin","id":"smoke","name":"Smoke Test Hall","rows":4,"cols":8,"format":"2D","price":200}';
 sess jsonb := '{"key":"smoke","userId":"demo","expires":4102444800000}';
begin
 begin
   perform public.lumen_api('rooms','{}'); raise exception 'missing key allowed';
 exception when insufficient_privilege then null; end;
 perform set_config('request.headers','{"x-lumen-key":"temporary-test"}',true);
 begin
   perform public.lumen_api('overview','{"actor":"demo"}'); raise exception 'admin bypass';
 exception when insufficient_privilege then null; end;
 assert jsonb_array_length(public.lumen_api('rooms','{}'))>=1;
 assert jsonb_array_length(public.lumen_api('add',h))=1;
 assert jsonb_array_length(public.lumen_api('account','{"email":"guest@lumen.test"}'))=1;
 perform public.lumen_api('issue',sess);
 assert public.lumen_api('session',sess)->0->>'id'='demo';
 perform public.lumen_api('revoke',sess);
 assert public.lumen_api('session',sess)='[]';
 perform public.lumen_api('book',b);
 begin
   perform public.lumen_api('book',b||'{"seats":["A3","A1"]}'::jsonb); raise exception 'double booking';
 exception when unique_violation then null; end;
 assert jsonb_array_length(public.lumen_api('seats',b))=2;
 assert jsonb_array_length(public.lumen_api('tickets',b))>=2;
 assert jsonb_array_length(public.lumen_api('breakdown',b||h))=2;
 assert jsonb_array_length(public.lumen_api('counts','{}'))>=1;
 assert jsonb_array_length(public.lumen_api('overview',h))>=1;
 assert public.lumen_api('remove',h)='[]';
 h:=h||'{"id":"empty","name":"Empty Smoke Hall"}'::jsonb;
 assert jsonb_array_length(public.lumen_api('add',h))=1;
 assert jsonb_array_length(public.lumen_api('remove',h))=1;
 assert jsonb_array_length(public.lumen_api('register','{"name":"Test","email":"test-smoke@example.test","id":"mock","password":"mock"}'))=1;
end $$;
select 'passed' as checks;
rollback;
