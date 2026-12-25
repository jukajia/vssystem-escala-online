-- Explicit, single-use invitations and server-side publication checks.
begin;
alter table escala_private.members drop constraint members_email_key;
alter table escala_private.members add constraint members_workspace_email_key unique(workspace_id,email);
create table escala_private.member_invites (
 member_id bigint primary key references escala_private.members(id) on delete cascade,
 token_hash bytea not null unique,
 expires_at timestamptz not null
);
alter table escala_private.member_invites enable row level security;
revoke all on escala_private.member_invites from public,anon,authenticated;

create or replace function escala_private.escala_rpc(operation text,args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 m escala_private.members; target_member escala_private.members; w uuid; company uuid; home uuid; uid uuid; email_addr text; cfg jsonb;
 obj jsonb; old jsonb; rowdata jsonb; result jsonb; arr jsonb; result2 jsonb; item_kind text;
 dep bigint; emp bigint; i bigint; y int; mo int; v int; scid bigint; status text; old_status text; why text;
 scope_ids bigint[]; current_date_text text; month_start date; month_end date; str text; count_rows int;
 is_write boolean; target_role text; n text; uname text; c jsonb; h jsonb; shiftid bigint; holiday_id bigint; store_ids uuid[]; link_store uuid; job_title_text text; invite_token text; invite_expiry timestamptz; validation_issue text;
begin
 uid:=auth.uid();
 if uid is null then raise exception 'AUTENTICACAO_NECESSARIA';end if;
 select lower(email) into email_addr from auth.users where id=uid and email_confirmed_at is not null;
 if email_addr is null then raise exception 'CONFIRME_SEU_EMAIL';end if;
 if jsonb_typeof(args) is distinct from 'object' or octet_length(args::text)>8000000 then raise exception 'REQUISICAO_INVALIDA';end if;
 -- O vínculo original é imutável pelo cliente; admin geral pode selecionar outra loja da própria empresa.
 select * into m from escala_private.members where auth_id=uid;
 -- Email alone is never sufficient to acquire an existing membership.
 if operation='accept_invite' then
   if m.id is not null then raise exception 'CONTA_JA_VINCULADA';end if;
   invite_token:=lower(btrim(coalesce(args->>'code','')));
   if invite_token !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'CONVITE_INVALIDO';end if;
   select mm.* into target_member from escala_private.members mm
     join escala_private.member_invites mi on mi.member_id=mm.id
     where mi.token_hash=sha256(convert_to(invite_token,'UTF8')) and mi.expires_at>now()
       and mm.email=email_addr and mm.auth_id is null and mm.active
     for update of mm;
   if not found then raise exception 'CONVITE_INVALIDO';end if;
   delete from escala_private.member_invites where member_id=target_member.id
     and token_hash=sha256(convert_to(invite_token,'UTF8')) and expires_at>now();
   if not found then raise exception 'CONVITE_INVALIDO';end if;
   update escala_private.members set auth_id=uid where id=target_member.id and auth_id is null and active returning * into m;
   if not found then raise exception 'CONVITE_INVALIDO';end if;
   perform escala_private.log(m,'CONVITE ACEITO','user',m.id::text,'',m.role,'');
   return escala_private.member_json(m);
 end if;
 if m.id is not null and not m.active then raise exception 'ACESSO_INATIVO';end if;
 if operation='profile' then
   if m.id is null then return 'null'::jsonb;end if;
   return escala_private.member_json(m);
 end if;
 if operation='onboarding_status' then
   return jsonb_build_object('approved',m.id is null and exists(select 1 from escala_private.provisioning_approvals a where a.auth_id=uid and a.expires_at>now() and a.used_at is null));
 end if;
 if operation='create_workspace' then
   if m.id is not null then raise exception 'CONTA_JA_VINCULADA';end if;
   -- Only an operator may grant approval. Consume atomically; failed transactions roll back.
   update escala_private.provisioning_approvals set used_at=now()
   where auth_id=uid and expires_at>now() and used_at is null;
   if not found then raise exception 'PROVISIONAMENTO_NAO_AUTORIZADO';end if;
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
 if operation='get_visual_preferences' then
   select jsonb_build_object('mode',p.mode,'icons',p.icons) into result from escala_private.visual_preferences p where p.auth_id=uid;
   return coalesce(result,'{"mode":"standard","icons":false}'::jsonb);
 elsif operation='save_visual_preferences' then
   obj:=args->'preferences';
   if jsonb_typeof(obj) is distinct from 'object' or jsonb_typeof(obj->'icons') is distinct from 'boolean'
      or coalesce(obj->>'mode','') not in ('standard','protanopia','deuteranopia','tritanopia','monochrome','high-contrast')
      or (obj - 'mode' - 'icons') <> '{}'::jsonb then raise exception 'PREFERENCIA_INVALIDA';end if;
   insert into escala_private.visual_preferences(auth_id,mode,icons) values(uid,obj->>'mode',(obj->>'icons')::boolean)
   on conflict(auth_id) do update set mode=excluded.mode,icons=excluded.icons,updated_at=now();
   return jsonb_build_object('mode',obj->>'mode','icons',obj->'icons');
 end if;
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

 if operation='list_company_departments' then
   if not m.company_admin then raise exception 'PERMISSAO_NEGADA';end if;
   select coalesce(jsonb_agg(jsonb_build_object('name',q.name,'store_ids',q.store_ids) order by lower(q.name)),'[]'::jsonb) into arr
   from (select min(btrim(t.data->>'name')) name, array_agg(distinct t.workspace_id) store_ids
     from escala_private.items t join escala_private.workspaces ws on ws.id=t.workspace_id
     where ws.company_id=company and t.kind='departments' and t.data->>'active'='true'
     group by lower(btrim(t.data->>'name'))) q;
   return arr;
 elsif operation='link_company_department' then
   if not m.company_admin then raise exception 'PERMISSAO_NEGADA';end if;
   n:=btrim(coalesce(args->>'name',''));
   if length(n) not between 1 and 100 or jsonb_typeof(args->'storeIds') is distinct from 'array' then raise exception 'DADOS_INVALIDOS';end if;
   select array_agg(distinct value::uuid order by value::uuid) into store_ids from jsonb_array_elements_text(args->'storeIds');
   if coalesce(cardinality(store_ids),0)=0 or array_position(store_ids,null) is not null then raise exception 'SELECIONE_LOJAS';end if;
   -- Locks always in UUID order; protects concurrent local additions without changing existing IDs.
   perform 1 from escala_private.workspaces ws where ws.id=any(store_ids) and ws.company_id=company order by ws.id for update;
   if (select count(*) from escala_private.workspaces ws where ws.id=any(store_ids) and ws.company_id=company)<>cardinality(store_ids) then raise exception 'UNIDADE_NAO_AUTORIZADA';end if;
   select * into m from escala_private.members where auth_id=uid and workspace_id=home;
   if not found or not m.active or not m.company_admin then raise exception 'PERMISSAO_NEGADA';end if;
   count_rows:=0;
   foreach link_store in array store_ids loop
     if not exists(select 1 from escala_private.items t where t.workspace_id=link_store and t.kind='departments' and lower(btrim(t.data->>'name'))=lower(n)) then
       obj:=escala_private.put(link_store,'departments',jsonb_build_object('name',n,'active',true));
       m.workspace_id:=link_store;
       perform escala_private.log(m,'SETOR VINCULADO','department',obj->>'id','',n,'Cadastro central');
       count_rows:=count_rows+1;
     end if;
   end loop;
   return to_jsonb(count_rows);
 elsif operation='list_company_users' then
   if not m.company_admin then raise exception 'PERMISSAO_NEGADA';end if;
   select coalesce(jsonb_agg(escala_private.member_json(mm) order by lower(mm.name),mm.id),'[]'::jsonb) into arr
   from escala_private.members mm join escala_private.workspaces ws on ws.id=mm.workspace_id where ws.company_id=company;
   return arr;
 end if;
 w:=coalesce(nullif(args->>'workspaceId','')::uuid,home);
 if w<>home and not m.company_admin then raise exception 'UNIDADE_NAO_AUTORIZADA';end if;
 if not exists(select 1 from escala_private.workspaces ww where ww.id=w and ww.company_id=company) then raise exception 'UNIDADE_NAO_AUTORIZADA';end if;
 -- Serializa mutações por unidade; leitura de versão e gravação são atômicas.
 is_write:=not(operation=any(array['bootstrap','load_schedule','list_cashier_scenarios','list_cashier_history','export_workspace','list_store_departments']));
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

 if operation='list_store_departments' then
   perform escala_private.require_role(m,array['admin','rh']);
   return escala_private.list(w,'departments');
 elsif operation='bootstrap' then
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
   job_title_text:=btrim(coalesce(obj->>'job_title',''));
   if length(job_title_text)>120 then raise exception 'FUNCAO_INVALIDA';end if;
   target_role:=obj->>'role';n:=btrim(coalesce(obj->>'responsible_name',''));email_addr:=lower(btrim(coalesce(obj->>'username','')));
   if target_role is null or target_role not in ('admin','rh','gerente','subgerente','encarregado') or length(n) not between 1 and 120 or length(email_addr)>254 or email_addr not like '%_@_%._%' then raise exception 'DADOS_INVALIDOS';end if;
   if m.role='rh' and target_role in ('admin','rh') then raise exception 'PERMISSAO_NEGADA';end if;
   dep:=null;
   if target_role='encarregado' then dep:=(obj->>'department_id')::bigint;perform escala_private.department_scope(m,dep);end if;
   if i is not null then
     select * into target_member from escala_private.members where workspace_id=w and id=i for update;
     if not found or target_member.company_admin or target_member.id=m.id or (m.role='rh' and target_member.role in ('admin','rh')) then raise exception 'PERMISSAO_NEGADA';end if;
     if target_member.email<>email_addr then raise exception 'EMAIL_IMUTAVEL';end if;
     update escala_private.members set name=n,job_title=case when obj ? 'job_title' then job_title_text else target_member.job_title end,role=target_role,department_id=dep,active=coalesce((obj->>'active')::boolean,true) where workspace_id=w and id=i;
   else
     insert into escala_private.members(workspace_id,email,name,job_title,role,department_id,active) values(w,email_addr,n,job_title_text,target_role,dep,coalesce((obj->>'active')::boolean,true)) returning id into i;
   end if;
   perform escala_private.log(m,'ACESSO ATUALIZADO','user',i::text,'',target_role,'');
   if exists(select 1 from escala_private.members mm where mm.id=i and mm.auth_id is null and mm.active) then
     invite_token:=gen_random_uuid()::text; invite_expiry:=now()+interval '7 days';
     insert into escala_private.member_invites(member_id,token_hash,expires_at)
       values(i,sha256(convert_to(invite_token,'UTF8')),invite_expiry)
       on conflict(member_id) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at;
     return jsonb_build_object('ok',true,'invite_code',invite_token,'expires_at',invite_expiry);
   end if;
   delete from escala_private.member_invites where member_id=i;
   return jsonb_build_object('ok',true);
 elsif operation='save_department' then
   perform escala_private.require_role(m,array['admin']);n:=btrim(coalesce(args->>'name',''));
   if length(n) not between 1 and 100 then raise exception 'NOME_INVALIDO';end if;
   if exists(select 1 from escala_private.items where workspace_id=w and kind='departments' and lower(btrim(data->>'name'))=lower(n)) then raise exception 'SETOR_JA_EXISTE';end if;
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
     obj:=old||jsonb_build_object('status','revisao','version',v+1,'updated_at',now(),'review_requested_by',m.name,'review_requested_user',m.email,'review_requested_at',now(),'review_reason',why,'review_note',coalesce(args->>'note',''),'review_closed_at',null,'review_round',coalesce((old->>'review_round')::int,0)+1);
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
   -- Use the codes configured on the server, never the browser's code definitions.
   if exists(select 1 from jsonb_array_elements(arr) e
     where not exists (select 1 from jsonb_array_elements(coalesce(cfg->'schedule_codes',escala_private.defaults()->'schedule_codes')) as code_def(datum)
       where code_def.datum->>'code'=e->>'code' and code_def.datum->>'active'='true'
         and ((code_def.datum->>'kind'='work' and e->>'shift_id' is not null and
              escala_private.item(w,'shifts',(e->>'shift_id')::bigint)->>'active'='true')
              or (code_def.datum->>'kind' in ('rest','absence','informative') and e->>'shift_id' is null)))
       ) then raise exception 'SIGLA_OU_TURNO_INVALIDO';end if;
   if jsonb_array_length(arr)<>(select count(distinct (e->>'employee_id',e->>'date')) from jsonb_array_elements(arr) e) then raise exception 'DIAS_DUPLICADOS';end if;
   if status in ('publicada','alterada') then
     if jsonb_array_length(arr)=0 then raise exception 'ESCALA_VAZIA';end if;
     if exists(select 1 from escala_private.items t cross join lateral generate_series(month_start::timestamp,month_end::timestamp,interval '1 day') as dt where t.workspace_id=w and t.kind='employees' and t.data->>'active'='true' and (t.data->>'department_id')::bigint=dep and not exists(select 1 from jsonb_array_elements(arr) e where e->>'employee_id'=t.id::text and (e->>'date')::date=dt::date)) then raise exception 'ESCALA_INCOMPLETA';end if;
   end if;
   -- Publication invariants use server-stored data, including direct RPC calls.
   if status in ('publicada','alterada') then
     if exists(select 1 from jsonb_array_elements(arr) e join escala_private.items t on t.workspace_id=w
       and t.kind='holidays' and t.data->>'date'=e->>'date' and t.data->>'active'='true' and t.data->>'store_open'='false'
       where e->>'shift_id' is not null) then raise exception 'TRABALHO_EM_FERIADO_FECHADO';end if;
     if exists(select 1 from jsonb_array_elements(arr) e join escala_private.items t on t.workspace_id=w
       and t.kind='absences' and t.data->>'employee_id'=e->>'employee_id' and t.data->>'active'='true'
       and (e->>'date')::date between (t.data->>'start_date')::date and (t.data->>'end_date')::date
       where e->>'shift_id' is not null) then raise exception 'TRABALHO_DURANTE_AUSENCIA';end if;
     if exists(select 1 from jsonb_array_elements(arr) e join escala_private.items t on t.workspace_id=w
       and t.kind='holiday_compensations' and t.data->>'employee_id'=e->>'employee_id'
       and t.data->>'compensation_date'=e->>'date' and t.data->>'status'='scheduled'
       where e->>'shift_id' is not null) then raise exception 'TRABALHO_EM_COMPENSACAO';end if;
     validation_issue:=null;
     if coalesce((cfg->>'block_legal_violations')::boolean,true) and exists(
       with work_dates as (
         select (e->>'employee_id')::bigint as employee_id,(e->>'date')::date as work_date
         from jsonb_array_elements(arr) e where e->>'shift_id' is not null
         union
         select (e->>'employee_id')::bigint,(e->>'date')::date
         from escala_private.schedules prev cross join lateral jsonb_array_elements(prev.data->'entries') e
         where prev.workspace_id=w and prev.department_id=dep
           and prev.year=extract(year from month_start-1) and prev.month=extract(month from month_start-1)
           and prev.data->>'status' in ('publicada','alterada') and e->>'shift_id' is not null
           and (e->>'date')::date < month_start
       ), runs as (
         select employee_id,work_date,work_date-(row_number() over(partition by employee_id order by work_date))::int as grp from work_dates
       )
       select 1 from runs group by employee_id,grp having max(work_date)>=month_start and count(*)>coalesce((cfg->>'max_consecutive_days')::int,6)
     ) then validation_issue:='DIAS_CONSECUTIVOS_EXCEDIDOS';end if;
     if coalesce((cfg->>'block_coverage_on_publish')::boolean,true) and exists(
       select 1 from escala_private.items rule cross join lateral generate_series(month_start::timestamp,month_end::timestamp,interval '1 day') dt
       where rule.workspace_id=w and rule.kind='coverage' and (rule.data->>'department_id')::bigint=dep
         and (rule.data->>'weekday')::int=extract(isodow from dt)
         and not exists(select 1 from escala_private.items h0 where h0.workspace_id=w and h0.kind='holidays' and h0.data->>'active'='true' and h0.data->>'store_open'='false' and (h0.data->>'date')::date=dt::date)
         and (select count(*) from jsonb_array_elements(arr) e join escala_private.items employee
           on employee.workspace_id=w and employee.kind='employees' and employee.id=(e->>'employee_id')::bigint and employee.data->>'active'='true'
           join escala_private.items shift on shift.workspace_id=w and shift.kind='shifts' and shift.id=(e->>'shift_id')::bigint
           where (e->>'date')::date=dt::date
             and (coalesce(rule.data->>'job_title','')='' or lower(employee.data->>'job_title')=lower(rule.data->>'job_title'))
             and (coalesce(rule.data->>'shift_category','')='' or shift.data->>'category'=rule.data->>'shift_category')
         ) < (rule.data->>'minimum')::int
     ) then validation_issue:=concat_ws('; ',validation_issue,'COBERTURA_INSUFICIENTE');end if;
     if validation_issue is not null then
       -- Existing configurable exception is restricted to authorized roles and audited atomically.
       if not (m.role in ('admin','rh') and coalesce((cfg->>'allow_admin_rh_exception')::boolean,false) and length(why)>0)
         then raise exception '%',validation_issue;end if;
       perform escala_private.log(m,'LIBERAÇÃO EXCEPCIONAL','schedule',dep::text||'|'||y::text||'-'||mo::text,validation_issue,'Publicação autorizada',why);
     end if;
   end if;
   -- Structural completeness is not a certification of labor compliance.
   select count(*) into count_rows from escala_private.items t
     where t.workspace_id=w and t.kind='employees' and t.data->>'active'='true' and (t.data->>'department_id')::bigint=dep;
   select case when count_rows=0 then 0 else least(100,round(100.0*count(*)/(count_rows*(month_end-month_start+1)))::int) end
   into i from jsonb_array_elements(arr) e
     where exists(select 1 from escala_private.items t where t.workspace_id=w and t.kind='employees' and t.id=(e->>'employee_id')::bigint and t.data->>'active'='true');
   scid:=coalesce(scid,nextval('escala_private.ids'));v:=coalesce(v,0)+1;
   obj:=coalesce(old,'{}'::jsonb)||jsonb_build_object('id',scid,'department_id',dep,'year',y,'month',mo,'status',status,'version',v,'quality_score',i,'quality_score_kind','structural_completeness','entries',arr,'generated_at',coalesce(old->'generated_at',to_jsonb(now())),'updated_at',now());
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


revoke all on function escala_private.escala_rpc(text,jsonb) from public,anon;
grant execute on function escala_private.escala_rpc(text,jsonb) to authenticated;
commit;
