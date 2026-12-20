-- Run privately in the SQL editor. Save the returned secret only in server configuration.
with k as materialized (select encode(extensions.gen_random_bytes(32),'hex') secret), added as (insert into lumen.api_keys(hash) select encode(extensions.digest(secret,'sha256'),'hex') from k returning hash) select secret from k,added;
