import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  CalendarOff,
  ChevronRight,
  Clock3,
  PartyPopper,
  UsersRound,
  BookOpen,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import type { BootstrapData, Department, Schedule, User } from '../types';
import { api } from '../lib/api';
import { ExampleCard } from '../guide/Guide';
import {
  incomplete,
  missingTeam,
  people,
  PeriodPicker,
  periodName,
  Progress,
  statusText,
  usePlan,
  type Visit,
} from '../guide/plan';

export default function DashboardPage({
  user,
  data,
  departments,
}: {
  user: User;
  data: BootstrapData;
  departments: Department[];
}) {
  const { target, go, visit, guided, help, showGuide, canEdit, change } = usePlan();
  const { departmentId, year, month } = target;
  const id = [departmentId, year, month].join('/');
  const [loaded, setLoaded] = useState<{ id: string; value: Schedule | null; error?: boolean } | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!departmentId) return;
    let live = true;
    api
      .loadSchedule(departmentId, year, month)
      .then((value) => {
        if (live) setLoaded({ id, value });
      })
      .catch(() => {
        if (live) setLoaded({ id, value: null, error: true });
      });
    return () => {
      live = false;
    };
  }, [id, departmentId, year, month, retry, data]);
  const team = data.employees.filter((e) => e.active && e.department_id === departmentId);
  const todo = team.filter(incomplete).length;
  const selected = departments.find((d) => d.id === departmentId);
  const waiting = loaded?.id !== id;
  const failed = !waiting && loaded?.error;
  const schedule = waiting ? null : (loaded?.value ?? null);
  const partial = schedule && missingTeam(schedule, team).length > 0;
  const review = schedule?.status === 'revisao';
  const published = schedule?.status === 'publicada';
  const edited = schedule?.status === 'alterada';
  const needTeam = canEdit && !team.length && !schedule;
  const step = needTeam ? 0 : !schedule || partial ? 1 : published ? 4 : edited ? 3 : 2;
  const label = statusText(schedule, !!partial);
  const title = !selected
    ? 'Nenhum setor disponível'
    : waiting
      ? 'Buscando sua escala…'
      : failed
        ? 'Não foi possível consultar a escala'
        : !canEdit
          ? schedule
            ? label
            : 'Nenhuma escala neste mês'
          : review
            ? 'Sua escala voltou para revisão'
            : needTeam
              ? 'Comece pela sua equipe'
              : published
                ? 'Escala publicada'
                : edited
                  ? 'Confira as alterações'
                  : partial
                    ? 'Complete a escala do setor'
                    : schedule
                      ? 'Continue seu rascunho'
                      : 'Vamos montar a escala?';
  const note = !selected
    ? 'Peça ao administrador que confira seu acesso.'
    : waiting
      ? 'Aguarde um instante.'
      : failed
        ? 'Confira a conexão com a unidade e tente novamente.'
        : review
          ? schedule?.review_reason || 'Abra a escala e leia a solicitação de revisão.'
          : !canEdit
            ? user.role === 'rh'
              ? 'Para fazer mudanças, use “Ativar modo edição” no topo da tela.'
              : 'Você pode consultar os horários, as folgas e os arquivos da equipe.'
            : needTeam
              ? 'Cadastre quem trabalha neste setor. O sistema usa o turno e a escala de cada pessoa.'
              : published
                ? 'Consulte os horários ou baixe a escala para a equipe.'
                : edited
                  ? 'A escala foi alterada depois da publicação. Confira a grade antes de publicar novamente.'
                  : partial
                    ? 'Ainda faltam dias ou pessoas. Abra a escala para ver quem ficou de fora.'
                    : schedule
                      ? 'Confira os horários e as folgas antes de publicar. O trabalho salvo já está na grade.'
                      : 'Confira a equipe e gere uma primeira versão. Você poderá ajustar os dias antes de publicar.';
  const action = failed
    ? 'Tentar de novo'
    : !canEdit
      ? 'Consultar escala'
      : needTeam
        ? 'Cadastrar equipe'
        : review
          ? 'Fazer revisão'
          : published
            ? 'Abrir escala'
            : schedule
              ? 'Continuar escala'
              : 'Preparar escala';
  const prefix = year + '-' + String(month).padStart(2, '0') + '-';
  const last = prefix + new Date(year, month, 0).getDate();
  const absences = data.absences.filter(
    (a) =>
      a.active &&
      a.start_date <= last &&
      a.end_date >= prefix + '01' &&
      team.some((e) => e.id === a.employee_id),
  ).length;
  const holidays = data.holidays.filter((h) => h.active && h.date.startsWith(prefix)).length;
  const quick: [Visit, LucideIcon, string, string][] = [
    [
      'employees',
      UsersRound,
      'Colaboradores',
      people(team.length) + (todo ? ' · ' + todo + ' a revisar' : ''),
    ],
    [
      'absences',
      CalendarOff,
      'Férias e ausências',
      absences === 0
        ? 'Sem registros no mês'
        : absences === 1
          ? '1 período registrado'
          : absences + ' períodos registrados',
    ],
    [
      'settings',
      PartyPopper,
      'Feriados',
      holidays === 0
        ? 'Sem feriados no mês'
        : holidays === 1
          ? '1 feriado no mês'
          : holidays + ' feriados no mês',
    ],
  ];
  const s = data.settings;
  const time = (n: number) => Math.floor(n / 60) + 'h' + (n % 60 ? String(n % 60).padStart(2, '0') : '');
  return (
    <div className="page-stack home">
      <div className="page-heading">
        <div>
          <h1>{canEdit ? 'Planejar a escala' : 'Consultar escalas'}</h1>
          <p>
            {departments.length > 1
              ? 'Escolha o setor e o mês para começar.'
              : 'Escolha o mês que deseja abrir.'}
          </p>
        </div>
        {!guided && (
          <button className="link-btn" onClick={() => showGuide(true)}>
            <BookOpen size={16} />
            Mostrar dicas
          </button>
        )}
      </div>
      <section className="panel launch">
        <PeriodPicker />
        <div className={'next-task ' + (review ? 'revision' : '')} aria-live="polite">
          <div className="task-icon">
            <CalendarDays size={30} />
          </div>
          <div className="task-copy">
            <span className="eyebrow">
              {selected?.name} · {periodName(target)}
            </span>
            <h2>{title}</h2>
            <p>{note}</p>
          </div>
          {selected && !waiting && (
            <button
              className="btn primary"
              onClick={() => {
                if (failed) {
                  setLoaded(null);
                  setRetry((r) => r + 1);
                } else if (needTeam) visit('employees');
                else go('schedule');
              }}
            >
              {action}
              <ArrowRight size={18} />
            </button>
          )}
        </div>
        {canEdit && selected && !waiting && !failed && <Progress step={step} />}
      </section>
      <div className="home-grid">
        <section className="panel shortcuts">
          <h2>{canEdit && !schedule ? 'Antes de gerar' : 'Dados do mês'}</h2>
          {quick.map(([key, Icon, name, count]) => (
            <button key={key} onClick={() => visit(key)}>
              <Icon size={20} />
              <span>{name}</span>
              <small>{count}</small>
              <ChevronRight size={17} />
            </button>
          ))}
        </section>
        {guided ? (
          <ExampleCard />
        ) : (
          <section className="panel example-card">
            <span className="eyebrow">
              <Clock3 size={16} /> Na prática
            </span>
            <h2>Precisa de ajuda?</h2>
            <p>Consulte as siglas da sua loja ou pratique o 5x2 com uma semana de exemplo.</p>
            <div className="button-row">
              <button className="btn ghost" onClick={() => help(2)}>
                Ver siglas
              </button>
              <button className="btn ghost" onClick={() => help(1)}>
                Praticar 5x2
              </button>
            </div>
          </section>
        )}
      </div>
      {departments.length > 1 && (
        <details className="panel simple-details">
          <summary>Equipe por setor</summary>
          <div className="department-list">
            {departments.map((d) => (
              <div className="department-row" key={d.id}>
                <strong>{d.name}</strong>
                <span>
                  {people(data.employees.filter((e) => e.active && e.department_id === d.id).length)}
                </span>
                <button
                  className="link-btn"
                  onClick={() => {
                    change({ departmentId: d.id, job: '' });
                    go('schedule');
                  }}
                >
                  Abrir escala <ChevronRight size={16} />
                </button>
              </div>
            ))}
          </div>
        </details>
      )}
      <details className="panel simple-details">
        <summary>
          <ShieldCheck size={17} /> Regras da unidade <span>{s.legal_profile_status}</span>
        </summary>
        <p>{s.legal_profile_name}</p>
        <div className="rule-list">
          <div>
            <span>Intervalo durante o turno</span>
            <strong>
              {s.min_break_minutes} a {s.max_break_minutes} min
            </strong>
          </div>
          <div>
            <span>Tempo extra máximo</span>
            <strong>{s.max_extra_minutes} min</strong>
          </div>
          <div>
            <span>Trabalho contínuo</span>
            <strong>{time(s.max_continuous_minutes)}</strong>
          </div>
          <div>
            <span>Descanso entre jornadas</span>
            <strong>
              {time(s.min_intershift_minutes)} + {s.safety_margin_minutes} min de margem
            </strong>
          </div>
          <div>
            <span>Descanso semanal</span>
            <strong>{time(s.weekly_rest_minutes)}</strong>
          </div>
        </div>
      </details>
    </div>
  );
}
