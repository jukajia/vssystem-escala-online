-- VSSystem Escala Automática Online — inicialização em projeto Supabase novo.
begin;
create schema if not exists escala_private;
revoke all on schema escala_private from public, anon, authenticated;
create sequence escala_private.ids as bigint start 100;
create table escala_private.companies (
 id uuid primary key default gen_random_uuid(), name text not null check(length(btrim(name)) between 1 and 120),
 created_at timestamptz not null default now()
);
create table escala_private.workspaces (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references escala_private.companies(id),
 name text not null check(length(btrim(name)) between 1 and 120),
 settings jsonb not null, created_at timestamptz not null default now()
);
create unique index stores_company_name_unique on escala_private.workspaces(company_id,lower(name));
create table escala_private.members (
 id bigint primary key default nextval('escala_private.ids'),
 workspace_id uuid not null references escala_private.workspaces(id),
 auth_id uuid unique references auth.users(id) on delete set null,
 email text not null unique check(email=lower(email)), name text not null,
 role text not null check(role in ('admin','rh','gerente','subgerente','encarregado')),
 department_id bigint, active boolean not null default true, company_admin boolean not null default false,
 check(not company_admin or role='admin'),
 check((role='encarregado')=(department_id is not null))
);
create index members_workspace_idx on escala_private.members(workspace_id);
create table escala_private.items (
 workspace_id uuid not null references escala_private.workspaces(id),
 kind text not null check(kind in ('departments','employees','shifts','coverage','focus_days','holidays','holiday_compensations','absences','cashier_scenarios','cashier_daily_history','cashier_hourly_history')),
 id bigint not null default nextval('escala_private.ids'), data jsonb not null check(jsonb_typeof(data)='object'),
 primary key(workspace_id,kind,id)
);
create index items_employee_idx on escala_private.items(workspace_id,kind,((data->>'employee_id')::bigint));
create table escala_private.schedules (
 workspace_id uuid not null references escala_private.workspaces(id),
 department_id bigint not null, year int not null check(year between 1900 and 2200), month int not null check(month between 1 and 12),
 id bigint not null default nextval('escala_private.ids'), version int not null default 1,
 data jsonb not null check(jsonb_typeof(data)='object'),
 primary key(workspace_id,department_id,year,month)
);
create table escala_private.audits (
 id bigint primary key default nextval('escala_private.ids'),
 workspace_id uuid not null references escala_private.workspaces(id),
 created_at timestamptz not null default now(), username text not null, responsible_name text not null,
 action text not null, entity text not null, entity_id text not null, old_value text not null, new_value text not null, reason text not null
);
create index audit_workspace_idx on escala_private.audits(workspace_id,id desc);

-- Nenhuma leitura/escrita direta pelo navegador. RLS em modo deny-by-default.
alter table escala_private.companies enable row level security;
alter table escala_private.workspaces enable row level security;
alter table escala_private.members enable row level security;
alter table escala_private.items enable row level security;
alter table escala_private.schedules enable row level security;
alter table escala_private.audits enable row level security;
revoke all on all tables in schema escala_private from public, anon, authenticated;
revoke all on all sequences in schema escala_private from public, anon, authenticated;

create function escala_private.item(w uuid,k text,i bigint) returns jsonb
language sql stable set search_path='' as $$
 select data from escala_private.items where workspace_id=w and kind=k and id=i
$$;
create function escala_private.list(w uuid,k text) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(data order by id),'[]'::jsonb) from escala_private.items where workspace_id=w and kind=k
$$;
create function escala_private.member_json(m escala_private.members) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',m.id,'username',m.email,'responsible_name',m.name,'role',m.role,
 'department_id',m.department_id,'department_name',escala_private.item(m.workspace_id,'departments',m.department_id)->>'name',
 'active',m.active,'must_change_password',m.auth_id is null,'company_admin',m.company_admin,'workspace_id',m.workspace_id)
$$;
create function escala_private.log(m escala_private.members,act text,ent text,eid text,oldval text,newval text,why text) returns void
language sql set search_path='' as $$
 insert into escala_private.audits(workspace_id,username,responsible_name,action,entity,entity_id,old_value,new_value,reason)
 values(m.workspace_id,m.email,m.name,left(coalesce(act,''),200),left(coalesce(ent,''),100),left(coalesce(eid,''),200),left(coalesce(oldval,''),2000),left(coalesce(newval,''),2000),left(coalesce(why,''),2000))
$$;
create function escala_private.require_role(m escala_private.members,roles text[]) returns void
language plpgsql set search_path='' as $$
begin
 if not(m.role=any(roles)) then raise exception 'PERMISSAO_NEGADA'; end if;
end $$;
create function escala_private.department_scope(m escala_private.members,dep bigint) returns void
language plpgsql set search_path='' as $$
begin
 if dep is null or (m.role='encarregado' and m.department_id<>dep) or escala_private.item(m.workspace_id,'departments',dep) is null then
   raise exception 'SETOR_NAO_AUTORIZADO';
 end if;
end $$;
create function escala_private.employee_scope(m escala_private.members,emp bigint) returns void
language plpgsql set search_path='' as $$
declare d jsonb;
begin
 d:=escala_private.item(m.workspace_id,'employees',emp);
 if d is null then raise exception 'COLABORADOR_NAO_ENCONTRADO'; end if;
 perform escala_private.department_scope(m,(d->>'department_id')::bigint);
end $$;
create function escala_private.cashier_scope(m escala_private.members,dep bigint default null) returns void
language plpgsql set search_path='' as $$
begin
 perform escala_private.require_role(m,array['admin','rh','gerente','encarregado']);
 if dep is not null then
   perform escala_private.department_scope(m,dep);
   if lower(escala_private.item(m.workspace_id,'departments',dep)->>'name') not like '%frente de caixa%' then raise exception 'SETOR_NAO_AUTORIZADO';end if;
 elsif m.role='encarregado' and lower(coalesce(escala_private.item(m.workspace_id,'departments',m.department_id)->>'name','')) not like '%frente de caixa%' then
   raise exception 'SETOR_NAO_AUTORIZADO';
 end if;
end $$;
create function escala_private.put(w uuid,k text,obj jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare i bigint; existing jsonb;
begin
 if jsonb_typeof(obj)<>'object' or obj is null then raise exception 'DADOS_INVALIDOS';end if;
 i:=(obj->>'id')::bigint;
 if i is null or i=0 then i:=nextval('escala_private.ids');
 else
   existing:=escala_private.item(w,k,i);
   if existing is null then raise exception 'REGISTRO_NAO_ENCONTRADO';end if;
 end if;
 obj:=coalesce(existing,'{}'::jsonb)||obj||jsonb_build_object('id',i);
 insert into escala_private.items(workspace_id,kind,id,data) values(w,k,i,obj)
 on conflict(workspace_id,kind,id) do update set data=excluded.data;
 return obj;
end $$;

-- As regras abaixo são exemplos editáveis. Devem ser validadas pelo responsável de cada empresa.
create function escala_private.defaults() returns jsonb language sql immutable set search_path='' as $$ select $json${"app_name":"Escala Automática Online","company_name":"Minha empresa","unit_name":"Matriz","legal_profile_name":"Perfil configurável","legal_profile_status":"EXIGE VALIDAÇÃO DA EMPRESA","legal_document_type":"","legal_document_registration":"","legal_valid_from":"","legal_valid_to":"","legal_region":"","legal_notes":"Os parâmetros iniciais são exemplos técnicos. Revise jornada, descansos, convenção coletiva e regras da sua categoria antes de publicar.","daily_target_minutes":480,"weekly_target_minutes":2400,"max_consecutive_days":6,"min_break_minutes":60,"max_break_minutes":120,"max_extra_minutes":120,"max_continuous_minutes":360,"min_intershift_minutes":660,"weekly_rest_minutes":2100,"safety_margin_minutes":1,"point_tolerance_minutes":0,"night_start_time":"22:00","night_end_time":"05:00","night_hour_real_seconds":3150,"max_sundays_per_month":0,"max_consecutive_worked_sundays":2,"female_alternate_sundays":true,"prefer_sunday_rest":true,"focus_weight_normal":0,"focus_weight_low":8,"focus_weight_medium":20,"focus_weight_high":45,"focus_weight_critical":80,"shift_color_morning":"#f7efd8","shift_color_afternoon":"#eadfc0","shift_color_night":"#d5c49b","shift_color_other":"#f0f1f4","block_legal_violations":true,"block_coverage_on_publish":true,"allow_admin_rh_exception":false,"require_reason_after_publish":true,"rh_edit_timeout_minutes":15,"backup_retention_count":0,"cashier_productivity_per_hour":25,"cashier_buffer_percent":10,"cashier_daily_medium_revenue":10000,"cashier_daily_high_revenue":20000,"cashier_daily_critical_revenue":30000,"cashier_hour_medium_customers":30,"cashier_hour_high_customers":60,"cashier_hour_critical_customers":100,"cashier_convenio_day":0,"cashier_convenio_next_weekend":false,"schedule_codes":[{"key":"work_normal","code":"TR","label":"Trabalho normal","description":"Dia normal de trabalho.","color":"#ffffff","text_color":"#26322c","kind":"work","active":true,"show_in_legend":false,"sort_order":10},{"key":"sunday_work_1","code":"T1","label":"1º domingo trabalhado","description":"Primeiro domingo trabalhado dentro do ciclo/controle visual.","color":"#9ec6ed","text_color":"#18344c","kind":"work","active":true,"show_in_legend":true,"sort_order":20},{"key":"sunday_work_2","code":"T2","label":"2º domingo trabalhado","description":"Segundo domingo trabalhado dentro do ciclo/controle visual.","color":"#4e7fb8","text_color":"#ffffff","kind":"work","active":true,"show_in_legend":true,"sort_order":30},{"key":"sunday_off","code":"F","label":"Folga no domingo","description":"Domingo em que o colaborador está de folga.","color":"#ff5b5b","text_color":"#ffffff","kind":"rest","active":true,"show_in_legend":true,"sort_order":40},{"key":"weekly_off","code":"FD","label":"Folga de domingo","description":"Folga de terça a sábado vinculada ao próximo domingo trabalhado.","color":"#35b85c","text_color":"#ffffff","kind":"rest","active":true,"show_in_legend":true,"sort_order":50},{"key":"sunday_off_adjustment","code":"FDA","label":"Folga de domingo anterior","description":"Folga usada exclusivamente na segunda-feira quando referencia o domingo trabalhado imediatamente anterior.","color":"#2f9250","text_color":"#ffffff","kind":"rest","active":true,"show_in_legend":true,"sort_order":55},{"key":"granted_off","code":"FC","label":"Folga concedida","description":"Folga semanal sem vínculo com domingo ou feriado, usada quando não se aplica FD, FDA ou FF.","color":"#8b5aad","text_color":"#ffffff","kind":"rest","active":true,"show_in_legend":true,"sort_order":60},{"key":"holiday_off","code":"FF","label":"Folga de feriado","description":"Folga no próprio feriado ou folga compensatória vinculada a um feriado trabalhado.","color":"#f39c35","text_color":"#ffffff","kind":"rest","active":true,"show_in_legend":true,"sort_order":65},{"key":"vacation","code":"FR","label":"Férias","description":"Colaborador em período de férias.","color":"#fff33a","text_color":"#2b2b2b","kind":"absence","active":true,"show_in_legend":true,"sort_order":70},{"key":"bank_off","code":"FB","label":"Folga banco","description":"Folga relacionada a banco de horas.","color":"#dd1f62","text_color":"#ffffff","kind":"rest","active":true,"show_in_legend":true,"sort_order":80},{"key":"sick_note","code":"AT","label":"Atestado","description":"Ausência justificada por atestado.","color":"#e7edf1","text_color":"#43515a","kind":"absence","active":true,"show_in_legend":false,"sort_order":90},{"key":"leave","code":"AF","label":"Afastamento","description":"Colaborador afastado.","color":"#e7edf1","text_color":"#43515a","kind":"absence","active":true,"show_in_legend":false,"sort_order":100},{"key":"license","code":"LIC","label":"Licença","description":"Colaborador em licença.","color":"#e7edf1","text_color":"#43515a","kind":"absence","active":true,"show_in_legend":false,"sort_order":110},{"key":"training","code":"TRN","label":"Treinamento","description":"Colaborador em treinamento.","color":"#e7edf1","text_color":"#43515a","kind":"absence","active":true,"show_in_legend":false,"sort_order":120}]}$json$::jsonb $$;
-- Única função pública, com autorização verificada no banco para cada comando.
create function escala_private.escala_rpc(operation text,args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 m escala_private.members; target_member escala_private.members; w uuid; company uuid; home uuid; uid uuid; email_addr text; cfg jsonb;
 obj jsonb; old jsonb; rowdata jsonb; result jsonb; arr jsonb; result2 jsonb; item_kind text;
 dep bigint; emp bigint; i bigint; y int; mo int; v int; scid bigint; status text; old_status text; why text;
 scope_ids bigint[]; current_date_text text; month_start date; month_end date; str text; count_rows int;
 is_write boolean; target_role text; n text; uname text; c jsonb; h jsonb; shiftid bigint; holiday_id bigint;
begin
 uid:=auth.uid();
 if uid is null then raise exception 'AUTENTICACAO_NECESSARIA';end if;
 select lower(email) into email_addr from auth.users where id=uid and email_confirmed_at is not null;
 if email_addr is null then raise exception 'CONFIRME_SEU_EMAIL';end if;
 if jsonb_typeof(args)<>'object' or octet_length(args::text)>8000000 then raise exception 'REQUISICAO_INVALIDA';end if;
 -- O vínculo original é imutável pelo cliente; admin geral pode selecionar outra loja da própria empresa.
 select * into m from escala_private.members where auth_id=uid;
 if m.id is null then
   update escala_private.members set auth_id=uid where email=email_addr and auth_id is null returning * into m;
 end if;
 if m.id is not null and not m.active then raise exception 'ACESSO_INATIVO';end if;
 if operation='profile' then
   if m.id is null then return 'null'::jsonb;end if;
   return escala_private.member_json(m);
 end if;
 if operation='create_workspace' then
   if m.id is not null then raise exception 'CONTA_JA_VINCULADA';end if;
   n:=btrim(coalesce(args->>'name',''));uname:=btrim(coalesce(args->>'unit',''));str:=btrim(coalesce(args->>'owner',''));
   if length(n) not between 1 and 120 or length(uname) not between 1 and 120 or length(str) not between 1 and 120 then raise exception 'DADOS_INVALIDOS';end if;
   cfg:=escala_private.defaults()||jsonb_build_object('company_name',n,'unit_name',uname);
   insert into escala_private.companies(name) values(n) returning id into company;
   insert into escala_private.workspaces(company_id,name,settings) values(company,uname,cfg) returning id into w;
   insert into escala_private.members(workspace_id,auth_id,email,name,role,company_admin) values(w,uid,email_addr,str,'admin',true) returning * into m;
   perform escala_private.put(w,'departments',jsonb_build_object('name','Geral','active',true));
   perform escala_private.put(w,'shifts',jsonb_build_object('name','Diurno 08:00–17:00','category','manha','start_time','08:00','end_time','17:00','break_minutes',60,'target_minutes',480,'active',true));
   return escala_private.member_json(m);
 end if;
 if m.id is null then raise exception 'VINCULO_NECESSARIO';end if;
 home:=m.workspace_id;
 select company_id into company from escala_private.workspaces where id=home;
 if operation='list_stores' then
   select coalesce(jsonb_agg(jsonb_build_object('id',ww.id,'name',ww.name,'company_name',cc.name) order by ww.created_at,ww.id),'[]'::jsonb) into arr
   from escala_private.workspaces ww join escala_private.companies cc on cc.id=ww.company_id
   where ww.company_id=company and (m.company_admin or ww.id=home);
   return arr;
 end if;
 if operation='create_store' then
   if not m.company_admin then raise exception 'PERMISSAO_NEGADA';end if;
   uname:=btrim(coalesce(args->>'name',''));
   if length(uname) not between 1 and 120 then raise exception 'NOME_INVALIDO';end if;
   select name into n from escala_private.companies where id=company for update;
   cfg:=escala_private.defaults()||jsonb_build_object('company_name',n,'unit_name',uname);
   insert into escala_private.workspaces(company_id,name,settings) values(company,uname,cfg) returning id into w;
   perform escala_private.put(w,'departments',jsonb_build_object('name','Geral','active',true));
   perform escala_private.put(w,'shifts',jsonb_build_object('name','Diurno 08:00–17:00','category','manha','start_time','08:00','end_time','17:00','break_minutes',60,'target_minutes',480,'active',true));
   m.workspace_id:=w;
   perform escala_private.log(m,'UNIDADE CRIADA','workspace',w::text,'',uname,'');
   return jsonb_build_object('id',w,'name',uname,'company_name',n);
 end if;
 w:=coalesce(nullif(args->>'workspaceId','')::uuid,home);
 if w<>home and not m.company_admin then raise exception 'UNIDADE_NAO_AUTORIZADA';end if;
 if not exists(select 1 from escala_private.workspaces ww where ww.id=w and ww.company_id=company) then raise exception 'UNIDADE_NAO_AUTORIZADA';end if;
 -- Serializa mutações por unidade; leitura de versão e gravação são atômicas.
 is_write:=not(operation=any(array['bootstrap','load_schedule','list_cashier_scenarios','list_cashier_history','export_workspace']));
 if is_write then
   select settings into cfg from escala_private.workspaces where id=w for update;
   select * into m from escala_private.members where auth_id=uid and workspace_id=home;
   if not found or not m.active then raise exception 'ACESSO_INATIVO';end if;
   if w<>home and not m.company_admin then raise exception 'UNIDADE_NAO_AUTORIZADA';end if;
 else
   select settings into cfg from escala_private.workspaces where id=w;
 end if;
 -- Helpers recebem a unidade validada, nunca um identificador arbitrário do navegador.
 m.workspace_id:=w;

 if operation='bootstrap' then
   select coalesce(array_agg(id),'{}'::bigint[]) into scope_ids from escala_private.items
     where workspace_id=w and kind='employees' and (m.role<>'encarregado' or (data->>'department_id')::bigint=m.department_id);
   result:=jsonb_build_object('settings',cfg,'shifts',escala_private.list(w,'shifts'),'holidays',escala_private.list(w,'holidays'));
   for item_kind in select unnest(array['departments','employees','coverage','focus_days','holiday_compensations','absences']) loop
     select coalesce(jsonb_agg(data order by id),'[]'::jsonb) into arr from escala_private.items
     where workspace_id=w and kind=item_kind and (m.role<>'encarregado' or case
       when item_kind='departments' then id=m.department_id
       when item_kind='employees' then id=any(scope_ids)
       when item_kind in ('coverage','focus_days') then data->>'department_id' is null or (data->>'department_id')::bigint=m.department_id
       else (data->>'employee_id')::bigint=any(scope_ids) end);
     result:=result||jsonb_build_object(item_kind,arr);
   end loop;
   select coalesce(jsonb_agg(escala_private.member_json(mm) order by mm.id),'[]'::jsonb) into arr from escala_private.members mm where workspace_id=w and m.role in ('admin','rh');
   select coalesce(jsonb_agg(to_jsonb(aa)-'workspace_id' order by aa.id desc),'[]'::jsonb) into result2 from (select * from escala_private.audits where workspace_id=w and m.role in ('admin','rh') order by id desc limit 500) aa;
   return result||jsonb_build_object('users',arr,'audits',result2);
 elsif operation='save_user' then
   perform escala_private.require_role(m,array['admin','rh']);
   obj:=args->'user';i:=(obj->>'id')::bigint;
   target_role:=obj->>'role';n:=btrim(coalesce(obj->>'responsible_name',''));email_addr:=lower(btrim(coalesce(obj->>'username','')));
   if target_role is null or target_role not in ('admin','rh','gerente','subgerente','encarregado') or length(n) not between 1 and 120 or length(email_addr)>254 or email_addr not like '%_@_%._%' then raise exception 'DADOS_INVALIDOS';end if;
   if m.role='rh' and target_role in ('admin','rh') then raise exception 'PERMISSAO_NEGADA';end if;
   dep:=null;
   if target_role='encarregado' then dep:=(obj->>'department_id')::bigint;perform escala_private.department_scope(m,dep);end if;
   if i is not null then
     select * into target_member from escala_private.members where workspace_id=w and id=i;
     if not found or target_member.company_admin or target_member.id=m.id or (m.role='rh' and target_member.role in ('admin','rh')) then raise exception 'PERMISSAO_NEGADA';end if;
     if target_member.email<>email_addr then raise exception 'EMAIL_IMUTAVEL';end if;
     update escala_private.members set name=n,role=target_role,department_id=dep,active=coalesce((obj->>'active')::boolean,true) where workspace_id=w and id=i;
   else
     insert into escala_private.members(workspace_id,email,name,role,department_id,active) values(w,email_addr,n,target_role,dep,coalesce((obj->>'active')::boolean,true)) returning id into i;
   end if;
   perform escala_private.log(m,'ACESSO ATUALIZADO','user',i::text,'',target_role,'');
   return 'true'::jsonb;
 elsif operation='save_department' then
   perform escala_private.require_role(m,array['admin']);n:=btrim(coalesce(args->>'name',''));
   if length(n) not between 1 and 100 then raise exception 'NOME_INVALIDO';end if;
   if exists(select 1 from escala_private.items where workspace_id=w and kind='departments' and lower(data->>'name')=lower(n)) then raise exception 'SETOR_JA_EXISTE';end if;
   obj:=escala_private.put(w,'departments',jsonb_build_object('name',n,'active',true));return 'true'::jsonb;
 elsif operation='save_settings' then
   perform escala_private.require_role(m,array['admin']);obj:=args->'settings';
   if jsonb_typeof(obj)<>'object' or obj is null then raise exception 'CONFIGURACAO_INVALIDA';end if;
   -- Apenas as chaves do esquema oficial são aceitas.
   select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into obj from jsonb_each(obj) where cfg ? key and key<>'company_name';
   if obj ? 'min_break_minutes' and (obj->>'min_break_minutes')::int>(obj->>'max_break_minutes')::int then raise exception 'INTERVALO_INVALIDO';end if;
   if obj ? 'schedule_codes' then
     if jsonb_typeof(obj->'schedule_codes')<>'array' or exists(select 1 from jsonb_array_elements(obj->'schedule_codes') x where coalesce(x->>'code','')='') then raise exception 'SIGLAS_INVALIDAS';end if;
     if (select count(*) from jsonb_array_elements(obj->'schedule_codes'))<>(select count(distinct upper(x->>'code')) from jsonb_array_elements(obj->'schedule_codes') x) then raise exception 'SIGLAS_DUPLICADAS';end if;
     -- Não reescreve uma escala publicada de forma silenciosa: impede trocar código já utilizado.
     for c in select value from jsonb_array_elements(cfg->'schedule_codes') loop
       select x into h from jsonb_array_elements(obj->'schedule_codes') x where x->>'key'=c->>'key';
       if (h is null or h->>'code'<>c->>'code') and exists(select 1 from escala_private.schedules sc cross join lateral jsonb_array_elements(sc.data->'entries') e where sc.workspace_id=w and e->>'code'=c->>'code') then raise exception 'SIGLA_EM_USO: preserve a sigla existente nas escalas salvas';end if;
     end loop;
   end if;
   if obj ? 'unit_name' and length(btrim(coalesce(obj->>'unit_name',''))) not between 1 and 120 then raise exception 'NOME_INVALIDO';end if;
   update escala_private.workspaces set settings=cfg||obj,name=coalesce(obj->>'unit_name',name) where id=w;
   perform escala_private.log(m,'CONFIGURACOES ATUALIZADAS','settings','','','','');return 'true'::jsonb;
 elsif operation in ('save_employee','save_coverage','save_focus','save_holiday','save_absence','save_shift','save_holiday_compensation') then
   item_kind:=case operation when 'save_employee' then 'employees' when 'save_coverage' then 'coverage' when 'save_focus' then 'focus_days' when 'save_holiday' then 'holidays' when 'save_absence' then 'absences' when 'save_shift' then 'shifts' else 'holiday_compensations' end;
   obj:=case operation when 'save_employee' then args->'employee' when 'save_coverage' then args->'rule' when 'save_focus' then args->'day' when 'save_holiday' then args->'day' when 'save_shift' then args->'shift' else args->'item' end;
   if obj is null or jsonb_typeof(obj)<>'object' then raise exception 'DADOS_INVALIDOS';end if;
   i:=(obj->>'id')::bigint;
   if i is not null and i<>0 then old:=escala_private.item(w,item_kind,i);if old is null then raise exception 'REGISTRO_NAO_ENCONTRADO';end if;end if;
   obj:=coalesce(old,'{}'::jsonb)||obj;
   if item_kind='employees' then
     perform escala_private.require_role(m,array['admin','rh','encarregado']);
     if old is not null then perform escala_private.department_scope(m,(old->>'department_id')::bigint);end if;
     perform escala_private.department_scope(m,(obj->>'department_id')::bigint);
     if length(btrim(coalesce(obj->>'name',''))) not between 1 and 180 then raise exception 'NOME_INVALIDO';end if;
     if obj->>'default_shift_id' is not null and escala_private.item(w,'shifts',(obj->>'default_shift_id')::bigint) is null then raise exception 'HORARIO_INVALIDO';end if;
     if old is not null and old->>'department_id'<>obj->>'department_id' and exists(select 1 from escala_private.schedules s cross join lateral jsonb_array_elements(s.data->'entries') e where s.workspace_id=w and (e->>'employee_id')::bigint=i) then raise exception 'COLABORADOR_COM_HISTORICO: inative e cadastre no novo setor';end if;
   elsif item_kind='coverage' then
     perform escala_private.require_role(m,array['admin']);perform escala_private.department_scope(m,(obj->>'department_id')::bigint);
     if (obj->>'weekday')::int not between 1 and 7 or (obj->>'minimum')::int<0 then raise exception 'COBERTURA_INVALIDA';end if;
   elsif item_kind='focus_days' then
     perform escala_private.require_role(m,array['admin','rh','encarregado']);
     if old is not null and m.role='encarregado' then perform escala_private.department_scope(m,(old->>'department_id')::bigint);end if;
     if m.role='encarregado' or obj->>'department_id' is not null then perform escala_private.department_scope(m,(obj->>'department_id')::bigint);end if;
   elsif item_kind='holidays' then
     perform escala_private.require_role(m,array['admin','rh']);
     if coalesce(obj->>'name','')='' or coalesce(obj->>'date','')='' then raise exception 'FERIADO_INVALIDO';end if;
     perform (obj->>'date')::date;
   elsif item_kind='shifts' then
     perform escala_private.require_role(m,array['admin']);perform (obj->>'start_time')::time;perform (obj->>'end_time')::time;
   elsif item_kind='absences' then
     perform escala_private.require_role(m,array['admin','rh','encarregado']);
     if old is not null then perform escala_private.employee_scope(m,(old->>'employee_id')::bigint);end if;
     perform escala_private.employee_scope(m,(obj->>'employee_id')::bigint);
     if obj->>'start_date' is null or obj->>'end_date' is null or (obj->>'start_date')::date>(obj->>'end_date')::date then raise exception 'PERIODO_INVALIDO';end if;
   else
     perform escala_private.require_role(m,array['admin','rh','encarregado']);
     if old is null then raise exception 'COMPENSACAO_NAO_ENCONTRADA';end if;
     perform escala_private.employee_scope(m,(old->>'employee_id')::bigint);
     h:=escala_private.item(w,'holidays',(old->>'holiday_id')::bigint);
     if obj->>'compensation_date' is not null and ((obj->>'compensation_date')::date<=(old->>'holiday_date')::date or (obj->>'compensation_date')::date>(old->>'holiday_date')::date+coalesce((h->>'compensation_deadline_days')::int,60)) then raise exception 'DATA_COMPENSACAO_INVALIDA';end if;
     obj:=old||jsonb_build_object('compensation_date',obj->'compensation_date','status',case when obj->>'compensation_date' is null then 'pending' else 'scheduled' end,'note',obj->>'note','updated_at',now());
   end if;
   obj:=escala_private.put(w,item_kind,obj);
   if item_kind='holidays' then
     update escala_private.items set data=data||jsonb_build_object('holiday_date',obj->>'date','holiday_name',obj->>'name','updated_at',now()) where workspace_id=w and kind='holiday_compensations' and data->>'holiday_id'=obj->>'id';
   end if;
   perform escala_private.log(m,'CADASTRO SALVO',item_kind,obj->>'id','','','');return 'true'::jsonb;
 elsif operation in ('set_employee_active','delete_employee','delete_coverage','delete_focus','delete_holiday','delete_absence') then
   item_kind:=case operation when 'set_employee_active' then 'employees' when 'delete_employee' then 'employees' when 'delete_coverage' then 'coverage' when 'delete_focus' then 'focus_days' when 'delete_holiday' then 'holidays' else 'absences' end;
   i:=(args->>'id')::bigint;obj:=escala_private.item(w,item_kind,i);if obj is null then raise exception 'REGISTRO_NAO_ENCONTRADO';end if;
   if item_kind='employees' then
     perform escala_private.require_role(m,array['admin','rh','encarregado']);perform escala_private.employee_scope(m,i);
     if operation='set_employee_active' then
       if args->>'active' is null then raise exception 'DADOS_INVALIDOS';end if;
       perform escala_private.put(w,item_kind,obj||jsonb_build_object('active',(args->>'active')::boolean));
       perform escala_private.log(m,'STATUS COLABORADOR',item_kind,i::text,obj->>'active',args->>'active','');return 'true'::jsonb;
     end if;
     if exists(select 1 from escala_private.schedules sc cross join lateral jsonb_array_elements(sc.data->'entries') e where sc.workspace_id=w and (e->>'employee_id')::bigint=i) or exists(select 1 from escala_private.items t where t.workspace_id=w and t.kind in ('absences','holiday_compensations') and (t.data->>'employee_id')::bigint=i) then raise exception 'COLABORADOR_COM_HISTORICO: use Inativar';end if;
   elsif item_kind='coverage' then perform escala_private.require_role(m,array['admin']);
   elsif item_kind='focus_days' then
     perform escala_private.require_role(m,array['admin','rh','encarregado']);
     if m.role='encarregado' then perform escala_private.department_scope(m,(obj->>'department_id')::bigint);end if;
   elsif item_kind='holidays' then
     perform escala_private.require_role(m,array['admin','rh']);
     if exists(select 1 from escala_private.items t where t.workspace_id=w and t.kind='holiday_compensations' and (t.data->>'holiday_id')::bigint=i) then raise exception 'FERIADO_COM_COMPENSACOES: preserve o histórico';end if;
   else perform escala_private.require_role(m,array['admin','rh','encarregado']);perform escala_private.employee_scope(m,(obj->>'employee_id')::bigint);
   end if;
   delete from escala_private.items where workspace_id=w and kind=item_kind and id=i;
   perform escala_private.log(m,'CADASTRO EXCLUIDO',item_kind,i::text,'','','');return 'true'::jsonb;
 elsif operation in ('load_schedule','save_schedule','request_schedule_revision') then
   obj:=case when operation='save_schedule' then args->'schedule' else args end;
   dep:=coalesce((obj->>'department_id')::bigint,(obj->>'departmentId')::bigint);
   y:=(obj->>'year')::int;mo:=(obj->>'month')::int;
   perform escala_private.department_scope(m,dep);
   if y is null or mo is null or y not between 1900 and 2200 or mo not between 1 and 12 then raise exception 'PERIODO_INVALIDO';end if;
   select data,version,id into old,v,scid from escala_private.schedules where workspace_id=w and department_id=dep and year=y and month=mo;
   if operation='load_schedule' then return coalesce(old,'null'::jsonb);end if;
   why:=btrim(coalesce(args->>'reason',''));old_status:=old->>'status';
   if operation='request_schedule_revision' then
     perform escala_private.require_role(m,array['admin','rh']);
     if old is null or old_status not in ('publicada','alterada') or why='' then raise exception 'REVISAO_INVALIDA';end if;
     obj:=old||jsonb_build_object('status','revisao','version',v+1,'updated_at',now(),'review_requested_by',coalesce(nullif(args->>'requesterName',''),m.name),'review_requested_user',m.email,'review_requested_at',now(),'review_reason',why,'review_note',coalesce(args->>'note',''),'review_closed_at',null,'review_round',coalesce((old->>'review_round')::int,0)+1);
     update escala_private.schedules set data=obj,version=v+1 where workspace_id=w and department_id=dep and year=y and month=mo;
     perform escala_private.log(m,'DESPUBLICAR PARA REVISAO','schedule',scid::text,old_status,'revisao',why);return 'true'::jsonb;
   end if;
   perform escala_private.require_role(m,array['admin','rh','encarregado']);
   if (old is not null and (coalesce((obj->>'version')::int,0)<>v or coalesce((obj->>'id')::bigint,0)<>scid)) or (old is null and obj->>'id' is not null) then raise exception 'CONFLITO_VERSAO';end if;
   status:=obj->>'status';arr:=obj->'entries';
   if status is null or status not in ('rascunho','gerada','publicada','alterada','revisao') or jsonb_typeof(arr)<>'array' or arr is null or jsonb_array_length(arr)>50000 then raise exception 'ESCALA_INVALIDA';end if;
   if status='alterada' and old_status is distinct from 'publicada' and old_status is distinct from 'alterada' then raise exception 'STATUS_INVALIDO';end if;
   if status='revisao' and old_status is distinct from 'revisao' then raise exception 'USE_SOLICITACAO_REVISAO';end if;
   if old_status in ('publicada','alterada') then
     if status not in ('publicada','alterada') then raise exception 'SOLICITE_REVISAO';end if;
     if arr is distinct from old->'entries' then
       if coalesce((cfg->>'require_reason_after_publish')::boolean,true) and why='' then raise exception 'JUSTIFICATIVA_OBRIGATORIA';end if;
       status:='alterada';
     else status:=old_status;end if;
   end if;
   if old_status='revisao' and status not in ('revisao','publicada') then raise exception 'REVISAO_EM_ANDAMENTO';end if;
   month_start:=make_date(y,mo,1);month_end:=(month_start+interval '1 month - 1 day')::date;
   if exists(select 1 from jsonb_array_elements(arr) e where e->>'employee_id' is null or e->>'date' is null or (e->>'date')::date not between month_start and month_end or coalesce(e->>'code','')='' or not exists(select 1 from escala_private.items t where t.workspace_id=w and t.kind='employees' and t.id=(e->>'employee_id')::bigint and (t.data->>'department_id')::bigint=dep) or (e->>'shift_id' is not null and escala_private.item(w,'shifts',(e->>'shift_id')::bigint) is null)) then raise exception 'LANCAMENTO_INVALIDO';end if;
   if jsonb_array_length(arr)<>(select count(distinct (e->>'employee_id',e->>'date')) from jsonb_array_elements(arr) e) then raise exception 'DIAS_DUPLICADOS';end if;
   if status='publicada' then
     if jsonb_array_length(arr)=0 then raise exception 'ESCALA_VAZIA';end if;
     if exists(select 1 from escala_private.items t cross join lateral generate_series(month_start::timestamp,month_end::timestamp,interval '1 day') as dt where t.workspace_id=w and t.kind='employees' and t.data->>'active'='true' and (t.data->>'department_id')::bigint=dep and not exists(select 1 from jsonb_array_elements(arr) e where e->>'employee_id'=t.id::text and (e->>'date')::date=dt::date)) then raise exception 'ESCALA_INCOMPLETA';end if;
   end if;
   scid:=coalesce(scid,nextval('escala_private.ids'));v:=coalesce(v,0)+1;
   obj:=coalesce(old,'{}'::jsonb)||jsonb_build_object('id',scid,'department_id',dep,'year',y,'month',mo,'status',status,'version',v,'quality_score',coalesce((obj->>'quality_score')::int,0),'entries',arr,'generated_at',coalesce(old->'generated_at',to_jsonb(now())),'updated_at',now());
   if status='publicada' then obj:=obj||jsonb_build_object('published_at',now());if old_status='revisao' then obj:=obj||jsonb_build_object('review_closed_at',now());end if;end if;
   insert into escala_private.schedules(workspace_id,department_id,year,month,id,version,data) values(w,dep,y,mo,scid,v,obj)
   on conflict(workspace_id,department_id,year,month) do update set data=excluded.data,version=excluded.version;
   -- Registra compensações quando há trabalho em feriados com regra configurada.
   for h in select data from escala_private.items where workspace_id=w and kind='holidays' and data->>'compensation_mode'='paid_50_plus_day_off' and data->>'store_open'='true' and data->>'active'='true' and (data->>'date')::date between month_start and month_end loop
     holiday_id:=(h->>'id')::bigint;
     for c in select e from jsonb_array_elements(arr) e where e->>'date'=h->>'date' and e->>'shift_id' is not null loop
       emp:=(c->>'employee_id')::bigint;
       if not exists(select 1 from escala_private.items where workspace_id=w and kind='holiday_compensations' and (data->>'holiday_id')::bigint=holiday_id and (data->>'employee_id')::bigint=emp) then
         perform escala_private.put(w,'holiday_compensations',jsonb_build_object('holiday_id',holiday_id,'employee_id',emp,'holiday_date',h->>'date','holiday_name',h->>'name','compensation_date',null,'status','pending','note','','created_at',now(),'updated_at',now()));
       end if;
     end loop;
     -- Preserve registros já programados: cancelamento necessita conferência manual.
     delete from escala_private.items t where t.workspace_id=w and t.kind='holiday_compensations' and (t.data->>'holiday_id')::bigint=holiday_id and t.data->>'status'='pending' and (escala_private.item(w,'employees',(t.data->>'employee_id')::bigint)->>'department_id')::bigint=dep and not exists(select 1 from jsonb_array_elements(arr) e where e->>'date'=h->>'date' and e->>'shift_id' is not null and e->>'employee_id'=t.data->>'employee_id');
   end loop;
   perform escala_private.log(m,case when status='publicada' then 'ESCALA PUBLICADA' when status='alterada' then 'ALTERACAO APOS PUBLICACAO' else 'ESCALA SALVA' end,'schedule',scid::text,coalesce(old_status,''),status,why);
   return 'true'::jsonb;
 elsif operation='add_audit' then
   perform escala_private.require_role(m,array['admin','rh']);
   if args->>'action'<>'LIBERAÇÃO EXCEPCIONAL' or btrim(coalesce(args->>'reason',''))='' then raise exception 'AUDITORIA_INVALIDA';end if;
   perform escala_private.log(m,args->>'action',args->>'entity',args->>'entityId',args->>'oldValue',args->>'newValue',args->>'reason');return 'true'::jsonb;
 elsif operation in ('list_cashier_scenarios','save_cashier_scenario','delete_cashier_scenario','list_cashier_history','import_cashier_history') then
   perform escala_private.cashier_scope(m);
   if operation='list_cashier_scenarios' then
     select coalesce(jsonb_agg(data order by id desc),'[]'::jsonb) into arr from escala_private.items where workspace_id=w and kind='cashier_scenarios' and (m.role<>'encarregado' or (data->>'department_id')::bigint=m.department_id);
     return arr;
   elsif operation='save_cashier_scenario' then
     perform escala_private.require_role(m,array['admin','gerente','encarregado']);obj:=args->'scenario';i:=(obj->>'id')::bigint;
     if i is not null then old:=escala_private.item(w,'cashier_scenarios',i);if old is null then raise exception 'CENARIO_NAO_ENCONTRADO';end if;perform escala_private.cashier_scope(m,(old->>'department_id')::bigint);end if;
     perform escala_private.cashier_scope(m,(obj->>'department_id')::bigint);
     return escala_private.put(w,'cashier_scenarios',obj||jsonb_build_object('created_by',m.email,'updated_at',now()));
   elsif operation='delete_cashier_scenario' then
     perform escala_private.require_role(m,array['admin','gerente','encarregado']);i:=(args->>'id')::bigint;obj:=escala_private.item(w,'cashier_scenarios',i);
     if obj is null then raise exception 'CENARIO_NAO_ENCONTRADO';end if;
     perform escala_private.cashier_scope(m,(obj->>'department_id')::bigint);
     delete from escala_private.items where workspace_id=w and kind='cashier_scenarios' and id=i;return 'true'::jsonb;
   elsif operation='list_cashier_history' then
     select coalesce(jsonb_agg(data order by data->>'date'),'[]'::jsonb) into arr from escala_private.items where workspace_id=w and kind='cashier_daily_history' and (data->>'date')::date between (args->>'startDate')::date and (args->>'endDate')::date;
     select coalesce(jsonb_agg(data order by data->>'date',data->>'time'),'[]'::jsonb) into result2 from escala_private.items where workspace_id=w and kind='cashier_hourly_history' and (data->>'date')::date between (args->>'startDate')::date and (args->>'endDate')::date;
     return jsonb_build_object('daily',arr,'hourly',result2);
   else
     perform escala_private.require_role(m,array['admin','gerente','encarregado']);
     item_kind:=case args->>'kind' when 'daily' then 'cashier_daily_history' when 'hourly' then 'cashier_hourly_history' else null end;
     if item_kind is null or jsonb_typeof(args->'rows')<>'array' or jsonb_array_length(args->'rows')>20000 then raise exception 'IMPORTACAO_INVALIDA';end if;
     count_rows:=0;
     for rowdata in select value from jsonb_array_elements(args->'rows') loop
       if rowdata->>'date' is null or coalesce((rowdata->>'customers')::numeric,-1)<0 or coalesce((rowdata->>'revenue')::numeric,-1)<0 then raise exception 'LINHA_INVALIDA';end if;
       perform (rowdata->>'date')::date;
       if item_kind='cashier_hourly_history' then if rowdata->>'time' is null then raise exception 'HORA_INVALIDA';end if;perform (rowdata->>'time')::time;end if;
       select id into i from escala_private.items where workspace_id=w and kind=item_kind and data->>'date'=rowdata->>'date' and (item_kind='cashier_daily_history' or data->>'time'=rowdata->>'time') limit 1;
       obj:=(rowdata-'id')||jsonb_build_object('id',i,'source_label',left(coalesce(args->>'sourceLabel','CSV'),200));
       perform escala_private.put(w,item_kind,obj);count_rows:=count_rows+1;
     end loop;
     return to_jsonb(count_rows);
   end if;
 elsif operation='export_workspace' then
   perform escala_private.require_role(m,array['admin']);
   select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'data',data) order by kind,id),'[]'::jsonb) into arr from escala_private.items where workspace_id=w;
   select coalesce(jsonb_agg(data order by year,month,department_id),'[]'::jsonb) into result2 from escala_private.schedules where workspace_id=w;
   result:=jsonb_build_object('format','VSSystem-Escala-Online-v1','exported_at',now(),'settings',cfg,'items',arr,'schedules',result2);
   select coalesce(jsonb_agg(escala_private.member_json(mm)),'[]'::jsonb) into arr from escala_private.members mm where workspace_id=w;
   select coalesce(jsonb_agg(to_jsonb(aa)-'workspace_id' order by aa.id),'[]'::jsonb) into result2 from escala_private.audits aa where workspace_id=w;
   perform escala_private.log(m,'EXPORTACAO','workspace','','','','');
   return result||jsonb_build_object('users',arr,'audits',result2);
 else raise exception 'OPERACAO_DESCONHECIDA';
 end if;
end $$;
revoke all on all functions in schema escala_private from public,anon,authenticated;
grant usage on schema escala_private to authenticated;
grant execute on function escala_private.escala_rpc(text,jsonb) to authenticated;
create function public.escala_rpc(operation text,args jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select escala_private.escala_rpc(operation,args)
$$;
revoke all on function public.escala_rpc(text,jsonb) from public,anon;
grant execute on function public.escala_rpc(text,jsonb) to authenticated;
commit;
