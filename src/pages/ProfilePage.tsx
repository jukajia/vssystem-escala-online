import {useState} from 'react';
import {Accessibility,RotateCcw,Save,UserCircle} from 'lucide-react';
import {codeColors,codeSymbol,defaults,modeLabels,modes,type VisualPreferences} from '../lib/accessibility';
import {DEFAULT_SCHEDULE_CODES} from '../lib/config';
import type {User} from '../types';
export default function ProfilePage({user,preferences,onSave,loading,loadError,onRetry}:{user:User;preferences:VisualPreferences;onSave:(p:VisualPreferences)=>Promise<void>;loading:boolean;loadError:string;onRetry:()=>void}) {
  const [draft,setDraft]=useState(preferences),[saving,setSaving]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const dirty=JSON.stringify(draft)!==JSON.stringify(preferences);
  async function save(){setSaving(true);setError('');setMessage('');try{await onSave(draft);setMessage('Preferências salvas e sincronizadas.')}catch{setError('Não foi possível salvar. Confira a conexão e tente novamente.')}finally{setSaving(false)}}
  function update(p:Partial<VisualPreferences>){setDraft(d=>({...d,...p}));setMessage('');setError('')}
  const examples=['work_normal','sunday_work_1','weekly_off','holiday_off','vacation','sick_note'];
  return <div className="page-stack"><header className="page-heading"><div><h1>Meu perfil</h1><p>Preferências pessoais da sua conta.</p></div></header>
    <section className="panel profile-identity"><UserCircle size={38} aria-hidden="true"/><div><strong>{user.responsible_name||user.username}</strong><p>{user.username}</p></div></section>
    <section className="panel visual-panel"><div className="panel-title"><div><h2><Accessibility size={23} aria-hidden="true"/> Acessibilidade visual</h2><p>As escolhas afetam somente a sua visualização, em qualquer unidade.</p></div></div>
    {loading?<p role="status">Carregando preferências…</p>:<>
      {loadError&&<div role="alert" className="alert warning">Não foi possível sincronizar suas preferências. <button className="btn ghost" onClick={onRetry}>Tentar novamente</button></div>}
      <fieldset disabled={saving||!!loadError}><legend>Paleta de cores</legend><div className="visual-options">{modes.map(mode=><label className="visual-option" key={mode}><input type="radio" name="visual-mode" checked={draft.mode===mode} onChange={()=>update({mode})}/>{modeLabels[mode]}</label>)}</div>
        <label className="visual-option"><input type="checkbox" checked={draft.highContrast} onChange={e=>update({highContrast:e.target.checked})}/> Alto contraste e contornos reforçados</label>
        <label className="visual-option"><input type="checkbox" checked={draft.icons} onChange={e=>update({icons:e.target.checked})}/> Ícones e símbolos na escala</label>
      </fieldset>
      <div className="visual-preview" data-visual-mode={draft.mode} data-visual-contrast={String(draft.highContrast)}>
        <h3>Pré-visualização</h3><div className="visual-samples">{examples.map(key=>{const c=DEFAULT_SCHEDULE_CODES.find(d=>d.key===key)!;return <div key={key} className="visual-sample" style={codeColors(c,draft)}><strong>{draft.icons&&<span aria-hidden="true">{codeSymbol(c.key,c.kind)} </span>}{c.code}</strong><span>{c.label}</span></div>})}</div>
        <div className="visual-status-preview"><span className="success-box">✓ Escala publicada</span><span className="alert warning">! Conflito de horário</span><span className="alert error">× Erro de validação</span></div>
      </div>
      <p className="muted">As siglas e descrições permanecem disponíveis em todos os modos. A preferência não modifica escalas, cores cadastradas pela empresa ou exportações.</p>
      <div className="button-row"><button className="btn ghost" type="button" disabled={saving||!!loadError} onClick={()=>{setDraft({...defaults});setError('');setMessage('')}}><RotateCcw size={17}/> Restaurar padrão</button><button className="btn primary" type="button" disabled={!dirty||saving||!!loadError} onClick={()=>void save()}><Save size={17}/>{saving?'Salvando…':'Salvar preferências'}</button></div>
      {message&&<p role="status">{message}</p>}{error&&<p role="alert" className="alert error">{error}</p>}
    </>}
    </section></div>
}
