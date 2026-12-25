import { useState } from 'react';
import { Eye, Check } from 'lucide-react';
import { accessibleCode, categorySymbol, defaultVisual, type VisualMode, type VisualPreferences } from '../lib/accessibility';
import { DEFAULT_SCHEDULE_CODES } from '../lib/config';
import type { User } from '../types';

const modes: {id:VisualMode;label:string;description:string}[] = [
  {id:'standard',label:'Padrão',description:'Mantém as cores definidas pela unidade.'},
  {id:'protanopia',label:'Protanopia',description:'Alternativa azul e âmbar para percepção reduzida do vermelho.'},
  {id:'deuteranopia',label:'Deuteranopia',description:'Alternativa azul e laranja para percepção reduzida do verde.'},
  {id:'tritanopia',label:'Tritanopia',description:'Alternativa verde e rosa para percepção reduzida do azul.'},
  {id:'monochrome',label:'Monocromático',description:'Tons de cinza com siglas e símbolos.'},
  {id:'high-contrast',label:'Alto contraste',description:'Preto, branco e amarelo com foco reforçado.'},
];
export default function ProfilePage({user,value,onPreview,onSave}:{user:User;value:VisualPreferences;onPreview:(p:VisualPreferences)=>void;onSave:(p:VisualPreferences)=>Promise<void>}){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  function change(p:VisualPreferences){onPreview(p);setMessage('');setError('')}
  async function save(){setBusy(true);setError('');setMessage('');try{await onSave(value);setMessage('Preferências salvas nesta conta.')}catch{setError('Não foi possível salvar. Tente novamente.')}finally{setBusy(false)}}
  return <div className="page"><header className="page-header"><div><h1>Meu perfil</h1><p>{user.responsible_name || user.username}</p></div></header>
    <section className="panel visual-preferences"><h2><Eye size={20} aria-hidden="true"/> Acessibilidade visual</h2><p>Personalize a leitura da escala. A prévia é imediata; salve para manter a escolha nos próximos acessos.</p>
      <fieldset disabled={busy}><legend>Paleta de cores</legend><div className="visual-mode-grid">{modes.map(m=><label key={m.id} className={'visual-mode '+(value.mode===m.id?'selected':'')}><input type="radio" name="visual-mode" checked={value.mode===m.id} onChange={()=>change({...value,mode:m.id})}/><span><strong>{m.label}</strong><small>{m.description}</small></span></label>)}</div></fieldset>
      <label className="visual-icon-option"><input type="checkbox" disabled={busy} checked={value.icons} onChange={e=>change({...value,icons:e.target.checked})}/> Mostrar símbolos nas células e na legenda</label>
      <h3>Prévia da escala</h3><div className="visual-preview">{DEFAULT_SCHEDULE_CODES.filter(c=>['work_normal','granted_off','vacation','holiday_off'].includes(c.key)).map(c=>{const a=accessibleCode(c,value.mode);return <div key={c.key} style={{background:a.color,color:a.text_color}}>{(value.icons||value.mode!=='standard')&&<span aria-hidden="true">{categorySymbol[c.kind]} </span>}<strong>{c.code}</strong><small>{c.label}</small></div>})}</div>
      <div className="button-row"><button className="btn primary" disabled={busy} onClick={()=>void save()}><Check size={16} aria-hidden="true"/>{busy?'Salvando…':'Salvar preferências'}</button><button className="btn ghost" disabled={busy} onClick={()=>change(defaultVisual)}>Restaurar padrão</button></div>
      {message&&<p role="status">{message}</p>}{error&&<p role="alert" className="alert error">{error}</p>}
    </section></div>
}
