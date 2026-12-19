import type {
  Employee,
  DayOffMode,
  ScheduleType,
  AppSettings,
  ShiftTemplate,
  Absence,
  Holiday,
  HolidayCompensation,
  ScheduleEntry,
} from '../types';
import { codeFor } from './config';

export type Rule = { mode: Exclude<DayOffMode, 'automatic'>; day: number };
type Config = Pick<Partial<Employee>, 'day_off_mode' | 'preferred_weekday'>;
export const weekdayNames = ['', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
export function weeklyLimit(type?: ScheduleType) {
  if (type === '5x2') return 2;
  if (type === '6x1') return 1;
  if (type === '4x3') return 3;
  return null;
}
export function rulesFor(e: Config): Rule[] {
  const mode = e.day_off_mode;
  if (mode?.startsWith('rules-v1:')) {
    const parts = mode.slice('rules-v1:'.length).split(',');
    const out: Rule[] = [];
    for (const part of parts) {
      const m = /^(fixed|preferred)=([1-7])$/.exec(part);
      if (!m || out.some((r) => r.day === Number(m[2])) || out.length >= 3) return [];
      out.push({ mode: m[1] as Rule['mode'], day: Number(m[2]) });
    }
    return out;
  }
  if (!e.preferred_weekday || e.preferred_weekday < 1 || e.preferred_weekday > 7 || mode === 'automatic')
    return [];
  return [{ mode: mode === 'fixed' ? 'fixed' : 'preferred', day: e.preferred_weekday }];
}

export function rulesError(rules: Rule[], type?: ScheduleType) {
  if (rules.length > 3) return 'Escolha no máximo três dias.';
  if (
    rules.some(
      (r) => !Number.isInteger(r.day) || r.day < 1 || r.day > 7 || !['fixed', 'preferred'].includes(r.mode),
    )
  )
    return 'Escolha um dia válido para cada opção.';
  if (new Set(rules.map((r) => r.day)).size !== rules.length)
    return 'Escolha dias diferentes para as folgas.';
  const max = weeklyLimit(type);
  if (max !== null && rules.filter((r) => r.mode === 'fixed').length > max)
    return (
      'A escala ' +
      type +
      ' permite ' +
      (max === 1 ? 'uma folga fixa' : max + ' folgas fixas') +
      ' por semana. Mude uma opção para preferencial.'
    );
  return '';
}

// O serviço 0.7.7 armazena day_off_mode como texto. Uma escolha conserva
// o formato original. Várias escolhas são salvas juntas no mesmo cadastro.
export function encodeRules(
  rules: Rule[],
  type?: ScheduleType,
): Pick<Employee, 'preferred_weekday' | 'day_off_mode'> {
  const error = rulesError(rules, type);
  if (error) throw Error(error);
  const main = rules.find((r) => r.mode === 'fixed') ?? rules[0];
  return {
    preferred_weekday: main?.day ?? null,
    day_off_mode:
      rules.length > 1
        ? (('rules-v1:' + rules.map((r) => r.mode + '=' + r.day).join(',')) as Employee['day_off_mode'])
        : (main?.mode ?? 'automatic'),
  };
}
export function fixedDays(e: Config) {
  return rulesFor(e)
    .filter((r) => r.mode === 'fixed')
    .map((r) => r.day);
}
export function preferredDays(e: Config) {
  return rulesFor(e)
    .filter((r) => r.mode === 'preferred')
    .map((r) => r.day);
}
export function ruleText(e: Config, short = false) {
  return (
    rulesFor(e)
      .map(
        (r) =>
          (short ? weekdayNames[r.day].slice(0, 3).toUpperCase() : weekdayNames[r.day]) +
          (r.mode === 'fixed' ? ' fixa' : short ? ' pref.' : ' preferencial'),
      )
      .join(' · ') || (short ? '' : 'Automática')
  );
}
export function dayNumber(iso: string) {
  return new Date(iso + 'T12:00:00').getDay() || 7;
}
export function standardShift(employee: Employee, shifts: ShiftTemplate[]) {
  return shifts.find((s) => s.active && s.id === employee.default_shift_id) ?? null;
}
export function scheduledCompensation(items: HolidayCompensation[] | undefined, id: number, date: string) {
  return !!items?.some(
    (c) => c.employee_id === id && c.status !== 'cancelled' && c.compensation_date === date,
  );
}
export function weeklyRestPredicate(
  settings: AppSettings,
  holidays: Holiday[],
  items?: HolidayCompensation[],
  absences?: Absence[],
) {
  const regular = new Set([
    codeFor(settings, 'sunday_off', 'F'),
    codeFor(settings, 'granted_off', 'FC'),
    codeFor(settings, 'weekly_off', 'FD'),
    codeFor(settings, 'sunday_off_adjustment', 'FDA'),
  ]);
  const ff = codeFor(settings, 'holiday_off', 'FF');
  return (e: ScheduleEntry) => {
    if (
      absences?.some(
        (a) => a.active && a.employee_id === e.employee_id && a.start_date <= e.date && a.end_date >= e.date,
      )
    )
      return false;
    if (scheduledCompensation(items, e.employee_id, e.date)) return false;
    if (regular.has(e.code)) return true;
    if (e.code !== ff) return false;
    const h = holidays.find((h) => h.active && h.date === e.date);
    return !!h && (h.store_open || h.counts_as_rest);
  };
}
