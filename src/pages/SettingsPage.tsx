import CompanyDepartments from "./CompanyDepartments";
import { usePlan } from '../guide/plan';
import {
  AlertTriangle,
  BookOpen,
  CircleHelp,
  Database,
  Gauge,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { DEFAULT_SCHEDULE_CODES, scheduleCodes } from '../lib/config';
import type {
  AppSettings,
  BootstrapData,
  CoverageRule,
  Department,
  FocusDay,
  Holiday,
  HolidayCompensation,
  ScheduleCodeDefinition,
  ShiftTemplate,
  User,
} from '../types';
import { clockDuration, formatMinutes } from '../lib/time';

const weekdayNames = ['', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
type SettingsTab =
  | 'general'
  | 'labor'
  | 'sundays'
  | 'weights'
  | 'cashier'
  | 'visual'
  | 'codes'
  | 'coverage'
  | 'focus'
  | 'holidays'
  | 'shifts'
  | 'departments'
  | 'backup'
  | 'audit';

function HelpTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="help-tip-wrap">
      <button
        type="button"
        className="help-tip"
        aria-label="Ajuda"
        onClick={(e) => {
          e.preventDefault();
          setOpen((v) => !v);
        }}
      >
        <CircleHelp size={15} />
      </button>
      {open && (
        <span className="help-popover" onClick={() => setOpen(false)}>
          {text}
        </span>
      )}
    </span>
  );
}
function Field({
  label,
  help,
  children,
  className = '',
}: {
  label: string;
  help: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={className}>
      <span className="field-label-line">
        <span>{label}</span>
        <HelpTip text={help} />
      </span>
      {children}
    </label>
  );
}
function NumberField({
  label,
  help,
  value,
  onChange,
  min = 0,
  max,
}: {
  label: string;
  help: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <Field label={label} help={help}>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </Field>
  );
}
function ToggleField({
  label,
  help,
  checked,
  onChange,
}: {
  label: string;
  help: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="setting-toggle">
      <span>
        <strong className="field-label-line">
          <span>{label}</span>
          <HelpTip text={help} />
        </strong>
        <small>{help}</small>
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export default function SettingsPage({
  user,
  data,
  refresh,
  notify,
  rhEditMode: _rhEditMode,
}: {
  user: User;
  data: BootstrapData;
  refresh: () => Promise<void>;
  notify: (s: string) => void;
  rhEditMode: boolean;
}) {
  const { returning } = usePlan();
  const [tab, setTab] = useState<SettingsTab>(returning ? 'holidays' : 'general');
  const [form, setForm] = useState<AppSettings>({
    ...data.settings,
    schedule_codes: scheduleCodes(data.settings),
  });
  useEffect(
    () => setForm({ ...data.settings, schedule_codes: scheduleCodes(data.settings) }),
    [data.settings],
  );
  const set = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const saveAll = async () => {
    const activeCodes = form.schedule_codes.filter((c) => c.active);
    if (activeCodes.some((c) => !c.code.trim())) {
      notify('Não é possível salvar: existe sigla ativa vazia.');
      return;
    }
    const normalized = activeCodes.map((c) => c.code.trim().toUpperCase());
    if (new Set(normalized).size !== normalized.length) {
      notify('Não é possível salvar: existem siglas duplicadas.');
      return;
    }
    if (form.min_break_minutes > form.max_break_minutes) {
      notify('Intervalo mínimo não pode ser maior que o intervalo máximo.');
      return;
    }
    if (form.legal_valid_from && form.legal_valid_to && form.legal_valid_from > form.legal_valid_to) {
      notify('A vigência inicial não pode ser posterior à vigência final.');
      return;
    }
    try { await api.saveSettings(form); notify('Configurações salvas.'); await refresh(); } catch(e) { notify(e instanceof Error ? e.message : String(e)); }
  };

  if(data.billing?.can_write===false)return <div className="page-stack"><div className="page-heading"><div><h1>Configurações · consulta</h1><p>Os parâmetros e feriados continuam disponíveis. A edição depende da assinatura ativa.</p></div></div><section className="panel"><h3>Parâmetros da unidade</h3><dl><dt>Empresa</dt><dd>{data.settings.company_name}</dd><dt>Unidade</dt><dd>{data.settings.unit_name}</dd><dt>Jornada diária (minutos)</dt><dd>{data.settings.daily_target_minutes}</dd><dt>Jornada semanal (minutos)</dt><dd>{data.settings.weekly_target_minutes}</dd><dt>Máximo de dias consecutivos</dt><dd>{data.settings.max_consecutive_days}</dd></dl></section><HolidaysTab data={data} canEdit={false} canDelete={false} refresh={refresh} notify={notify}/></div>;
  if (user.role === 'encarregado') {
    const scope = data.employees.filter((e) => e.department_id === user.department_id).map((e) => e.id);
    return (
      <div className="page-stack">
        <div className="page-heading">
          <div>
            <span className="eyebrow">OPERAÇÃO DO SETOR</span>
            <h1>Feriados e movimento</h1>
            <p>Confira os feriados da loja e os dias de maior movimento do setor.</p>
          </div>
        </div>
        <HolidaysTab
          data={data}
          canEdit={true}
          canDelete={false}
          employeeScope={scope}
          refresh={refresh}
          notify={notify}
        />
        <details className="panel simple-details">
          <summary>Definir movimento do setor</summary>
          <FocusTab
            data={data}
            departments={data.departments.filter((d) => d.id === user.department_id)}
            canEdit={true}
            allowAll={false}
            refresh={refresh}
            notify={notify}
          />
        </details>
      </div>
    );
  }
  if (user.role === 'rh')
    return (
      <div className="page-stack">
        <div className="page-heading">
          <div>
            <span className="eyebrow">GESTÃO DE FERIADOS</span>
            <h1>Feriados e compensações</h1>
            <p>
              Cadastre a regra do feriado e acompanhe as folgas compensatórias de todas as funções e setores.
            </p>
          </div>
        </div>
        <HolidaysTab data={data} canEdit={true} canDelete={true} refresh={refresh} notify={notify} />
      </div>
    );
  if (user.role === 'gerente' || user.role === 'subgerente')
    return (
      <div className="page-stack">
        <div className="page-heading">
          <div>
            <span className="eyebrow">GESTÃO DE FERIADOS</span>
            <h1>Feriados e compensações</h1>
            <p>Consulta das regras e compensações programadas da unidade.</p>
          </div>
        </div>
        <HolidaysTab data={data} canEdit={false} canDelete={false} refresh={refresh} notify={notify} />
      </div>
    );
  if (user.role !== 'admin')
    return (
      <div className="page-stack">
        <section className="panel empty-big">
          <ShieldCheck size={42} />
          <h3>Configuração protegida</h3>
          <p>Os parâmetros gerais da instalação ficam disponíveis somente para o Administrador.</p>
        </section>
      </div>
    );
  const tabs: { key: SettingsTab; label: string }[] = [
    { key: 'general', label: 'Geral / CCT' },
    { key: 'labor', label: 'Jornada' },
    { key: 'sundays', label: 'Domingos' },
    { key: 'weights', label: 'Pesos / Foco' },
    { key: 'cashier', label: 'Frente de Caixa' },
    { key: 'visual', label: 'Cores dos turnos' },
    { key: 'codes', label: 'Siglas / Cores' },
    { key: 'coverage', label: 'Cobertura' },
    { key: 'focus', label: 'Dias de maior movimento' },
    { key: 'holidays', label: 'Feriados' },
    { key: 'shifts', label: 'Horários' },
    { key: 'departments', label: 'Setores' },
    { key: 'backup', label: 'Backup' },
    { key: 'audit', label: 'Auditoria' },
  ];

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <span className="eyebrow">CONFIGURAÇÕES GERAIS</span>
          <h1>Administração da instalação</h1>
          <p>
            Todos os parâmetros desta loja ficam no banco online e podem ser ajustados sem alterar o código do
            sistema.
          </p>
        </div>
        <button className="btn primary" onClick={saveAll}>
          <Save size={17} />
          Salvar configurações
        </button>
      </div>
      <div className="alert info">
        <BookOpen size={18} />
        <span>
          <strong>Configuração por unidade.</strong> Cada empresa ou unidade podem
          ter CCT, ACT, jornada, cores e siglas diferentes. Somente o Admin acessa estes parâmetros.
        </span>
      </div>
      <div className="tabs settings-tabs">
        {tabs.map((t) => (
          <button className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)} key={t.key}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'general' && <GeneralTab form={form} set={set} />}
      {tab === 'labor' && <LaborTab form={form} set={set} />}
      {tab === 'sundays' && <SundaysTab form={form} set={set} />}
      {tab === 'weights' && <WeightsTab form={form} set={set} />}
      {tab === 'cashier' && <CashierSettingsTab form={form} set={set} />}
      {tab === 'visual' && <VisualTab form={form} set={set} />}
      {tab === 'codes' && <CodesTab form={form} set={set} />}
      {tab === 'coverage' && (
        <CoverageTab
          data={data}
          departments={data.departments}
          canEdit={true}
          refresh={refresh}
          notify={notify}
        />
      )}
      {tab === 'focus' && (
        <FocusTab
          data={data}
          departments={data.departments}
          canEdit={true}
          allowAll={true}
          refresh={refresh}
          notify={notify}
        />
      )}
      {tab === 'holidays' && (
        <HolidaysTab data={data} canEdit={true} canDelete={true} refresh={refresh} notify={notify} />
      )}
      {tab === 'shifts' && <ShiftsTab data={data} canEdit={true} refresh={refresh} notify={notify} />}
      {tab === 'departments' && (
        user.company_admin ? <CompanyDepartments user={user} data={data} refresh={refresh} notify={notify} /> : <DepartmentsTab data={data} canEdit={true} refresh={refresh} notify={notify} />
      )}
      {tab === 'backup' && <BackupTab form={form} set={set} notify={notify} />}
      {tab === 'audit' && <AuditTab data={data} />}
    </div>
  );
}

type Setter = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;

function CashierSettingsTab({ form, set }: { form: AppSettings; set: Setter }) {
  return (
    <section className="panel settings-section">
      <div className="panel-title">
        <div>
          <span className="eyebrow">INTELIGÊNCIA DE DEMANDA</span>
          <h3>Parâmetros padrão da Frente de Caixa</h3>
          <p className="muted">
            Valores usados como ponto de partida nos cenários mensais, semanais e diários. O encarregado pode
            simular valores diferentes sem alterar estes padrões.
          </p>
        </div>
        <Gauge size={22} />
      </div>
      <div className="form-grid four-cols">
        <NumberField
          label="Clientes por operador/hora"
          help="Produtividade alvo para transformar clientes previstos em operadores simultâneos necessários."
          value={form.cashier_productivity_per_hour}
          onChange={(v) => set('cashier_productivity_per_hour', v)}
          min={1}
        />
        <NumberField
          label="Reserva operacional (%)"
          help="Percentual adicional de horas-operador usado para absorver intervalos, folgas e imprevistos."
          value={form.cashier_buffer_percent}
          onChange={(v) => set('cashier_buffer_percent', v)}
        />
        <NumberField
          label="Faturamento médio (R$)"
          help="A partir deste faturamento diário o calendário classifica o dia como movimento médio."
          value={form.cashier_daily_medium_revenue}
          onChange={(v) => set('cashier_daily_medium_revenue', v)}
        />
        <NumberField
          label="Faturamento alto (R$)"
          help="A partir deste faturamento diário o calendário classifica o dia como alto movimento."
          value={form.cashier_daily_high_revenue}
          onChange={(v) => set('cashier_daily_high_revenue', v)}
        />
        <NumberField
          label="Faturamento crítico (R$)"
          help="A partir deste faturamento diário o calendário classifica o dia como crítico."
          value={form.cashier_daily_critical_revenue}
          onChange={(v) => set('cashier_daily_critical_revenue', v)}
        />
        <NumberField
          label="Clientes/h médio"
          help="Faixa horária considerada média a partir desta quantidade de clientes."
          value={form.cashier_hour_medium_customers}
          onChange={(v) => set('cashier_hour_medium_customers', v)}
        />
        <NumberField
          label="Clientes/h alto"
          help="Faixa horária considerada alta a partir desta quantidade de clientes."
          value={form.cashier_hour_high_customers}
          onChange={(v) => set('cashier_hour_high_customers', v)}
        />
        <NumberField
          label="Clientes/h crítico"
          help="Faixa horária considerada crítica a partir desta quantidade de clientes."
          value={form.cashier_hour_critical_customers}
          onChange={(v) => set('cashier_hour_critical_customers', v)}
        />
        <NumberField
          label="Dia da virada do convênio"
          help="Dia do mês em que ocorre a virada do cartão convênio e normalmente há aumento do movimento."
          value={form.cashier_convenio_day}
          onChange={(v) => set('cashier_convenio_day', v)}
          min={1}
          max={31}
        />
      </div>
      <div className="setting-toggle-grid">
        <ToggleField
          label="Impactar o próximo fim de semana"
          help="Se a virada do convênio ocorrer no meio da semana, aplica prioridade também ao primeiro sábado/domingo subsequente."
          checked={form.cashier_convenio_next_weekend}
          onChange={(v) => set('cashier_convenio_next_weekend', v)}
        />
      </div>
    </section>
  );
}

function GeneralTab({ form, set }: { form: AppSettings; set: Setter }) {
  return (
    <section className="panel settings-section">
      <div className="panel-title">
        <div>
          <span className="eyebrow">IDENTIDADE E BASE NORMATIVA</span>
          <h3>Unidade, CCT / ACT e vigência</h3>
        </div>
        <BookOpen size={22} />
      </div>
      <div className="form-grid four-cols">
        <Field label="Nome da aplicação" help="Nome exibido no cabeçalho e telas do sistema.">
          <input value={form.app_name} onChange={(e) => set('app_name', e.target.value)} />
        </Field>
        <Field label="Empresa / marca" help="Nome da empresa usado na identificação e exportações.">
          <input value={form.company_name} readOnly />
        </Field>
        <Field
          label="Unidade deste espaço de trabalho"
          help="Identifica a unidade nas telas e exportações."
        >
          <input
            value={form.unit_name}
            onChange={(e) => set('unit_name', e.target.value)}
          />
        </Field>
        <Field
          label="Nome do perfil de regras"
          help="Nome amigável do conjunto de regras ativo nesta unidade."
        >
          <input
            value={form.legal_profile_name}
            onChange={(e) => set('legal_profile_name', e.target.value)}
          />
        </Field>
        <Field
          label="Status do perfil"
          help="Texto de controle para indicar se as regras já foram validadas pelo RH/Jurídico."
        >
          <input
            value={form.legal_profile_status}
            onChange={(e) => set('legal_profile_status', e.target.value)}
          />
        </Field>
        <Field
          label="Tipo de documento"
          help="Origem principal das regras: CCT, ACT, regra interna ou outro documento."
        >
          <select
            value={form.legal_document_type}
            onChange={(e) => set('legal_document_type', e.target.value)}
          >
            <option>CCT</option>
            <option>ACT</option>
            <option>Regra interna</option>
            <option>Outro</option>
          </select>
        </Field>
        <Field
          label="Registro / identificação"
          help="Número de registro da CCT/ACT ou identificação interna do documento."
        >
          <input
            value={form.legal_document_registration}
            onChange={(e) => set('legal_document_registration', e.target.value)}
          />
        </Field>
        <Field label="Região / abrangência" help="Cidade ou região à qual estas regras se aplicam.">
          <input value={form.legal_region} onChange={(e) => set('legal_region', e.target.value)} />
        </Field>
        <Field label="Vigência inicial" help="Data a partir da qual este perfil foi definido como aplicável.">
          <input
            type="date"
            value={form.legal_valid_from}
            onChange={(e) => set('legal_valid_from', e.target.value)}
          />
        </Field>
        <Field
          label="Vigência final"
          help="Data final da CCT/ACT ou do perfil atual. Pode ser atualizado quando houver novo acordo."
        >
          <input
            type="date"
            value={form.legal_valid_to}
            onChange={(e) => set('legal_valid_to', e.target.value)}
          />
        </Field>
        <Field
          label="Observações"
          help="Campo livre para registrar fonte, ressalvas ou instruções do RH."
          className="span-2"
        >
          <textarea rows={3} value={form.legal_notes} onChange={(e) => set('legal_notes', e.target.value)} />
        </Field>
      </div>
    </section>
  );
}

function LaborTab({ form, set }: { form: AppSettings; set: Setter }) {
  return (
    <section className="panel settings-section">
      <div className="panel-title">
        <div>
          <span className="eyebrow">REGRAS DE JORNADA</span>
          <h3>Parâmetros usados pelo gerador e pelo Simulador</h3>
        </div>
        <Gauge size={22} />
      </div>
      <div className="form-grid four-cols">
        <NumberField
          label="Carga diária padrão (min)"
          help="Carga líquida padrão de trabalho por dia. Ex.: 440 minutos = 7h20."
          value={form.daily_target_minutes}
          onChange={(v) => set('daily_target_minutes', v)}
        />
        <NumberField
          label="Carga semanal alvo (min)"
          help="Carga semanal usada como referência da unidade. Ex.: 2640 minutos = 44h."
          value={form.weekly_target_minutes}
          onChange={(v) => set('weekly_target_minutes', v)}
        />
        <NumberField
          label="Máx. dias consecutivos"
          help="Indica quantos dias consecutivos o colaborador pode trabalhar antes de uma folga."
          value={form.max_consecutive_days}
          onChange={(v) => set('max_consecutive_days', v)}
          min={1}
        />
        <NumberField
          label="Intervalo mínimo (min)"
          help="Menor intervalo permitido para refeição/repouso antes de gerar ocorrência."
          value={form.min_break_minutes}
          onChange={(v) => set('min_break_minutes', v)}
        />
        <NumberField
          label="Intervalo máximo (min)"
          help="Maior intervalo permitido pela regra operacional configurada."
          value={form.max_break_minutes}
          onChange={(v) => set('max_break_minutes', v)}
        />
        <NumberField
          label="Extra máxima (min)"
          help="Limite de hora extra usado pelo Simulador e pelas validações."
          value={form.max_extra_minutes}
          onChange={(v) => set('max_extra_minutes', v)}
        />
        <NumberField
          label="Trabalho contínuo máx. (min)"
          help="Tempo máximo que pode ser trabalhado sem intervalo. Ex.: 360 = 6h."
          value={form.max_continuous_minutes}
          onChange={(v) => set('max_continuous_minutes', v)}
        />
        <NumberField
          label="Interjornada mínima (min)"
          help="Descanso mínimo entre o fim de uma jornada e o início da próxima. Ex.: 660 = 11h."
          value={form.min_intershift_minutes}
          onChange={(v) => set('min_intershift_minutes', v)}
        />
        <NumberField
          label="Repouso intersemanal (min)"
          help="Descanso mínimo quando existe folga entre jornadas. Ex.: 2100 = 35h."
          value={form.weekly_rest_minutes}
          onChange={(v) => set('weekly_rest_minutes', v)}
        />
        <NumberField
          label="Margem operacional (min)"
          help="Minutos extras de segurança somados ao descanso mínimo. Ex.: 1 minuto para entrar 12:31 em vez de 12:30."
          value={form.safety_margin_minutes}
          onChange={(v) => set('safety_margin_minutes', v)}
        />
        <NumberField
          label="Tolerância de ponto (min)"
          help="Tolerância informativa usada nas regras de cartão-ponto da unidade."
          value={form.point_tolerance_minutes}
          onChange={(v) => set('point_tolerance_minutes', v)}
        />
        <Field
          label="Início do período noturno"
          help="Horário a partir do qual o Simulador aplica a hora noturna reduzida."
        >
          <input
            type="time"
            value={form.night_start_time}
            onChange={(e) => set('night_start_time', e.target.value)}
          />
        </Field>
        <Field label="Fim do período noturno" help="Horário final da janela noturna configurada.">
          <input
            type="time"
            value={form.night_end_time}
            onChange={(e) => set('night_end_time', e.target.value)}
          />
        </Field>
        <NumberField
          label="Hora noturna real (segundos)"
          help="Quantidade de segundos reais que equivalem a uma hora computada. 3150 = 52min30s."
          value={form.night_hour_real_seconds}
          onChange={(v) => set('night_hour_real_seconds', v)}
          min={1}
        />
      </div>
      <div className="setting-toggle-grid">
        <ToggleField
          label="Bloquear violações legais"
          help="Impede publicação quando o validador encontra uma regra crítica."
          checked={form.block_legal_violations}
          onChange={(v) => set('block_legal_violations', v)}
        />
        <ToggleField
          label="Bloquear cobertura mínima"
          help="Impede publicação quando algum dia/turno/função fica abaixo da cobertura configurada."
          checked={form.block_coverage_on_publish}
          onChange={(v) => set('block_coverage_on_publish', v)}
        />
        <ToggleField
          label="Permitir exceção Admin/RH"
          help="Permite liberação excepcional mediante justificativa, quando a política interna autorizar."
          checked={form.allow_admin_rh_exception}
          onChange={(v) => set('allow_admin_rh_exception', v)}
        />
        <ToggleField
          label="Exigir motivo após publicação"
          help="Toda alteração de uma escala já publicada exige justificativa para auditoria."
          checked={form.require_reason_after_publish}
          onChange={(v) => set('require_reason_after_publish', v)}
        />
      </div>
    </section>
  );
}

function SundaysTab({ form, set }: { form: AppSettings; set: Setter }) {
  return (
    <section className="panel settings-section">
      <div className="panel-title">
        <div>
          <span className="eyebrow">REPOUSO DOMINICAL</span>
          <h3>Regras configuráveis por unidade</h3>
        </div>
        <ShieldCheck size={22} />
      </div>
      <div className="alert info">
        Use <strong>0</strong> para desativar um limite numérico. Assim uma unidade pode seguir CCT/ACT
        diferente sem alterar o programa.
      </div>
      <div className="form-grid four-cols">
        <NumberField
          label="Máx. domingos por mês"
          help="Limite mensal opcional. Deixe 0 se a CCT não estabelecer teto mensal."
          value={form.max_sundays_per_month}
          onChange={(v) => set('max_sundays_per_month', v)}
          max={5}
        />
        <NumberField
          label="Máx. domingos consecutivos"
          help="Quantidade máxima de domingos seguidos que podem ser trabalhados antes de exigir um domingo de folga. Ex.: 2 significa T, T, F."
          value={form.max_consecutive_worked_sundays}
          onChange={(v) => set('max_consecutive_worked_sundays', v)}
          max={6}
        />
      </div>
      <div className="setting-toggle-grid">
        <ToggleField
          label="Alternância feminina domingo sim/não"
          help="Quando ativado, colaboradoras não podem ser escaladas em dois domingos consecutivos."
          checked={form.female_alternate_sundays}
          onChange={(v) => set('female_alternate_sundays', v)}
        />
        <ToggleField
          label="Preferir repouso aos domingos"
          help="Dá preferência ao domingo como dia de descanso durante a otimização, sem substituir regras obrigatórias."
          checked={form.prefer_sunday_rest}
          onChange={(v) => set('prefer_sunday_rest', v)}
        />
      </div>
    </section>
  );
}

function WeightsTab({ form, set }: { form: AppSettings; set: Setter }) {
  return (
    <section className="panel settings-section">
      <div className="panel-title">
        <div>
          <span className="eyebrow">OTIMIZAÇÃO</span>
          <h3>Peso dos dias de foco</h3>
        </div>
        <Gauge size={22} />
      </div>
      <p className="muted settings-intro">
        Quanto maior o peso, mais o gerador tenta evitar folgas naquele dia. Não é um bloqueio legal; é uma
        prioridade operacional.
      </p>
      <div className="form-grid four-cols">
        <NumberField
          label="Normal"
          help="Peso de um dia sem prioridade especial."
          value={form.focus_weight_normal}
          onChange={(v) => set('focus_weight_normal', v)}
        />
        <NumberField
          label="Baixo"
          help="Penalidade pequena para folgas em dia de foco baixo."
          value={form.focus_weight_low}
          onChange={(v) => set('focus_weight_low', v)}
        />
        <NumberField
          label="Médio"
          help="Penalidade intermediária para folgas."
          value={form.focus_weight_medium}
          onChange={(v) => set('focus_weight_medium', v)}
        />
        <NumberField
          label="Alto"
          help="Peso alto, usado por exemplo em sábados de maior movimento."
          value={form.focus_weight_high}
          onChange={(v) => set('focus_weight_high', v)}
        />
        <NumberField
          label="Crítico"
          help="Maior prioridade operacional, usada em eventos como Sinal Verde quando necessário."
          value={form.focus_weight_critical}
          onChange={(v) => set('focus_weight_critical', v)}
        />
      </div>
    </section>
  );
}

function ColorField({
  label,
  help,
  value,
  onChange,
}: {
  label: string;
  help: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field label={label} help={help}>
      <div className="color-field">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
        <input value={value} onChange={(e) => onChange(e.target.value)} />
        <span className="color-preview" style={{ background: value }} />
      </div>
    </Field>
  );
}
function VisualTab({ form, set }: { form: AppSettings; set: Setter }) {
  return (
    <section className="panel settings-section">
      <div className="panel-title">
        <div>
          <span className="eyebrow">IDENTIFICAÇÃO VISUAL</span>
          <h3>Cores dos grupos de turno</h3>
        </div>
        <Palette size={22} />
      </div>
      <div className="form-grid four-cols">
        <ColorField
          label="Manhã"
          help="Cor aplicada à coluna do nome dos colaboradores do turno da manhã."
          value={form.shift_color_morning}
          onChange={(v) => set('shift_color_morning', v)}
        />
        <ColorField
          label="Tarde"
          help="Cor usada para separar visualmente colaboradores do turno da tarde."
          value={form.shift_color_afternoon}
          onChange={(v) => set('shift_color_afternoon', v)}
        />
        <ColorField
          label="Noite"
          help="Cor usada para identificar colaboradores do turno da noite."
          value={form.shift_color_night}
          onChange={(v) => set('shift_color_night', v)}
        />
        <ColorField
          label="Sem turno"
          help="Cor para colaborador sem turno padrão definido."
          value={form.shift_color_other}
          onChange={(v) => set('shift_color_other', v)}
        />
      </div>
      <div className="turn-preview">
        <div style={{ background: form.shift_color_morning }}>MANHÃ</div>
        <div style={{ background: form.shift_color_afternoon }}>TARDE</div>
        <div style={{ background: form.shift_color_night }}>NOITE</div>
        <div style={{ background: form.shift_color_other }}>SEM TURNO</div>
      </div>
    </section>
  );
}

function CodesTab({ form, set }: { form: AppSettings; set: Setter }) {
  const update = (key: string, patch: Partial<ScheduleCodeDefinition>) =>
    set(
      'schedule_codes',
      form.schedule_codes.map((c) => (c.key === key ? { ...c, ...patch } : c)),
    );
  const reset = () =>
    set(
      'schedule_codes',
      DEFAULT_SCHEDULE_CODES.map((c: ScheduleCodeDefinition) => ({ ...c })),
    );
  return (
    <section className="panel settings-section">
      <div className="panel-title">
        <div>
          <span className="eyebrow">LEGENDA DA ESCALA</span>
          <h3>Siglas, significados e cores</h3>
        </div>
        <div className="button-row">
          <button className="btn ghost" onClick={reset}>
            <RotateCcw size={16} />
            Restaurar padrão
          </button>
          <Tags size={22} />
        </div>
      </div>
      <div className="alert warning">
        <AlertTriangle size={17} />
        <span>
          A <strong>chave interna</strong> não muda. Você pode alterar sigla, texto e cores sem quebrar a
          lógica do sistema. Ao salvar uma nova sigla, o sistema migra automaticamente as ocorrências já
          gravadas para manter a legenda consistente.
        </span>
      </div>
      <div className="codes-config-list">
        {[...form.schedule_codes]
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((c) => (
            <div className="code-config-row" key={c.key}>
              <div className="code-key">
                <small>CHAVE INTERNA</small>
                <strong>{c.key}</strong>
              </div>
              <Field label="Sigla" help="Texto curto exibido na célula da escala. Ex.: FD, FDA, T1, T2.">
                <input
                  maxLength={6}
                  value={c.code}
                  onChange={(e) => update(c.key, { code: e.target.value.toUpperCase().replace(/\s/g, '') })}
                />
              </Field>
              <Field label="Significado" help="Descrição curta mostrada na legenda e nos menus.">
                <input value={c.label} onChange={(e) => update(c.key, { label: e.target.value })} />
              </Field>
              <Field label="Explicação" help="Descrição detalhada do que esta sigla representa na unidade.">
                <input
                  value={c.description}
                  onChange={(e) => update(c.key, { description: e.target.value })}
                />
              </Field>
              <ColorField
                label="Fundo"
                help="Cor da célula na escala e na exportação."
                value={c.color}
                onChange={(v) => update(c.key, { color: v })}
              />
              <ColorField
                label="Texto"
                help="Cor do texto sobre a célula."
                value={c.text_color}
                onChange={(v) => update(c.key, { text_color: v })}
              />
              <label className="compact-switch">
                <input
                  type="checkbox"
                  checked={c.active}
                  onChange={(e) => update(c.key, { active: e.target.checked })}
                />
                <span>
                  Ativa{' '}
                  <HelpTip text="Define se esta situação pode ser usada nos menus e pelo sistema. Desative apenas códigos que não fazem parte da operação desta unidade." />
                </span>
              </label>
              <label className="compact-switch">
                <input
                  type="checkbox"
                  checked={c.show_in_legend}
                  onChange={(e) => update(c.key, { show_in_legend: e.target.checked })}
                />
                <span>
                  Legenda{' '}
                  <HelpTip text="Define se esta sigla aparece na legenda visual da escala, Excel e PDF." />
                </span>
              </label>
              <span className="code-sample" style={{ background: c.color, color: c.text_color }}>
                {c.code || '—'}
              </span>
            </div>
          ))}
      </div>
    </section>
  );
}

function BackupTab({ form, set, notify }: { form: AppSettings; set: Setter; notify: (s: string) => void }) {
  return <section className="panel settings-section"><div className="panel-title"><div><h3>Exportar dados do espaço</h3><p className="muted">Baixe uma cópia JSON dos cadastros, escalas, histórico e parâmetros. Guarde o arquivo em local seguro; pode conter dados pessoais.</p></div><Database size={22}/></div>
  <NumberField label="Timeout do modo edição RH (min)" help="Tempo de inatividade para pausar o modo edição." value={form.rh_edit_timeout_minutes} onChange={v=>set('rh_edit_timeout_minutes',v)} min={1}/>
  <button className="btn primary" onClick={async()=>{try{const name=await api.createBackup();notify('Exportação solicitada: '+name)}catch(e){notify(String(e))}}}><Database size={17}/> Exportar JSON</button><p className="muted">Restauração depende de procedimento administrativo supervisionado; não é feita pelo navegador.</p></section>;
}
function CoverageTab({
  data,
  departments,
  canEdit,
  refresh,
  notify,
}: {
  data: BootstrapData;
  departments: Department[];
  canEdit: boolean;
  refresh: () => Promise<void>;
  notify: (s: string) => void;
}) {
  const [newRule, setNewRule] = useState<Partial<CoverageRule>>({
    department_id: departments[0]?.id,
    weekday: 1,
    shift_category: null,
    job_title: null,
    minimum: 1,
  });
  async function add() {
    await api.saveCoverage(newRule);
    notify('Regra de cobertura adicionada.');
    await refresh();
  }
  const rows = data.coverage.filter((r) => departments.some((d) => d.id === r.department_id));
  return (
    <section className="panel">
      <div className="panel-title">
        <div>
          <span className="eyebrow">COBERTURA MÍNIMA</span>
          <h3>Por dia, turno e função</h3>
        </div>
      </div>
      {canEdit && (
        <div className="config-inline-grid">
          <Field label="Setor" help="Setor ao qual esta exigência mínima de cobertura será aplicada.">
            <select
              value={newRule.department_id}
              onChange={(e) => setNewRule({ ...newRule, department_id: Number(e.target.value) })}
            >
              {departments.map((d) => (
                <option value={d.id} key={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Dia da semana" help="Dia em que a quantidade mínima deverá ser respeitada.">
            <select
              value={newRule.weekday}
              onChange={(e) => setNewRule({ ...newRule, weekday: Number(e.target.value) })}
            >
              {weekdayNames.slice(1).map((n, i) => (
                <option value={i + 1} key={n}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Turno"
            help="Deixe Todos para cobertura geral ou selecione Manhã, Tarde, Noite ou Domingo."
          >
            <select
              value={newRule.shift_category ?? ''}
              onChange={(e) => setNewRule({ ...newRule, shift_category: e.target.value || null })}
            >
              <option value="">Todos os turnos</option>
              <option value="manha">Manhã</option>
              <option value="tarde">Tarde</option>
              <option value="noite">Noite</option>
              <option value="domingo">Domingo</option>
            </select>
          </Field>
          <Field
            label="Função"
            help="Opcional. Permite exigir quantidade mínima de uma função específica, como Açougueiro ou Repositor."
          >
            <input
              placeholder="Todas as funções"
              value={newRule.job_title ?? ''}
              onChange={(e) => setNewRule({ ...newRule, job_title: e.target.value || null })}
            />
          </Field>
          <Field
            label="Mínimo"
            help="Quantidade mínima de colaboradores que precisa permanecer disponível nessa combinação."
          >
            <input
              type="number"
              min="0"
              value={newRule.minimum ?? 1}
              onChange={(e) => setNewRule({ ...newRule, minimum: Number(e.target.value) })}
            />
          </Field>
          <button className="btn primary config-add-btn" onClick={add}>
            <Plus size={17} />
            Adicionar
          </button>
        </div>
      )}
      <table className="data-table">
        <thead>
          <tr>
            <th>Setor</th>
            <th>Dia</th>
            <th>Turno</th>
            <th>Função</th>
            <th>Mínimo</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{data.departments.find((d) => d.id === r.department_id)?.name}</td>
              <td>{weekdayNames[r.weekday]}</td>
              <td>{r.shift_category ?? 'Todos'}</td>
              <td>{r.job_title ?? 'Todas'}</td>
              <td>
                <strong>{r.minimum}</strong>
              </td>
              <td>
                {canEdit && (
                  <button
                    className="icon-btn danger"
                    onClick={async () => {
                      await api.deleteCoverage(r.id);
                      await refresh();
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function FocusTab({
  data,
  departments,
  canEdit,
  allowAll,
  refresh,
  notify,
}: {
  data: BootstrapData;
  departments: Department[];
  canEdit: boolean;
  allowAll: boolean;
  refresh: () => Promise<void>;
  notify: (s: string) => void;
}) {
  const [form, setForm] = useState<Partial<FocusDay>>({
    department_id: departments[0]?.id,
    date: null,
    weekday: null,
    label: '',
    level: 'alto',
    active: true,
  });
  useEffect(() => {
    if (departments.length && !departments.some((d) => d.id === form.department_id))
      setForm((f) => ({ ...f, department_id: departments[0].id }));
  }, [departments]);
  async function add(e: FormEvent) {
    e.preventDefault();
    if (!form.label) return;
    if (!form.date && !form.weekday) {
      notify('Informe uma data ou um dia recorrente.');
      return;
    }
    await api.saveFocus(form);
    setForm({ ...form, label: '', date: null, weekday: null });
    notify('Dia de foco adicionado.');
    await refresh();
  }
  const rows = data.focus_days.filter(
    (f) => f.department_id == null || departments.some((d) => d.id === f.department_id),
  );
  return (
    <section className="panel">
      <div className="panel-title">
        <div>
          <span className="eyebrow">MOVIMENTO DO SETOR</span>
          <h3>Dias de maior movimento</h3>
        </div>
      </div>
      {canEdit && (
        <form className="config-inline-grid" onSubmit={add}>
          <Field
            label="Setor"
            help="Escolha um setor específico ou Todos os setores para aplicar a mesma prioridade em toda a unidade. Regras específicas do setor têm prioridade na leitura do gerador."
          >
            <select
              value={form.department_id ?? ''}
              onChange={(e) =>
                setForm({ ...form, department_id: e.target.value === '' ? null : Number(e.target.value) })
              }
            >
              {allowAll && <option value="">Todos os setores</option>}
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Data específica"
            help="Use para um evento pontual, como Sinal Verde, inventário ou véspera de feriado."
          >
            <input
              type="date"
              value={form.date ?? ''}
              onChange={(e) => setForm({ ...form, date: e.target.value || null, weekday: null })}
            />
          </Field>
          <Field label="Dia recorrente" help="Alternativa à data específica. Ex.: todo sábado com foco alto.">
            <select
              value={form.weekday ?? ''}
              onChange={(e) =>
                setForm({ ...form, weekday: e.target.value ? Number(e.target.value) : null, date: null })
              }
            >
              <option value="">Não recorrente</option>
              {weekdayNames.slice(1).map((n, i) => (
                <option value={i + 1} key={n}>
                  Toda {n}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Nome / motivo"
            help="Descrição que explica por que esse dia possui prioridade especial."
          >
            <input
              placeholder="Ex.: Sinal Verde"
              value={form.label ?? ''}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
            />
          </Field>
          <Field label="Nível" help="Define o peso usado pelo gerador para evitar folgas nesse dia.">
            <select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value as any })}>
              <option value="normal">Normal</option>
              <option value="baixo">Baixo</option>
              <option value="medio">Médio</option>
              <option value="alto">Alto</option>
              <option value="critico">Crítico</option>
            </select>
          </Field>
          <button className="btn primary config-add-btn">
            <Plus size={17} />
            Adicionar
          </button>
        </form>
      )}
      <div className="cards-list">
        {rows.map((f) => (
          <div className="list-card" key={f.id}>
            <div>
              <strong>{f.label}</strong>
              <small>
                {data.departments.find((d) => d.id === f.department_id)?.name ?? 'Todos'} •{' '}
                {f.date ?? (f.weekday ? `Toda ${weekdayNames[f.weekday]}` : 'Recorrente')}
              </small>
            </div>
            <span className={`badge focus-${f.level}`}>{f.level}</span>
            {canEdit && (
              <button
                className="icon-btn danger"
                onClick={async () => {
                  await api.deleteFocus(f.id);
                  await refresh();
                }}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function HolidaysTab({
  data,
  canEdit,
  canDelete,
  employeeScope,
  refresh,
  notify,
}: {
  data: BootstrapData;
  canEdit: boolean;
  canDelete: boolean;
  employeeScope?: number[];
  refresh: () => Promise<void>;
  notify: (s: string) => void;
}) {
  const blank: Partial<Holiday> = {
    date: '',
    name: '',
    kind: 'municipal',
    store_open: true,
    counts_as_rest: false,
    focus_level: null,
    eve_focus_level: null,
    compensation_mode: 'none',
    compensation_deadline_days: 60,
    active: true,
  };
  const [form, setForm] = useState<Partial<Holiday>>(blank);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showHoliday, setShowHoliday] = useState(false);
  const scopedEmployees = data.employees.filter((e) => !employeeScope || employeeScope.includes(e.id));
  const scopedIds = new Set(scopedEmployees.map((e) => e.id));
  const compensations = (data.holiday_compensations ?? []).filter((c) => scopedIds.has(c.employee_id));
  const modeLabel = (mode: Holiday['compensation_mode']) =>
    mode === 'paid_50_plus_day_off'
      ? '50% + 1 dia de folga'
      : mode === 'paid_100'
        ? 'Pagamento 100%'
        : mode === 'cct_indemnity'
          ? 'Conforme CCT/ACT / indenização'
          : 'Sem compensação automática';
  const addDays = (iso: string, days: number) => {
    const d = new Date(`${iso}T12:00:00`);
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  async function add(e: FormEvent) {
    e.preventDefault();
    if (!form.date || !form.name) {
      notify('Informe data e nome do feriado.');
      return;
    }
    await api.saveHoliday({ ...form, id: editingId ?? undefined });
    setForm(blank);
    setEditingId(null);
    setShowHoliday(false);
    notify(editingId ? 'Feriado atualizado.' : 'Feriado salvo.');
    await refresh();
  }
  function edit(h: Holiday) {
    setShowHoliday(true);
    setEditingId(h.id);
    setForm({ ...h });
    requestAnimationFrame(() =>
      document.querySelector('.holiday-form-grid')?.scrollIntoView({ block: 'center' }),
    );
  }
  async function saveComp(c: HolidayCompensation, date: string) {
    const h = data.holidays.find((x) => x.id === c.holiday_id);
    if (h && date) {
      const max = addDays(h.date, h.compensation_deadline_days || 60);
      if (date <= h.date) {
        notify('A folga compensatória deve ser posterior ao feriado.');
        return;
      }
      if (date > max) {
        notify(`A data ultrapassa o prazo configurado de ${h.compensation_deadline_days || 60} dias.`);
        return;
      }
    }
    await api.saveHolidayCompensation({ ...c, compensation_date: date || null });
    notify(
      date
        ? 'Folga de feriado programada. O gerador usará FF nessa data.'
        : 'Programação removida; a compensação voltou a ficar pendente.',
    );
    await refresh();
  }
  return (
    <>
      <section className="panel">
        <div className="panel-title">
          <div>
            <span className="eyebrow">CALENDÁRIO DA UNIDADE</span>
            <h3>Feriados, movimento e regra de compensação</h3>
            <p className="muted">
              Escolha o movimento do feriado e da véspera. Nos dias mais movimentados, o sistema tenta manter
              mais gente trabalhando.
            </p>
          </div>
        </div>
        {canEdit && !employeeScope && !showHoliday && (
          <button className="btn primary" onClick={() => setShowHoliday(true)}>
            Cadastrar feriado
          </button>
        )}
        {canEdit && !employeeScope && showHoliday && (
          <form className="holiday-form-grid" onSubmit={add}>
            <Field label="Data" help="Data do feriado ou evento que afeta esta unidade.">
              <input
                type="date"
                value={form.date ?? ''}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
            </Field>
            <Field label="Nome" help="Nome do feriado ou evento.">
              <input
                placeholder="Ex.: Finados"
                value={form.name ?? ''}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <Field label="Tipo" help="Classificação usada para organização.">
              <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as any })}>
                <option value="nacional">Nacional</option>
                <option value="estadual">Estadual</option>
                <option value="municipal">Municipal</option>
                <option value="interno">Evento interno</option>
              </select>
            </Field>
            <Field label="Operação" help="Informe se a unidade estará aberta ou fechada nessa data.">
              <select
                value={form.store_open ? 'aberta' : 'fechada'}
                onChange={(e) => setForm({ ...form, store_open: e.target.value === 'aberta' })}
              >
                <option value="aberta">Loja aberta</option>
                <option value="fechada">Loja fechada</option>
              </select>
            </Field>
            <Field
              label="Movimento no feriado"
              help="Peso aplicado no próprio feriado. Crítico faz o gerador evitar folgas comuns nesse dia sempre que houver alternativa."
            >
              <select
                value={form.focus_level ?? ''}
                onChange={(e) => setForm({ ...form, focus_level: (e.target.value || null) as any })}
              >
                <option value="">Normal</option>
                <option value="baixo">Baixo</option>
                <option value="medio">Médio</option>
                <option value="alto">Alto</option>
                <option value="critico">Crítico</option>
              </select>
            </Field>
            <Field label="Movimento dia anterior" help="Peso independente aplicado à véspera do feriado.">
              <select
                value={form.eve_focus_level ?? ''}
                onChange={(e) => setForm({ ...form, eve_focus_level: (e.target.value || null) as any })}
              >
                <option value="">Normal</option>
                <option value="baixo">Baixo</option>
                <option value="medio">Médio</option>
                <option value="alto">Alto</option>
                <option value="critico">Crítico</option>
              </select>
            </Field>
            <Field
              label="Regra de trabalho no feriado"
              help="Escolha a regra operacional/ACT aplicável. A opção 50% + folga cria controle individual dos colaboradores que trabalharem."
            >
              <select
                value={form.compensation_mode ?? 'none'}
                onChange={(e) =>
                  setForm({ ...form, compensation_mode: e.target.value as Holiday['compensation_mode'] })
                }
              >
                <option value="none">Sem compensação automática</option>
                <option value="cct_indemnity">Conforme CCT/ACT / indenização</option>
                <option value="paid_100">Pagamento 100% — sem folga</option>
                <option value="paid_50_plus_day_off">50% + 1 dia de folga</option>
              </select>
            </Field>
            {form.compensation_mode === 'paid_50_plus_day_off' && (
              <Field
                label="Prazo da folga (dias)"
                help="Prazo operacional contado após o feriado para programar a compensação. O padrão é 60 dias, mas fica configurável conforme ACT/CCT/RH."
              >
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={form.compensation_deadline_days ?? 60}
                  onChange={(e) => setForm({ ...form, compensation_deadline_days: Number(e.target.value) })}
                />
              </Field>
            )}
            {!form.store_open && (
              <label className="setting-toggle compact-holiday-toggle">
                <span>
                  <strong className="field-label-line">
                    <span>Conta como repouso?</span>
                    <HelpTip text="Define se o fechamento da loja será considerado como repouso no cálculo da escala. Configure conforme CCT/ACT e orientação do RH." />
                  </strong>
                  <small>Fechamento conta como repouso semanal.</small>
                </span>
                <input
                  type="checkbox"
                  checked={!!form.counts_as_rest}
                  onChange={(e) => setForm({ ...form, counts_as_rest: e.target.checked })}
                />
              </label>
            )}
            <div className="holiday-form-actions">
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  setEditingId(null);
                  setForm(blank);
                  setShowHoliday(false);
                }}
              >
                Cancelar
              </button>
              <button className="btn primary">
                <Plus size={17} />
                {editingId ? 'Salvar alteração' : 'Adicionar feriado'}
              </button>
            </div>
          </form>
        )}
        <div className="holiday-table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Evento</th>
                <th>Operação</th>
                <th>Movimento</th>
                <th>Dia anterior</th>
                <th>Regra</th>
                <th>Prazo</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.holidays.length === 0 ? (
                <tr>
                  <td colSpan={8} className="empty-state">
                    Nenhum feriado cadastrado.
                  </td>
                </tr>
              ) : (
                data.holidays.map((h) => (
                  <tr key={h.id}>
                    <td>{new Date(`${h.date}T12:00:00`).toLocaleDateString('pt-BR')}</td>
                    <td>
                      <strong>{h.name}</strong>
                      <small>{h.kind}</small>
                    </td>
                    <td>
                      <span className={`status-dot ${h.store_open ? 'ok' : ''}`}>
                        {h.store_open ? 'Aberta' : 'Fechada'}
                      </span>
                    </td>
                    <td>
                      <span className={`badge focus-${h.focus_level ?? 'normal'}`}>
                        {h.focus_level ?? 'normal'}
                      </span>
                    </td>
                    <td>{h.eve_focus_level ?? 'Normal'}</td>
                    <td>{modeLabel(h.compensation_mode)}</td>
                    <td>
                      {h.compensation_mode === 'paid_50_plus_day_off'
                        ? `${h.compensation_deadline_days || 60} dias`
                        : '—'}
                    </td>
                    <td>
                      <div className="button-row">
                        {canEdit && !employeeScope && (
                          <button className="icon-btn" title="Editar" onClick={() => edit(h)}>
                            <Settings2 size={16} />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            className="icon-btn danger"
                            title="Excluir"
                            onClick={async () => {
                              await api.deleteHoliday(h.id);
                              await refresh();
                            }}
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel holiday-management-panel">
        <div className="panel-title">
          <div>
            <span className="eyebrow">GESTÃO INTERNA — NÃO VAI PARA PDF</span>
            <h3>Folgas compensatórias de feriado</h3>
            <p className="muted">
              Ao salvar uma escala, quem estiver trabalhando em um feriado configurado como “50% + 1 dia de
              folga” entra automaticamente neste controle.
            </p>
          </div>
        </div>
        {compensations.length === 0 ? (
          <div className="empty-state">
            Nenhum colaborador pendente. Gere/salve uma escala contendo um feriado configurado como 50% +
            folga para alimentar este painel.
          </div>
        ) : (
          <div className="holiday-table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Colaborador</th>
                  <th>Setor / função</th>
                  <th>Feriado trabalhado</th>
                  <th>Prazo</th>
                  <th>Próxima folga FF</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {compensations.map((c) => {
                  const emp = data.employees.find((e) => e.id === c.employee_id);
                  const h = data.holidays.find((x) => x.id === c.holiday_id);
                  const max = h ? addDays(h.date, h.compensation_deadline_days || 60) : '';
                  return (
                    <tr key={c.id}>
                      <td>
                        <strong>{emp?.name ?? `#${c.employee_id}`}</strong>
                      </td>
                      <td>
                        {emp?.department_name ??
                          data.departments.find((d) => d.id === emp?.department_id)?.name ??
                          '—'}
                        <small>{emp?.job_title || '—'}</small>
                      </td>
                      <td>
                        <strong>{c.holiday_name}</strong>
                        <small>{new Date(`${c.holiday_date}T12:00:00`).toLocaleDateString('pt-BR')}</small>
                      </td>
                      <td>{max ? new Date(`${max}T12:00:00`).toLocaleDateString('pt-BR') : '—'}</td>
                      <td>
                        {canEdit ? (
                          <input
                            className="holiday-comp-date"
                            type="date"
                            min={c.holiday_date ? addDays(c.holiday_date, 1) : undefined}
                            max={max || undefined}
                            value={c.compensation_date ?? ''}
                            onChange={(e) => saveComp(c, e.target.value)}
                          />
                        ) : c.compensation_date ? (
                          new Date(`${c.compensation_date}T12:00:00`).toLocaleDateString('pt-BR')
                        ) : (
                          'Pendente'
                        )}
                      </td>
                      <td>
                        <span className={`status-dot ${c.compensation_date ? 'ok' : 'warn'}`}>
                          {c.compensation_date ? 'Programada FF' : 'Pendente'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="disclaimer">
          FF é uma identificação operacional. A regra financeira e o prazo devem ser configurados conforme o
          instrumento coletivo/ACT aplicável e a orientação do RH/Jurídico.
        </div>
      </section>
    </>
  );
}

function ShiftsTab({
  data,
  canEdit,
  refresh,
  notify,
}: {
  data: BootstrapData;
  canEdit: boolean;
  refresh: () => Promise<void>;
  notify: (s: string) => void;
}) {
  const [editing, setEditing] = useState<Partial<ShiftTemplate> | null>(null);
  return (
    <section className="panel">
      <div className="panel-title">
        <div>
          <span className="eyebrow">MODELOS</span>
          <h3>Turnos e horários</h3>
        </div>
        {canEdit && (
          <button
            className="btn primary"
            onClick={() =>
              setEditing({
                name: '',
                category: 'personalizado',
                start_time: '08:00',
                end_time: '17:00',
                break_minutes: 60,
                target_minutes: 440,
                active: true,
              })
            }
          >
            <Plus size={17} />
            Novo horário
          </button>
        )}
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th>Nome</th>
            <th>Categoria</th>
            <th>Entrada</th>
            <th>Saída</th>
            <th>Intervalo</th>
            <th>Líquido de relógio</th>
            <th>Alvo</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data.shifts.map((s) => {
            const net = clockDuration(s.start_time, s.end_time) - s.break_minutes;
            const ok = Math.abs(net - s.target_minutes) <= 1;
            return (
              <tr key={s.id}>
                <td>
                  <strong>{s.name}</strong>
                </td>
                <td>{s.category}</td>
                <td>{s.start_time}</td>
                <td>{s.end_time}</td>
                <td>{formatMinutes(s.break_minutes)}</td>
                <td>{formatMinutes(net)}</td>
                <td>{formatMinutes(s.target_minutes)}</td>
                <td>
                  <span className={`status-dot ${ok ? 'ok' : 'warn'}`}>{ok ? 'Consistente' : 'Revisar'}</span>
                </td>
                <td>
                  {canEdit && (
                    <button className="icon-btn" onClick={() => setEditing({ ...s })}>
                      <Settings2 size={16} />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {editing && (
        <ShiftModal
          item={editing}
          onClose={() => setEditing(null)}
          onSave={async (s) => {
            await api.saveShift(s);
            setEditing(null);
            notify('Horário salvo.');
            await refresh();
          }}
        />
      )}
    </section>
  );
}

function ShiftModal({
  item,
  onClose,
  onSave,
}: {
  item: Partial<ShiftTemplate>;
  onClose: () => void;
  onSave: (s: Partial<ShiftTemplate>) => Promise<void>;
}) {
  const [f, setF] = useState(item);
  return (
    <div className="modal-backdrop">
      <div className="modal-card compact">
        <div className="modal-header">
          <div>
            <span className="eyebrow">CONFIGURAÇÃO DE JORNADA</span>
            <h3>Modelo de horário</h3>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X />
          </button>
        </div>
        <Field label="Nome" help="Nome amigável do horário para seleção no cadastro do colaborador.">
          <input value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field
          label="Categoria"
          help="Grupo visual e operacional do horário: manhã, tarde, noite, domingo ou personalizado."
        >
          <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as any })}>
            <option value="manha">Manhã</option>
            <option value="tarde">Tarde</option>
            <option value="noite">Noite</option>
            <option value="domingo">Domingo</option>
            <option value="personalizado">Personalizado</option>
          </select>
        </Field>
        <div className="form-grid two-cols">
          <Field label="Entrada" help="Horário previsto de início da jornada.">
            <input
              type="time"
              value={f.start_time}
              onChange={(e) => setF({ ...f, start_time: e.target.value })}
            />
          </Field>
          <Field label="Saída" help="Horário previsto de encerramento. Pode atravessar a meia-noite.">
            <input
              type="time"
              value={f.end_time}
              onChange={(e) => setF({ ...f, end_time: e.target.value })}
            />
          </Field>
          <Field
            label="Intervalo (min)"
            help="Quantidade total de minutos de intervalo prevista neste modelo."
          >
            <input
              type="number"
              value={f.break_minutes}
              onChange={(e) => setF({ ...f, break_minutes: Number(e.target.value) })}
            />
          </Field>
          <Field
            label="Carga alvo (min)"
            help="Carga líquida que este modelo deve cumprir. O sistema compara o cálculo do relógio com esse alvo."
          >
            <input
              type="number"
              value={f.target_minutes}
              onChange={(e) => setF({ ...f, target_minutes: Number(e.target.value) })}
            />
          </Field>
        </div>
        <button className="btn primary wide" onClick={() => onSave(f)}>
          Salvar horário
        </button>
      </div>
    </div>
  );
}

function AuditTab({ data }: { data: BootstrapData }) {
  return (
    <section className="panel table-panel">
      <table className="data-table">
        <thead>
          <tr>
            <th>Data/hora</th>
            <th>Usuário</th>
            <th>Responsável</th>
            <th>Ação</th>
            <th>Registro</th>
            <th>Motivo</th>
          </tr>
        </thead>
        <tbody>
          {data.audits.length === 0 ? (
            <tr>
              <td colSpan={6} className="empty-state">
                Nenhuma alteração auditável registrada.
              </td>
            </tr>
          ) : (
            data.audits.map((a) => (
              <tr key={a.id}>
                <td>{new Date(a.created_at).toLocaleString('pt-BR')}</td>
                <td>
                  <strong>{a.username}</strong>
                </td>
                <td>{a.responsible_name}</td>
                <td>{a.action}</td>
                <td>
                  <small>
                    {a.old_value} → {a.new_value}
                  </small>
                </td>
                <td>{a.reason}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </section>
  );
}

function DepartmentsTab({
  data,
  canEdit,
  refresh,
  notify,
}: {
  data: BootstrapData;
  canEdit: boolean;
  refresh: () => Promise<void>;
  notify: (s: string) => void;
}) {
  const [name, setName] = useState('');
  return (
    <section className="panel">
      <div className="panel-title">
        <div>
          <span className="eyebrow">SETORES</span>
          <h3>Setores que utilizam escala</h3>
        </div>
      </div>
      {canEdit && (
        <div className="config-inline-grid department-config-row">
          <Field
            label="Nome do novo setor"
            help="Crie um setor nesta unidade. Os acessos individuais são cadastrados na aba Usuários."
          >
            <input placeholder="Ex.: Depósito" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <button
            className="btn primary config-add-btn"
            onClick={async () => {
              if (!name.trim()) return;
              await api.saveDepartment(name.trim());
              setName('');
              notify('Setor criado.');
              await refresh();
            }}
          >
            <Plus size={17} />
            Adicionar setor
          </button>
        </div>
      )}
      <div className="cards-list">
        {data.departments.map((d) => (
          <div className="list-card" key={d.id}>
            <div>
              <strong>{d.name}</strong>
              <small>Disponível nesta unidade</small>
            </div>
            <span className="status-dot ok">Ativo</span>
          </div>
        ))}
      </div>
    </section>
  );
}
