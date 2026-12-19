import { useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  CalendarOff,
  Check,
  ChevronRight,
  FileSpreadsheet,
  ShieldCheck,
  UsersRound,
} from 'lucide-react';
import type { AppSettings, BootstrapData, Employee, GenerationIssue, Schedule } from '../types';
import { Dialog } from './Guide';
import { incomplete, offset, people, periodName, shortDate, usePlan } from './plan';

export function Prepare({
  data,
  employees,
  previous,
  generate,
  disabled,
}: {
  data: BootstrapData;
  employees: Employee[];
  previous: Schedule | null;
  generate: () => void;
  disabled: boolean;
}) {
  const { target, visit, baseFor, startBase, finishBase } = usePlan();
  const { year, month, job } = target;
  const prefix = year + '-' + String(month).padStart(2, '0') + '-';
  const end = prefix + new Date(year, month, 0).getDate();
  const ids = new Set(employees.map((e) => e.id));
  const periods = data.absences.filter(
    (a) => a.active && ids.has(a.employee_id) && a.start_date <= end && a.end_date >= prefix + '01',
  );
  const holidays = data.holidays.filter((h) => h.active && h.date.startsWith(prefix));
  const todos = employees.filter(incomplete);
  const prior = periodName(offset(target, -1));
  const known = new Set(previous?.entries.map((e) => e.employee_id));
  const linked = employees.filter((e) => known.has(e.id)).length;
  return (
    <section className="panel prep">
      <div className="prep-head">
        <div>
          <h2>{baseFor ? 'Reproduza o mês que já está no Excel' : 'Confira antes de gerar'}</h2>
          <p>
            {baseFor
              ? 'Crie a grade e ajuste os dias para ficarem iguais aos da planilha. O preenchimento é manual, sem envio de arquivo.'
              : 'A primeira versão fica salva como rascunho. Você poderá mudar os dias antes de publicar.'}
          </p>
        </div>
        <button className="btn primary" disabled={disabled} onClick={generate}>
          {baseFor ? 'Criar mês base' : job ? 'Gerar rascunho da função' : 'Gerar rascunho'}
          <ArrowRight size={17} />
        </button>
      </div>
      <div className="prep-cards">
        <button onClick={() => visit('employees')}>
          <UsersRound />
          <b>{people(employees.length)}</b>
          <span>{todos.length ? todos.length + ' com cadastro incompleto' : 'Conferir equipe e turnos'}</span>
          <ChevronRight />
        </button>
        <button onClick={() => visit('absences')}>
          <CalendarOff />
          <b>Férias e ausências</b>
          <span>
            {periods.length === 0
              ? 'Nenhuma neste mês'
              : periods.length === 1
                ? '1 período registrado'
                : periods.length + ' períodos registrados'}
          </span>
          <ChevronRight />
        </button>
        <button onClick={() => visit('settings')}>
          <CalendarDays />
          <b>Feriados</b>
          <span>
            {!holidays.length
              ? 'Nenhum neste mês'
              : holidays.map((h) => shortDate(h.date).slice(0, 5) + ' · ' + h.name).join(', ')}
          </span>
          <ChevronRight />
        </button>
      </div>
      {!!todos.length && (
        <p className="inline-warning">
          Confira o sexo e o turno de{' '}
          {todos
            .slice(0, 3)
            .map((e) => e.name)
            .join(', ')}
          {todos.length > 3 ? ' e mais ' + (todos.length - 3) : ''}. Você ainda pode gerar um rascunho.
        </p>
      )}
      {baseFor ? (
        <button className="link-btn" onClick={finishBase}>
          Voltar para {periodName(baseFor)} sem criar o mês base
        </button>
      ) : previous ? (
        <div className="past">
          <ShieldCheck />
          <span>
            Encontramos a escala de <b>{prior}</b>. O sistema vai considerar o histórico de {linked} de{' '}
            {employees.length} pessoas para os domingos e descansos.
          </span>
          {linked < employees.length && (
            <button className="link-btn" onClick={startBase}>
              Conferir mês anterior
            </button>
          )}
        </div>
      ) : (
        <div className="past">
          <FileSpreadsheet />
          <div>
            <b>Já tem a escala de {prior} no Excel?</b>
            <p>
              Registre esse mês para continuar a sequência de domingos. Se estiver começando do zero, use o
              botão de gerar rascunho.
            </p>
          </div>
          <button className="btn ghost" onClick={startBase}>
            Usar mês anterior
          </button>
        </div>
      )}
    </section>
  );
}

export const blocks = (i: GenerationIssue, s: AppSettings) =>
  i.severity === 'critical' &&
  (i.message.startsWith('Cobertura') ? s.block_coverage_on_publish : s.block_legal_violations);
function hint(i: GenerationIssue) {
  if (i.message.includes('5x2')) return 'Use a visão semanal para conferir os sete dias.';
  if (i.message.includes('sem horário')) return 'Escolha o horário de trabalho no dia indicado.';
  if (i.message.startsWith('Cobertura'))
    return 'Confira quem está de folga nesse dia e se há pessoas suficientes no turno.';
  if (i.message.includes('domingo'))
    return 'Confira a sequência dos domingos, inclusive no fim do mês anterior.';
  if (i.message.includes('folga fixa')) return 'Compare o dia com a folga fixa no cadastro.';
  if (i.message.includes('consecutivos')) return 'Confira os dias anteriores e ajuste uma folga.';
  if (i.message.includes('descanso')) return 'Compare o fim do último turno com a entrada seguinte.';
  return 'Confira a grade antes de continuar.';
}
export function CheckDialog({
  data,
  team,
  missing,
  schedule,
  issues,
  allowException,
  publish,
  close,
  locate,
  busy,
  inspectOnly,
}: {
  data: BootstrapData;
  team: Employee[];
  missing: Employee[];
  schedule: Schedule;
  issues: GenerationIssue[];
  allowException: boolean;
  publish: (reason: string) => void;
  close: () => void;
  locate: (i: GenerationIssue) => void;
  busy: boolean;
  inspectOnly: boolean;
}) {
  const { target, departments, visit } = usePlan();
  const [reason, setReason] = useState('');
  const errors = issues.filter((i) => blocks(i, data.settings));
  const others = issues.filter((i) => !blocks(i, data.settings));
  const todos = team.filter(incomplete);
  const needsReason = errors.length > 0 && allowException;
  const canConfirm = !inspectOnly && team.length > 0 && !missing.length && (!errors.length || needsReason);
  const title = inspectOnly
    ? 'Conferir a escala'
    : missing.length
      ? 'Complete o setor antes de publicar'
      : errors.length
        ? 'Confira os impedimentos'
        : 'Confirmar publicação';
  return (
    <Dialog title={title} tag={periodName(target)} onClose={close} wide>
      {!inspectOnly && <div className="confirm-step">4 · Publicar</div>}
      <p className="scope">
        <b>{departments.find((d) => d.id === target.departmentId)?.name}</b> · {people(team.length)} · Todas
        as funções
      </p>
      {target.job && (
        <p>A conferência e a publicação incluem o setor inteiro, mesmo com o filtro de função.</p>
      )}
      {!!missing.length && (
        <div className="inline-warning">
          Faltam dias para {people(missing.length)}.{' '}
          {missing.map((e) => e.name + ' (' + (e.job_title || 'sem função') + ')').join(', ')}. Volte à grade
          e gere os dias que faltam.
        </div>
      )}
      {!!todos.length && (
        <div className="inline-warning">
          Confira o sexo e o turno de {todos.map((e) => e.name).join(', ')}.{' '}
          <button className="link-btn" onClick={() => visit('employees')}>
            Abrir cadastros
          </button>
        </div>
      )}
      {issues.length === 0 && !missing.length && (
        <div className="success-box">
          <Check size={20} />
          Nenhum impedimento encontrado nas verificações da escala.
        </div>
      )}
      {issues.length > 0 && (
        <>
          <h3>
            {errors.length} {errors.length === 1 ? 'impedimento' : 'impedimentos'} · {others.length}{' '}
            {others.length === 1 ? 'aviso' : 'avisos'}
          </h3>
          <div className="review-list">
            {[...errors, ...others].map((item, index) => (
              <div key={index} className={blocks(item, data.settings) ? 'stop' : ''}>
                <div>
                  <b>
                    {blocks(item, data.settings) ? 'Impede publicar' : 'Confira'}
                    {item.date ? ' · ' + shortDate(item.date) : ''}
                  </b>
                  <p>
                    {item.message.replace(
                      /Cobertura abaixo do mínimo: (\d+)\/(\d+)/,
                      'Pessoas escaladas abaixo do mínimo ($1 de $2)',
                    )}
                  </p>
                  <small>{hint(item)}</small>
                </div>
                {item.date && (
                  <button className="btn ghost" onClick={() => locate(item)}>
                    Ver dia
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      {canConfirm && (
        <>
          <p>Ao confirmar, esta será a escala oficial de todo o setor para {periodName(target)}.</p>
          {needsReason && (
            <label>
              Justificativa para publicar com impedimentos
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Informe o motivo da exceção"
              />
            </label>
          )}
        </>
      )}
      <div className="modal-actions">
        <button className="btn ghost" onClick={close} disabled={busy}>
          Voltar à grade
        </button>
        {canConfirm && (
          <button
            disabled={busy || (needsReason && !reason.trim())}
            className="btn primary"
            onClick={() => publish(reason.trim())}
          >
            {busy
              ? 'Publicando…'
              : schedule.status === 'revisao'
                ? 'Concluir revisão e publicar'
                : 'Confirmar publicação'}
          </button>
        )}
      </div>
    </Dialog>
  );
}
