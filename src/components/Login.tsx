import { FormEvent, useState } from 'react';
import { CalendarDays, LockKeyhole, Mail, ShieldCheck, Cloud } from 'lucide-react';
import { api } from '../lib/api';
import { configured } from '../lib/supabase';
import type { User } from '../types';

export default function Login({onLogin}:{onLogin:(user:User|null)=>void}) {
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[view,setView]=useState<'login'|'signup'|'reset'>('login');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError('');setMessage('');try{
   if(view==='reset'){await api.resetPassword(email);setMessage('Se houver uma conta, você receberá as instruções de recuperação por e-mail.');setView('login');}
   else if(view==='signup'){const signedIn=await api.signUp(email,password);if(signedIn)onLogin(await api.profile());else{setMessage('Confirme seu e-mail para ativar a conta e depois entre.');setView('login');}}
   else {const result=await api.login(email,password);onLogin(result.user);}
 }catch(err){setError(err instanceof Error?err.message:'Não foi possível concluir.');}finally{setBusy(false)}}
 function toggle(value:typeof view){setView(value);setError('');setMessage('');setPassword('')}
 return <div className="login-shell">
  <section className="login-brand-panel"><img src={import.meta.env.BASE_URL+'vssystem.svg'} alt="VSSystem" className="login-logo"/>
   <div className="brand-copy"><span className="eyebrow">PLANEJAMENTO DE EQUIPES</span><h1>Escala<br/>Automática Online</h1><p>Organize jornadas, folgas e equipes em um único espaço de trabalho.</p><div className="online-points"><span><CalendarDays size={20}/> Planejamento mensal</span><span><Cloud size={20}/> Acesso de qualquer lugar</span><span><ShieldCheck size={20}/> Dados protegidos por empresa</span></div></div>
  </section>
  <section className="login-card-wrap"><form className="login-card" onSubmit={submit}>
   <div className="app-mark"><img alt="" src={import.meta.env.BASE_URL+'favicon.svg'}/></div>
   <h2>{view==='login'?'Bem-vindo de volta':view==='signup'?'Crie sua conta':'Recuperar senha'}</h2>
   <p className="muted">{view==='login'?'Acesse seu espaço de trabalho.':view==='signup'?'Confirme seu e-mail para iniciar o teste grátis de 30 dias ou aceitar um convite de uma empresa. Não é necessário cartão.':'Informe o e-mail cadastrado.'}</p>
   {!configured&&<div className="alert warning">Ambiente ainda não conectado ao Supabase. O login será liberado após a configuração.</div>}
   <label>E-mail<div className="input-icon"><Mail size={18}/><input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="voce@empresa.com" /></div></label>
   {view!=='reset'&&<label>Senha<div className="input-icon"><LockKeyhole size={18}/><input type="password" autoComplete={view==='signup'?'new-password':'current-password'} minLength={view==='signup'?8:undefined} required value={password} onChange={e=>setPassword(e.target.value)} placeholder={view==='signup'?'Mínimo 8 caracteres':'Sua senha'}/></div></label>}
   {error&&<div role="alert" className="alert error">{error}</div>}{message&&<div role="status" className="alert info">{message}</div>}
   <button className="btn primary wide" disabled={!configured||busy}>{busy?'Aguarde...':view==='login'?'Entrar':view==='signup'?'Criar conta':'Enviar instruções'}</button>
   <div className="login-links">{view==='login'?<><button className="link-btn" type="button" onClick={()=>toggle('reset')}>Esqueci a senha</button><button className="link-btn" type="button" onClick={()=>toggle('signup')}>Criar conta</button></>:<button className="link-btn" type="button" onClick={()=>toggle('login')}>Voltar ao login</button>}</div>
   <div className="login-footer">VSSystem • V0.3.1 • Online</div>
  </form></section>
 </div>
}
