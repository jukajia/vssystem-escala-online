import type { BillingStatus } from '../types';
const currency=(cents:number)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100);
const date=(s:string|null|undefined)=>s?new Date(s).toLocaleString('pt-BR'):'—';
const labels={trial:'Teste gratuito',active:'Assinatura ativa',grace:'Pagamento em tolerância',readonly:'Somente consulta'};
export default function BillingPage({status,refresh}:{status:BillingStatus|null;refresh:()=>Promise<void>}){
 return <div className="page-stack">
  <div className="page-heading"><div><h1>Assinatura</h1><p>Plano mensal por loja, sem limite comercial de funcionários.</p></div><button className="btn ghost" onClick={()=>void refresh()}>Atualizar situação</button></div>
  {!status?<section className="panel" role="status">Não foi possível verificar a assinatura. Tente atualizar.</section>:<>
  <section className="panel"><h2>{labels[status.state]}</h2><p>{status.can_write?'Edição disponível conforme suas permissões.':'Seus dados foram preservados e estão disponíveis para consulta. Regularize a assinatura para editar novamente.'}</p>
  <div className="form-grid three-cols"><div><span className="muted">Lojas cadastradas</span><h2>{status.store_count??'—'}</h2></div><div><span className="muted">Mensalidade por loja</span><h2>{currency(status.unit_price_cents??9990)}</h2></div><div><span className="muted">Mensalidade total estimada</span><h2>{currency(status.monthly_price_cents??0)}</h2></div></div>
  <dl><dt>Fim do teste gratuito</dt><dd>{date(status.trial_ends_at)}</dd><dt>Período pago até</dt><dd>{date(status.paid_until)}</dd>{status.state==='grace'&&<><dt>Tolerância até</dt><dd>{date(status.grace_ends_at)}</dd></>}</dl></section>
  <section className="panel"><h3>Contratação e pagamentos</h3><p>Pix, boleto e cartão serão disponibilizados após a homologação da integração financeira. Nenhuma cobrança é gerada nesta versão de testes.</p><p>Para contratação ou regularização, entre em contato com <strong>contato@vssystemas.com.br</strong>.</p></section></>}
 </div>
}
