import { adjustDay } from '../lib/adjustDay';
import { standardShift, scheduledCompensation } from '../lib/daysOff';
import type { Schedule } from '../types';
import { useState, useMemo } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { codeFor, codeDefByCode, scheduleCodes, workCodes } from '../lib/config';
import type { BootstrapData, Employee, ScheduleEntry } from '../types';
import { Dialog } from './Guide';
import { shortDate } from './plan';

type Props = {
  entry: ScheduleEntry;
  schedule: Schedule;
  previous: Schedule | null;
  published: boolean;
  data: BootstrapData;
  person: Employee;
  close: () => void;
  apply: (e: ScheduleEntry, reason: string, automatic: boolean) => Promise<void>;
  toggleWeek: () => void;
};
export default function Cell({
  schedule,
  previous,
  entry,
  published,
  data,
  person,
  close,
  apply,
  toggleWeek,
}: Props) {
  const [form, setForm] = useState({ ...entry });
  const [automatic, setAutomatic] = useState(true);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const defs = scheduleCodes(data.settings).filter((c) => c.active);
  const def = codeDefByCode(data.settings, form.code);
  const works = workCodes(data.settings);
  const weekday = new Date(entry.date + 'T12:00:00').getDay();
  const holiday = data.holidays.find((h) => h.active && h.date === entry.date);
  const shiftList = data.shifts.filter((s) => s.active);
  const kind = def?.kind;
  const wrongHoliday = def?.key === 'holiday_off' && !holiday && entry.code !== form.code;
  const required = published && data.settings.require_reason_after_publish;
  function change(code: string) {
    const chosen = shiftList.find((s) => s.id === form.shift_id);
    const prior = works.includes(entry.code) ? shiftList.find((s) => s.id === entry.shift_id) : undefined;
    setForm({
      ...form,
      code,
      shift_id: works.includes(code)
        ? ((chosen ?? prior ?? standardShift(person, shiftList))?.id ?? null)
        : null,
    });
  }
  const needsShift =
    works.includes(form.code) && !shiftList.some((s) => s.id === form.shift_id) && !entry.locked;
  const protectedDate =
    scheduledCompensation(data.holiday_compensations, person.id, entry.date) ||
    holiday?.store_open === false ||
    data.absences.some(
      (a) =>
        a.active && a.employee_id === person.id && a.start_date <= entry.date && a.end_date >= entry.date,
    );
  const modified = form.code !== entry.code || form.shift_id !== entry.shift_id;
  const blocked = protectedDate && modified;
  const preview = useMemo(
    () => adjustDay(data, schedule, previous, person, form, automatic),
    [data, schedule, previous, person, form, automatic],
  );
  const normal = codeFor(data.settings, 'work_normal', 'TR');
  const normalOff = codeFor(
    data.settings,
    weekday === 0 ? 'sunday_off' : 'granted_off',
    weekday === 0 ? 'F' : 'FC',
  );
  const quickChange = (code: string) => {
    if (defs.some((c) => c.code === code)) change(code);
  };
  async function save() {
    if (required && !reason.trim()) return;
    setSaving(true);
    try {
      await apply(form, reason.trim(), automatic);
    } finally {
      setSaving(false);
    }
  }
  const day = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][weekday];
  return (
    <Dialog title={person.name} tag={day + ' · ' + shortDate(entry.date)} onClose={close}>
      {holiday && <p className="inline-warning">Feriado · {holiday.name}</p>}
      {entry.locked && (
        <p className="inline-warning">
          Dia protegido. Desmarque “Proteger este dia” e salve para liberar alterações.
        </p>
      )}
      <div className="segmented edit-kind">
        <button
          disabled={entry.locked || !defs.some((c) => c.code === normal)}
          aria-pressed={kind === 'work'}
          onClick={() => quickChange(normal)}
        >
          Trabalho
        </button>
        <button
          disabled={entry.locked || !defs.some((c) => c.code === normalOff)}
          aria-pressed={kind === 'rest'}
          onClick={() => quickChange(normalOff)}
        >
          Folga
        </button>
      </div>
      <label>
        Tipo de dia
        <select disabled={entry.locked} value={form.code} onChange={(e) => change(e.target.value)}>
          {defs.map((c) => (
            <option key={c.key} value={c.code}>
              {c.label} ({c.code})
            </option>
          ))}
        </select>
        <small>{def?.description}</small>
      </label>
      {works.includes(form.code) && (
        <label>
          Horário
          <select
            disabled={entry.locked}
            value={form.shift_id ?? ''}
            onChange={(e) => setForm({ ...form, shift_id: e.target.value ? +e.target.value : null })}
          >
            <option value="">Selecione um horário</option>
            {shiftList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {needsShift && <div className="inline-warning">Selecione um horário ativo antes de salvar.</div>}
      {blocked && (
        <div className="inline-warning">
          Confira o registro em Férias e ausências ou Feriados antes de mudar este dia.
        </div>
      )}
      {works.includes(form.code) && form.shift_id === standardShift(person, shiftList)?.id && (
        <p className="footnote">Horário do cadastro. Você pode alterar só para este dia.</p>
      )}
      {modified && !blocked && !needsShift && (
        <section className="adjust-preview">
          <label className="check-row">
            <input type="checkbox" checked={automatic} onChange={(e) => setAutomatic(e.target.checked)} />
            Ajustar próximos dias deste mês
          </label>
          {automatic && (
            <>
              {preview.updates.length ? (
                <ul>
                  {preview.updates.map((e) => (
                    <li key={e.date}>
                      {shortDate(e.date)} · {codeDefByCode(data.settings, e.code)?.label ?? e.code}{' '}
                      {shiftList.find((s) => s.id === e.shift_id)?.start_time}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Nenhum outro dia será alterado.</p>
              )}
            </>
          )}
          {preview.warnings.map((w) => (
            <p key={w} className="inline-warning">
              {w}
            </p>
          ))}
        </section>
      )}
      {wrongHoliday && (
        <div role="alert" className="inline-warning">
          Para esta data, programe a compensação na gestão de feriados.
        </div>
      )}
      <p className="footnote">
        O sistema ajusta as siglas de domingo e de folga ao salvar. Para compensar um feriado, programe a data
        em Feriados.
      </p>
      <label className="check-row">
        <input
          type="checkbox"
          checked={form.locked}
          onChange={(e) => setForm({ ...form, locked: e.target.checked })}
        />
        Proteger este dia ao recalcular
      </label>
      {required && (
        <label>
          Motivo da alteração após publicação
          <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      <div className="modal-actions stack">
        <button className="link-btn" onClick={toggleWeek}>
          {entry.locked ? <Unlock size={15} /> : <Lock size={15} />}Travar ou destravar semana
        </button>
        <button
          className="btn primary"
          disabled={saving || needsShift || blocked || wrongHoliday || (required && !reason.trim())}
          onClick={save}
        >
          Salvar dia
        </button>
      </div>
    </Dialog>
  );
}
