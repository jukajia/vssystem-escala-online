export const MINUTES_PER_DAY = 1440;

export function parseTime(value: string): number {
  const [h, m] = value.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function formatMinutes(total: number): string {
  const sign = total < 0 ? '-' : '';
  const value = Math.abs(Math.round(total));
  const h = Math.floor(value / 60);
  const m = value % 60;
  return `${sign}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatClock(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function normalizeEnd(start: number, end: number): number {
  return end <= start ? end + MINUTES_PER_DAY : end;
}

function overlap(a1: number, a2: number, b1: number, b2: number): number {
  return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
}

/** Minutos reais dentro da janela noturna configurada. */
export function nightRealMinutes(startAbs: number, endAbs: number, nightStartTime='22:00', nightEndTime='05:00'): number {
  if (endAbs <= startAbs) return 0;
  let total = 0;
  const ns = parseTime(nightStartTime);
  const ne = parseTime(nightEndTime);
  const overnight = ne <= ns;
  const startDay = Math.floor(startAbs / MINUTES_PER_DAY) - 1;
  const endDay = Math.floor(endAbs / MINUTES_PER_DAY) + 1;
  for (let day = startDay; day <= endDay; day += 1) {
    const windowStart = day * MINUTES_PER_DAY + ns;
    const windowEnd = day * MINUTES_PER_DAY + ne + (overnight ? MINUTES_PER_DAY : 0);
    total += overlap(startAbs, endAbs, windowStart, windowEnd);
  }
  return total;
}

/** Converte minutos reais em minutos computados usando a hora noturna configurada. */
export function creditedMinutes(startAbs: number, endAbs: number, nightStart='22:00', nightEnd='05:00', nightHourRealSeconds=3150): number {
  const real = Math.max(0, endAbs - startAbs);
  const night = nightRealMinutes(startAbs, endAbs, nightStart, nightEnd);
  const day = real - night;
  const realMinutesPerNightHour = Math.max(1, nightHourRealSeconds / 60);
  return day + night * (60 / realMinutesPerNightHour);
}

/** Encontra o primeiro minuto de relógio em que a carga computada desejada é atingida. */
export function endForCreditedMinutes(startAbs: number, targetCredit: number, nightStart='22:00', nightEnd='05:00', nightHourRealSeconds=3150): number {
  if (targetCredit <= 0) return startAbs;
  let low = startAbs;
  let high = startAbs + Math.ceil(targetCredit * 1.5) + 720;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (creditedMinutes(startAbs, mid, nightStart, nightEnd, nightHourRealSeconds) >= targetCredit) high = mid;
    else low = mid + 1;
  }
  return low;
}

export interface JourneySimulationInput {
  entry: string;
  breakStart: string;
  breakEnd: string;
  targetMinutes: number;
  extraMinutes: number;
  minBreak: number;
  maxBreak: number;
  maxExtra: number;
  maxContinuous: number;
  nightStart?: string;
  nightEnd?: string;
  nightHourRealSeconds?: number;
}

export interface JourneyAlert {
  type: 'error' | 'warning';
  title: string;
  detail: string;
}

export interface JourneySimulationResult {
  beforeBreakReal: number;
  beforeBreakCredit: number;
  breakMinutes: number;
  remainingCredit: number;
  exitWithoutExtra: number;
  exitWithExtra: number;
  afterBreakRealWithoutExtra: number;
  afterBreakRealWithExtra: number;
  totalRealWithoutExtra: number;
  totalCreditWithoutExtra: number;
  totalCreditWithExtra: number;
  nightRealWithoutExtra: number;
  nightRealWithExtra: number;
  alerts: JourneyAlert[];
}

export function simulateJourney(input: JourneySimulationInput): JourneySimulationResult {
  const nightStart=input.nightStart??'22:00', nightEnd=input.nightEnd??'05:00', nightSeconds=input.nightHourRealSeconds??3150;
  const entry = parseTime(input.entry);
  let breakStart = parseTime(input.breakStart);
  let breakEnd = parseTime(input.breakEnd);
  if (breakStart < entry) breakStart += MINUTES_PER_DAY;
  if (breakEnd <= breakStart) breakEnd += MINUTES_PER_DAY;

  const beforeBreakReal = breakStart - entry;
  const beforeBreakCredit = creditedMinutes(entry, breakStart,nightStart,nightEnd,nightSeconds);
  const breakMinutes = breakEnd - breakStart;
  const remainingCredit = Math.max(0, input.targetMinutes - beforeBreakCredit);
  const exitWithoutExtra = endForCreditedMinutes(breakEnd, remainingCredit,nightStart,nightEnd,nightSeconds);
  const exitWithExtra = endForCreditedMinutes(breakEnd, remainingCredit + input.extraMinutes,nightStart,nightEnd,nightSeconds);
  const afterBreakRealWithoutExtra = exitWithoutExtra - breakEnd;
  const afterBreakRealWithExtra = exitWithExtra - breakEnd;
  const totalRealWithoutExtra = beforeBreakReal + afterBreakRealWithoutExtra;
  const totalCreditWithoutExtra = beforeBreakCredit + creditedMinutes(breakEnd, exitWithoutExtra,nightStart,nightEnd,nightSeconds);
  const totalCreditWithExtra = beforeBreakCredit + creditedMinutes(breakEnd, exitWithExtra,nightStart,nightEnd,nightSeconds);
  const nightRealWithoutExtra = nightRealMinutes(entry, breakStart,nightStart,nightEnd) + nightRealMinutes(breakEnd, exitWithoutExtra,nightStart,nightEnd);
  const nightRealWithExtra = nightRealMinutes(entry, breakStart,nightStart,nightEnd) + nightRealMinutes(breakEnd, exitWithExtra,nightStart,nightEnd);

  const alerts: JourneyAlert[] = [];
  if (breakMinutes < input.minBreak) alerts.push({ type: 'error', title: 'Intervalo abaixo do mínimo', detail: `Intervalo ${formatMinutes(breakMinutes)}. Mínimo ${formatMinutes(input.minBreak)}.` });
  if (breakMinutes > input.maxBreak) alerts.push({ type: 'error', title: 'Intervalo acima do máximo', detail: `Intervalo ${formatMinutes(breakMinutes)}. Máximo ${formatMinutes(input.maxBreak)}.` });
  if (input.extraMinutes > input.maxExtra) alerts.push({ type: 'error', title: 'Hora extra acima do limite', detail: `Extra ${formatMinutes(input.extraMinutes)}. Limite ${formatMinutes(input.maxExtra)}.` });
  if (beforeBreakReal > input.maxContinuous) alerts.push({ type: 'error', title: 'Trabalho contínuo acima do limite', detail: `Período contínuo ${formatMinutes(beforeBreakReal)}. Limite ${formatMinutes(input.maxContinuous)}.` });
  if (afterBreakRealWithExtra > input.maxContinuous) alerts.push({ type: 'error', title: 'Trabalho contínuo acima do limite', detail: `Período contínuo ${formatMinutes(afterBreakRealWithExtra)} até a saída com extra. Limite ${formatMinutes(input.maxContinuous)}.` });
  if (input.extraMinutes >= input.maxExtra - 15 && input.extraMinutes <= input.maxExtra) alerts.push({ type: 'warning', title: 'Próximo do limite de extra', detail: `Restam ${formatMinutes(input.maxExtra - input.extraMinutes)} até o limite configurado.` });

  return { beforeBreakReal,beforeBreakCredit,breakMinutes,remainingCredit,exitWithoutExtra,exitWithExtra,afterBreakRealWithoutExtra,afterBreakRealWithExtra,totalRealWithoutExtra,totalCreditWithoutExtra,totalCreditWithExtra,nightRealWithoutExtra,nightRealWithExtra,alerts };
}

export function clockDuration(startTime: string, endTime: string): number {
  const start = parseTime(startTime);
  const end = normalizeEnd(start, parseTime(endTime));
  return end - start;
}
