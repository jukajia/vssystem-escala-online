import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333',D='44444444-4444-4444-8444-444444444444',E='55555555-5555-4555-8555-555555555555';
test('Commercial lifecycle, isolation, trial claims and immutable billing state',async()=>{
 const db=new PGlite();
 const as=async(uid)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.exec('set role authenticated')};
 const rpc=async(op,args={})=>(await db.query('select public.escala_rpc($1,$2::jsonb) as result',[op,JSON.stringify(args)])).rows[0].result;
 const create={name:'Alpha',unit:'Matriz',owner:'Admin'};
 const op=async(sql,params=[])=>{await db.exec('reset role');return db.query(sql,params)};
 try{
 await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 insert into auth.users values('${A}','owner@alpha.test',now()),('${B}','owner@beta.test',now()),('${C}','member@test.test',now()),('${D}','pending@test.test',null),('${E}','owner@alpha.test',now());`);
 const migrations=readdirSync('supabase/migrations').sort();
 for(const file of migrations.filter(x=>x<'20261225223000'))await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
 await as(A);const alpha=await rpc('create_workspace',create);
 const before=await rpc('bootstrap');
 await db.exec('reset role');for(const file of migrations.filter(x=>x>='20261225223000'&&x<'20261226003000'))await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
 await as(A);const old=await rpc('bootstrap');assert.deepEqual({...old,billing:undefined},{...before,billing:undefined});assert.equal(old.billing.state,'trial');
 assert.equal(old.billing.monthly_price_cents,9990);
 assert.equal((await rpc('profile')).id,alpha.id);
 await as(D);await assert.rejects(rpc('create_workspace',create),/CONFIRME_SEU_EMAIL/);
 await as(E);assert.equal((await rpc('onboarding_status')).approved,false);await assert.rejects(rpc('create_workspace',create),/TESTE_JA_UTILIZADO/);
 await as(B);assert.equal((await rpc('onboarding_status')).approved,true);
 const beta=await rpc('create_workspace',{...create,name:'Beta'});assert.equal(beta.company_admin,true);
 let bill=await rpc('billing_status');assert.equal(bill.state,'trial');assert.equal(bill.unit_price_cents,9990);
 assert.equal(bill.paid_until,null);assert.ok(Math.abs(new Date(bill.trial_ends_at).getTime()-Date.now()-30*86400000)<60000);
 await assert.rejects(rpc('create_workspace',create),/CONTA_JA_VINCULADA/);
 await assert.rejects(rpc('bootstrap',{workspaceId:alpha.workspace_id}),/UNIDADE_NAO_AUTORIZADA/);
 await assert.rejects(db.query("select escala_private.escala_rpc_core('create_store','{}')"),/permission denied/);
 await assert.rejects(db.query("update escala_private.company_billing set paid_store_limit=200"),/permission denied/);
 await rpc('create_store',{name:'Filial'});bill=await rpc('billing_status');assert.equal(bill.store_count,2);assert.equal(bill.monthly_price_cents,19980);
 const invite=await rpc('save_user',{user:{username:'member@test.test',responsible_name:'Member',role:'gerente',active:true}});
 const cid=(await op('select company_id from escala_private.workspaces where id=$1',[beta.workspace_id])).rows[0].company_id;
 // The trial expires without a credit card or an automatic grace period.
 await op("update escala_private.company_billing set trial_started_at=now()-interval '31 days',trial_ends_at=now()-interval '1 second' where company_id=$1",[cid]);
 await as(B);assert.equal((await rpc('billing_status')).state,'readonly');assert.equal((await rpc('bootstrap')).billing.can_write,false);
 assert.equal((await rpc('list_stores')).length,2);assert.equal(await rpc('load_schedule',{departmentId:(await rpc('bootstrap')).departments[0].id,year:2027,month:1}),null);
 for(const operation of ['create_store','save_user','save_department','save_settings','save_employee','save_schedule','request_schedule_revision','link_company_department','import_cashier_history','delete_employee','add_audit','activate_subscription'])
   await assert.rejects(rpc(operation,{name:'X',paid_until:'2099-01-01',can_write:true}),/ASSINATURA_SOMENTE_CONSULTA/);
 await rpc('save_visual_preferences',{preferences:{mode:'high-contrast',icons:true}});
 await as(C);const member=await rpc('accept_invite',{code:invite.invite_code});assert.equal(member.workspace_id,beta.workspace_id);
 bill=await rpc('billing_status',{workspaceId:alpha.workspace_id});assert.equal(bill.state,'readonly');assert.equal(bill.store_count,undefined);
 await assert.rejects(rpc('save_employee',{}),/ASSINATURA_SOMENTE_CONSULTA/);
 await as(A);assert.equal((await rpc('billing_status')).state,'trial');await rpc('save_department',{name:'Outro setor'});
 // Simulated trusted settlement. No payment is sent externally.
 await op("update escala_private.company_billing set paid_until=now()+interval '30 days',paid_store_limit=1 where company_id=$1",[cid]);
 await as(B);assert.equal((await rpc('billing_status')).state,'readonly');
 await op("update escala_private.company_billing set paid_store_limit=2 where company_id=$1",[cid]);
 await as(B);assert.equal((await rpc('billing_status')).state,'active');
 await rpc('save_department',{name:'Restored'});
 await assert.rejects(rpc('create_store',{name:'Third'}),/ASSINATURA_LIMITE_LOJAS/);
 await op("update escala_private.company_billing set paid_store_limit=3 where company_id=$1",[cid]);
 await as(B);await rpc('create_store',{name:'Third'});assert.equal((await rpc('billing_status')).monthly_price_cents,29970);
 await op("update escala_private.company_billing set paid_until=now()-interval '4 days' where company_id=$1",[cid]);
 await as(B);assert.equal((await rpc('billing_status')).state,'grace');await rpc('save_department',{name:'Grace'});
 await assert.rejects(rpc('create_store',{name:'Fourth'}),/ASSINATURA_LIMITE_LOJAS/);
 await op("update escala_private.company_billing set paid_until=now()-interval '5 days 1 second' where company_id=$1",[cid]);
 await as(B);assert.equal((await rpc('billing_status')).state,'readonly');
 assert.ok((await rpc('bootstrap')).departments.some(d=>d.name==='Grace'));
 await assert.rejects(rpc('save_department',{name:'No'}),/ASSINATURA_SOMENTE_CONSULTA/);
 await db.exec('reset role');await db.exec('set role anon');
 await assert.rejects(rpc('billing_status'),/permission denied/);
 }finally{await db.close()}
});
