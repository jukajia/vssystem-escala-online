const base='https://api-sandbox.asaas.com/v3';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const paymentId=/^pay_[A-Za-z0-9_-]{1,100}$/;
const customerId=/^cus_[A-Za-z0-9_-]{1,100}$/;
const adverseEvents=new Set(['PAYMENT_REFUNDED','PAYMENT_PARTIALLY_REFUNDED','PAYMENT_REFUND_IN_PROGRESS','PAYMENT_CHARGEBACK_REQUESTED','PAYMENT_CHARGEBACK_DISPUTE','PAYMENT_AWAITING_CHARGEBACK_REVERSAL','PAYMENT_RECEIVED_IN_CASH_UNDONE']);
export function validInvoiceUrl(value){
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(u.hostname==='asaas.com'||u.hostname.endsWith('.asaas.com'))&&value.length<=1000?u.href:null}catch{return null}
}
export function normalizedPayment(p,adverse=false){
 if(!p||!paymentId.test(p.id??'')||!customerId.test(p.customer??'')||!uuid.test(p.externalReference??'')||
 typeof p.value!=='number'||!Number.isFinite(p.value)||p.value<=0||Math.abs(p.value*100-Math.round(p.value*100))>0.000001||
 typeof p.status!=='string'||p.status.length>80)throw new Error('PAGAMENTO_DIVERGENTE');
 const url=p.invoiceUrl==null?null:validInvoiceUrl(p.invoiceUrl);
 if(p.invoiceUrl!=null&&!url)throw new Error('LINK_INVALIDO');
 return {invoice_id:p.externalReference,external_reference:p.externalReference,provider_id:p.id,customer_id:p.customer,amount_cents:Math.round(p.value*100),provider_status:p.deleted?'DELETED':p.status,invoice_url:url,adverse};
}
export async function equalSecret(a,b){
 if(!a||!b||a.length>255||b.length<32||b.length>255)return false;
 const enc=new TextEncoder(),x=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(a))),y=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(b)));
 let d=0;for(let i=0;i<x.length;i++)d|=x[i]^y[i];return d===0
}
function response(value,status=200,origin){
 const headers={'Content-Type':'application/json','Cache-Control':'no-store'};
 if(origin){headers['Access-Control-Allow-Origin']=origin;headers['Vary']='Origin';headers['Access-Control-Allow-Headers']='authorization, apikey, content-type, x-client-info';headers['Access-Control-Allow-Methods']='POST, OPTIONS'}
 return new Response(JSON.stringify(value),{status,headers});
}
async function body(req){
 const max=32768;
 if(Number(req.headers.get('content-length')??0)>max)throw new Error('REQUISICAO_INVALIDA');
 const reader=req.body?.getReader();if(!reader)throw new Error('REQUISICAO_INVALIDA');let length=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>max){await reader.cancel();throw new Error('REQUISICAO_INVALIDA')}chunks.push(value)}}finally{reader.releaseLock()}
 const merged=new Uint8Array(length);let pos=0;for(const chunk of chunks){merged.set(chunk,pos);pos+=chunk.byteLength}
 const result=JSON.parse(new TextDecoder().decode(merged));if(!result||typeof result!=='object'||Array.isArray(result))throw new Error('REQUISICAO_INVALIDA');return result
}
const safeCodes=new Set(['SANDBOX_DESABILITADO','PERMISSAO_NEGADA','ASSINATURA_EM_REVISAO','RENOVACAO_ANTECIPADA','QUANTIDADE_LOJAS_INVALIDA','REQUISICAO_INVALIDA','DADOS_PAGADOR_INVALIDOS','COBRANCA_EM_CONCILIACAO']);
function checkedEnv(env){
 // Defense in depth: a matching explicitly nominated homologation URL and the private DB switch are both necessary.
 if(env.ASAAS_SANDBOX_ENABLED!=='true'||!env.ASAAS_SANDBOX_API_KEY||!env.SUPABASE_URL||env.SUPABASE_URL!==env.ASAAS_SANDBOX_PROJECT_URL||
 !env.SUPABASE_SERVICE_ROLE_KEY||!env.SUPABASE_ANON_KEY||env.SUPABASE_URL.includes('hfrpuiiibstgkxtuwqjm'))throw new Error('SANDBOX_DESABILITADO');
 // Test adapter has no production payment URL or mode.
 return env
}
export function createAdapter(env,fetcher=fetch){
 const e=checkedEnv(env);
 async function call(url,options){
   const r=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(12000)});
   const data=await r.json().catch(()=>null);if(!r.ok||data===null){
     const code=data?.message;
     if(safeCodes.has(code))throw new Error(code);
     throw new Error('SERVICO_INDISPONIVEL')
   }return data;
 }
 const serviceHeaders={'apikey':e.SUPABASE_SERVICE_ROLE_KEY,'Authorization':'Bearer '+e.SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json'};
 return {
  auth:async token=>{const result=await call(e.SUPABASE_URL+'/auth/v1/user',{headers:{apikey:e.SUPABASE_ANON_KEY,Authorization:'Bearer '+token}});if(!uuid.test(result.id??''))throw new Error('PERMISSAO_NEGADA');return result.id},
  rpc:(action,p)=>call(e.SUPABASE_URL+'/rest/v1/rpc/asaas_backend',{method:'POST',headers:serviceHeaders,body:JSON.stringify({action,p})}),
  provider:(path,method='GET',payload)=>call(base+path,{method,headers:{access_token:e.ASAAS_SANDBOX_API_KEY,'User-Agent':'VSSystem-Escala-Sandbox/0.3.1','Content-Type':'application/json',Accept:'application/json'},...(payload?{body:JSON.stringify(payload)}:{})})
 }
}
function safeInvoice(i){return {id:i.id,status:i.status,stores:i.stores,amount_cents:i.amount_cents,due_date:i.due_date,invoice_url:validInvoiceUrl(i.invoice_url),created_at:i.created_at,confirmed_at:i.confirmed_at,entitlement_until:i.entitlement_until}}
export function billingHandler(env,fetcher=fetch){
 return async req=>{
   const origin=req.headers.get('origin'),allowed=env.ASAAS_SANDBOX_APP_ORIGIN;
   if(origin&&origin!==allowed)return response({error:'ORIGEM_NAO_AUTORIZADA'},403);
   if(req.method==='OPTIONS')return response({},200,origin);
   if(req.method!=='POST')return response({error:'METODO_INVALIDO'},405,origin);
   let adapter;try{adapter=createAdapter(env,fetcher)}catch{return response({error:'SANDBOX_DESABILITADO'},503,origin)}
   const token=req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];if(!token)return response({error:'AUTENTICACAO_NECESSARIA'},401,origin);
   let user;try{user=await adapter.auth(token)}catch{return response({error:'AUTENTICACAO_NECESSARIA'},401,origin)}
   try{
     const p=await body(req);
     if(p.action==='list'){const rows=await adapter.rpc('list',{user_id:user});return response({invoices:rows.map(safeInvoice)},200,origin)}
     if(p.action!=='create'||!Number.isSafeInteger(p.stores)||p.stores<1||p.stores>1000)throw new Error('REQUISICAO_INVALIDA');
     // Validate before reserving: only fictional payer data in the Sandbox, never card data.
     const name=typeof p.name==='string'?p.name.trim():'',document=typeof p.document==='string'?p.document.replace(/[.\/\s-]/g,''):'';
     if(!name||name.length>120||!/^\d{11}(\d{3})?$/.test(document))throw new Error('DADOS_PAGADOR_INVALIDOS');
     const reserved=await adapter.rpc('reserve',{user_id:user,stores:p.stores});
     const inv=reserved.invoice;
     if(!reserved.new){return response({invoice:safeInvoice(inv)},200,origin)}
     let customer=inv.customer_id;
     if(!customer){
       const created=await adapter.provider('/customers','POST',{name,cpfCnpj:document,externalReference:reserved.company_id,notificationDisabled:true});
       if(!customerId.test(created.id??''))throw new Error('COBRANCA_EM_CONCILIACAO');
       customer=created.id;await adapter.rpc('customer',{invoice_id:inv.id,customer_id:customer});
     }
     // No retry of POST after uncertain response: the reservation remains creating for reconciliation.
     const payment=await adapter.provider('/payments','POST',{customer,billingType:'UNDEFINED',value:inv.amount_cents/100,dueDate:inv.due_date,description:'VSSystem Escala - mensalidade Sandbox',externalReference:inv.id});
     const verified=normalizedPayment(payment);
     if(verified.invoice_id!==inv.id||verified.customer_id!==customer||verified.amount_cents!==inv.amount_cents)throw new Error('COBRANCA_EM_CONCILIACAO');
     // An initial create response is not evidence of settlement: only a subsequent authoritative GET may confirm it.
     const current=normalizedPayment(await adapter.provider('/payments/'+encodeURIComponent(verified.provider_id)));
     if(current.provider_id!==verified.provider_id||current.invoice_id!==inv.id)throw new Error('COBRANCA_EM_CONCILIACAO');
     const updated=await adapter.rpc('reconcile',current);
     return response({invoice:safeInvoice({...inv,status:updated.status,invoice_url:current.invoice_url})},200,origin)
   }catch(e){const code=safeCodes.has(e.message)?e.message:'COBRANCA_EM_CONCILIACAO';return response({error:code},code==='PERMISSAO_NEGADA'?403:code==='COBRANCA_EM_CONCILIACAO'?503:400,origin)}
 }
}
export function webhookHandler(env,fetcher=fetch){
 return async req=>{
   if(req.method!=='POST')return response({error:'METODO_INVALIDO'},405);
   if(!await equalSecret(req.headers.get('asaas-access-token'),env.ASAAS_SANDBOX_WEBHOOK_TOKEN))return response({error:'NAO_AUTORIZADO'},401);
   try{
     const adapter=createAdapter(env,fetcher),event=await body(req);
     const id=event.payment?.id;
     if(typeof event.event!=='string'||!event.event.startsWith('PAYMENT_')||!paymentId.test(id??''))return response({ignored:true});
     // Do not trust monetary values, customer identifiers, or status in the webhook payload.
     const current=await adapter.provider('/payments/'+encodeURIComponent(id));
     if(current.id!==id)throw new Error('PAGAMENTO_DIVERGENTE');
     if(!uuid.test(current.externalReference??''))return response({ignored:true});
     await adapter.rpc('reconcile',normalizedPayment(current,adverseEvents.has(event.event)));
     return response({ok:true})
   }catch{return response({error:'RECONCILIACAO_PENDENTE'},503)}
 }
}
