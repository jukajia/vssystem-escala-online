import { scheduleCodes, workCodes } from '../lib/config';
import type { AppSettings, Employee, GenerationIssue, Schedule } from '../types';

// Avisos de leitura, sem reclassificar dias e sem mudar as regras de publicação.
export function weekReview(schedule: Schedule, team: Employee[], settings: AppSettings): GenerationIssue[] {
  const { entries, year, month } = schedule;
  const work = new Set(workCodes(settings));
  const regularOff = new Set(
    scheduleCodes(settings)
      .filter(
        (c) =>
          c.active && ['weekly_off', 'sunday_off_adjustment', 'granted_off', 'sunday_off'].includes(c.key),
      )
      .map((c) => c.code),
  );
  const byDate = new Map(entries.map((e) => [e.employee_id + '|' + e.date, e]));
  const date = (day: number) =>
    year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
  const last = new Date(year, month, 0).getDate();
  const firstMonday = 1 + ((8 - new Date(year, month - 1, 1).getDay()) % 7);
  const issues: GenerationIssue[] = [];
  for (const e of team) {
    const noTime = entries.find(
      (item) => item.employee_id === e.id && work.has(item.code) && item.shift_id == null,
    );
    if (noTime)
      issues.push({
        severity: 'warning',
        employee_id: e.id,
        date: noTime.date,
        message: e.name + ' tem dia de trabalho sem horário. Confira o turno.',
      });
    if (e.schedule_type !== '5x2') continue;
    for (let day = firstMonday; day + 6 <= last; day += 7) {
      const week = Array.from({ length: 7 }, (_, i) => byDate.get(e.id + '|' + date(day + i))?.code);
      // Uma ausência, feriado, compensação ou semana incompleta exige leitura específica.
      if (!week.every((c) => c != null && (regularOff.has(c) || work.has(c)))) continue;
      const worked = week.filter((c) => work.has(c!)).length;
      if (worked === 5) continue;
      const days = worked === 1 ? '1 dia de trabalho' : worked + ' dias de trabalho';
      const rest = worked === 6 ? '1 folga' : 7 - worked + ' folgas';
      issues.push({
        severity: 'warning',
        date: date(day),
        employee_id: e.id,
        message:
          e.name +
          ' tem ' +
          days +
          ' e ' +
          rest +
          ' na semana de ' +
          day +
          ' a ' +
          (day + 6) +
          '. Confira o 5x2.',
      });
    }
  }
  return issues;
}
