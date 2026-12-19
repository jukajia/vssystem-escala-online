import { FormEvent, useState } from 'react';
import { api } from '../lib/api';
import type { User } from '../types';

export default function PasswordChangeModal({ user, onDone }: { user: User; onDone:()=>void }) {
  const [p1,setP1]=useState(''); const [p2,setP2]=useState(''); const [error,setError]=useState(''); const [loading,setLoading]=useState(false);
  async function submit(e:FormEvent){e.preventDefault();setError('');if(p1.length<6){setError('Use uma senha com pelo menos 6 caracteres.');return}if(p1!==p2){setError('As senhas não conferem.');return}setLoading(true);try{await api.changePassword(user.id,p1);onDone()}catch(err){setError(err instanceof Error?err.message:'Falha ao trocar senha.')}finally{setLoading(false)}}
  return <div className="modal-backdrop"><form className="modal-card compact" onSubmit={submit}><h3>Troca de senha obrigatória</h3><p className="muted">Este acesso usa uma senha temporária. Defina a senha do responsável atual antes de continuar.</p><label>Nova senha<input type="password" value={p1} onChange={e=>setP1(e.target.value)}/></label><label>Confirmar senha<input type="password" value={p2} onChange={e=>setP2(e.target.value)}/></label>{error&&<div className="alert error">{error}</div>}<button className="btn primary wide" disabled={loading}>{loading?'Salvando...':'Salvar nova senha'}</button></form></div>
}
