import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, CalendarCheck, Check, CheckCircle2, ChevronLeft, Search, X } from 'lucide-react';
import { accessibleCode, categorySymbol, useVisual } from '../lib/accessibility';
import { scheduleCodes } from '../lib/config';
import type { AppSettings } from '../types';
import { usePlan } from './plan';

export function Dialog({
  title,
  tag,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  tag: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={'guide-dialog modal-card ' + (wide ? 'roomy' : '')}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="modal-header">
        <div>
          <span className="eyebrow">{tag}</span>
          <h2 id={id}>{title}</h2>
        </div>
        <button className="icon-btn" type="button" aria-label="Fechar" onClick={onClose}>
          <X size={19} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

const weekdays = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
export function WeekExample({ pick, selected = 2 }: { pick?: (i: number) => void; selected?: number }) {
  return (
    <div className="week-example">
      {weekdays.map((day, i) => {
        const off = i === 6 || i === selected;
        const contents = (
          <>
            <span>{day}</span>
            <strong>{off ? 'Folga' : '07:00'}</strong>
          </>
        );
        return pick ? (
          <button
            key={day}
            disabled={i === 6}
            className={off ? 'off' : ''}
            aria-pressed={off}
            onClick={() => pick(i)}
            aria-label={day + (off ? ', folga' : ', trabalha às 7h')}
          >
            {contents}
          </button>
        ) : (
          <div className={off ? 'off' : ''} key={day}>
            {contents}
          </div>
        );
      })}
    </div>
  );
}

export function Guide({
  initial,
  settings,
  close,
}: {
  initial: number;
  settings: AppSettings;
  close: () => void;
}) {
  const [step, setStep] = useState(initial);
  const { canEdit, showGuide, guided } = usePlan();
  const visual=useVisual();
  const [selected, setSelected] = useState(-1);
  const [query, setQuery] = useState('');
  const training = step === 1;
  const labels = ['Primeiros passos', 'Praticar 5x2', 'Siglas'];
  const match = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const codes = scheduleCodes(settings).filter(
    (c) => c.active && match([c.code, c.label, c.description].join(' ')).includes(match(query.trim())),
  ).map(c=>accessibleCode(c,visual.mode));
  return (
    <Dialog tag="Guia rápido" title={labels[step]} onClose={close}>
      <div className="segmented guide-nav">
        {labels.map((l, i) => (
          <button key={l} aria-pressed={step === i} onClick={() => setStep(i)}>
            {l}
          </button>
        ))}
      </div>
      {step === 0 && (
        <ol className="walkthrough">
          {(canEdit
            ? [
                [
                  'Confira sua equipe',
                  'Escolha o setor e o mês. Em Colaboradores, confira o turno e o tipo de escala de cada pessoa.',
                ],
                [
                  'Gere um rascunho',
                  'Confira férias e feriados. Se já usa Excel, você pode registrar o mês anterior para continuar os domingos.',
                ],
                [
                  'Revise a grade',
                  'Clique em um dia para mudar o horário ou a folga. Confira os totais e os avisos. As alterações são salvas automaticamente.',
                ],
                [
                  'Publique quando estiver pronto',
                  'Confira o setor inteiro antes de confirmar. Só depois da confirmação a escala se torna oficial.',
                ],
              ]
            : [
                ['Escolha o setor e o mês', 'Em Início, veja se já há uma escala e se ela foi publicada.'],
                [
                  'Abra a escala',
                  'Use o filtro de função para ver parte da equipe ou selecione todas as funções.',
                ],
                [
                  'Confira a grade',
                  'O número sobre a data indica quantas pessoas trabalham nesse dia. Use a visão semanal para ampliar a leitura.',
                ],
                [
                  'Consulte as siglas e os arquivos',
                  'Abra Siglas para entender as folgas. O PDF e o Excel seguem o filtro de função.',
                ],
              ]
          ).map(([title, note], i) => (
            <li key={title}>
              <b>{i + 1}</b>
              <div>
                <strong>{title}</strong>
                <p>{note}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {training && (
        <div className="exercise">
          <h3>Uma semana de exemplo</h3>
          <p>
            Na escala 5x2, são cinco dias de trabalho e dois de folga. Aqui, o domingo já é uma folga. Escolha
            outro dia para a segunda folga.
          </p>
          <WeekExample selected={selected} pick={setSelected} />
          <div role="status" className={selected < 0 ? 'note-box' : 'success-box'}>
            {selected < 0 ? (
              '6 dias de trabalho e 1 folga. Escolha um dia com horário.'
            ) : (
              <>
                <CheckCircle2 size={21} />
                <span>5 dias de trabalho e 2 folgas. Experimente mudar o dia.</span>
              </>
            )}
          </div>
          <p className="footnote">
            Este exercício é fictício e não grava nada. Na escala da loja, confira também os horários, os
            descansos e a quantidade de pessoas por dia.
          </p>
        </div>
      )}
      {step === 2 && (
        <>
          <div className="find-code">
            <Search size={17} />
            <input
              aria-label="Buscar sigla"
              placeholder="Buscar sigla ou significado"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="code-list">
            {codes.map((c) => (
              <div key={c.key}>
                <span style={{ background: c.color, color: c.text_color }}>{(visual.icons||visual.mode!=='standard')&&<span aria-hidden="true">{categorySymbol[c.kind]} </span>}{c.code}</span>
                <div>
                  <b>{c.label}</b>
                  <p>{c.description}</p>
                </div>
              </div>
            ))}
            {!codes.length && <p>Nenhuma sigla encontrada. Tente outro termo.</p>}
          </div>
        </>
      )}
      <div className="modal-actions">
        {step > 0 ? (
          <button className="btn ghost" onClick={() => setStep(step - 1)}>
            <ChevronLeft size={16} /> Voltar
          </button>
        ) : (
          <button className="btn ghost" onClick={close}>
            Agora não
          </button>
        )}
        {step < 2 ? (
          <button className="btn primary" onClick={() => setStep(step + 1)}>
            {training ? 'Ver siglas' : 'Começar exercício'} <ArrowRight size={16} />
          </button>
        ) : (
          <button
            className="btn primary"
            onClick={() => {
              if (guided) showGuide(false);
              close();
            }}
          >
            <Check size={16} /> Concluir guia
          </button>
        )}
      </div>
    </Dialog>
  );
}

export function ExampleCard() {
  const { help, showGuide } = usePlan();
  return (
    <section className="panel example-card">
      <div className="line-between">
        <span className="eyebrow">
          <CalendarCheck size={16} /> Primeiros passos
        </span>
        <button className="link-btn" onClick={() => showGuide(false)}>
          Ocultar dicas
        </button>
      </div>
      <h2>Como ler o 5x2</h2>
      <p>Neste exemplo, a pessoa trabalha cinco dias e folga na quarta e no domingo.</p>
      <WeekExample />
      <button className="btn ghost" onClick={() => help(1)}>
        Praticar sem salvar <ArrowRight size={16} />
      </button>
    </section>
  );
}
