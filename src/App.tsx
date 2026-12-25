import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleHelp, Menu, Store, Plus } from 'lucide-react';
import BillingPage from './pages/BillingPage';
import ProfilePage from './pages/ProfilePage';
import { VisualContext, defaultVisual, normalizeVisual, type VisualPreferences } from './lib/accessibility';
import Login from './components/Login';
import Sidebar, { type PageKey } from './components/Sidebar';
import Onboarding from './components/Onboarding';
import { supabase } from './lib/supabase';
import RhEditToggle from './components/RhEditToggle';
import DashboardPage from './pages/DashboardPage';
import EmployeesPage from './pages/EmployeesPage';
import SchedulePage from './pages/SchedulePage';
import HoursSimulatorPage from './pages/HoursSimulatorPage';
import AbsencesPage from './pages/AbsencesPage';
import UsersPage from './pages/UsersPage';
import SettingsPage from './pages/SettingsPage';
import CashierAnalysisPage from './pages/CashierAnalysisPage';
import { api } from './lib/api';
import type { BillingStatus, BootstrapData, User, StoreWorkspace } from './types';
import { Guide } from './guide/Guide';
import {
  canWrite,
  current,
  offset,
  PlanContext,
  readPref,
  ReturnBar,
  writePref,
  type Period,
  type Target,
  type Visit,
} from './guide/plan';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [signedIn,setSignedIn]=useState(false);
  const [ready,setReady]=useState(false);
  const [error,setError]=useState('');
  const [recover,setRecover]=useState(false);
  const [password,setPassword]=useState('');
  useEffect(()=>{
    if(!supabase){setReady(true);return}
    let live=true;
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event)=>{
      if(event==='PASSWORD_RECOVERY')setRecover(true);
      if(event==='SIGNED_OUT'){api.clearWorkspace();setUser(null);setSignedIn(false);setRecover(false);setError('')}
    });
    supabase.auth.getSession().then(async ({data,error})=>{
      if(error)throw error;
      if(data.session){if(live)setSignedIn(true);const profile=await api.profile();if(live)setUser(profile);}
    }).catch(e=>{if(live)setError(e.message||String(e))}).finally(()=>{if(live)setReady(true)});
    return()=>{live=false;subscription.unsubscribe()}
  },[]);
  useEffect(()=>{
    if(!signedIn || !user || recover)return;
    let live=true;
    const check=async()=>{try{const current=await api.profile();if(live&&!current){setUser(null);api.clearWorkspace()}}
      catch(e){if(live&&/ACESSO_INATIVO|AUTENTICACAO_NECESSARIA|CONFIRME_SEU_EMAIL|VINCULO_NECESSARIO/.test(String(e))){setUser(null);api.clearWorkspace();setError('Seu acesso não está mais disponível. Entre novamente ou procure o responsável.')}}};
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void check()},30000);
    const focus=()=>{if(document.visibilityState==='visible')void check()};
    document.addEventListener('visibilitychange',focus);
    return()=>{live=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',focus)};
  },[signedIn,user,recover]);
  async function logout(){try{await api.logout();api.clearWorkspace();setUser(null);setSignedIn(false);setRecover(false);setError('')}catch(e){setError(String(e))}}
  if(!ready)return <div className="loading-screen"><div className="spinner"/>Verificando acesso...</div>;
  if(recover)return <div className="loading-screen"><form className="login-card" onSubmit={async e=>{e.preventDefault();try{await api.changePassword(0,password);setRecover(false);setUser(await api.profile());setSignedIn(true);setError('')}catch(e){setError(String(e))}}}><h2>Definir nova senha</h2><label>Nova senha<input required minLength={8} type="password" value={password} onChange={e=>setPassword(e.target.value)}/></label>{error&&<div className="alert error">{error}</div>}<button className="btn primary wide">Salvar senha</button></form></div>;
  if(error)return <div className="loading-screen"><div className="panel"><h2>Não foi possível verificar seu acesso</h2><p>{error}</p><button className="btn primary" onClick={()=>window.location.reload()}>Tentar novamente</button> <button className="btn ghost" onClick={logout}>Sair</button></div></div>;
  if(!signedIn) return <Login onLogin={u=>{api.clearWorkspace();setUser(u);setSignedIn(true)}}/>;
  if(!user)return <Onboarding onDone={u=>{api.clearWorkspace();setUser(u)}} onLogout={logout}/>;
  return <Workspace user={user} logout={logout}/>;
}

export function Workspace({ user, logout }: { user: User; logout: () => void }) {
  const [visual,setVisual]=useState<VisualPreferences>(defaultVisual);
  const visualTouched=useRef(false);
  useEffect(()=>{let live=true;api.getVisualPreferences().then(p=>{if(live&&!visualTouched.current)setVisual(normalizeVisual(p))}).catch(()=>{});return()=>{live=false}},[user.id]);
  const previewVisual=(p:VisualPreferences)=>{visualTouched.current=true;setVisual(p)};
  const [units,setUnits]=useState<StoreWorkspace[]>([]);
  const [newUnit,setNewUnit]=useState<string|null>(null);
  const [creatingUnit,setCreatingUnit]=useState(false);
  const [unitError,setUnitError]=useState('');
  const [page, setPage] = useState<PageKey>('dashboard');
  const [billing,setBilling]=useState<BillingStatus|null>(null);
  const [data, setData] = useState<BootstrapData | null>(null);
  const [fault, setFault] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');
  const [rhEditMode, setRhEditMode] = useState(false);
  const [popup, setPopup] = useState<number | null>(null);
  const [mobile, setMobile] = useState(false);
  const [returning, setReturning] = useState(false);
  const [baseFor, setBaseFor] = useState<Period | null>(null);
  const training = api.mode.includes('Treino');
  const key = 'vssystem.escala.guia.010.' + user.id;
  const [guided, setGuided] = useState(() => training || readPref(key) !== 'hidden');
  const [selection, setSelection] = useState<Target>(() => ({
    ...current(),
    departmentId: user.department_id ?? 0,
    job: '',
  }));
  const status = useRef<'free' | 'saving' | 'error'>('free');
  const guard = useCallback((state: typeof status.current) => {
    status.current = state;
  }, []);
  const toastTimer = useRef(0);
  const request = useRef(0);
  const main = useRef<HTMLElement>(null);
  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 4600);
  }, []);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    try {
      const next = await api.bootstrap();
      if (id === request.current) {
        setData(next);
        if(next.billing)setBilling(next.billing);
        setFault(false);
      }
    } catch (error) {
      if (id === request.current) {
        if (/ACESSO_INATIVO|VINCULO_NECESSARIO|UNIDADE_NAO_AUTORIZADA|AUTENTICACAO_NECESSARIA|CONFIRME_SEU_EMAIL/.test(String(error))) setData(null);
        setFault(true);
      }
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, []);
  useEffect(()=>{let live=true;api.listStores().then(rows=>{if(live)setUnits(rows)}).catch(e=>{if(live)notify(String(e))});return()=>{live=false}},[notify,data?.settings.unit_name]);
  useEffect(() => {
    refresh();
    return () => {
      request.current++;
      window.clearTimeout(toastTimer.current);
    };
  }, [refresh]);
  useEffect(()=>{
    let live=true;
    const check=()=>{if(document.visibilityState==='visible')void api.billingStatus().then(b=>{if(live)setBilling(b)}).catch(()=>{if(live)setBilling(null)})};
    check();const timer=window.setInterval(check,30000);
    document.addEventListener('visibilitychange',check);
    return()=>{live=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',check)};
  },[]);
  useEffect(() => {
    if (page === 'settings') refresh();
  }, [page, refresh]);
  useEffect(() => {
    if (page !== 'dashboard') return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 30000);
    return () => window.clearInterval(id);
  }, [page, refresh]);
  useEffect(() => {
    if (user.role !== 'rh' || !rhEditMode) return;
    let timer: number;
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => {
          setRhEditMode(false);
          notify('Edição do RH pausada por inatividade. Para continuar, ative o modo edição.');
        },
        Math.max(1, data?.settings.rh_edit_timeout_minutes ?? 15) * 60000,
      );
    };
    const events = ['mousemove', 'keydown', 'mousedown', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, reset));
    reset();
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, [user, rhEditMode, data?.settings.rh_edit_timeout_minutes, notify]);
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => {
      if (status.current !== 'free') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const keydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobile(false);
    };
    window.addEventListener('beforeunload', unload);
    window.addEventListener('keydown', keydown);
    return () => {
      window.removeEventListener('beforeunload', unload);
      window.removeEventListener('keydown', keydown);
    };
  }, []);
  useEffect(() => {
    main.current?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }, [page, selection.departmentId, selection.month, selection.year]);

  if (!data)
    return (
      <div className="loading-screen">
        {fault ? (
          <div className="panel">
            <h2>Não foi possível abrir a unidade</h2>
            <p>Confira a conexão ou entre de novo.</p>
            <div className="button-row">
              <button className="btn primary" onClick={refresh}>
                Tentar novamente
              </button>
              <button className="btn ghost" onClick={logout}>
                Voltar ao acesso
              </button>
              {user.company_admin&&user.workspace_id&&<button className="btn ghost" onClick={()=>api.selectWorkspace(user.workspace_id!)}>Abrir unidade principal</button>}
            </div>
          </div>
        ) : (
          <>
            <div className="spinner" />
            Abrindo a unidade…
          </>
        )}
      </div>
    );

  const departments =
    user.role === 'encarregado'
      ? data.departments.filter((d) => d.id === user.department_id)
      : data.departments;
  const target = {
    ...selection,
    departmentId: departments.find((d) => d.id === selection.departmentId)?.id ?? departments[0]?.id ?? 0,
  };
  function leave() {
    if (status.current === 'saving') {
      notify('Aguarde a confirmação do salvamento.');
      return false;
    }
    if (
      status.current === 'error' &&
      !window.confirm('Existem mudanças que ficaram só nesta tela. Sair e perder essas mudanças?')
    )
      return false;
    status.current = 'free';
    return true;
  }
  function changeStore(id:string) {
    if(!leave())return;
    try{api.selectWorkspace(id)}catch(e){notify(String(e))}
  }
  async function createStore(){
    if(creatingUnit||!newUnit?.trim()||!billing?.can_add_store)return;
    setCreatingUnit(true);setUnitError('');
    try{
      const unit=await api.createStore(newUnit.trim());
      setUnits(rows=>[...rows,unit]);
      setNewUnit(null);
      changeStore(unit.id);
    }catch(e){setUnitError(e instanceof Error?e.message:String(e))}
    finally{setCreatingUnit(false)}
  }
  function change(values: Partial<Target>) {
    if (!leave()) return;
    if (values.departmentId !== undefined || values.year !== undefined || values.month !== undefined)
      setBaseFor(null);
    setSelection({ ...target, ...values });
  }
  function go(next: PageKey) {
    setMobile(false);
    if (next === page || !leave()) return;
    setReturning(false);
    setPage(next);
    if (next === 'dashboard') {
      setBaseFor(null);
      setSelection({ ...target, ...(baseFor ?? {}), job: '' });
    }
  }
  function visit(next: Visit) {
    if (!leave()) return;
    setPage(next);
    setReturning(true);
  }
  function startBase() {
    if (!leave()) return;
    setBaseFor({ year: target.year, month: target.month });
    setSelection({ ...target, ...offset(target, -1) });
  }
  function finishBase() {
    if (!baseFor || !leave()) return;
    setSelection({ ...target, ...baseFor });
    setBaseFor(null);
  }
  function showGuide(show: boolean) {
    setGuided(show);
    if (!training) writePref(key, show ? 'show' : 'hidden');
  }
  const readOnly=billing?.can_write!==true;
  const canEdit = !readOnly && canWrite(user, rhEditMode);
  const pageData={...data,billing:billing??{state:'readonly' as const,can_write:false,trial_ends_at:'',paid_until:null,grace_ends_at:null}};
  const props = { user, data:pageData, departments, refresh, notify, rhEditMode:!readOnly&&rhEditMode };
  return (
    <VisualContext.Provider value={visual}>
    <PlanContext.Provider
      value={{
        target,
        departments,
        change,
        go,
        visit,
        returning,
        baseFor,
        startBase,
        finishBase,
        canEdit,
        guided,
        showGuide,
        help: (i = 0) => setPopup(i),
        guard,
      }}
    >
      <div className={'app-shell ' + (mobile ? 'mobile-open' : '')} data-visual={visual.mode}>
        {mobile && (
          <button className="menu-shade" aria-label="Fechar menu" onClick={() => setMobile(false)} />
        )}
        <Sidebar
          user={user}
          page={page}
          setPage={go}
          onLogout={() => {
            if (leave()) logout();
          }}
        />
        <main ref={main} className="main-content">
          <header className="topbar">
            <button
              className="icon-btn mobile-nav"
              aria-label="Abrir menu"
              aria-expanded={mobile}
              onClick={() => setMobile(true)}
            >
              <Menu />
            </button>
            <div className="store-id">
              <Store size={20} />
              <div>
                <span className="eyebrow">{data.settings.company_name}</span>
                {user.company_admin&&units.length>0?<select className="unit-select" aria-label="Alternar unidade" value={api.activeWorkspace()||user.workspace_id} onChange={e=>changeStore(e.target.value)}>{units.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select>:<h2>{data.settings.unit_name}</h2>}
              </div>
            </div>
            <div className="topbar-badges">
              {user.company_admin&&billing?.can_add_store&&<button className="btn ghost" onClick={()=>{if(leave()){setNewUnit('');setUnitError('')}}}><Plus size={17}/> Nova loja</button>}
              {api.mode.includes('Demonstração') ? (
                <span className="demo-flag">
                  {api.mode.includes('Treino') ? 'Treino · dados fictícios' : 'Demonstração'}
                </span>
              ) : (
                <span className="mode-label">
                  {'Conectado à nuvem'}
                </span>
              )}
              {!readOnly&&<RhEditToggle user={user} enabled={rhEditMode} onChange={setRhEditMode} />}
              <button className="btn ghost" onClick={() => setPopup(0)}>
                <CircleHelp size={18} />
                Como usar
              </button>
            </div>
          </header>
          {(readOnly||billing?.state==='grace'||billing?.state==='trial')&&<div role="status" className="return-bar"><span>{!billing?'Verificando assinatura. Edições temporariamente desabilitadas.':readOnly?'Somente consulta: regularize a assinatura para voltar a editar.':billing.state==='grace'?'Pagamento em atraso: período de tolerância de 5 dias.':'Teste gratuito até '+new Date(billing.trial_ends_at).toLocaleDateString('pt-BR')}</span>{user.company_admin&&<button className="btn ghost" onClick={()=>go('billing')}>Ver assinatura</button>}</div>}
          {loading && <div className="thin-loader" />}
          {fault && (
            <div role="alert" className="return-bar">
              A atualização falhou. Os dados exibidos podem estar desatualizados.
              <button className="btn ghost" onClick={refresh}>
                Tentar de novo
              </button>
            </div>
          )}
          {newUnit!==null&&<div className="modal-backdrop"><form className="modal-card" onSubmit={e=>{e.preventDefault();void createStore()}}><div className="modal-header"><h3>Nova loja em {data.settings.company_name}</h3></div><p className="muted">A loja terá cadastros, horários e escalas independentes. Você poderá adicionar o administrador local em Usuários após criá-la.</p><label>Nome da loja<input required autoFocus maxLength={120} value={newUnit} onChange={e=>setNewUnit(e.target.value)} /></label>{unitError&&<div className="alert error">{unitError}</div>}<div className="modal-actions"><button type="button" disabled={creatingUnit} className="btn ghost" onClick={()=>setNewUnit(null)}>Cancelar</button><button disabled={creatingUnit} className="btn primary">{creatingUnit?'Criando...':'Criar loja'}</button></div></form></div>}
          <ReturnBar />
          {page === 'dashboard' && <DashboardPage {...props} />}
          {page === 'employees' && <EmployeesPage {...props} />}
          {page === 'schedule' && (
            <SchedulePage key={[target.departmentId, target.year, target.month].join('-')} {...props} />
          )}
          {page === 'absences' && <AbsencesPage {...props} />}
          {page === 'hours' && <HoursSimulatorPage settings={data.settings} />}
          {page === 'cashier' && <CashierAnalysisPage user={user} data={pageData} notify={notify} />}
          {page === 'users' && <UsersPage {...props} />}
          {page === 'settings' && <SettingsPage {...props} />}
          {page === 'billing' && user.company_admin && <BillingPage status={billing} refresh={refresh}/>}
          {page === 'profile' && <ProfilePage user={user} value={visual} onPreview={previewVisual} onSave={api.saveVisualPreferences}/>}
        </main>
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
        {popup !== null && <Guide initial={popup} settings={data.settings} close={() => setPopup(null)} />}
      </div>
    </PlanContext.Provider>
    </VisualContext.Provider>
  );
}
