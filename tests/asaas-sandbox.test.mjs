import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {billingHandler,webhookHandler,normalizedPayment,validInvoiceUrl} from '../supabase/functions/_shared/asaas.mjs';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333';
test('Sandbox billing SQL: disabled by default, trusted role only, exact amounts, idempotence and review',async()=>{
 const db=new PGlite();
 async function as(u){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);await db.exec('set role authenticated')}
 const rpc=async(op,args={})=>(await db.query('select public.escala_rpc($1,$2::jsonb) as result',[op,JSON.stringify(args)])).rows[0].result;
 async function server(action,p){await db.exec('reset role');await db.exec('set role service_role');return (await db.query('select public.asaas_backend($1,$2::jsonb) as result',[action,JSON.stringify(p)])).rows[0].result}
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 insert into auth.users values('${A}','owner@alpha.test',now()),('${B}','owner@beta.test',now()),('${C}','member@test.test',now());`);
 for(const file of readdirSync('supabase/migrations').sort())await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
 await as(A);const alpha=await rpc('create_workspace',{name:'Alpha',unit:'Matriz',owner:'Admin'});await rpc('create_store',{name:'Filial'});
 await as(B);await rpc('create_workspace',{name:'Beta',unit:'Matriz',owner:'Admin'});
 await as(A);const invite=await rpc('save_user',{user:{username:'member@test.test',responsible_name:'Member',role:'gerente',active:true}});
 await as(C);await rpc('accept_invite',{code:invite.invite_code});
 await assert.rejects(db.query("select public.asaas_backend('reserve','{}')"),/permission denied/);
 await assert.rejects(server('reserve',{user_id:A,stores:2}),/SANDBOX_DESABILITADO/);
 await db.exec('reset role');await db.exec('update escala_private.asaas_sandbox_config set enabled=true');
 await assert.rejects(server('reserve',{user_id:C,stores:2}),/PERMISSAO_NEGADA/);
 await assert.rejects(server('reserve',{user_id:A,stores:1}),/QUANTIDADE_LOJAS_INVALIDA/);
 const res=await server('reserve',{user_id:A,stores:2,amount_cents:1});assert.equal(res.invoice.amount_cents,19980);assert.equal(res.new,true);
 assert.equal((await server('reserve',{user_id:A,stores:3})).invoice.id,res.invoice.id);
 assert.deepEqual(await server('list',{user_id:B}),[]);
 const id=res.invoice.id;
 await server('customer',{invoice_id:id,customer_id:'cus_mock'});
 const data={invoice_id:id,external_reference:id,provider_id:'pay_mock',customer_id:'cus_mock',amount_cents:19980,provider_status:'PENDING',invoice_url:'https://sandbox.asaas.com/i/mock'};
 await assert.rejects(server('reconcile',{...data,amount_cents:1,provider_status:'RECEIVED'}),/PAGAMENTO_DIVERGENTE/);
 await assert.rejects(server('reconcile',{...data,customer_id:'cus_other',provider_status:'RECEIVED'}),/PAGAMENTO_DIVERGENTE/);
 assert.equal((await server('reconcile',data)).status,'pending');
 await as(A);assert.equal((await rpc('billing_status')).paid_until,null);
 assert.equal((await server('reconcile',{...data,provider_status:'CONFIRMED'})).status,'paid');
 await as(A);const first=await rpc('billing_status');assert.equal(first.paid_store_limit,2);assert.ok(first.paid_until);
 await server('reconcile',{...data,provider_status:'RECEIVED'});
 await as(A);assert.equal((await rpc('billing_status')).paid_until,first.paid_until);
 await assert.rejects(server('reserve',{user_id:A,stores:2}),/RENOVACAO_ANTECIPADA/);
 await db.exec('reset role');await db.query("update escala_private.company_billing set trial_started_at=now()-interval '31 days',trial_ends_at=now()-interval '1 day',paid_until=now()+interval '2 days' where company_id=$1",[res.company_id]);
 const renewal=await server('reserve',{user_id:A,stores:3});assert.equal(renewal.new,true);assert.equal(renewal.invoice.customer_id,'cus_mock');
 await server('reconcile',{...data,provider_status:'REFUNDED',adverse:true});
 await as(A);assert.equal((await rpc('billing_status')).state,'readonly');await assert.rejects(rpc('save_department',{name:'No'}),/ASSINATURA_SOMENTE_CONSULTA/);
 await server('reconcile',{...data,provider_status:'RECEIVED'});await as(A);assert.equal((await rpc('billing_status')).payment_review,true);
 await as(B);assert.equal((await rpc('billing_status')).state,'trial');
 await as(C);assert.equal((await rpc('billing_status')).sandbox_enabled,undefined);
 }finally{await db.close()}
});
test('Adapter never trusts webhook payload, rejects unauthenticated calls and never uses live URLs',async()=>{
 const env={ASAAS_SANDBOX_ENABLED:'true',ASAAS_SANDBOX_API_KEY:'mock',ASAAS_SANDBOX_WEBHOOK_TOKEN:'x'.repeat(40),SUPABASE_URL:'https://test.supabase.co',ASAAS_SANDBOX_PROJECT_URL:'https://test.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'mockService',SUPABASE_ANON_KEY:'mockAnon',ASAAS_SANDBOX_APP_ORIGIN:'https://preview.example.test'};
 const id='44444444-4444-4444-8444-444444444444';const calls=[];
 const provider={id:'pay_mock',customer:'cus_mock',externalReference:id,value:99.9,status:'PENDING',invoiceUrl:'https://sandbox.asaas.com/i/mock'};
 const fake=async(url,opts)=>{calls.push({url,method:opts.method,body:opts.body?JSON.parse(opts.body):null});
 if(url.endsWith('/auth/v1/user'))return Response.json({id:A});
 if(url.endsWith('/rest/v1/rpc/asaas_backend')){const p=JSON.parse(opts.body);
 if(p.action==='reserve')return Response.json({new:true,invoice:{id,stores:1,amount_cents:9990,due_date:'2027-01-01',status:'creating',customer_id:'cus_mock'}});
 if(p.action==='reconcile')return Response.json({status:'pending'});
 }
 if(url.endsWith('/payments')||url.endsWith('/payments/pay_mock'))return Response.json(provider);
 throw Error('Unexpected endpoint')
 };
 const req=(payload,headers={})=>new Request('https://test.example/api',{method:'POST',body:JSON.stringify(payload),headers});
 const webhook=webhookHandler(env,fake),billing=billingHandler(env,fake);
 assert.equal((await webhook(req({event:'PAYMENT_RECEIVED',payment:{id:'pay_mock'}}))).status,401);assert.equal(calls.length,0);
 assert.equal((await webhook(req({event:'PAYMENT_RECEIVED',payment:{id:'pay_mock',status:'RECEIVED',value:0.01}},{'asaas-access-token':env.ASAAS_SANDBOX_WEBHOOK_TOKEN}))).status,200);
 assert.equal(calls.at(-1).body.p.provider_status,'PENDING');assert.equal(calls.at(-1).body.p.amount_cents,9990);
 assert.equal((await billing(req({action:'create',stores:1}))).status,401);
 assert.equal((await billing(req({action:'create',stores:1,name:'Teste',document:'12345678901',value:0.01,user_id:B},{authorization:'Bearer test'}))).status,200);
 const reserved=calls.find(x=>x.body?.action==='reserve');assert.equal(reserved.body.p.user_id,A);
 const post=calls.find(x=>x.url.endsWith('/payments'));assert.equal(post.body.value,99.9);assert.equal(post.body.billingType,'UNDEFINED');
 assert.ok(calls.filter(x=>x.url.includes('asaas.com')).every(x=>x.url.startsWith('https://api-sandbox.asaas.com/v3/')));
 assert.equal(validInvoiceUrl('https://asaas.com.evil.test/i/a'),null);assert.equal(validInvoiceUrl('javascript:alert(1)'),null);
 assert.throws(()=>normalizedPayment({...provider,value:0.001}),/PAGAMENTO_DIVERGENTE/);
 const blocked=billingHandler({...env,ASAAS_SANDBOX_ENABLED:'false'},fake);assert.equal((await blocked(req({}))).status,503);
 const refused=billingHandler({...env,SUPABASE_URL:'https://hfrpuiiibstgkxtuwqjm.supabase.co',ASAAS_SANDBOX_PROJECT_URL:'https://hfrpuiiibstgkxtuwqjm.supabase.co'},fake);assert.equal((await refused(req({}))).status,503);
});
