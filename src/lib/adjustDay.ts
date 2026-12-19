import type { BootstrapData, Employee, Schedule, ScheduleEntry } from '../types';
import { codeFor, workCodes, focusWeight } from './config';
import {
  fixedDays,
  preferredDays,
  standardShift,
  dayNumber,
  weeklyLimit,
  weeklyRestPredicate,
  scheduledCompensation,
} from './daysOff';
import { reconcileSundayCycleAndRestCodes, validateExistingSchedule } from './scheduler';

export function adjustDay(
  data: BootstrapData,
  schedule: Schedule,
  previous: Schedule | null,
  person: Employee,
  edited: ScheduleEntry,
  automatic = true,
) {
  const { year, month, department_id: departmentId } = schedule;
  const { settings, holidays, shifts, absences, holiday_compensations: credits } = data;
  const id = person.id;
  const original = schedule.entries
    .filter((e) => e.employee_id === id)
    .sort((a, b) => a.date.localeCompare(b.date));
  const before = original.find((e) => e.date === edited.date)!;
  const works = new Set(workCodes(settings));
  const normal = codeFor(settings, 'work_normal', 'TR'),
    t1 = codeFor(settings, 'sunday_work_1', 'T1'),
    t2 = codeFor(settings, 'sunday_work_2', 'T2');
  const rest = codeFor(settings, 'granted_off', 'FC');
  const ordinary = new Set([
    normal,
    t1,
    t2,
    rest,
    codeFor(settings, 'weekly_off', 'FD'),
    codeFor(settings, 'sunday_off_adjustment', 'FDA'),
    codeFor(settings, 'sunday_off', 'F'),
  ]);
  const counts = weeklyRestPredicate(settings, holidays, credits, absences);
  const fixed = fixedDays(person),
    preferred = preferredDays(person),
    limit = weeklyLimit(person.schedule_type);
  const shift = standardShift(person, shifts);
  const warnings: string[] = [];
  const isWork = (e: ScheduleEntry) => works.has(e.code);
  const changed = before.code !== edited.code || before.shift_id !== edited.shift_id;
  const enabled = changed && automatic && !!limit && ordinary.has(before.code) && ordinary.has(edited.code);
  let row = original.map((e) => (e.date === edited.date ? edited : e));
  const check = (entries: ScheduleEntry[]) => {
    const errors = validateExistingSchedule({
      year,
      month,
      departmentId,
      settings,
      entries,
      previousSchedule: previous,
      employees: [person],
      coverage: [],
      shifts,
      holidays,
      absences,
    })
      .filter((i) => i.severity === 'critical')
      .map((i) => (i.date ?? '') + i.message);
    // Um primeiro domingo importado como T2 já representa o segundo do ciclo.
    const sundays = entries.filter((e) => dayNumber(e.date) === 7);
    if (
      settings.max_consecutive_worked_sundays === 2 &&
      sundays[0]?.code === t2 &&
      sundays[1] &&
      isWork(sundays[1])
    )
      errors.push(sundays[1].date + 'Após T2, confira a folga de domingo.');
    return errors;
  };
  const baseline = new Set(check(original));
  const newErrors = (items: ScheduleEntry[]) => check(items).filter((s) => !baseline.has(s));
  const team = new Map(
    data.employees.filter((e) => e.active && e.department_id === departmentId).map((e) => [e.id, e]),
  );
  function canRest(e: ScheduleEntry) {
    const matches = (x: ScheduleEntry, category: string | null, job: string | null) =>
      team.has(x.employee_id) &&
      isWork(x) &&
      (!category || shifts.find((s) => s.id === x.shift_id)?.category === category) &&
      (!job || team.get(x.employee_id)?.job_title.toLowerCase() === job.toLowerCase());
    return data.coverage
      .filter(
        (r) =>
          r.department_id === departmentId &&
          r.weekday === dayNumber(e.date) &&
          matches(e, r.shift_category, r.job_title),
      )
      .every(
        (r) =>
          schedule.entries.filter(
            (x) => x.date === e.date && x.employee_id !== id && matches(x, r.shift_category, r.job_title),
          ).length >= r.minimum,
      );
  }
  function movable(e: ScheduleEntry) {
    return (
      e.date > edited.date &&
      !e.locked &&
      !e.note &&
      ordinary.has(e.code) &&
      !fixed.includes(dayNumber(e.date)) &&
      !holidays.some((h) => h.active && h.date === e.date) &&
      !scheduledCompensation(credits, id, e.date) &&
      !absences.some(
        (a) => a.active && a.employee_id === id && a.start_date <= e.date && e.date <= a.end_date,
      ) &&
      (isWork(e) ? canRest(e) : !!shift)
    );
  }
  function cost(e: ScheduleEntry) {
    const day = dayNumber(e.date),
      rank = preferred.indexOf(day);
    const focus = data.focus_days.filter(
      (f) =>
        f.active &&
        (f.department_id == null || f.department_id === departmentId) &&
        (f.date === e.date || (!f.date && f.weekday === day)),
    );
    const next = new Date(e.date + 'T12:00:00Z');
    next.setUTCDate(next.getUTCDate() + 1);
    const eve = holidays.find((h) => h.active && h.date === next.toISOString().slice(0, 10));
    return (
      (rank < 0 ? 0 : -55 + rank * 18) +
      Math.max(
        0,
        ...focus.map((f) => focusWeight(settings, f.level)),
        focusWeight(settings, eve?.eve_focus_level ?? 'normal'),
      )
    );
  }
  if (enabled) {
    const weeks: ScheduleEntry[][] = [];
    for (const e of original) {
      if (!weeks.length || dayNumber(e.date) === 1) weeks.push([]);
      weeks.at(-1)!.push(e);
    }
    for (const week of weeks) {
      if (week.at(-1)!.date < edited.date) continue;
      const current = week.some((e) => e.date === edited.date);
      const initialErrors = newErrors(row);
      if (!current && !initialErrors.length) continue;
      const days = new Set(week.map((e) => e.date));
      const count = (items: ScheduleEntry[]) => items.filter((e) => days.has(e.date) && counts(e)).length;
      // Nas bordas, mantém o total do trecho já montado para não duplicar a semana.
      const target = week.length === 7 ? limit! : count(original);
      const gap = Math.abs(count(row) - target);
      if (!gap && !initialErrors.length) continue;
      const choices = week.filter(movable);
      let best = row,
        score = initialErrors.length * 100000 + gap * 1000;
      for (let mask = 1; mask < 1 << choices.length; mask++) {
        const selected = choices.filter((_, i) => mask & (1 << i));
        const delta = selected.reduce((n, e) => n + (isWork(e) ? 1 : -1), 0);
        if (count(row) + delta !== target) continue;
        const price = selected.reduce((n, e) => n + 200 + (isWork(e) ? cost(e) : -cost(e)), 0);
        if (price >= score) continue;
        const trial = row.map((e) =>
          !selected.includes(e)
            ? e
            : isWork(e)
              ? { ...e, code: rest, shift_id: null }
              : { ...e, code: normal, shift_id: shift!.id },
        );
        const errors = newErrors(trial);
        if (errors.some((key) => !initialErrors.includes(key))) continue;
        const total = errors.length * 100000 + price;
        if (total < score) {
          best = trial;
          score = total;
        }
      }
      row = best;
      if (current && count(row) !== target)
        warnings.push(
          'Sem ajuste automático disponível nesta semana. Confira as folgas e os dias protegidos antes de publicar.',
        );
    }
  }
  if (changed) {
    const normalized = reconcileSundayCycleAndRestCodes({
      year,
      month,
      entries: row,
      employees: [person],
      settings,
      previousSchedule: previous,
    });
    row = normalized.map((e, i) =>
      e.date < edited.date || original[i].locked || (!automatic && e.date !== edited.date) ? row[i] : e,
    );
    if (newErrors(row).length)
      warnings.push('Há um conflito de jornada ou folga. Confira os impedimentos na grade.');
    if (isWork(before) && !isWork(edited) && !canRest(before))
      warnings.push('A equipe ficará abaixo do mínimo neste dia.');
  }
  const updates = row.filter(
    (e, i) => e.date !== edited.date && (e.code !== original[i].code || e.shift_id !== original[i].shift_id),
  );
  const byDate = new Map(row.map((e) => [e.date, e]));
  return {
    entries: schedule.entries.map((e) => (e.employee_id === id ? byDate.get(e.date)! : e)),
    updates,
    warnings,
  };
}
