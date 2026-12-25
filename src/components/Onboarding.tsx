import { FormEvent, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { User } from '../types';
export default function Onboarding({onDone,onLogout}:{onDone:(u:User)=>void;onLogout:()=>void}){
 const [code,setCode]=useState(''),[choice,setChoice]=useState<'company'|'invite'|null>(null);
 const [name,setName]=useState(''),[unit,setUnit]=useState(''),[owner,setOwner]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[approved,setApproved]=useState(false),[checking,setChecking]=useState(true);
 async function verify(){setChecking(true);setError('');try{const u=await api.profile();if(u){onDone(u);return}setApproved((await api.onboardingStatus()).approved)}catch{setError('Não foi possível verificar o acesso. Tente novamente.')}finally{setChecking(false)}}
 useEffect(()=>{void verify()},[]);
 async function submit(e:FormEvent){e.preventDefault();if(!approved||busy||choice!=='company')return;setBusy(true);setError('');try{onDone(await api.createWorkspace(name,unit,owner))}catch{setError('Não foi possível criar a empresa. Verifique os dados e se seu período de teste já foi utilizado.')}finally{setBusy(false)}}
 async function accept(){if(busy||!code.trim())return;setBusy(true);setError('');try{onDone(await api.acceptInvite(code));setCode('')}catch{setError('Convite inválido ou expirado, ou não destinado ao seu e-mail. Solicite outro ao responsável.')}finally{setBusy(false)}}
 return <div className="loading-screen"><form className="login-card" onSubmit={submit}><div className="app-mark"><img alt="" src={import.meta.env.BASE_URL+'favicon.svg'}/></div>
 <h2>{checking?'Verificando acesso':'Escolha como começar'}</h2>
 <p className="muted">{approved?'Seu e-mail foi confirmado. Crie sua empresa ou ingresse em uma empresa existente com o convite recebido.':'Seu e-mail foi confirmado. Solicite um código de convite ao responsável pela empresa.'}</p>
 {!checking&&<div className="button-row">{approved&&<button type="button" className="btn ghost" onClick={()=>setChoice('company')}>Criar empresa</button>}<button type="button" className="btn ghost" onClick={()=>setChoice('invite')}>Tenho um convite</button></div>}
 {approved&&!checking&&choice==='company'&&<><p>Teste grátis de 30 dias, sem cartão. Após o teste: R$ 99,90/mês por loja. Se não contratar, seus dados ficam disponíveis para consulta.</p><label>Nome da empresa<input required maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label><label>Unidade<input required maxLength={120} value={unit} onChange={e=>setUnit(e.target.value)} placeholder="Ex.: Matriz"/></label><label>Seu nome<input required maxLength={120} value={owner} onChange={e=>setOwner(e.target.value)}/></label><button className="btn primary wide" disabled={busy}>{busy?'Criando...':'Criar empresa e primeira loja'}</button></>}
 {!checking&&choice==='invite'&&<><label>Código de convite<input autoComplete="off" maxLength={36} value={code} onChange={e=>setCode(e.target.value)} /></label><button type="button" className="btn primary wide" disabled={busy||!code.trim()} onClick={()=>void accept()}>Aceitar convite</button></>}
 {error&&<div role="alert" className="alert error">{error}</div>}
 <button type="button" className="btn ghost wide" disabled={checking||busy} onClick={()=>void verify()}>{checking?'Verificando…':'Verificar acesso novamente'}</button><button type="button" className="link-btn" onClick={onLogout}>Sair da conta</button></form></div>
}
