import { adjustDay } from '../lib/adjustDay';
import { weekReview } from '../guide/weekReview';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  Save,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { codeDefByCode, codeFor, restCodes } from '../lib/config';
import {
  generateSchedule,
  reconcileSundayCycleAndRestCodes,
  validateExistingSchedule,
} from '../lib/scheduler';
import type {
  BootstrapData,
  Department,
  GenerationIssue,
  GenerationResult,
  Schedule,
  ScheduleEntry,
  User,
} from '../types';
import { Dialog } from '../guide/Guide';
import { CheckDialog, Prepare, blocks } from '../guide/Checks';
import {
  isOfficial,
  missingTeam,
  offset,
  people,
  periodName,
  PeriodPicker,
  Progress,
  shortDate,
  statusText,
  usePlan,
} from '../guide/plan';
import MonthGrid from '../guide/MonthGrid';
import Cell from '../guide/Cell';

const savedTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
const keyOf = (e: ScheduleEntry) => e.employee_id + '|' + e.date;
const sameEntry = (a?: ScheduleEntry, b?: ScheduleEntry) =>
  !!a &&
  !!b &&
  a.code === b.code &&
  a.shift_id === b.shift_id &&
  a.locked === b.locked &&
  (a.note ?? '') === (b.note ?? '');
type Props = {
  user: User;
  data: BootstrapData;
  departments: Department[];
  refresh: () => Promise<void>;
  notify: (s: string) => void;
  rhEditMode: boolean;
};
type Modal = 'revision' | 'swap' | 'recalculate' | 'publish' | 'inspect' | 'base' | null;

export default function SchedulePage({ user, data, departments, notify, rhEditMode }: Props) {
  const { target, change, canEdit, visit, guided, baseFor, finishBase, guard } = usePlan();
  const { month, year, departmentId, job: jobTitleFilter } = target;
  const department = departments.find((d) => d.id === departmentId);
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [previousSchedule, setPreviousSchedule] = useState<Schedule | null>(null);
  const [metrics, setMetrics] = useState<GenerationResult['metrics'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [editing, setEditing] = useState<ScheduleEntry | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [more, setMore] = useState(false);
  const [jump, setJump] = useState<{ date: string; employee?: number }>();
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState('');
  const [pending, setPending] = useState<{ schedule: Schedule; reason: string } | null>(null);
  const scheduleRef = useRef<Schedule | null>(null);
  const confirmedRef = useRef<Schedule | null>(null);
  const busyRef = useRef(false);
  const canRequestReview = canEdit && (user.role === 'admin' || (user.role === 'rh' && rhEditMode));
  const departmentEmployees = useMemo(
    () => data.employees.filter((e) => e.active && e.department_id === departmentId),
    [data.employees, departmentId],
  );
  const jobTitles = useMemo(
    () =>
      [
        ...new Map(
          departmentEmployees
            .map((e) => e.job_title.trim())
            .filter(Boolean)
            .map((j) => [j.toLocaleLowerCase('pt-BR'), j]),
        ).values(),
      ].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [departmentEmployees],
  );
  const employees = useMemo(
    () =>
      jobTitleFilter
        ? departmentEmployees.filter(
            (e) =>
              e.job_title.trim().toLocaleLowerCase('pt-BR') === jobTitleFilter.toLocaleLowerCase('pt-BR'),
          )
        : departmentEmployees,
    [departmentEmployees, jobTitleFilter],
  );
  const restCodeList = restCodes(data.settings);
  const holidayOffCode = codeFor(data.settings, 'holiday_off', 'FF');
  const codeLabel = (code: string) => codeDefByCode(data.settings, code)?.label ?? code;
  const totalDays = new Date(year, month, 0).getDate();
  const dates = Array.from({ length: totalDays }, (_, i) => ({
    day: i + 1,
    iso: year + '-' + String(month).padStart(2, '0') + '-' + String(i + 1).padStart(2, '0'),
  }));
  const previousPeriod = offset(target, -1);
  const holidayMap = new Map(data.holidays.filter((h) => h.active).map((h) => [h.date, h]));
  const missing = useMemo(
    () => (schedule ? missingTeam(schedule, departmentEmployees) : []),
    [schedule, departmentEmployees],
  );
  const partialSchedule = !!missing.length;
  const scopeMissing = missing.filter((e) => employees.includes(e));
  const published = isOfficial(schedule);
  const busy = loading || saveStatus === 'saving';
  const lockedUI = busy || saveStatus === 'error' || !!saveError;
  const validate = (entries: ScheduleEntry[]) =>
    validateExistingSchedule({
      year,
      month,
      departmentId,
      employees: data.employees,
      shifts: data.shifts,
      coverage: data.coverage,
      holidays: data.holidays,
      holidayCompensations: data.holiday_compensations,
      absences: data.absences,
      settings: data.settings,
      entries,
      previousSchedule,
    });
  // A publicação sempre valida o setor inteiro, mesmo ao visualizar uma função.
  const issues = useMemo(
    () =>
      schedule
        ? [...validate(schedule.entries), ...weekReview(schedule, departmentEmployees, data.settings)]
        : [],
    [schedule, data, previousSchedule],
  );
  const blocking = issues.filter((i) => blocks(i, data.settings));
  const normalizeHolidayEntry = (entry: ScheduleEntry): ScheduleEntry => {
    const holiday = holidayMap.get(entry.date);
    if (holiday && restCodeList.includes(entry.code)) {
      const origin = entry.code !== holidayOffCode ? codeLabel(entry.code) : '';
      return {
        ...entry,
        code: holidayOffCode,
        shift_id: null,
        note: 'Folga no feriado: ' + holiday.name + (origin ? ' • Origem: ' + origin : ''),
      };
    }
    return entry;
  };
  function sync(stored: Schedule | null) {
    setSchedule(stored);
    scheduleRef.current = stored;
    confirmedRef.current = stored;
    setSaveStatus(stored ? 'saved' : 'idle');
    setPending(null);
    setSaveError('');
  }
  useEffect(() => {
    let live = true;
    if (!departmentId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(false);
    Promise.all([
      api.loadSchedule(departmentId, year, month),
      api.loadSchedule(departmentId, previousPeriod.year, previousPeriod.month),
    ])
      .then(([loaded, previous]) => {
        if (live) {
          setPreviousSchedule(previous);
          sync(loaded);
          setMetrics(null);
        }
      })
      .catch(() => {
        if (live) setLoadError(true);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [departmentId, year, month, retry]);
  useEffect(() => {
    if (jobTitleFilter && !employees.length) change({ job: '' });
  }, [jobTitleFilter, employees.length]);
  useEffect(() => {
    if (!canEdit) {
      setEditing(null);
      setModal(null);
      setMore(false);
    }
  }, [canEdit]);
  useEffect(() => {
    if (lockedUI || editing || modal || loadError || !departmentId) return;
    let live = true;
    const id = window.setInterval(async () => {
      if (document.visibilityState !== 'visible' || busyRef.current) return;
      try {
        const remote = await api.loadSchedule(departmentId, year, month);
        const local = scheduleRef.current;
        if (live && !busyRef.current && remote && (!local || remote.version > local.version)) {
          sync(remote);
          setMetrics(null);
          notify('A grade foi atualizada com as mudanças salvas por outra pessoa.');
        }
      } catch {
        /* Preserva o último estado confirmado até recuperar a conexão. */
      }
    }, 10000);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [departmentId, year, month, lockedUI, editing, modal, loadError, notify]);

  async function persistSchedule(
    next: Schedule,
    reason = '',
    showToast = false,
    successLabel = 'Escala salva',
  ) {
    if (!canEdit || busyRef.current) return false;
    busyRef.current = true;
    guard('saving');
    setSaveStatus('saving');
    setSaveError('');
    const base = confirmedRef.current;
    let failedSave = false;
    const publishing = next.status === 'publicada' && base?.status !== 'publicada';
    if (!publishing) {
      setSchedule(next);
      scheduleRef.current = next;
    }
    try {
      let candidate = next;
      try {
        // Uma nova escala usa versão 1 no servidor. Confira se outra estação já iniciou o mês.
        if (!base && (await api.loadSchedule(departmentId, year, month))) throw Error('CONFLITO_VERSAO');
        await api.saveSchedule(candidate, user.username, user.responsible_name, reason);
      } catch (err) {
        if (!String(err).includes('CONFLITO_VERSAO')) throw err;
        const remote = await api.loadSchedule(departmentId, year, month);
        if (!remote) throw err;
        if (!base || remote.status !== base.status || publishing) {
          sync(remote);
          setMetrics(null);
          notify(
            'Outra pessoa salvou este mês. A versão mais recente foi aberta. Confira antes de tentar novamente.',
          );
          return false;
        }
        const before = new Map(base.entries.map((e) => [keyOf(e), e]));
        const changed = new Map(
          next.entries.filter((e) => !sameEntry(before.get(keyOf(e)), e)).map((e) => [keyOf(e), e]),
        );
        const current = new Map(remote.entries.map((e) => [keyOf(e), e]));
        for (const [key, e] of changed) {
          const old = before.get(key),
            latest = current.get(key);
          if ((old || latest) && !sameEntry(old, latest) && !sameEntry(latest, e)) {
            sync(remote);
            setMetrics(null);
            notify('Esse dia foi alterado em outro computador. Confira a versão salva e refaça o ajuste.');
            return false;
          }
          current.set(key, e);
        }
        candidate = {
          ...remote,
          status: next.status,
          quality_score: next.quality_score,
          entries: [...current.values()],
        };
        await api.saveSchedule(candidate, user.username, user.responsible_name, reason);
      }
      const canonical = await api.loadSchedule(departmentId, year, month);
      if (!canonical) throw Error('O servidor não confirmou a gravação.');
      sync(canonical);
      if (showToast) notify(successLabel + '.');
      return true;
    } catch (err) {
      if (publishing) {
        setSaveStatus('saved');
        setSaveError(
          'Publicação sem confirmação. Reabra a escala para conferir a situação antes de tentar novamente.',
        );
      } else {
        failedSave = true;
        setPending({ schedule: next, reason });
        setSaveStatus('error');
        guard('error');
        setSaveError(
          'A gravação não foi confirmada. Mantenha esta tela aberta e tente de novo. ' +
            (err instanceof Error ? err.message : ''),
        );
      }
      return false;
    } finally {
      busyRef.current = false;
      guard(failedSave ? 'error' : 'free');
    }
  }

  useEffect(() => {
    guard(saveStatus === 'saving' ? 'saving' : saveStatus === 'error' ? 'error' : 'free');
  }, [saveStatus, guard]);
  async function generate(mode: 'new' | 'missing' | 'again' | 'base') {
    if (!canEdit || !employees.length || lockedUI || published || busyRef.current) return;
    if (schedule && (mode === 'new' || mode === 'base')) return;
    setModal(null);
    setMore(false);
    setLoading(true);
    try {
      const result = generateSchedule({
        year,
        month,
        departmentId,
        employees: data.employees,
        shifts: data.shifts,
        coverage: data.coverage,
        focusDays: data.focus_days,
        holidays: data.holidays,
        holidayCompensations: data.holiday_compensations,
        absences: data.absences,
        settings: data.settings,
        jobTitle: jobTitleFilter || undefined,
        previousSchedule: mode === 'base' ? null : previousSchedule,
      });
      // Nunca substitui outras funções. No preenchimento parcial, só acrescenta dias ausentes.
      const merged = new Map((schedule?.entries ?? []).map((e) => [keyOf(e), e]));
      for (const e of result.entries) {
        const current = merged.get(keyOf(e));
        if (current && (current.locked || mode === 'missing')) continue;
        merged.set(keyOf(e), e);
      }
      const next: Schedule = {
        ...schedule,
        department_id: departmentId,
        year,
        month,
        status: schedule?.status === 'revisao' ? 'revisao' : mode === 'base' ? 'rascunho' : 'gerada',
        version: schedule?.version ?? 1,
        quality_score: result.quality_score,
        quality_score_kind: undefined,
        entries: [...merged.values()],
      };
      if (await persistSchedule(next)) {
        setMetrics(result.metrics);
        notify(
          mode === 'base'
            ? 'Mês base salvo. Confira os dias com a planilha.'
            : mode === 'missing'
              ? 'Dias preenchidos. As outras células foram mantidas.'
              : 'Rascunho salvo. Confira a grade antes de publicar.',
        );
      }
    } catch {
      notify('Não foi possível gerar. Confira os turnos e os cadastros da equipe.');
    } finally {
      setLoading(false);
    }
  }

  async function publish(reason: string) {
    if (
      !canEdit ||
      !schedule ||
      partialSchedule ||
      !departmentEmployees.length ||
      lockedUI ||
      busyRef.current
    )
      return;
    const debts = validate(schedule.entries).filter((i) => blocks(i, data.settings));
    setModal(null);
    if (debts.length) {
      if (!canRequestReview || !data.settings.allow_admin_rh_exception || !reason.trim()) return;
      try {
        setLoading(true);
        await api.addAudit(
          user.username,
          user.responsible_name,
          'LIBERAÇÃO EXCEPCIONAL',
          'schedule',
          departmentId + '|' + year + '-' + month,
          'Bloqueado por validação',
          'Publicação autorizada',
          reason.trim(),
        );
      } catch {
        notify('Não foi possível registrar a justificativa. A publicação foi cancelada.');
        return;
      } finally {
        setLoading(false);
      }
    }
    await persistSchedule(
      { ...schedule, status: 'publicada', published_at: new Date().toISOString() },
      reason,
      true,
      schedule.status === 'revisao' ? 'Revisão concluída e escala republicada' : 'Escala publicada',
    );
  }
  async function requestReview(requesterName: string, reason: string, note: string) {
    if (!schedule || !canRequestReview || lockedUI) return;
    setLoading(true);
    try {
      await api.requestScheduleRevision(departmentId, year, month, requesterName, reason, note);
      const updated = await api.loadSchedule(departmentId, year, month);
      if (!updated) throw Error('Confira a situação atual da escala.');
      sync(updated);
      setModal(null);
      notify('Solicitação enviada. A escala foi mantida para revisão.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Falha ao solicitar revisão.');
    } finally {
      setLoading(false);
    }
  }
  async function updateEntry(next: ScheduleEntry, reason: string, automatic: boolean) {
    if (!schedule || lockedUI || !canEdit) return;
    if (published && data.settings.require_reason_after_publish && !reason.trim()) {
      notify('Informe o motivo da alteração.');
      return;
    }
    const current = schedule.entries.find((e) => keyOf(e) === keyOf(next));
    if (next.code === holidayOffCode && !holidayMap.has(next.date) && current?.code !== holidayOffCode) {
      notify('Programe a folga de compensação em Feriados.');
      return;
    }
    const normalized = normalizeHolidayEntry(next);
    if (!editorPerson) return;
    const { entries: reconciled } = adjustDay(
      data,
      schedule,
      previousSchedule,
      editorPerson,
      normalized,
      automatic,
    );
    setEditing(null);
    setJump(undefined);
    await persistSchedule(
      { ...schedule, status: published ? 'alterada' : schedule.status, entries: reconciled },
      reason,
    );
  }
  async function toggleEmployeeLock(employeeId: number) {
    if (!schedule) return;
    const hasUnlocked = schedule.entries.some((e) => e.employee_id === employeeId && !e.locked);
    const changed = {
      ...schedule,
      entries: schedule.entries.map((e) =>
        e.employee_id === employeeId ? { ...e, locked: hasUnlocked } : e,
      ),
    };
    await persistSchedule(changed);
  }
  async function toggleWeekLock(entry: ScheduleEntry) {
    if (!schedule) return;
    const date = new Date(`${entry.date}T12:00:00`);
    const js = date.getDay();
    const diff = js === 0 ? 6 : js - 1;
    const mon = new Date(date);
    mon.setDate(date.getDate() - diff);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    const target = schedule.entries
      .filter((e) => e.employee_id === entry.employee_id)
      .filter((e) => {
        const d = new Date(`${e.date}T12:00:00`);
        return d >= mon && d <= sun;
      });
    const lock = target.some((e) => !e.locked);
    const changed = {
      ...schedule,
      entries: schedule.entries.map((e) =>
        target.some((t) => t.employee_id === e.employee_id && t.date === e.date) ? { ...e, locked: lock } : e,
      ),
    };
    await persistSchedule(changed);
  }
  async function applySwap(employeeA: number, dateA: string, employeeB: number, dateB: string) {
    if (!schedule) return;
    if (employeeA === employeeB || dateA === dateB) {
      notify('Escolha dois colaboradores e duas datas diferentes.');
      return;
    }
    const find = (emp: number, date: string) =>
      schedule.entries.find((e) => e.employee_id === emp && e.date === date);
    const aA = find(employeeA, dateA),
      bA = find(employeeB, dateA),
      aB = find(employeeA, dateB),
      bB = find(employeeB, dateB);
    if (!aA || !bA || !aB || !bB) {
      notify('Não foi possível localizar todas as células da troca.');
      return;
    }
    if ([aA, bA, aB, bB].some((e) => e.locked)) {
      notify('A troca envolve célula travada. Destrave antes de continuar.');
      return;
    }
    const offCodes = restCodeList;
    if (!offCodes.includes(aA.code) || !offCodes.includes(bB.code)) {
      notify('Selecione a folga do primeiro colaborador em Data A e a folga do segundo em Data B.');
      return;
    }
    if (aA.code === holidayOffCode || bB.code === holidayOffCode) {
      notify(
        'FF é vinculada a um feriado e não pode ser movida pela troca assistida. Altere a data no painel Gestão de Feriados.',
      );
      return;
    }
    const clone = (base: ScheduleEntry, source: ScheduleEntry): ScheduleEntry => ({
      ...base,
      code: source.code,
      shift_id: source.shift_id,
      note: `Troca de folga • ${source.note || ''}`.trim(),
    });
    const replacements = new Map<string, ScheduleEntry>([
      [`${employeeA}|${dateA}`, clone(aA, bA)],
      [`${employeeB}|${dateA}`, clone(bA, aA)],
      [`${employeeA}|${dateB}`, clone(aB, bB)],
      [`${employeeB}|${dateB}`, clone(bB, aB)],
    ]);
    const swappedEntries = schedule.entries.map((e) => replacements.get(`${e.employee_id}|${e.date}`) ?? e);
    const nextEntries = reconcileSundayCycleAndRestCodes({
      year,
      month,
      entries: swappedEntries,
      employees: departmentEmployees.filter((x) => x.id === employeeA || x.id === employeeB),
      settings: data.settings,
      previousSchedule,
    });
    const before = validateExistingSchedule({
      year,
      month,
      departmentId,
      employees: data.employees,
      shifts: data.shifts,
      coverage: data.coverage,
      holidays: data.holidays,
      holidayCompensations: data.holiday_compensations,
      absences: data.absences,
      settings: data.settings,
      entries: schedule.entries,
      previousSchedule,
    }).filter((i) => i.severity === 'critical').length;
    const afterIssues = validateExistingSchedule({
      year,
      month,
      departmentId,
      employees: data.employees,
      shifts: data.shifts,
      coverage: data.coverage,
      holidays: data.holidays,
      holidayCompensations: data.holiday_compensations,
      absences: data.absences,
      settings: data.settings,
      entries: nextEntries,
      previousSchedule,
    });
    const after = afterIssues.filter((i) => i.severity === 'critical').length;
    if (after > before) {
      notify(
        'Essa troca criaria outro problema com os horários ou o mínimo de pessoas. Escolha outros dias.',
      );
      return;
    }
    const changed = {
      ...schedule,
      entries: nextEntries,
      status:
        schedule.status === 'publicada' || schedule.status === 'alterada'
          ? ('alterada' as const)
          : schedule.status,
    };
    let reason = '';
    if (schedule.status === 'publicada' || schedule.status === 'alterada') {
      const informed = data.settings.require_reason_after_publish
        ? window.prompt('Escala publicada. Informe o motivo da troca:', 'Troca de folga entre colaboradores')
        : 'Troca de folga';
      if (data.settings.require_reason_after_publish && !informed?.trim()) return;
      reason = informed?.trim() ?? '';
    }
    setModal(null);
    if (await persistSchedule(changed, reason))
      notify('Troca de folgas aplicada, validada e salva automaticamente.');
  }

  const close = () => setModal(null);
  function locate(i: GenerationIssue) {
    if (!i.date) return;
    if (jobTitleFilter) change({ job: '' });
    setJump({ date: i.date, employee: i.employee_id });
    close();
    notify('Dia destacado na grade. ' + (canEdit ? 'Selecione o horário ou a folga para ajustar.' : ''));
  }
  async function download(kind: 'pdf' | 'excel') {
    if (!department || !schedule) return;
    try {
      const module = await import('../lib/exporters');
      const exportFile = kind === 'pdf' ? module.exportSchedulePdf : module.exportScheduleExcel;
      await exportFile(
        schedule,
        department,
        employees,
        data.shifts,
        data.settings,
        jobTitleFilter || undefined,
        data.holidays,
      );
    } catch {
      notify('Falha ao criar o arquivo. Confira a conexão e tente de novo.');
    }
  }
  const preparing = canEdit && !schedule && !!employees.length;
  const review = schedule?.status === 'revisao';
  const status = schedule && statusText(schedule, partialSchedule);
  const publishedClean = schedule?.status === 'publicada';
  const step = !departmentEmployees.length
    ? 0
    : !schedule || partialSchedule
      ? 1
      : publishedClean
        ? 4
        : modal === 'publish'
          ? 3
          : 2;
  const missingRoles = [...new Set(missing.map((e) => e.job_title?.trim() || 'Sem função'))];
  const cannotPublish = blocking.length > 0 && !(canRequestReview && data.settings.allow_admin_rh_exception);
  const teamLabel = jobTitleFilter || department?.name || 'Equipe';
  const editorPerson = editing && employees.find((e) => e.id === editing.employee_id);
  const delivery = (
    <div className="button-row export-buttons">
      <button className={'btn ' + (publishedClean ? 'primary' : 'ghost')} onClick={() => download('pdf')}>
        <Download size={16} />
        Baixar PDF
      </button>
      <button className="btn ghost" onClick={() => download('excel')}>
        <FileSpreadsheet size={16} />
        Excel
      </button>
      <button className="btn ghost" onClick={() => window.print()}>
        <Printer size={16} />
        Imprimir
      </button>
    </div>
  );
  return (
    <div className="page-stack schedule-page">
      <div className="page-heading">
        <div className="schedule-title">
          <h1>
            {baseFor
              ? 'Mês base'
              : schedule
                ? 'Escala de ' + periodName(target).toLocaleLowerCase('pt-BR')
                : canEdit
                  ? 'Preparar escala'
                  : 'Consultar escala'}
          </h1>
          {schedule && (
            <b className={'state-tag ' + (review ? 'revision' : publishedClean ? 'public' : '')}>{status}</b>
          )}
        </div>
        {schedule && (
          <div role="status" className={'save-line ' + saveStatus}>
            {saveStatus === 'error' ? (
              <>
                <AlertTriangle size={16} />
                Sem confirmação
              </>
            ) : saveStatus === 'saving' ? (
              'Salvando…'
            ) : saveError ? (
              'Confira o status'
            ) : (
              <>
                <CheckCircle2 size={16} />
                Salvo {savedTime(schedule.updated_at ?? schedule.generated_at)}
              </>
            )}
          </div>
        )}
      </div>
      <div className="panel pick-panel no-print">
        <PeriodPicker roles={jobTitles} disabled={lockedUI} />
        {canEdit && !loadError && !loading && !baseFor && !schedule && <Progress step={step} />}
        {jobTitleFilter && (
          <div className="filter-note">
            <span>
              Mostrando {people(employees.length)} de <b>{jobTitleFilter}</b>. O filtro vale para gerar,
              baixar e imprimir. A publicação inclui todo o setor.
            </span>
            <button className="link-btn" disabled={lockedUI} onClick={() => change({ job: '' })}>
              Ver setor inteiro
            </button>
          </div>
        )}
      </div>
      {!canEdit && (
        <div className="alert info no-print">
          {user.role === 'rh'
            ? 'Você está consultando. Para alterar ou pedir revisão, ative o modo edição no topo.'
            : 'Seu acesso permite consultar e baixar a escala.'}
        </div>
      )}
      {saveError && (
        <div className="save-error no-print" role="alert">
          <span>{saveError}</span>
          {pending && canEdit ? (
            <button
              className="btn ghost"
              onClick={() => persistSchedule(pending.schedule, pending.reason, true)}
            >
              Tentar salvar
            </button>
          ) : (
            !pending && (
              <button
                className="btn ghost"
                onClick={() => {
                  setSaveError('');
                  setRetry((r) => r + 1);
                }}
              >
                Reabrir escala
              </button>
            )
          )}
        </div>
      )}
      {baseFor && (
        <div className="base-note no-print">
          <div>
            <b>Preparando a referência para {periodName(baseFor)}</b>
            <p>
              {schedule
                ? 'Compare a grade com o Excel e clique nos dias para ajustar. Confira principalmente os domingos. Depois volte ao mês que deseja gerar.'
                : 'Você está no mês anterior. O mês que deseja gerar continua separado.'}
            </p>
          </div>
          {(schedule || loadError || !employees.length || !canEdit) && (
            <button className="btn primary" disabled={lockedUI} onClick={finishBase}>
              Voltar para {periodName(baseFor)}
              <ArrowRight size={16} />
            </button>
          )}
        </div>
      )}
      {loadError ? (
        <section className="panel">
          <h2>Não foi possível consultar este mês</h2>
          <p>Verifique a conexão antes de gerar ou editar uma escala.</p>
          <button className="btn primary" onClick={() => setRetry((x) => x + 1)}>
            Tentar novamente
          </button>
        </section>
      ) : loading && !schedule ? (
        <div className="panel working" role="status">
          <span className="spinner" />
          Abrindo a escala…
        </div>
      ) : !department ? (
        <div className="panel">Peça ao administrador para vincular um setor ao seu acesso.</div>
      ) : !schedule ? (
        preparing ? (
          <Prepare
            data={data}
            employees={employees}
            previous={previousSchedule}
            disabled={lockedUI}
            generate={() => generate(baseFor ? 'base' : 'new')}
          />
        ) : (
          <section className="panel empty-big">
            <CalendarDays size={36} />
            <h2>{canEdit ? 'Cadastre sua equipe para começar' : 'Ainda não há escala para este mês'}</h2>
            <p>
              {canEdit
                ? 'Inclua as pessoas do setor e confira seus turnos.'
                : 'Escolha outro mês ou fale com o responsável pelo setor.'}
            </p>
            {canEdit && (
              <button className="btn primary" onClick={() => visit('employees')}>
                Cadastrar equipe
              </button>
            )}
          </section>
        )
      ) : (
        <>
          {review && (
            <div className="review-request-banner no-print">
              <h3>Fazer revisão</h3>
              <p>
                <b>{schedule.review_requested_by || 'Solicitante não informado'}</b> ·{' '}
                {schedule.review_requested_at
                  ? new Date(schedule.review_requested_at).toLocaleString('pt-BR')
                  : ''}
              </p>
              <p>{schedule.review_reason}</p>
              {schedule.review_note && <p>{schedule.review_note}</p>}
              <small>
                Registrado por {schedule.review_requested_user || 'RH ou administrador'}. A grade foi
                preservada para correções.
              </small>
            </div>
          )}
          {partialSchedule && (
            <div className="fill-gaps no-print">
              <div>
                <b>Faltam dias para {people(missing.length)} no setor</b>
                <p>
                  {missingRoles.join(', ')}.{' '}
                  {published
                    ? 'Peça uma revisão ao RH para completar a escala.'
                    : 'Preencha as lacunas antes de publicar. Os dias já salvos serão mantidos.'}
                </p>
              </div>
              {canEdit &&
                !published &&
                (scopeMissing.length ? (
                  <button className="btn primary" disabled={lockedUI} onClick={() => generate('missing')}>
                    {jobTitleFilter ? 'Completar esta função' : 'Preencher dias em branco'}
                  </button>
                ) : (
                  <button className="btn ghost" disabled={lockedUI} onClick={() => change({ job: '' })}>
                    Ver quem falta
                  </button>
                ))}
            </div>
          )}
          {guided && canEdit && !baseFor && !published && !partialSchedule && (
            <p className="grid-tip no-print">
              <b>3 · Confira a escala</b>{' '}
              {blocking.length
                ? 'Abra os impedimentos e use “Ver dia” para localizar cada ajuste.'
                : 'Use “Semana” para contar as folgas. Quando terminar, confira o setor e confirme a publicação.'}
            </p>
          )}
          <div className="review-bar no-print">
            <div className="review-copy">
              <b>
                {teamLabel} · {people(employees.length)}
              </b>
              <button
                className={'link-btn ' + (blocking.length ? 'problem' : '')}
                disabled={lockedUI}
                onClick={() => setModal('inspect')}
              >
                {blocking.length ? <AlertTriangle size={16} /> : <BookOpen size={16} />}
                {blocking.length
                  ? blocking.length +
                    (blocking.length === 1 ? ' impedimento' : ' impedimentos') +
                    ' · Ver detalhes'
                  : issues.length
                    ? issues.length + (issues.length === 1 ? ' aviso' : ' avisos') + ' · Conferir'
                    : 'Ver conferência do setor'}
              </button>
            </div>
            <div className="button-row">
              {publishedClean && delivery}
              <button
                className="btn ghost"
                disabled={lockedUI}
                aria-expanded={more}
                onClick={() => setMore(!more)}
              >
                Mais ações
                <ChevronDown size={16} />
              </button>
              {canRequestReview && published && (
                <button className="btn review" disabled={lockedUI} onClick={() => setModal('revision')}>
                  <Undo2 size={16} />
                  Despublicar para revisão
                </button>
              )}
              {!publishedClean && canEdit && !baseFor && !partialSchedule && !!departmentEmployees.length && (
                <button
                  className="btn primary"
                  disabled={lockedUI || !!saveError}
                  onClick={() => setModal('publish')}
                >
                  {cannotPublish
                    ? 'Revisar impedimentos'
                    : review
                      ? 'Concluir revisão e publicar'
                      : 'Conferir e publicar'}
                  <ArrowRight size={16} />
                </button>
              )}
            </div>
          </div>
          {more && (
            <section className="panel extras no-print">
              <div className="button-row">
                {canEdit && (
                  <button
                    className="btn ghost"
                    disabled={lockedUI || employees.length < 2}
                    onClick={() => setModal('swap')}
                  >
                    <ArrowLeftRight size={16} />
                    Trocar folgas
                  </button>
                )}
                {canEdit && !published && (
                  <button
                    className="btn ghost"
                    disabled={lockedUI || !employees.length}
                    onClick={() => setModal('recalculate')}
                  >
                    <RefreshCw size={16} />
                    {jobTitleFilter ? 'Recalcular função' : 'Recalcular setor'}
                  </button>
                )}
                {canEdit && (
                  <button
                    className="btn ghost"
                    disabled={lockedUI}
                    onClick={() => persistSchedule(schedule, '', true)}
                  >
                    <Save size={16} />
                    Salvar agora
                  </button>
                )}
              </div>
              <p>
                {previousSchedule
                  ? 'Histórico disponível de ' + periodName(previousPeriod) + '.'
                  : 'Sem escala do mês anterior.'}{' '}
                {published
                  ? 'Para refazer toda a escala, solicite revisão ao RH.'
                  : 'O recálculo mantém os dias protegidos.'}
              </p>
              <p>
                {schedule.quality_score_kind==='structural_completeness'?'Completude estrutural registrada':'Nota de geração (não validada pelo servidor)'} · {schedule.quality_score}/100{' '}
                {metrics &&
                  ' · Descansos e jornadas ' +
                    metrics.legal +
                    '% · Equipe mínima ' +
                    metrics.coverage +
                    '% · Movimento ' +
                    metrics.focus +
                    '%'}
              </p>
            </section>
          )}
          <h3 className="print-title">
            {department.name} · {periodName(target)} · {status} {jobTitleFilter}
          </h3>
          <MonthGrid
            data={data}
            schedule={schedule}
            employees={employees}
            busy={lockedUI}
            jump={jump}
            edit={setEditing}
            toggle={(id) => {
              if (
                window.confirm(
                  'Alterar a proteção do mês inteiro de ' +
                    employees.find((e) => e.id === id)?.name +
                    '? Se houver dias livres, todos serão protegidos. Se todos estiverem protegidos, serão liberados.',
                )
              )
                toggleEmployeeLock(id);
            }}
          />
          {!publishedClean && (
            <div className="file-row no-print">
              <span>
                {published ? 'Alterada após publicação' : 'Arquivo para conferência · ainda não publicada'}
              </span>
              {delivery}
            </div>
          )}
          {canEdit && modal === 'recalculate' && (
            <Dialog title={'Recalcular ' + teamLabel + '?'} tag={periodName(target)} onClose={close}>
              <p>
                Todos os dias sem proteção de {people(employees.length)} serão substituídos, inclusive ajustes
                manuais. {jobTitleFilter && 'As outras funções serão mantidas.'}
              </p>
              <div className="modal-actions">
                <button className="btn ghost" onClick={close}>
                  Cancelar
                </button>
                <button className="btn primary" onClick={() => generate('again')}>
                  Confirmar recálculo
                </button>
              </div>
            </Dialog>
          )}
          {(modal === 'publish' || modal === 'inspect') && (
            <CheckDialog
              data={data}
              team={departmentEmployees}
              missing={missing}
              schedule={schedule}
              issues={issues}
              allowException={canRequestReview && data.settings.allow_admin_rh_exception}
              inspectOnly={modal === 'inspect' || !canEdit}
              busy={busy}
              publish={publish}
              close={close}
              locate={locate}
            />
          )}
          {canEdit && modal === 'swap' && (
            <SwapModal
              employees={employees}
              dates={dates}
              entries={schedule.entries}
              offCodes={restCodeList.filter((c) => c !== holidayOffCode)}
              onClose={close}
              onApply={applySwap}
            />
          )}
          {canEdit && editing && editorPerson && (
            <Cell
              schedule={schedule}
              previous={previousSchedule}
              data={data}
              person={editorPerson}
              entry={editing}
              published={published}
              close={() => setEditing(null)}
              apply={updateEntry}
              toggleWeek={() => {
                const entry = editing;
                setEditing(null);
                toggleWeekLock(entry);
              }}
            />
          )}
          {canRequestReview && modal === 'revision' && (
            <ReviewRequestModal onClose={close} onConfirm={requestReview} />
          )}
        </>
      )}
      {!schedule && preparing && !baseFor && !loading && !loadError && (
        <details className="simple-details panel no-print">
          <summary>Mais opções</summary>
          <p>
            Se você quer copiar a escala deste próprio mês do Excel, crie a grade e ajuste os dias
            manualmente. Para continuar a sequência do mês anterior, use a geração normal.
          </p>
          <button className="btn ghost" onClick={() => setModal('base')}>
            Criar mês base manual
          </button>
        </details>
      )}
      {modal === 'base' && !schedule && canEdit && (
        <Dialog title="Usar este mês como base?" tag={periodName(target)} onClose={close}>
          <p>
            O rascunho começa sem considerar o mês anterior. Ajuste a grade para ficar igual à planilha e
            depois avance para o próximo mês.
          </p>
          <div className="modal-actions">
            <button className="btn ghost" onClick={close}>
              Cancelar
            </button>
            <button className="btn primary" onClick={() => generate('base')}>
              Criar mês base
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function ReviewRequestModal({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: (requesterName: string, reason: string, note: string) => Promise<void>;
}) {
  const [requesterName, setRequesterName] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit() {
    if (!requesterName.trim() || !reason.trim()) return;
    setSaving(true);
    try {
      await onConfirm(requesterName.trim(), reason.trim(), note.trim());
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <div className="modal-card compact">
        <div className="modal-header">
          <div>
            <span className="eyebrow">DESPUBLICAR PARA REVISÃO</span>
            <h3>Solicitar correção da escala</h3>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X />
          </button>
        </div>
        <div className="alert warning">
          A grade será mantida. O encarregado verá “Fazer revisão” e poderá corrigir e publicar novamente.
        </div>
        <label>
          Nome de quem está solicitando a revisão
          <input
            autoFocus
            value={requesterName}
            onChange={(e) => setRequesterName(e.target.value)}
            placeholder="Ex.: Maria — RH / Gerente"
          />
        </label>
        <label>
          Motivo da revisão
          <textarea
            rows={4}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Descreva os erros ou pontos que precisam ser corrigidos"
          />
        </label>
        <label>
          Observação complementar <small>(opcional)</small>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Orientações adicionais para o encarregado"
          />
        </label>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            className="btn review"
            onClick={submit}
            disabled={saving || !requesterName.trim() || !reason.trim()}
          >
            <Undo2 size={16} />
            {saving ? 'Enviando...' : 'Despublicar e enviar para revisão'}
          </button>
        </div>
      </div>
    </div>
  );
}

function SwapModal({
  employees,
  dates,
  entries,
  offCodes,
  onClose,
  onApply,
}: {
  employees: BootstrapData['employees'];
  dates: { day: number; iso: string }[];
  entries: ScheduleEntry[];
  offCodes: string[];
  onClose: () => void;
  onApply: (a: number, da: string, b: number, db: string) => Promise<void>;
}) {
  const [a, setA] = useState(employees[0]?.id ?? 0);
  const [b, setB] = useState(employees[1]?.id ?? employees[0]?.id ?? 0);
  const datesA = dates.filter((d) =>
    offCodes.includes(entries.find((e) => e.employee_id === a && e.date === d.iso)?.code ?? ''),
  );
  const datesB = dates.filter((d) =>
    offCodes.includes(entries.find((e) => e.employee_id === b && e.date === d.iso)?.code ?? ''),
  );
  const [da, setDa] = useState('');
  const [db, setDb] = useState('');
  useEffect(() => {
    setDa('');
  }, [a]);
  useEffect(() => {
    setDb('');
  }, [b]);
  return (
    <div className="modal-backdrop">
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <span className="eyebrow">TROCA ASSISTIDA</span>
            <h3>Trocar folgas</h3>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X />
          </button>
        </div>
        <div className="alert info">
          Escolha duas pessoas e uma folga de cada uma. A troca será conferida antes de salvar. Folgas de
          feriado ficam em Feriados.
        </div>
        <div className="form-grid two-cols">
          <label>
            Colaborador A
            <select value={a} onChange={(e) => setA(Number(e.target.value))}>
              {employees.map((e) => (
                <option value={e.id} key={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Folga A
            <select value={da} onChange={(e) => setDa(e.target.value)}>
              <option value="">Selecione...</option>
              {datesA.map((d) => (
                <option value={d.iso} key={d.iso}>
                  {shortDate(d.iso)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Colaborador B
            <select value={b} onChange={(e) => setB(Number(e.target.value))}>
              {employees.map((e) => (
                <option value={e.id} key={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Folga B
            <select value={db} onChange={(e) => setDb(e.target.value)}>
              <option value="">Selecione...</option>
              {datesB.map((d) => (
                <option value={d.iso} key={d.iso}>
                  {shortDate(d.iso)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn primary"
            disabled={!da || !db || a === b || da === db}
            onClick={() => onApply(a, da, b, db)}
          >
            <ArrowLeftRight size={16} />
            Validar e trocar
          </button>
        </div>
      </div>
    </div>
  );
}
