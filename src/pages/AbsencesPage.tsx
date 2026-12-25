import { usePlan, shortDate } from '../guide/plan';
import { CalendarOff, Plus, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import type { Absence, AbsenceType, BootstrapData, Department, User } from '../types';

const TYPES: AbsenceType[] = [
  'Ferias',
  'Atestado',
  'Afastamento',
  'Licenca',
  'Treinamento',
  'Banco de Horas',
  'Outro',
];
const LABEL: Record<AbsenceType, string> = {
  Ferias: 'Férias',
  Atestado: 'Atestado',
  Afastamento: 'Afastamento',
  Licenca: 'Licença',
  Treinamento: 'Treinamento',
  'Banco de Horas': 'Banco de Horas',
  Outro: 'Outro',
};

export default function AbsencesPage({
  user,
  data,
  departments,
  refresh,
  notify,
  rhEditMode,
}: {
  user: User;
  data: BootstrapData;
  departments: Department[];
  refresh: () => Promise<void>;
  notify: (s: string) => void;
  rhEditMode: boolean;
}) {
  const {
    target: { departmentId, month, year },
    change,
    baseFor,
    returning,
    visit,
  } = usePlan();
  const [editing, setEditing] = useState<Partial<Absence> | null>(null);
  const canEdit = data.billing?.can_write !== false && (user.role === 'admin' || user.role === 'encarregado' || (user.role === 'rh' && rhEditMode));
  const employees = useMemo(
    () => data.employees.filter((e) => e.active && e.department_id === departmentId),
    [data.employees, departmentId],
  );
  const items = useMemo(
    () =>
      data.absences
        .filter((a) => employees.some((e) => e.id === a.employee_id))
        .sort((a, b) => b.start_date.localeCompare(a.start_date)),
    [data.absences, employees],
  );
  function create() {
    const first = employees[0];
    if (!first) {
      notify('Cadastre um colaborador neste setor primeiro.');
      return;
    }
    const now = new Date();
    const today =
      returning && (month !== now.getMonth() + 1 || year !== now.getFullYear())
        ? [year, String(month).padStart(2, '0'), '01'].join('-')
        : [
            now.getFullYear(),
            String(now.getMonth() + 1).padStart(2, '0'),
            String(now.getDate()).padStart(2, '0'),
          ].join('-');
    setEditing({
      employee_id: first.id,
      start_date: today,
      end_date: today,
      absence_type: 'Ferias',
      note: '',
      active: true,
    });
  }
  async function save() {
    if (!editing?.employee_id || !editing.start_date || !editing.end_date)
      return notify('Preencha colaborador e período.');
    if (editing.end_date < editing.start_date) return notify('Data final não pode ser anterior à inicial.');
    try {
      await api.saveAbsence(editing);
    } catch {
      notify('Falha ao salvar a ausência. Confira a conexão.');
      return;
    }
    setEditing(null);
    await refresh();
    notify('Férias/ausência salva.');
  }
  async function remove(id: number) {
    if (!window.confirm('Remover este lançamento?')) return;
    await api.deleteAbsence(id);
    await refresh();
    notify('Lançamento removido.');
  }
  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <span className="eyebrow">DISPONIBILIDADE</span>
          <h1>Férias e ausências</h1>
          <p>Registre as datas antes de gerar. Se a escala já existe, confira os dias afetados na grade.</p>
        </div>
        {canEdit && !employees.length && (
          <button className="btn primary" onClick={() => visit('employees')}>
            Cadastrar equipe
          </button>
        )}
        {canEdit && employees.length > 0 && (
          <button className="btn primary" onClick={create}>
            <Plus size={17} />
            Registrar ausência
          </button>
        )}
      </div>
      {user.role === 'rh' && !rhEditMode && (
        <div className="alert warning">
          RH está em modo visualização. Ative o modo edição para alterar períodos.
        </div>
      )}
      <div className="toolbar">
        <label>
          Setor
          <select
            disabled={!!baseFor || departments.length === 1}
            value={departmentId}
            onChange={(e) => change({ departmentId: +e.target.value, job: '' })}
          >
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <section className="panel">
        <div className="panel-title">
          <div>
            <span className="eyebrow">AGENDA</span>
            <h3>Períodos cadastrados</h3>
          </div>
          <CalendarOff />
        </div>
        {items.length === 0 ? (
          <div className="empty-state">Nenhuma ausência cadastrada neste setor.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Colaborador</th>
                  <th>Tipo</th>
                  <th>Início</th>
                  <th>Fim</th>
                  <th>Observação</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {items.map((a) => {
                  const e = data.employees.find((x) => x.id === a.employee_id);
                  return (
                    <tr key={a.id} onDoubleClick={() => canEdit && setEditing(a)}>
                      <td>
                        <strong>{e?.name ?? '—'}</strong>
                      </td>
                      <td>{LABEL[a.absence_type as AbsenceType]}</td>
                      <td>{shortDate(a.start_date)}</td>
                      <td>{shortDate(a.end_date)}</td>
                      <td>{a.note || '—'}</td>
                      <td>
                        {canEdit && (
                          <>
                            <button className="link-btn" onClick={() => setEditing({ ...a })}>
                              Editar
                            </button>
                            <button className="icon-btn danger" title="Excluir" onClick={() => remove(a.id)}>
                              <Trash2 size={16} />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {editing && (
        <div className="modal-backdrop">
          <div className="modal-card compact">
            <div className="modal-header">
              <div>
                <span className="eyebrow">PERÍODO</span>
                <h3>Férias / Ausência</h3>
              </div>
              <button className="icon-btn" onClick={() => setEditing(null)}>
                <X />
              </button>
            </div>
            <label>
              Colaborador
              <select
                value={editing.employee_id ?? ''}
                onChange={(e) => setEditing({ ...editing, employee_id: Number(e.target.value) })}
              >
                {employees.map((e) => (
                  <option value={e.id} key={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tipo
              <select
                value={editing.absence_type ?? 'Ferias'}
                onChange={(e) => setEditing({ ...editing, absence_type: e.target.value as AbsenceType })}
              >
                {TYPES.map((t) => (
                  <option value={t} key={t}>
                    {LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            <div className="form-grid two">
              <label>
                Início
                <input
                  type="date"
                  value={editing.start_date ?? ''}
                  onChange={(e) => setEditing({ ...editing, start_date: e.target.value })}
                />
              </label>
              <label>
                Fim
                <input
                  type="date"
                  value={editing.end_date ?? ''}
                  onChange={(e) => setEditing({ ...editing, end_date: e.target.value })}
                />
              </label>
            </div>
            <label>
              Observação
              <textarea
                rows={3}
                value={editing.note ?? ''}
                onChange={(e) => setEditing({ ...editing, note: e.target.value })}
              />
            </label>
            <div className="modal-actions">
              <button className="btn ghost" onClick={() => setEditing(null)}>
                Cancelar
              </button>
              <button className="btn primary" onClick={save}>
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
