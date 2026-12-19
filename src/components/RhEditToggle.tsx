import { useState } from 'react';
import { LockKeyhole, UnlockKeyhole, X } from 'lucide-react';
import { api } from '../lib/api';
import type { User } from '../types';

export default function RhEditToggle({user,enabled,onChange}:{user:User;enabled:boolean;onChange:(v:boolean)=>void}){
  const [open,setOpen]=useState(false); const [password,setPassword]=useState(''); const [error,setError]=useState('');
  if(user.role!=='rh') return null;
  if(enabled) return <button className="btn success-soft" onClick={()=>onChange(false)}><UnlockKeyhole size={17}/> Modo edição ativo</button>;
  async function activate(){setError('');try{await api.login(user.username,password);onChange(true);setOpen(false);setPassword('')}catch{setError('Senha inválida.')}}
  return <><button className="btn ghost" onClick={()=>setOpen(true)}><LockKeyhole size={17}/> Ativar modo edição</button>{open&&<div className="modal-backdrop"><div className="modal-card compact"><div className="modal-header"><div><span className="eyebrow">RH</span><h3>Ativar modo edição</h3></div><button className="icon-btn" onClick={()=>setOpen(false)}><X/></button></div><p className="muted">Confirme sua senha para liberar alterações administrativas nesta sessão.</p><label>Senha<input type="password" autoFocus value={password} onChange={e=>setPassword(e.target.value)} onKeyDown={e=>e.key==='Enter'&&activate()}/></label>{error&&<div className="alert error">{error}</div>}<button className="btn primary wide" onClick={activate}>Ativar edição</button></div></div>}</>;
}
