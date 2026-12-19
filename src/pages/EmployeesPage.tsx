import { Edit3, Plus, Search, Trash2, UserMinus, UserPlus, UsersRound } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { api } from '../lib/api';
import type { BootstrapData, Department, Employee, User } from '../types';
import { formatMinutes } from '../lib/time';
import { Dialog } from '../guide/Guide';
import { incomplete, people, usePlan } from '../guide/plan';

import {
  weekdayNames as weekdays,
  rulesFor,
  encodeRules,
  rulesError,
  weeklyLimit,
  type Rule,
} from '../lib/daysOff';
type Props = {
  user: User;
  data: BootstrapData;
  departments: Department[];
  refresh: () => Promise<void>;
  notify: (s: string) => void;
  rhEditMode: boolean;
};
export default function EmployeesPage({ data, departments, refresh, notify, user }: Props) {
  const {
    canEdit,
    target: { departmentId },
    change,
    returning,
    go,
    baseFor,
  } = usePlan();
  const [query, setQuery] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [editing, setEditing] = useState<Partial<Employee> | null>(null);
  const [pendingOnly, setPendingOnly] = useState(false);
  const all = data.employees.filter((e) => e.department_id === departmentId);
  const team = all.filter((e) => e.active);
  const todo = team.filter(incomplete);
  const list = all.filter(
    (e) =>
      (!pendingOnly || !todo.length || todo.includes(e)) &&
      [e.name, e.job_title, e.registration].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  function create() {
    setEditing({
      department_id: departmentId,
      gender: 'N',
      job_title: '',
      registration: '',
      schedule_type: '5x2',
      custom_pattern: '',
      daily_target_minutes: data.settings.daily_target_minutes ?? 440,
      preferred_weekday: null,
      day_off_mode: 'automatic',
      default_shift_id: null,
      active: true,
      notes: '',
    });
  }
  async function manage(e: Employee, remove = false) {
    if (
      remove &&
      !window.confirm(
        'Excluir permanentemente ' +
          e.name +
          '? Cadastros com férias, compensações ou dias em escalas não podem ser excluídos. Para preservar o histórico, use Inativar.',
      )
    )
      return;
    if (
      !remove &&
      e.active &&
      !window.confirm(
        'Inativar ' + e.name + '? A pessoa deixará de aparecer na equipe ativa. Você pode reativá-la depois.',
      )
    )
      return;
    try {
      setWaiting(true);
      if (remove) await api.deleteEmployee(e.id);
      else await api.setEmployeeActive(e.id, !e.active);
      await refresh();
      notify(remove ? 'Cadastro excluído.' : e.active ? 'Cadastro inativado.' : 'Cadastro reativado.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Não foi possível atualizar o cadastro.');
    } finally {
      setWaiting(false);
    }
  }
  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <h1>Colaboradores</h1>
          <p>
            {canEdit
              ? 'Cadastre uma pessoa por vez. Só quem está ativo entra na escala.'
              : 'Consulte o turno e a escala de cada pessoa.'}
          </p>
        </div>
        <div className="button-row">
          {!returning && !!team.length && (
            <button className="btn ghost" onClick={() => go('schedule')}>
              Abrir escala
            </button>
          )}
          {canEdit && !!departmentId && (
            <button className="btn primary" onClick={create}>
              <Plus size={18} /> Novo colaborador
            </button>
          )}
        </div>
      </div>
      {user.role === 'rh' && !canEdit && (
        <div className="alert info">Para cadastrar ou editar, ative o modo edição no topo.</div>
      )}
      <div className="toolbar">
        <label>
          Setor
          <select
            disabled={!!baseFor || departments.length === 1}
            value={departmentId}
            onChange={(e) => {
              change({ departmentId: +e.target.value, job: '' });
              setQuery('');
              setPendingOnly(false);
            }}
          >
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <div className="search">
          <Search size={17} />
          <input
            aria-label="Buscar colaborador"
            placeholder="Nome, função ou matrícula"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <span className="team-total">{people(team.length)} na equipe ativa</span>
        {!!todo.length && (
          <button
            className="btn review"
            aria-pressed={pendingOnly}
            onClick={() => {
              setPendingOnly(!pendingOnly);
              setQuery('');
            }}
          >
            {pendingOnly ? 'Mostrar todos' : 'Revisar cadastros (' + todo.length + ')'}
          </button>
        )}
      </div>
      {list.length ? (
        <section className="panel table-panel team-table">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nome e matrícula</th>
                <th>Função</th>
                <th>Escala</th>
                <th>Folga</th>
                <th>Turno</th>
                <th>Situação</th>
                {canEdit && <th>Ações</th>}
              </tr>
            </thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id} className={!e.active ? 'row-inactive' : ''}>
                  <td>
                    <strong>{e.name}</strong>
                    <small>{e.registration}</small>
                    {incomplete(e) && (
                      <small className="text-warning">
                        Confira{' '}
                        {[e.gender === 'N' ? 'sexo' : '', !e.default_shift_id ? 'turno' : '']
                          .filter(Boolean)
                          .join(' e ')}
                      </small>
                    )}
                  </td>
                  <td>{e.job_title || 'Sem função'}</td>
                  <td>{e.schedule_type}</td>
                  <td>
                    <div className="day-tags">
                      {rulesFor(e).map((r) => (
                        <span key={r.day} className={r.mode}>
                          {weekdays[r.day]} {r.mode === 'fixed' ? 'fixa' : 'preferencial'}
                        </span>
                      ))}
                      {!rulesFor(e).length && 'Automática'}
                    </div>
                  </td>
                  <td>{data.shifts.find((s) => s.id === e.default_shift_id)?.name ?? 'Não definido'}</td>
                  <td>
                    <span className={'status-dot ' + (e.active ? 'ok' : '')}>
                      {e.active ? 'Ativo' : 'Inativo'}
                    </span>
                  </td>
                  {canEdit && (
                    <td className="actions">
                      <button className="link-btn" disabled={waiting} onClick={() => setEditing({ ...e })}>
                        <Edit3 size={15} />
                        Editar
                      </button>
                      <button
                        className="icon-btn"
                        disabled={waiting}
                        title={e.active ? 'Inativar' : 'Reativar'}
                        aria-label={(e.active ? 'Inativar ' : 'Reativar ') + e.name}
                        onClick={() => manage(e)}
                      >
                        {e.active ? <UserMinus size={16} /> : <UserPlus size={16} />}
                      </button>
                      <button
                        className="icon-btn danger"
                        disabled={waiting}
                        title="Excluir permanentemente"
                        aria-label={'Excluir ' + e.name}
                        onClick={() => manage(e, true)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <section className="panel empty-state">
          <UsersRound size={32} />
          <h3>{all.length ? 'Ninguém encontrado' : 'Sua equipe ainda está vazia'}</h3>
          <p>
            {all.length
              ? 'Tente outro nome ou limpe o filtro.'
              : canEdit
                ? 'Use “Novo colaborador” para cadastrar a primeira pessoa.'
                : 'Ainda não há cadastros neste setor.'}
          </p>
        </section>
      )}
      {editing && canEdit && (
        <EmployeeModal
          employee={editing}
          departments={departments}
          shifts={data.shifts}
          jobs={Array.from(new Set(all.map((e) => e.job_title).filter(Boolean)))}
          onClose={() => setEditing(null)}
          onSave={async (e) => {
            await api.saveEmployee(e);
            await refresh();
            setEditing(null);
            setQuery('');
            setPendingOnly(false);
            notify('Cadastro salvo.');
          }}
        />
      )}
    </div>
  );
}

function EmployeeModal({
  employee,
  departments,
  shifts,
  jobs,
  onClose,
  onSave,
}: {
  employee: Partial<Employee>;
  departments: Department[];
  shifts: BootstrapData['shifts'];
  jobs: string[];
  onClose: () => void;
  onSave: (e: Partial<Employee>) => Promise<void>;
}) {
  const [form, setForm] = useState(employee);
  const [choices, setChoices] = useState<Rule[]>(() => {
    const prior = rulesFor(employee);
    return [0, 1, 2].map((i) => prior[i] ?? { mode: 'preferred', day: 0 });
  });
  const [manual, setManual] = useState(() => rulesFor(employee).length > 0);
  const rules = manual ? choices.filter((c) => c.day !== 0) : [];
  const limit = weeklyLimit(form.schedule_type);
  const invalid = rulesError(rules, form.schedule_type);
  const patch = (index: number, values: Partial<Rule>) => {
    setError('');
    setChoices((old) => old.map((choice, i) => (i === index ? { ...choice, ...values } : choice)));
  };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (key: keyof Employee, value: string | number | null) =>
    setForm((v) => ({ ...v, [key]: value }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.name?.trim()) {
      setError('Informe o nome completo.');
      return;
    }
    if (invalid || (manual && !choices[0].day)) {
      setError(invalid || 'Escolha o primeiro dia de folga.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        ...form,
        ...encodeRules(rules, form.schedule_type),
        name: form.name.trim(),
        job_title: form.job_title?.trim() || '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar. Confira a conexão.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog
      title={form.id ? 'Editar cadastro' : 'Novo colaborador'}
      tag="Equipe"
      wide
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <form onSubmit={submit}>
        <div className="form-grid two-cols">
          <label>
            Nome completo
            <input autoFocus value={form.name ?? ''} onChange={(e) => set('name', e.target.value)} required />
          </label>
          <label>
            Matrícula
            <input value={form.registration ?? ''} onChange={(e) => set('registration', e.target.value)} />
          </label>
          <label>
            Setor
            <select
              disabled={departments.length === 1}
              value={form.department_id ?? ''}
              onChange={(e) => set('department_id', Number(e.target.value))}
            >
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Função
            <input
              aria-label="Função"
              list="team-jobs"
              placeholder="Ex. Operador de caixa"
              value={form.job_title ?? ''}
              onChange={(e) => set('job_title', e.target.value)}
            />
            <datalist id="team-jobs">
              {jobs.map((j) => (
                <option key={j}>{j}</option>
              ))}
            </datalist>
          </label>
          <label>
            Sexo
            <select value={form.gender ?? 'N'} onChange={(e) => set('gender', e.target.value)}>
              <option value="N">Não informado</option>
              <option value="F">Feminino</option>
              <option value="M">Masculino</option>
            </select>
            <small>Usado nas regras de domingo da loja.</small>
          </label>
          <label>
            Turno padrão
            <select
              value={form.default_shift_id ?? ''}
              onChange={(e) => set('default_shift_id', e.target.value ? +e.target.value : null)}
            >
              <option value="">Escolha o horário habitual</option>
              {shifts
                .filter((s) => s.active && s.category !== 'domingo')
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Tipo de escala
            <select
              value={form.schedule_type ?? '5x2'}
              onChange={(e) => set('schedule_type', e.target.value)}
            >
              <option>5x2</option>
              <option>4x3</option>
              <option>6x1</option>
              <option>12x36</option>
              <option value="personalizada">Personalizada</option>
            </select>
            {form.schedule_type === '5x2' && <small>5 dias de trabalho e 2 de folga.</small>}
          </label>
          <label>
            Folga semanal
            <select
              aria-label="Folga semanal"
              value={manual ? choices[0].mode : 'automatic'}
              onChange={(e) => {
                const mode = e.target.value;
                setManual(mode !== 'automatic');
                if (mode !== 'automatic') patch(0, { mode: mode as Rule['mode'] });
                else setError('');
              }}
            >
              <option value="automatic">Automática</option>
              <option value="fixed">Fixa</option>
              <option value="preferred">Preferencial</option>
            </select>
            <small>{manual ? 'Escolha até três dias abaixo.' : 'O sistema distribui as folgas.'}</small>
          </label>
          {form.schedule_type === 'personalizada' && (
            <label>
              Padrão personalizado
              <input
                required
                placeholder="Ex. TTTFTTF"
                value={form.custom_pattern ?? ''}
                onChange={(e) => set('custom_pattern', e.target.value.toUpperCase())}
              />
              <small>T para trabalho e F para folga.</small>
            </label>
          )}
        </div>
        {manual && (
          <section className="day-rules" aria-label="Opções de folga">
            <div className="rules-top">
              <b>Dias de folga</b>
              <span>
                {limit !== null
                  ? form.schedule_type + ' · ' + limit + (limit === 1 ? ' folga' : ' folgas') + ' por semana'
                  : 'Ciclo próprio'}
              </span>
            </div>
            <p>
              {limit !== null
                ? 'Os dias fixos têm prioridade. Para as outras folgas, o sistema tenta as preferências na ordem abaixo.'
                : 'Os dias fixos são reservados. O ciclo de trabalho define os outros dias, sem redistribuição semanal.'}
            </p>
            <div className="rule-options">
              {choices.map((choice, index) => (
                <div key={index} className="rule-option">
                  <label>
                    {index === 0 ? 'Dia da folga' : index + 1 + 'ª opção'}
                    <select
                      aria-label={'Dia da ' + (index + 1) + 'ª opção'}
                      required={index === 0}
                      value={choice.day || ''}
                      onChange={(e) => patch(index, { day: Number(e.target.value) })}
                    >
                      <option value="">{index === 0 ? 'Escolha o dia' : 'Sem preferência'}</option>
                      {weekdays.slice(1).map((name, i) => (
                        <option
                          key={i}
                          value={i + 1}
                          disabled={choices.some((x, j) => j !== index && x.day === i + 1)}
                        >
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="rule-type">
                    <span>Tipo da {index + 1}ª opção</span>
                    {index === 0 ? (
                      <span className={'type-pill ' + choice.mode}>
                        {choice.mode === 'fixed' ? 'Fixa' : 'Preferencial'}
                      </span>
                    ) : (
                      <select
                        aria-label={'Tipo da ' + (index + 1) + 'ª opção'}
                        value={choice.mode}
                        onChange={(e) => patch(index, { mode: e.target.value as Rule['mode'] })}
                      >
                        <option value="preferred">Preferencial</option>
                        <option value="fixed">Fixa</option>
                      </select>
                    )}
                  </label>
                </div>
              ))}
            </div>
            {invalid ? (
              <div className="inline-warning" role="alert">
                {invalid}
              </div>
            ) : limit !== null && rules.length > limit ? (
              <small>As opções que sobrarem são alternativas. A quantidade de folgas continua a mesma.</small>
            ) : null}
          </section>
        )}
        <details className="more-form">
          <summary>Carga diária ({formatMinutes(form.daily_target_minutes ?? 440)}) e observações</summary>
          <label>
            Carga diária em minutos
            <input
              type="number"
              value={form.daily_target_minutes ?? 440}
              onChange={(e) => set('daily_target_minutes', Number(e.target.value))}
            />
          </label>
          <label>
            Observações
            <textarea rows={2} value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
          </label>
        </details>
        {error && (
          <p role="alert" className="alert error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button className="btn primary" disabled={saving || !!invalid}>
            {saving ? 'Salvando…' : 'Salvar colaborador'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
