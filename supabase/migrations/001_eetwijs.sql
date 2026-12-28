begin;
-- Eetwijs 3: separate non-exposed schema. Only the authenticated RPC API is exposed.
create schema eetwijs_private;
revoke all on schema eetwijs_private from public, anon, authenticated;
create table eetwijs_private.households(
 id uuid primary key default gen_random_uuid(),
 revision bigint not null default 0,
 shared jsonb not null default '{"foods":[],"plans":[],"shopping":[]}'::jsonb,
 invite_code uuid unique default gen_random_uuid(),
 invite_expires timestamptz not null default now()+interval '48 hours'
);
create table eetwijs_private.members(
 user_id uuid primary key references auth.users(id) on delete cascade,
 household_id uuid not null references eetwijs_private.households(id) on delete cascade,
 role text not null check(role in ('Irma','Tijmen')),
 private_data jsonb not null default '{"plans":[],"logs":[],"preferences":{},"personalNotes":{},"shareInsights":false}'::jsonb,
 unique(household_id,role)
);
alter table eetwijs_private.households enable row level security;
alter table eetwijs_private.members enable row level security;
revoke all on all tables in schema eetwijs_private from public, anon, authenticated;
-- No direct policies/grants on private schema: through functions only.
create function eetwijs_private.ew_create(p_role text) returns void
language plpgsql security definer set search_path='' as $$
declare h uuid; u uuid:=auth.uid();
begin
 if u is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_role is null or p_role not in ('Irma','Tijmen') then raise exception 'INVALID_ROLE'; end if;
 if exists(select 1 from eetwijs_private.members where user_id=u) then raise exception 'ALREADY_MEMBER'; end if;
 insert into eetwijs_private.households default values returning id into h;
 insert into eetwijs_private.members(user_id,household_id,role) values(u,h,p_role);
end;
$$;
create function eetwijs_private.ew_join(p_code uuid) returns void
language plpgsql security definer set search_path='' as $$
declare h uuid; r text; u uuid:=auth.uid();
begin
 if u is null then raise exception 'AUTH_REQUIRED'; end if;
 if exists(select 1 from eetwijs_private.members where user_id=u) then raise exception 'ALREADY_MEMBER'; end if;
 select id into h from eetwijs_private.households where invite_code=p_code and invite_expires>now() for update;
 if h is null then raise exception 'INVALID_INVITATION'; end if;
 select role into r from eetwijs_private.members where household_id=h;
 if r is null or (select count(*) from eetwijs_private.members where household_id=h)<>1 then raise exception 'INVALID_INVITATION'; end if;
 insert into eetwijs_private.members(user_id,household_id,role) values(u,h,case when r='Irma' then 'Tijmen' else 'Irma' end);
 update eetwijs_private.households set invite_code=null,revision=revision+1 where id=h;
end;
$$;
create function eetwijs_private.ew_renew_invite() returns void
language plpgsql security definer set search_path='' as $$
declare h uuid; u uuid:=auth.uid();
begin
 if u is null then raise exception 'AUTH_REQUIRED'; end if;
 select household_id into h from eetwijs_private.members where user_id=u;
 if h is null then raise exception 'NOT_MEMBER'; end if;
 perform 1 from eetwijs_private.households where id=h for update;
 if (select count(*) from eetwijs_private.members where household_id=h)<>1 then raise exception 'HOUSEHOLD_FULL'; end if;
 update eetwijs_private.households set invite_code=gen_random_uuid(),invite_expires=now()+interval '48 hours',revision=revision+1 where id=h;
end;
$$;
-- Redacted projection; never expose another member's notes or unshared logs.
create function eetwijs_private.project_member(d jsonb,r text) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('role',r,'preferences',coalesce(d->'preferences','{}'::jsonb),
 'logs',coalesce((select jsonb_agg(jsonb_build_object('id',x->>'id','name',x->>'name','date',x->>'date','meal',x->>'meal','time',x->>'time','owner',r,'shared',true)) from jsonb_array_elements(coalesce(d->'logs','[]'::jsonb)) x where x->'shared'='true'::jsonb),'[]'::jsonb),
 'insights',case when d->'shareInsights'='true'::jsonb then
 (select jsonb_object_agg(n,summary) from (select n,jsonb_build_object('days',count(distinct x->>'date'),'choices',count(distinct lower(trim(x->>'name'))),'moments',count(x)) summary
 from (values (7),(30)) periods(n) left join lateral (select e as x from jsonb_array_elements(coalesce(d->'logs','[]'::jsonb)) e where e->>'date'>=(timezone('Europe/Amsterdam',now())::date-(n-1))::text and e->>'date'<=timezone('Europe/Amsterdam',now())::date::text) entries on true group by n) s)
 else null end);
$$;
revoke all on function eetwijs_private.project_member(jsonb,text) from public,anon,authenticated;
create function eetwijs_private.ew_read() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); m eetwijs_private.members%rowtype; h eetwijs_private.households%rowtype; partner jsonb;
begin
 if u is null then raise exception 'AUTH_REQUIRED'; end if;
 select * into m from eetwijs_private.members where user_id=u;
 if not found then return jsonb_build_object('member',false); end if;
 select * into h from eetwijs_private.households where id=m.household_id;
 select eetwijs_private.project_member(private_data,role) into partner from eetwijs_private.members where household_id=h.id and user_id<>u;
 return jsonb_build_object('member',true,'role',m.role,'revision',h.revision,'private',m.private_data,'shared',h.shared,'partner',partner,
 'invite',case when h.invite_expires>now() then h.invite_code else null end,'inviteExpires',h.invite_expires);
end;
$$;
-- Atomic compare-and-swap. Whole household revision prevents silent lost updates.
create function eetwijs_private.ew_save(p_revision bigint,p_private jsonb,p_shared jsonb) returns bigint
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); h uuid; r bigint;
begin
 if u is null then raise exception 'AUTH_REQUIRED'; end if;
 select household_id into h from eetwijs_private.members where user_id=u;
 if h is null then raise exception 'NOT_MEMBER'; end if;
 if p_revision is null or p_private is null or p_shared is null
 or jsonb_typeof(p_private)<>'object' or jsonb_typeof(p_shared)<>'object'
 or pg_column_size(p_private)>3000000 or pg_column_size(p_shared)>3000000
 or jsonb_typeof(p_private->'plans') is distinct from 'array'
 or jsonb_typeof(p_private->'logs') is distinct from 'array'
 or jsonb_typeof(p_private->'preferences') is distinct from 'object'
 or jsonb_typeof(p_private->'personalNotes') is distinct from 'object'
 or jsonb_typeof(p_private->'shareInsights') is distinct from 'boolean'
 or jsonb_typeof(p_shared->'foods') is distinct from 'array'
 or jsonb_typeof(p_shared->'plans') is distinct from 'array'
 or jsonb_typeof(p_shared->'shopping') is distinct from 'array' then raise exception 'INVALID_DATA'; end if;
 if exists(select 1 from jsonb_array_elements(p_shared->'plans') x where x->>'meal' is distinct from 'Avondeten' or x->>'scope' is distinct from 'shared') then raise exception 'INVALID_SHARED_PLAN'; end if;
 -- Store only supported top-level fields. The client also strips personal metadata from shared food/planning records.
 update eetwijs_private.households set shared=jsonb_build_object('foods',p_shared->'foods','plans',p_shared->'plans','shopping',p_shared->'shopping'),revision=revision+1 where id=h and revision=p_revision returning revision into r;
 if not found then raise exception 'REVISION_CONFLICT'; end if;
 update eetwijs_private.members set private_data=jsonb_build_object('plans',p_private->'plans','logs',p_private->'logs','preferences',p_private->'preferences','personalNotes',p_private->'personalNotes','shareInsights',p_private->'shareInsights') where user_id=u;
 return r;
end;
$$;
-- Only authenticated callers receive usage and execute on these five checked entry points.
-- No grants on tables, and no execute on the projection helper.
grant usage on schema eetwijs_private to authenticated;
revoke all on function eetwijs_private.ew_create(text),eetwijs_private.ew_join(uuid),eetwijs_private.ew_read(),eetwijs_private.ew_renew_invite(),eetwijs_private.ew_save(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function eetwijs_private.ew_create(text),eetwijs_private.ew_join(uuid),eetwijs_private.ew_read(),eetwijs_private.ew_renew_invite(),eetwijs_private.ew_save(bigint,jsonb,jsonb) to authenticated;

create function public.ew_create(p_role text) returns void language sql security invoker set search_path='' as $$ select eetwijs_private.ew_create(p_role) $$;
create function public.ew_join(p_code uuid) returns void language sql security invoker set search_path='' as $$ select eetwijs_private.ew_join(p_code) $$;
create function public.ew_renew_invite() returns void language sql security invoker set search_path='' as $$ select eetwijs_private.ew_renew_invite() $$;
create function public.ew_read() returns jsonb language sql stable security invoker set search_path='' as $$ select eetwijs_private.ew_read() $$;
create function public.ew_save(p_revision bigint,p_private jsonb,p_shared jsonb) returns bigint language sql security invoker set search_path='' as $$ select eetwijs_private.ew_save(p_revision,p_private,p_shared) $$;
revoke all on function public.ew_create(text),public.ew_join(uuid),public.ew_read(),public.ew_renew_invite(),public.ew_save(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.ew_create(text),public.ew_join(uuid),public.ew_read(),public.ew_renew_invite(),public.ew_save(bigint,jsonb,jsonb) to authenticated;
commit;
