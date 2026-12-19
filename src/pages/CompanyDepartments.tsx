import { useEffect, useState } from 'react';
import { Plus, Link2, Building2, X } from 'lucide-react';
import { api } from '../lib/api';
import type { BootstrapData, CompanyDepartment, StoreWorkspace, User } from '../types';
export default function CompanyDepartments({user,data,refresh,notify}:{user:User;data:BootstrapData;refresh:()=>Promise<void>;notify:(s:string)=>void}){
 const [stores,setStores]=useState<StoreWorkspace[]>([]),[catalog,setCatalog]=useState<CompanyDepartment[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [form,setForm]=useState<{name:string;selected:string[];existing:string[]}|null>(null);
 const [query,setQuery]=useState('');
 const active=api.activeWorkspace()??user.workspace_id;
 async function load(){setLoading(true);setError('');try{const [s,c]=await Promise.all([api.listStores(),api.listCompanyDepartments()]);setStores(s);setCatalog(c)}catch(e){setError(String(e instanceof Error?e.message:e))}finally{setLoading(false)}}
 useEffect(()=>{void load()},[]);
 function open(d?:CompanyDepartment){setError('');setForm({name:d?.name??'',existing:d?.store_ids??[],selected:d?.store_ids??(active?[active]:[])})}
 function toggle(id:string){setForm(f=>f?{...f,selected:f.selected.includes(id)?f.selected.filter(x=>x!==id):[...f.selected,id]}:f)}
 async function save(e:React.FormEvent){e.preventDefault();if(!form||!form.name.trim()||!form.selected.length)return;setBusy(true);setError('');try{const count=await api.linkCompanyDepartment(form.name.trim(),form.selected);setForm(null);notify(count?('Setor vinculado a '+count+' unidade(s).'):'As unidades selecionadas já possuem esse setor.');await Promise.all([load(),refresh()])}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}}
 return <section className="panel"><div className="panel-title"><div><span className="eyebrow">ADMINISTRAÇÃO DA EMPRESA</span><h3>Cadastro central de setores</h3><p>Crie um setor uma vez e vincule às lojas selecionadas. Horários, colaboradores e escalas permanecem independentes.</p></div><button className="btn primary" onClick={()=>open()} disabled={loading}><Plus size={17}/> Novo setor</button></div>
 <div className="config-inline-grid"><label>Buscar setor<input placeholder="Nome do setor" value={query} onChange={e=>setQuery(e.target.value)}/></label><span>{catalog.length} setores • {stores.length} unidades</span></div>
 {error&&!form&&<div className="alert error">{error}</div>}
 {loading?<p>Carregando setores...</p>:<div className="cards-list">{catalog.filter(d=>d.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map(d=><div key={d.name} className="list-card"><div><strong>{d.name}</strong><small><Building2 size={13}/> {d.store_ids.length} de {stores.length} unidades</small><div className="sector-store-tags">{stores.filter(s=>d.store_ids.includes(s.id)).map(s=><span className="badge" key={s.id}>{s.name}</span>)}</div></div><button className="btn secondary" onClick={()=>open(d)}><Link2 size={16}/> Vincular lojas</button></div>)}</div>}
 <div className="alert info">Unidade atual: {data.settings.unit_name}. Os setores já cadastrados são preservados; esta operação adiciona vínculos, não exclui setores.</div>
 {form&&<div className="modal-backdrop"><form className="modal-card" onSubmit={save}><div className="modal-header"><h3>{form.existing.length?'Vincular setor às lojas':'Novo setor'}</h3><button type="button" className="icon-btn" disabled={busy} onClick={()=>setForm(null)}><X/></button></div>
 <label>Nome do setor<input required maxLength={100} value={form.name} readOnly={!!form.existing.length} onChange={e=>setForm({...form,name:e.target.value})}/></label>
 <div className="panel-title"><h3>Unidades vinculadas</h3><button type="button" className="btn ghost" onClick={()=>setForm({...form,selected:stores.map(s=>s.id)})}>Selecionar todas</button></div>
 <div className="store-checklist">{stores.map(s=><label className="check-row" key={s.id}><input type="checkbox" checked={form.selected.includes(s.id)} disabled={form.existing.includes(s.id)||busy} onChange={()=>toggle(s.id)}/>{s.name}{form.existing.includes(s.id)&&<small>Já vinculado</small>}</label>)}</div>
 {error&&<div className="alert error">{error}</div>}<div className="modal-actions"><button type="button" className="btn ghost" disabled={busy} onClick={()=>setForm(null)}>Cancelar</button><button className="btn primary" disabled={busy||!form.selected.length||!form.name.trim()}>{busy?'Salvando...':'Salvar vínculos'}</button></div></form></div>}
 </section>
}
