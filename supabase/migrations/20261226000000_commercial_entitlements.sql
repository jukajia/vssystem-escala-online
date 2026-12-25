-- Commercial entitlement model. No provider credentials, no charge creation.
begin;
create table escala_private.company_billing (
 company_id uuid primary key references escala_private.companies(id) on delete cascade,
 trial_started_at timestamptz not null default now(),
 trial_ends_at timestamptz not null default (now()+interval '30 days'),
 paid_until timestamptz,
 paid_store_limit integer not null default 0 check(paid_store_limit>=0),
 check(trial_ends_at>=trial_started_at),
 check(paid_until is not null or paid_store_limit=0)
);
alter table escala_private.company_billing enable row level security;
revoke all on escala_private.company_billing from public,anon,authenticated;
-- Existing test companies receive a new 30-day trial from rollout; no data deletion.
insert into escala_private.company_billing(company_id) select id from escala_private.companies;
-- Prevent reuse of the same authenticated account or confirmed email for another trial.
-- Intentionally independent of account deletion; define retention before commercial launch.
create table escala_private.trial_claims (
 auth_id uuid primary key,
 email_hash bytea not null unique,
 claimed_at timestamptz not null default now()
);
alter table escala_private.trial_claims enable row level security;
revoke all on escala_private.trial_claims from public,anon,authenticated;
insert into escala_private.trial_claims(auth_id,email_hash)
 select m.auth_id,sha256(convert_to(lower(btrim(m.email)),'UTF8'))
 from escala_private.members m where m.company_admin and m.auth_id is not null
 on conflict do nothing;

create function escala_private.billing_snapshot(p_company uuid,p_owner boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare b escala_private.company_billing; units integer; state text; allowed boolean; can_add boolean;
begin
 select * into b from escala_private.company_billing where company_id=p_company;
 if not found then raise exception 'ASSINATURA_INDISPONIVEL';end if;
 select count(*)::int into units from escala_private.workspaces where company_id=p_company;
 if statement_timestamp()<b.trial_ends_at then state:='trial';
 elsif b.paid_until>statement_timestamp() and b.paid_store_limit>=units then state:='active';
 elsif b.paid_until is not null and statement_timestamp()<b.paid_until+interval '5 days' and b.paid_store_limit>=units then state:='grace';
 else state:='readonly';end if;
 allowed:=state<>'readonly';
 can_add:=state='trial' or (state='active' and b.paid_store_limit>units);
 return jsonb_build_object('state',state,'can_write',allowed,'trial_ends_at',b.trial_ends_at,
   'paid_until',b.paid_until,'grace_ends_at',case when b.paid_until is not null then b.paid_until+interval '5 days' end)
   ||case when p_owner then jsonb_build_object('store_count',units,'unit_price_cents',9990,
      'monthly_price_cents',units::bigint*9990,'paid_store_limit',b.paid_store_limit,'can_add_store',can_add) else '{}'::jsonb end;
end $$;
revoke all on function escala_private.billing_snapshot(uuid,boolean) from public,anon,authenticated;

-- Keep the reviewed core private. The only browser-callable entry point now checks entitlement.
alter function escala_private.escala_rpc(text,jsonb) rename to escala_rpc_core;
revoke all on function escala_private.escala_rpc_core(text,jsonb) from public,anon,authenticated;
create function escala_private.escala_rpc(operation text,args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid; verified_email text; member escala_private.members; company uuid; response jsonb; bill jsonb;
begin
 uid:=auth.uid();
 if uid is null then raise exception 'AUTENTICACAO_NECESSARIA';end if;
 select lower(btrim(email)) into verified_email from auth.users where id=uid and email_confirmed_at is not null;
 if verified_email is null or verified_email='' then raise exception 'CONFIRME_SEU_EMAIL';end if;
 if jsonb_typeof(args) is distinct from 'object' or octet_length(args::text)>8000000 or operation is null then raise exception 'REQUISICAO_INVALIDA';end if;
 select * into member from escala_private.members where auth_id=uid;
 if member.id is not null and not member.active then raise exception 'ACESSO_INATIVO';end if;
 if operation='onboarding_status' then
   return jsonb_build_object('approved',member.id is null and not exists(
      select 1 from escala_private.trial_claims t where t.auth_id=uid or t.email_hash=sha256(convert_to(verified_email,'UTF8'))));
 end if;
 if operation='create_workspace' then
   if member.id is not null then raise exception 'CONTA_JA_VINCULADA';end if;
   insert into escala_private.trial_claims(auth_id,email_hash) values(uid,sha256(convert_to(verified_email,'UTF8'))) on conflict do nothing;
   if not found then raise exception 'TESTE_JA_UTILIZADO';end if;
   -- The original core consumes this approval in the same transaction; never exposed to browsers.
   insert into escala_private.provisioning_approvals(auth_id,expires_at,used_at) values(uid,now()+interval '1 minute',null)
     on conflict(auth_id) do update set expires_at=excluded.expires_at,used_at=null;
   response:=escala_private.escala_rpc_core(operation,args);
   select w.company_id into company from escala_private.members m join escala_private.workspaces w on w.id=m.workspace_id where m.auth_id=uid;
   insert into escala_private.company_billing(company_id) values(company);
   return response;
 end if;
 if operation='accept_invite' then
   -- Accept existing invitations even in read-only mode; all operational writes remain blocked.
   return escala_private.escala_rpc_core(operation,args);
 end if;
 if operation='profile' then return escala_private.escala_rpc_core(operation,args);end if;
 if member.id is null then raise exception 'VINCULO_NECESSARIO';end if;
 select w.company_id into company from escala_private.workspaces w where w.id=member.workspace_id;
 if operation='billing_status' then return escala_private.billing_snapshot(company,member.company_admin);end if;
 if operation in ('get_visual_preferences','save_visual_preferences') then
   -- Personal accessibility preferences do not change company records.
   return escala_private.escala_rpc_core(operation,args);
 end if;
 if operation not in ('list_stores','list_company_departments','list_company_users','list_store_departments',
   'bootstrap','load_schedule','list_cashier_scenarios','list_cashier_history','export_workspace') then
   -- Serializes store expansion, entitlement changes and operational mutations.
   perform 1 from escala_private.company_billing b where b.company_id=company for update;
   bill:=escala_private.billing_snapshot(company,member.company_admin);
   if not (bill->>'can_write')::boolean then raise exception 'ASSINATURA_SOMENTE_CONSULTA';end if;
   if operation='create_store' and (not member.company_admin or not coalesce((bill->>'can_add_store')::boolean,false)) then
     if not member.company_admin then raise exception 'PERMISSAO_NEGADA';end if;
     raise exception 'ASSINATURA_LIMITE_LOJAS';
   end if;
 end if;
 response:=escala_private.escala_rpc_core(operation,args);
 if operation='bootstrap' then response:=response||jsonb_build_object('billing',escala_private.billing_snapshot(company,member.company_admin));end if;
 return response;
end $$;
revoke all on function escala_private.escala_rpc(text,jsonb) from public,anon,authenticated;
grant execute on function escala_private.escala_rpc(text,jsonb) to authenticated;
create or replace function public.escala_rpc(operation text,args jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select escala_private.escala_rpc(operation,args)
$$;
revoke all on function public.escala_rpc(text,jsonb) from public,anon;
grant execute on function public.escala_rpc(text,jsonb) to authenticated;
commit;
