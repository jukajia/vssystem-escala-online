-- Sandbox only. An operator must enable this exclusively in an isolated test database.
begin;
create table escala_private.asaas_sandbox_config (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into escala_private.asaas_sandbox_config default values;
create table escala_private.asaas_customers (
 company_id uuid primary key references escala_private.companies(id),
 provider_id text unique not null check(provider_id ~ '^cus_[A-Za-z0-9_-]{1,100}$')
);
create table escala_private.asaas_invoices (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references escala_private.companies(id),
 created_by uuid not null,
 stores integer not null check(stores between 1 and 1000),
 amount_cents integer generated always as (stores*9990) stored,
 due_date date not null,
 created_at timestamptz not null default now(),
 status text not null default 'creating' check(status in ('creating','pending','paid','cancelled','review')),
 provider_id text unique check(provider_id ~ '^pay_[A-Za-z0-9_-]{1,100}$'),
 customer_id text check(customer_id ~ '^cus_[A-Za-z0-9_-]{1,100}$'),
 invoice_url text,
 provider_status text,
 confirmed_at timestamptz,
 entitlement_until timestamptz
);
create unique index asaas_one_open_invoice on escala_private.asaas_invoices(company_id) where status in ('creating','pending');
create index asaas_invoices_company_idx on escala_private.asaas_invoices(company_id,created_at desc);
alter table escala_private.company_billing add column payment_review boolean not null default false;
alter table escala_private.asaas_sandbox_config enable row level security;
alter table escala_private.asaas_customers enable row level security;
alter table escala_private.asaas_invoices enable row level security;
revoke all on escala_private.asaas_sandbox_config,escala_private.asaas_customers,escala_private.asaas_invoices from public,anon,authenticated;

create or replace function escala_private.billing_snapshot(p_company uuid,p_owner boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare b escala_private.company_billing; units integer; state text; allowed boolean; can_add boolean;
begin
 select * into b from escala_private.company_billing where company_id=p_company;
 if not found then raise exception 'ASSINATURA_INDISPONIVEL';end if;
 select count(*)::int into units from escala_private.workspaces where company_id=p_company;
 if b.payment_review then state:='readonly';
 elsif statement_timestamp()<b.trial_ends_at then state:='trial';
 elsif b.paid_until>statement_timestamp() and b.paid_store_limit>=units then state:='active';
 elsif b.paid_until is not null and statement_timestamp()<b.paid_until+interval '5 days' and b.paid_store_limit>=units then state:='grace';
 else state:='readonly';end if;
 allowed:=state<>'readonly';
 can_add:=state='trial' or (state='active' and b.paid_store_limit>units);
 return jsonb_build_object('state',state,'can_write',allowed,'trial_ends_at',b.trial_ends_at,
   'paid_until',b.paid_until,'grace_ends_at',case when b.paid_until is not null then b.paid_until+interval '5 days' end)
   ||case when p_owner then jsonb_build_object('store_count',units,'unit_price_cents',9990,
      'monthly_price_cents',units::bigint*9990,'paid_store_limit',b.paid_store_limit,'can_add_store',can_add,
      'sandbox_enabled',(select enabled from escala_private.asaas_sandbox_config where singleton),'payment_review',b.payment_review) else '{}'::jsonb end;
end $$;
revoke all on function escala_private.billing_snapshot(uuid,boolean) from public,anon,authenticated;
create function escala_private.asaas_backend(action text,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare company uuid; uid uuid; inv escala_private.asaas_invoices; b escala_private.company_billing; n int; units int; provider text; customer text; provider_state text; url text; result jsonb; owner_email text; preexisting text; until_at timestamptz;
begin
 if not exists(select 1 from escala_private.asaas_sandbox_config where singleton and enabled) then raise exception 'SANDBOX_DESABILITADO';end if;
 if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>20000 then raise exception 'REQUISICAO_INVALIDA';end if;
 if action in ('reserve','list') then
   uid:=(p->>'user_id')::uuid;
   select w.company_id,lower(u.email) into company,owner_email
   from escala_private.members m join escala_private.workspaces w on w.id=m.workspace_id join auth.users u on u.id=m.auth_id
   where m.auth_id=uid and m.active and m.company_admin and m.role='admin' and u.email_confirmed_at is not null;
   if not found then raise exception 'PERMISSAO_NEGADA';end if;
   if action='list' then
     select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc),'[]') into result from
       (select id,stores,amount_cents,due_date,status,invoice_url,created_at,confirmed_at,entitlement_until from escala_private.asaas_invoices where company_id=company order by created_at desc limit 50) q;
     return result;
   end if;
   select * into b from escala_private.company_billing where company_id=company for update;
   if not found or b.payment_review then raise exception 'ASSINATURA_EM_REVISAO';end if;
   select * into inv from escala_private.asaas_invoices i where i.company_id=company and i.status in ('creating','pending','review') order by i.created_at desc limit 1 for update;
   if found then return jsonb_build_object('new',false,'invoice',to_jsonb(inv)-'created_by'-'company_id'-'customer_id'-'provider_id','company_id',company);end if;
   if b.paid_until>now()+interval '7 days' then raise exception 'RENOVACAO_ANTECIPADA';end if;
   select count(*)::int into units from escala_private.workspaces where company_id=company;
   n:=(p->>'stores')::int;
   if n is null or n<units or n>1000 then raise exception 'QUANTIDADE_LOJAS_INVALIDA';end if;
   select provider_id into customer from escala_private.asaas_customers where company_id=company;
   insert into escala_private.asaas_invoices(company_id,created_by,stores,due_date,customer_id)
    values(company,uid,n,(now() at time zone 'America/Sao_Paulo')::date+5,customer) returning * into inv;
   return jsonb_build_object('new',true,'invoice',to_jsonb(inv)-'created_by'-'company_id','company_id',company,'owner_email',owner_email);
 end if;
 if action not in ('customer','reconcile') then raise exception 'OPERACAO_DESCONHECIDA';end if;
 -- Only a trusted Edge adapter can call this RPC; browser roles have no EXECUTE.
 select * into inv from escala_private.asaas_invoices where id=(p->>'invoice_id')::uuid;
 if not found then return jsonb_build_object('ignored',true);end if;
 company:=inv.company_id;
 select * into b from escala_private.company_billing where company_id=company for update;
 select * into inv from escala_private.asaas_invoices where id=inv.id for update;
 customer:=p->>'customer_id';
 if customer is null or customer !~ '^cus_[A-Za-z0-9_-]{1,100}$' then raise exception 'CLIENTE_INVALIDO';end if;
 if action='customer' then
   if inv.status<>'creating' or (inv.customer_id is not null and inv.customer_id<>customer) then raise exception 'COBRANCA_INVALIDA';end if;
   insert into escala_private.asaas_customers(company_id,provider_id) values(company,customer) on conflict(company_id) do nothing;
   select provider_id into preexisting from escala_private.asaas_customers where company_id=company;
   if preexisting<>customer then raise exception 'CLIENTE_DIVERGENTE';end if;
   update escala_private.asaas_invoices set customer_id=customer where id=inv.id;
   return jsonb_build_object('ok',true);
 end if;
 provider:=p->>'provider_id';provider_state:=p->>'provider_status';url:=p->>'invoice_url';
 if provider is null or provider !~ '^pay_[A-Za-z0-9_-]{1,100}$' or provider_state is null or length(provider_state)>80
   or inv.customer_id is distinct from customer or (inv.provider_id is not null and inv.provider_id<>provider)
   or p->>'external_reference' is distinct from inv.id::text
   or (p->>'amount_cents')::int is distinct from inv.amount_cents then raise exception 'PAGAMENTO_DIVERGENTE';end if;
 if url is not null and (length(url)>1000 or url !~ '^https://([a-zA-Z0-9-]+\.)*asaas\.com/[^[:space:]]*$') then raise exception 'LINK_INVALIDO';end if;
 if inv.status='review' then return jsonb_build_object('status','review');end if;
 -- No re-grant after refunds/disputes. A trusted operator resolves the review.
 if coalesce((p->>'adverse')::boolean,false) or provider_state in ('REFUNDED','REFUND_REQUESTED','REFUND_IN_PROGRESS','PARTIALLY_REFUNDED','CHARGEBACK_REQUESTED','CHARGEBACK_DISPUTE','AWAITING_CHARGEBACK_REVERSAL') then
   update escala_private.asaas_invoices set status='review',provider_id=provider,provider_status=provider_state,invoice_url=null where id=inv.id;
   update escala_private.company_billing set payment_review=true where company_id=company;
   return jsonb_build_object('status','review');
 end if;
 if inv.status='paid' and provider_state='DELETED' then
   update escala_private.asaas_invoices set status='review',provider_status=provider_state,invoice_url=null where id=inv.id;
   update escala_private.company_billing set payment_review=true where company_id=company;
   return jsonb_build_object('status','review');
 end if;
 if inv.status='paid' then return jsonb_build_object('status','paid');end if;
 if inv.status='cancelled' then
   if provider_state in ('CONFIRMED','RECEIVED') then
     update escala_private.asaas_invoices set status='review',provider_status=provider_state where id=inv.id;
     update escala_private.company_billing set payment_review=true where company_id=company;
   end if;
   return jsonb_build_object('status','cancelled');
 end if;
 if provider_state in ('CONFIRMED','RECEIVED') then
   if b.payment_review then raise exception 'ASSINATURA_EM_REVISAO';end if;
   until_at:=greatest(b.trial_ends_at,case when b.paid_until>now()-interval '5 days' then b.paid_until else now() end)+interval '1 month';
   update escala_private.company_billing set paid_until=until_at,paid_store_limit=inv.stores where company_id=company;
   update escala_private.asaas_invoices set status='paid',provider_id=provider,provider_status=provider_state,invoice_url=url,confirmed_at=now(),entitlement_until=until_at where id=inv.id;
   return jsonb_build_object('status','paid');
 end if;
 if provider_state='DELETED' then
   -- Do not auto-replace a deleted charge: it could be restored in Asaas.
   update escala_private.asaas_invoices set status='review',provider_id=provider,provider_status=provider_state,invoice_url=null where id=inv.id;
   return jsonb_build_object('status','review');
 end if;
 update escala_private.asaas_invoices set status='pending',provider_id=provider,provider_status=provider_state,invoice_url=url where id=inv.id;
 return jsonb_build_object('status','pending');
end $$;
revoke all on function escala_private.asaas_backend(text,jsonb) from public,anon,authenticated;
grant usage on schema escala_private to service_role;
grant execute on function escala_private.asaas_backend(text,jsonb) to service_role;
create function public.asaas_backend(action text,p jsonb)
returns jsonb language sql security invoker set search_path='' as $$select escala_private.asaas_backend(action,p)$$;
revoke all on function public.asaas_backend(text,jsonb) from public,anon,authenticated;
grant execute on function public.asaas_backend(text,jsonb) to service_role;
commit;
