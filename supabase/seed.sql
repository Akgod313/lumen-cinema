insert into lumen.users select * from jsonb_populate_recordset(null::lumen.users,$seed$[{"id":"sample0","name":"Aditi Rao","email":"aditi.rao@example.test","role":"user","password":null},{"id":"sample1","name":"Kabir Singh","email":"kabir.singh@example.test","role":"user","password":null},{"id":"sample2","name":"Isha Menon","email":"isha.menon@example.test","role":"user","password":null},{"id":"sample3","name":"Arjun Shah","email":"arjun.shah@example.test","role":"user","password":null},{"id":"sample4","name":"Mira Joshi","email":"mira.joshi@example.test","role":"user","password":null},{"id":"sample5","name":"Anika Das","email":"anika.das@example.test","role":"user","password":null},{"id":"sample6","name":"Rohan Patel","email":"rohan.patel@example.test","role":"user","password":null},{"id":"sample7","name":"Riya Bose","email":"riya.bose@example.test","role":"user","password":null},{"id":"sample8","name":"Dev Kumar","email":"dev.kumar@example.test","role":"user","password":null},{"id":"sample9","name":"Sara Ali","email":"sara.ali@example.test","role":"user","password":null},{"id":"sample10","name":"Veer Mehta","email":"veer.mehta@example.test","role":"user","password":null},{"id":"sample11","name":"Tara Roy","email":"tara.roy@example.test","role":"user","password":null},{"id":"demo","name":"Alex Morgan","email":"guest@lumen.test","role":"user","password":null},{"id":"admin","name":"Lumen Admin","email":"admin@lumen.test","role":"admin","password":null}]$seed$) on conflict do nothing;
insert into lumen.halls select * from jsonb_populate_recordset(null::lumen.halls,$seed$[{"id":"orion","name":"Orion Mall · Hall 1","rows":8,"cols":14,"format":"IMAX","price":450,"rotation":0},{"id":"forum","name":"Forum South · Hall 3","rows":7,"cols":12,"format":"Dolby Atmos","price":320,"rotation":1},{"id":"phoenix","name":"Phoenix Marketcity · Hall 2","rows":9,"cols":16,"format":"IMAX","price":480,"rotation":2},{"id":"garuda","name":"Garuda Mall · Hall 4","rows":6,"cols":10,"format":"2D","price":240,"rotation":3},{"id":"nexus","name":"Nexus Koramangala · Hall 5","rows":8,"cols":12,"format":"Dolby Atmos","price":350,"rotation":4},{"id":"studio","name":"Indiranagar · Studio 6","rows":5,"cols":8,"format":"2D","price":280,"rotation":3}]$seed$) on conflict do nothing;
-- Generate fictional bookings for upcoming IST shows. Studio 6 stays empty.
with slots as (
 select h.*, i, floor(extract(epoch from ((current_date + d + time '00:00' +
 (array[540,755,970,1185,1400])[i] * interval '1 minute') at time zone 'Asia/Kolkata'))*1000)::bigint as ms
 from lumen.halls h cross join generate_series(0,4) d cross join generate_series(1,5) i
 where h.id in ('orion','forum','phoenix','garuda','nexus')
), picked as (
 select *, (array['interstellar','dune','batman','spider','oppenheimer'])[1+((rotation+i-1)%5)] as movie,
 row_number() over(order by ms,id) as n from slots where ms>extract(epoch from now())*1000
), pairs as materialized (
 select p.*, r, c, floor(random()*12)::int as person, gen_random_uuid()::text as ref,
 floor((extract(epoch from now())-random()*86400)*1000)::bigint as booked
 from picked p cross join lateral generate_series(1,p.rows) r cross join lateral generate_series(1,p.cols,2) c
 where (n<=12 or n%5=0) and random()<0.23
)
insert into lumen.admissions("hallId",start,seat,"bookingId","bookedAt","movieId",price,"userId")
select id,ms,chr(64+r)||(c+offset_n),upper(left(ref,8)||substr(ref,10,4)),booked,movie,price,'sample'||person
from pairs cross join generate_series(0,1) offset_n where c+offset_n<=cols
and not exists(select from lumen.admissions) on conflict do nothing;
