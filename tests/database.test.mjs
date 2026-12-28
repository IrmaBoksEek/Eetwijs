import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const userA='00000000-0000-4000-8000-000000000001',userB='00000000-0000-4000-8000-000000000002',outsider='00000000-0000-4000-8000-000000000003';
test('Postgres migration, authenticated household access and private projections',async()=>{
 const pg=new PGlite();
 await pg.exec("create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$; grant usage on schema auth to authenticated,anon; grant execute on function auth.uid() to authenticated,anon;");
 await pg.query('insert into auth.users values ($1),($2),($3)',[userA,userB,outsider]);
 await pg.exec(await readFile(new URL('../supabase/migrations/001_eetwijs.sql',import.meta.url),'utf8'));
 async function as(id){await pg.exec('reset role; set role authenticated;');await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);}
 async function call(name,args=[]){let placeholders=args.map((_,i)=>'$'+(i+1)).join(',');return (await pg.query('select public.'+name+'('+placeholders+') as data',args)).rows[0].data;}
 await pg.exec('set role anon');
 await assert.rejects(call('ew_read'),/permission denied/);
 await as(userA);await assert.rejects(pg.query('select * from eetwijs_private.members'),/permission denied/);
 assert.equal((await call('ew_read')).member,false);
 await call('ew_create',['Irma']);let a=await call('ew_read');assert.equal(a.role,'Irma');assert(a.invite);
 const code=a.invite;
 await as(userB);await assert.rejects(call('ew_join',['11111111-1111-4111-8111-111111111111']),/INVALID_INVITATION/);
 await call('ew_join',[code]);let b=await call('ew_read');assert.equal(b.role,'Tijmen');assert.equal(b.invite,null);assert.equal(b.partner.role,'Irma');
 await as(outsider);assert.equal((await call('ew_read')).member,false);await assert.rejects(call('ew_join',[code]),/INVALID_INVITATION/);
 await assert.rejects(call('ew_save',[b.revision,JSON.stringify({}),JSON.stringify({})]),/NOT_MEMBER/);
 await as(userA);a=await call('ew_read');
 const own={plans:[{id:'p',name:'Private lunch',meal:'Lunch',scope:'private'}],logs:[{id:'l1',name:'Not shared',date:'2026-12-28',notes:'private note',shared:false},{id:'l2',name:'Shared breakfast',date:'2026-12-28',meal:'Ontbijt',notes:'secret log note',feeling:'secret feeling',shared:true}],preferences:{f1:'Favoriet'},personalNotes:{f1:'private favourite note'},shareInsights:true};
 const shared={foods:[{id:'f1',name:'Pasta'}],plans:[{id:'d1',name:'Pasta',meal:'Avondeten',scope:'shared'}],shopping:[]};
 await call('ew_save',[a.revision,JSON.stringify(own),JSON.stringify(shared)]);
 await assert.rejects(call('ew_save',[a.revision,JSON.stringify(own),JSON.stringify(shared)]),/REVISION_CONFLICT/);
 await as(userB);b=await call('ew_read');assert.equal(b.partner.preferences.f1,'Favoriet');assert.equal(b.partner.logs.length,1);assert.equal(b.partner.logs[0].name,'Shared breakfast');assert.equal(b.partner.logs[0].notes,undefined);assert.equal(b.partner.logs[0].feeling,undefined);assert(b.partner.insights['7']);
 assert(!JSON.stringify(b).includes('Not shared'));assert(!JSON.stringify(b).includes('Private lunch'));assert(!JSON.stringify(b).includes('private favourite note'));
 assert.equal(b.shared.plans[0].name,'Pasta');
 await as(userA);a=await call('ew_read');assert.equal(a.private.logs.length,2);own.logs[1].shared=false;own.shareInsights=false;await call('ew_save',[a.revision,JSON.stringify(own),JSON.stringify(shared)]);
 await as(userB);b=await call('ew_read');assert.deepEqual(b.partner.logs,[]);assert.equal(b.partner.insights,null);
 // A different user can create a household, but cannot read this one.
 await as(outsider);await call('ew_create',['Irma']);let o=await call('ew_read');assert.equal(o.shared.foods.length,0);assert.equal(o.partner,null);
 await pg.close();
});
