import { rulesFor, ruleText, weekdayNames } from '../lib/daysOff';
import { flushSync } from 'react-dom';
import { useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Lock, Unlock } from 'lucide-react';
import { codeFor, restCodes, scheduleCodes, shiftColor, workCodes } from '../lib/config';
import type { BootstrapData, Employee, Schedule, ScheduleEntry } from '../types';
import { shortDate, usePlan } from './plan';

type Props = {
  data: BootstrapData;
  schedule: Schedule;
  employees: Employee[];
  busy: boolean;
  edit: (entry: ScheduleEntry) => void;
  toggle: (id: number) => void;
  jump?: { date: string; employee?: number };
};
const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const rank = ['manha', 'tarde', 'noite', 'outro'];
const groups = ['Manhã', 'Tarde', 'Noite', 'Sem turno padrão'];

function readableColor(background: string, text: string) {
  const lum = (value: string) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(value.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  if (!/^#[0-9a-f]{6}$/i.test(background) || !/^#[0-9a-f]{6}$/i.test(text)) return text;
  const bg = lum(background),
    fg = lum(text);
  if ((Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05) >= 4.5) return text;
  return bg > 0.179 ? '#07170e' : '#ffffff';
}

export default function MonthGrid({ data, schedule, employees, busy, edit, toggle, jump }: Props) {
  const { canEdit, help } = usePlan();
  const { year, month, entries } = schedule;
  const [selectedWeek, setWeek] = useState<number | null>(null);
  const { settings } = data;
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const begin = () => flushSync(() => setPrinting(true)),
      end = () => setPrinting(false);
    window.addEventListener('beforeprint', begin);
    window.addEventListener('afterprint', end);
    return () => {
      window.removeEventListener('beforeprint', begin);
      window.removeEventListener('afterprint', end);
    };
  }, []);
  const week = printing ? null : selectedWeek;
  const normal = codeFor(settings, 'work_normal', 'TR');
  const work = workCodes(settings),
    rest = restCodes(settings);
  const codes = new Map(
    scheduleCodes(settings).map((c) => [c.code, { ...c, text_color: readableColor(c.color, c.text_color) }]),
  );
  const shifts = new Map(data.shifts.map((s) => [s.id, s]));
  const holidays = new Map(data.holidays.filter((h) => h.active).map((h) => [h.date, h]));
  const lookup = useMemo(() => new Map(entries.map((e) => [e.employee_id + '|' + e.date, e])), [entries]);
  const iso = (d: Date) =>
    [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join(
      '-',
    );
  const firstDay = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const dates = Array.from({ length: new Date(year, month, 0).getDate() }, (_, i) => {
    const d = new Date(year, month - 1, i + 1),
      day = iso(d);
    const holiday = holidays.get(day);
    const eve = holidays.get(iso(new Date(year, month - 1, i + 2)));
    const label = holiday
      ? 'Feriado • ' + holiday.name
      : eve?.eve_focus_level
        ? 'Véspera de ' + eve.name
        : '';
    return {
      day,
      num: i + 1,
      weekday: d.getDay(),
      week: Math.floor((firstDay + i) / 7),
      label,
      holiday,
      eve: !!eve?.eve_focus_level,
    };
  });
  const group = (employee: Employee) => {
    const cat = shifts.get(employee.default_shift_id ?? 0)?.category;
    if (cat && rank.includes(cat)) return rank.indexOf(cat);
    const totals = [0, 0, 0];
    for (const d of dates) {
      const e = lookup.get(employee.id + '|' + d.day);
      if (e && work.includes(e.code)) {
        const i = rank.indexOf(shifts.get(e.shift_id ?? 0)?.category ?? '');
        if (i >= 0 && i < 3) totals[i]++;
      }
    }
    return Math.max(...totals) ? totals.indexOf(Math.max(...totals)) : 3;
  };
  const sorted = employees
    .map((emp) => ({
      emp,
      group: group(emp),
      start: shifts.get(emp.default_shift_id ?? 0)?.start_time ?? '',
    }))
    .sort(
      (a, b) =>
        a.group - b.group || a.start.localeCompare(b.start) || a.emp.name.localeCompare(b.emp.name, 'pt-BR'),
    );
  const visible = dates.filter((d) => week === null || d.week === week);
  const from = visible[0].num,
    to = visible[visible.length - 1].num;
  const numberWorking = (date: string) =>
    employees.filter((e) => work.includes(lookup.get(e.id + '|' + date)?.code ?? '')).length;
  useEffect(() => {
    if (!jump) return;
    const index = Math.floor((firstDay + Number(jump.date.slice(-2)) - 1) / 7);
    setWeek((w) => (w !== null ? index : null));
    const id = requestAnimationFrame(() => {
      const node = document.getElementById(
        jump.employee ? 'grid-' + jump.employee + '-' + jump.date : 'column-' + jump.date,
      );
      if (!node) return;
      node.scrollIntoView({ inline: 'center', block: 'center' });
      node.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [jump, firstDay]);
  return (
    <section className={'panel schedule-panel ' + (week === null ? 'monthly' : 'weekly')}>
      <div className="grid-tools no-print">
        <div className="segmented">
          <button aria-pressed={week === null} onClick={() => setWeek(null)}>
            Mês
          </button>
          <button aria-pressed={week !== null} onClick={() => setWeek(week ?? 0)}>
            Semana
          </button>
        </div>
        {week !== null && (
          <div className="week-pager">
            <button
              className="icon-btn"
              aria-label="Semana anterior"
              disabled={!week}
              onClick={() => setWeek(week - 1)}
            >
              <ChevronLeft size={16} />
            </button>
            <b>{from === to ? 'Dia ' + from : 'Dias ' + from + ' a ' + to}</b>
            <button
              className="icon-btn"
              aria-label="Próxima semana"
              disabled={week === dates.at(-1)!.week}
              onClick={() => setWeek(week + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
        <span>
          {week === null
            ? canEdit
              ? 'Clique em um dia para ajustar a escala.'
              : 'O total mostra quantas pessoas trabalham por dia.'
            : visible.length < 7
              ? 'Semana parcial. A contagem inclui só os dias deste mês.'
              : 'Totais de trabalho e folgas por pessoa.'}
        </span>
        <button className="link-btn" onClick={() => help(2)}>
          <BookOpen size={17} />
          Siglas
        </button>
      </div>
      <div className="schedule-scroll" key={week ?? -1}>
        <table className="schedule-grid" aria-label="Escala de trabalho">
          <thead>
            <tr className="daily-total-row">
              <th className="sticky-col name-col">Trabalhando</th>
              <th className="sticky-col pref-col" title="Pessoas exibidas">
                {employees.length}
              </th>
              {visible.map((d) => (
                <th
                  key={d.day}
                  className={d.weekday === 0 ? 'sunday' : ''}
                  title={'Trabalhando em ' + shortDate(d.day)}
                >
                  {numberWorking(d.day)}
                </th>
              ))}
              {week !== null && <th>Período</th>}
            </tr>
            <tr className="calendar-header-row">
              <th className="sticky-col name-col">Colaborador</th>
              <th
                className="sticky-col pref-col"
                title="Dias cadastrados. Fixo em negrito e preferencial em letra normal."
              >
                Folga
              </th>
              {visible.map((d) => (
                <th
                  key={d.day}
                  tabIndex={-1}
                  id={'column-' + d.day}
                  className={[
                    d.weekday === 0 ? 'sunday' : '',
                    d.holiday ? 'holiday-day' : d.eve ? 'holiday-eve-day' : '',
                    jump?.date === d.day ? 'jump-date' : '',
                  ].join(' ')}
                  title={d.label}
                >
                  <span>{dayNames[d.weekday]}</span>
                  <strong>{d.num}</strong>
                  {d.label && (
                    <small className={d.holiday ? 'holiday-tag' : 'holiday-eve-tag'}>
                      {d.holiday ? 'FER' : 'VÉSP'}
                    </small>
                  )}
                </th>
              ))}
              {week !== null && <th>Resumo</th>}
            </tr>
          </thead>
          <tbody>
            {sorted.map(({ emp, group }, i) => {
              const row = dates
                .map((d) => lookup.get(emp.id + '|' + d.day))
                .filter((e): e is ScheduleEntry => !!e);
              const allLocked = !!row.length && row.every((e) => e.locked);
              const tint = { background: shiftColor(settings, rank[group]) };
              const items = visible.map((d) => lookup.get(emp.id + '|' + d.day)?.code ?? '');
              const off = items.filter((c) => rest.includes(c)).length;
              const count = items.filter((c) => work.includes(c)).length;
              return (
                <tr
                  key={emp.id}
                  className={
                    'employee-shift-' +
                    rank[group] +
                    (sorted[i - 1]?.group !== group ? ' shift-group-start' : '')
                  }
                >
                  <td className="sticky-col name-col" style={tint}>
                    <div className="employee-cell">
                      <div>
                        <strong>{emp.name}</strong>
                        <small>
                          {emp.job_title} · {groups[group]}
                        </small>
                      </div>
                      {canEdit && !!row.length && (
                        <button
                          className="mini-lock"
                          disabled={busy}
                          title={(allLocked ? 'Destravar' : 'Travar') + ' mês de ' + emp.name}
                          onClick={() => toggle(emp.id)}
                        >
                          {allLocked ? <Lock size={14} /> : <Unlock size={14} />}
                        </button>
                      )}
                    </div>
                  </td>
                  <td
                    className="sticky-col pref-col"
                    style={tint}
                    title={ruleText(emp)}
                    aria-label={ruleText(emp)}
                  >
                    {rulesFor(emp).map((r) => (
                      <span className={'mini-day ' + r.mode} key={r.day}>
                        {weekdayNames[r.day].slice(0, 3)}
                      </span>
                    ))}
                    {!rulesFor(emp).length && '—'}
                  </td>
                  {visible.map((d) => {
                    const e = lookup.get(emp.id + '|' + d.day),
                      code = e?.code ?? '';
                    const def = codes.get(code);
                    const shift = shifts.get(e?.shift_id ?? 0);
                    const tooltip = [
                      emp.name,
                      shortDate(d.day),
                      d.label,
                      e ? def?.label || code : 'Ainda sem escala',
                      shift?.name,
                      e?.note,
                      e?.locked ? 'Protegido' : '',
                    ]
                      .filter(Boolean)
                      .join(' • ');
                    return (
                      <td
                        key={d.day}
                        className={[
                          e?.locked ? 'locked' : '',
                          d.weekday === 0 ? 'sunday' : '',
                          d.holiday ? 'holiday-cell' : '',
                          !e ? 'not-generated' : '',
                          jump?.date === d.day && (!jump.employee || jump.employee === emp.id)
                            ? 'jump-cell'
                            : '',
                        ].join(' ')}
                        style={{
                          background: def?.color ?? (!e ? '#f1f4f2' : 'white'),
                          color: def?.text_color ?? '#26322c',
                        }}
                        title={tooltip}
                      >
                        <button
                          id={'grid-' + emp.id + '-' + d.day}
                          className="code-cell"
                          aria-label={tooltip}
                          disabled={!canEdit || busy || !e}
                          onClick={() => {
                            if (e) edit({ ...e });
                          }}
                        >
                          <strong>{!e ? '—' : code === normal ? shift?.start_time || normal : code}</strong>
                          {week !== null && (
                            <small>
                              {code === normal
                                ? shift
                                  ? 'até ' + shift.end_time
                                  : 'Sem turno'
                                : shift && work.includes(code)
                                  ? shift.start_time + ' às ' + shift.end_time
                                  : def?.label}
                            </small>
                          )}
                          {e?.locked && <Lock size={10} />}
                        </button>
                      </td>
                    );
                  })}
                  {week !== null && (
                    <td className="week-count">
                      <strong>{count} trab.</strong>
                      <span>
                        {off} {off === 1 ? 'folga' : 'folgas'}
                      </span>
                      {count + off < visible.length && <small>{visible.length - off - count} outros</small>}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {visible.some((d) => d.label) && (
        <div className="date-markers">
          {visible
            .filter((d) => d.label)
            .map((d) => (
              <span key={d.day}>
                <b>{d.num}</b> {d.label}
              </span>
            ))}
        </div>
      )}
      <div className="legend-row">
        {[...codes.values()]
          .filter((c) => c.active && c.show_in_legend)
          .map((c) => (
            <span key={c.key}>
              <i style={{ background: c.color }} />
              <strong>{c.code}</strong>
              {c.label}
            </span>
          ))}
      </div>
    </section>
  );
}
