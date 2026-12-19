import { createContext, useContext } from 'react';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Department, Employee, Schedule, User } from '../types';
import type { PageKey } from '../components/Sidebar';

export const months = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];
export type Period = { month: number; year: number };
export type Target = Period & { departmentId: number; job: string };
export type Visit = 'employees' | 'absences' | 'settings';
export const current = (): Period => ({ month: new Date().getMonth() + 1, year: new Date().getFullYear() });
export function offset({ year, month }: Period, by: number) {
  const d = new Date(year, month - 1 + by, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}
export const periodName = ({ month, year }: Period) => months[month - 1] + ' de ' + year;
export const shortDate = (iso: string) => iso.split('-').reverse().join('/');
export const people = (n: number) => (n === 1 ? '1 pessoa' : n + ' pessoas');
export const incomplete = (e: Employee) => e.gender === 'N' || !e.default_shift_id;
export const canWrite = (user: User, rh: boolean) =>
  user.role === 'admin' || user.role === 'encarregado' || (user.role === 'rh' && rh);
export const isOfficial = (s: Schedule | null) => s?.status === 'publicada' || s?.status === 'alterada';
export function missingTeam(s: Schedule, team: Employee[]) {
  const dates = new Set(s.entries.map((e) => e.employee_id + '|' + e.date));
  const count = new Date(s.year, s.month, 0).getDate();
  const prefix = s.year + '-' + String(s.month).padStart(2, '0') + '-';
  return team.filter((emp) => {
    for (let i = 1; i <= count; i++)
      if (!dates.has(emp.id + '|' + prefix + String(i).padStart(2, '0'))) return true;
    return false;
  });
}
export function statusText(s: Schedule | null, partial = false) {
  if (!s) return 'Sem escala';
  if (s.status === 'revisao') return 'Fazer revisão';
  if (s.status === 'alterada') return 'Alterada após publicação';
  if (s.status === 'publicada') return 'Publicada';
  return partial ? 'Rascunho parcial' : 'Rascunho';
}
export function readPref(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* navegação privada */
  }
}

type GuideState = {
  target: Target;
  departments: Department[];
  canEdit: boolean;
  change: (next: Partial<Target>) => void;
  go: (page: PageKey) => void;
  visit: (page: Visit) => void;
  returning: boolean;
  baseFor: Period | null;
  startBase: () => void;
  finishBase: () => void;
  help: (section?: number) => void;
  guided: boolean;
  showGuide: (show: boolean) => void;
  guard: (state: 'saving' | 'error' | 'free') => void;
};
export const PlanContext = createContext<GuideState | null>(null);
export function usePlan() {
  const value = useContext(PlanContext);
  if (!value) throw Error('Planejamento não iniciado');
  return value;
}

export function PeriodPicker({ roles, disabled = false }: { roles?: string[]; disabled?: boolean }) {
  const { target, departments, change, baseFor } = usePlan();
  const { year, month, departmentId, job } = target;
  const years = Array.from({ length: 21 }, (_, i) => year + i - 10);
  const freeze = disabled || !!baseFor;
  return (
    <div className="period-picker no-print">
      {departments.length > 1 ? (
        <label>
          Setor
          <select
            disabled={freeze}
            value={departmentId}
            onChange={(e) => change({ departmentId: +e.target.value, job: '' })}
          >
            {departments.map((d) => (
              <option value={d.id} key={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="only-dept">
          <small>Setor</small>
          <strong>{departments[0]?.name || 'Sem setor'}</strong>
        </div>
      )}
      <div className="period-fields">
        <button
          className="step-arrow"
          title="Mês anterior"
          aria-label="Mês anterior"
          disabled={freeze}
          onClick={() => change(offset(target, -1))}
        >
          <ChevronLeft />
        </button>
        <label>
          Mês
          <select value={month} disabled={freeze} onChange={(e) => change({ month: +e.target.value })}>
            {months.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ano
          <select value={year} disabled={freeze} onChange={(e) => change({ year: +e.target.value })}>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
        <button
          className="step-arrow"
          title="Próximo mês"
          aria-label="Próximo mês"
          disabled={freeze}
          onClick={() => change(offset(target, 1))}
        >
          <ChevronRight />
        </button>
      </div>
      {roles && (
        <label>
          Função
          <select disabled={disabled} value={job} onChange={(e) => change({ job: e.target.value })}>
            <option value="">Todas as funções</option>
            {roles.map((j) => (
              <option key={j}>{j}</option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

export function Progress({ step }: { step: number }) {
  return (
    <ol className="flow-progress no-print" aria-label="Etapas da escala">
      {['Equipe', 'Preparar', 'Conferir', 'Publicar'].map((label, i) => (
        <li
          key={label}
          className={i < step ? 'done' : i === step ? 'here' : ''}
          aria-current={i === step ? 'step' : undefined}
        >
          <span>{i < step ? <Check size={15} strokeWidth={3} /> : i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}
export function ReturnBar() {
  const { returning, go, target, departments } = usePlan();
  if (!returning) return null;
  return (
    <div className="return-bar no-print">
      <span>
        {departments.find((d) => d.id === target.departmentId)?.name} · {periodName(target)}
      </span>
      <button className="btn ghost" onClick={() => go('schedule')}>
        Voltar à escala <ChevronRight size={16} />
      </button>
    </div>
  );
}
