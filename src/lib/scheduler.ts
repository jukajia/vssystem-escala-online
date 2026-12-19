import { fixedDays,preferredDays,weeklyRestPredicate,weeklyLimit } from './daysOff';
import type { Absence, AppSettings, CoverageRule, Employee, FocusDay, GenerationIssue, GenerationResult, Holiday, HolidayCompensation, Schedule, ScheduleEntry, ShiftTemplate } from '../types';
import { parseTime, normalizeEnd } from './time';
import { codeFor, focusWeight, restCodes, workCodes } from './config';

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function mondayWeekday(d: Date): number {
  const js = d.getDay();
  return js === 0 ? 7 : js;
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function focusForDate(focus: FocusDay[], departmentId: number, date: string, weekday: number): FocusDay | undefined {
  const exactSpecific = focus.find(f => f.active && f.department_id === departmentId && f.date === date);
  if (exactSpecific) return exactSpecific;
  const exactGlobal = focus.find(f => f.active && f.department_id == null && f.date === date);
  if (exactGlobal) return exactGlobal;
  const recurrentSpecific = focus.find(f => f.active && f.department_id === departmentId && f.date == null && f.weekday === weekday);
  if (recurrentSpecific) return recurrentSpecific;
  return focus.find(f => f.active && f.department_id == null && f.date == null && f.weekday === weekday);
}

function holidayForDate(holidays: Holiday[], date: string): Holiday | undefined {
  return holidays.find(h => h.active && h.date === date);
}

function absenceForDate(absences: Absence[], employeeId: number, date: string): Absence | undefined {
  return absences.find(a => a.active && a.employee_id === employeeId && date >= a.start_date && date <= a.end_date);
}

function absenceCode(absence: Absence, settings: AppSettings): string {
  const codes: Record<Absence['absence_type'], string> = {
    Ferias: codeFor(settings,'vacation','FR'), Atestado: codeFor(settings,'sick_note','AT'), Afastamento: codeFor(settings,'leave','AF'), Licenca: codeFor(settings,'license','LIC'), Treinamento: codeFor(settings,'training','TRN'), 'Banco de Horas': codeFor(settings,'bank_off','FB'), Outro: codeFor(settings,'granted_off','FC')
  };
  return codes[absence.absence_type] ?? codeFor(settings,'granted_off','FC');
}

function eveHolidayLevel(holidays: Holiday[], date: Date): string | null {
  const tomorrow = new Date(date); tomorrow.setDate(tomorrow.getDate() + 1);
  const iso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  return holidays.find(h => h.active && h.date === iso && h.eve_focus_level)?.eve_focus_level ?? null;
}

function offPerWeek(type: Employee['schedule_type']): number {
  if (type === '4x3') return 3;
  if (type === '6x1') return 1;
  if (type === '12x36') return 3;
  return 2;
}

function isValidShift(shift: ShiftTemplate): boolean {
  if (!shift.active) return false;
  const start = parseTime(shift.start_time);
  const end = normalizeEnd(start, parseTime(shift.end_time));
  const rawNet = end - start - shift.break_minutes;
  return rawNet > 0 && Math.abs(rawNet - shift.target_minutes) <= 1;
}

function chooseShift(
  employee: Employee,
  date: Date,
  shifts: ShiftTemplate[],
  previousWork: { date: Date; shift: ShiftTemplate } | null,
  settings: AppSettings,
  index: number,
  desiredCategory?: string | null
): ShiftTemplate | null {
  const isSunday = mondayWeekday(date) === 7;
  const baseCandidates = shifts.filter(s => isValidShift(s) && (isSunday ? s.category === 'domingo' : s.category !== 'domingo'));
  const desired = desiredCategory ? baseCandidates.filter(s => s.category === desiredCategory) : [];
  const candidates = desired.length ? [...desired, ...baseCandidates.filter(s => s.category !== desiredCategory)] : baseCandidates;
  if (!candidates.length) return null;

  const defaultShift = candidates.find(s => s.id === employee.default_shift_id);
  const ordered = defaultShift ? [defaultShift, ...candidates.filter(s => s.id !== defaultShift.id)] : [...candidates.slice(index % candidates.length), ...candidates.slice(0, index % candidates.length)];

  for (const shift of ordered) {
    if (!previousWork) return shift;
    const prevStart = parseTime(previousWork.shift.start_time);
    const prevEndMin = normalizeEnd(prevStart, parseTime(previousWork.shift.end_time));
    const prevEnd = new Date(previousWork.date);
    prevEnd.setMinutes(prevEnd.getMinutes() + prevEndMin);
    const nextStart = new Date(date);
    nextStart.setMinutes(nextStart.getMinutes() + parseTime(shift.start_time));
    const rest = (nextStart.getTime() - prevEnd.getTime()) / 60000;
    const calendarGap = Math.round((date.getTime() - previousWork.date.getTime()) / 86400000);
    const required = calendarGap > 1 ? settings.weekly_rest_minutes + settings.safety_margin_minutes : settings.min_intershift_minutes + settings.safety_margin_minutes;
    if (rest >= required) return shift;
  }
  return ordered[0];
}

function minimumHeadcountForWeekday(coverage: CoverageRule[], departmentId: number, weekday: number): number {
  const rules = coverage.filter(r => r.department_id === departmentId && r.weekday === weekday);
  const general = Math.max(0, ...rules.filter(r => !r.shift_category && !r.job_title).map(r => r.minimum), 0);
  const byShift = new Map<string, number>();
  const byRole = new Map<string, number>();
  for (const r of rules) {
    if (r.shift_category && !r.job_title) byShift.set(r.shift_category, Math.max(byShift.get(r.shift_category) ?? 0, r.minimum));
    if (r.job_title && !r.shift_category) byRole.set(r.job_title.toLowerCase(), Math.max(byRole.get(r.job_title.toLowerCase()) ?? 0, r.minimum));
  }
  const shiftTotal = [...byShift.values()].reduce((a, b) => a + b, 0);
  const roleTotal = [...byRole.values()].reduce((a, b) => a + b, 0);
  return Math.max(general, shiftTotal, roleTotal);
}

function sundaySettings(settings: AppSettings) {
  return {
    monthlyMax: Math.max(0, Number(settings.max_sundays_per_month ?? 0)),
    maxConsecutive: Math.max(0, Number(settings.max_consecutive_worked_sundays ?? 2)),
    femaleAlternate: settings.female_alternate_sundays ?? true
  };
}


function isSundayIso(date:string):boolean {
  return mondayWeekday(new Date(`${date}T12:00:00`))===7;
}

function previousSundayEntries(previousSchedule:Schedule|null|undefined, employeeId:number):ScheduleEntry[] {
  return (previousSchedule?.entries??[])
    .filter(e=>e.employee_id===employeeId&&isSundayIso(e.date))
    .sort((a,b)=>a.date.localeCompare(b.date));
}

function previousSundayWorkHistory(previousSchedule:Schedule|null|undefined, employeeId:number, settings:AppSettings):boolean[] {
  const works=new Set(workCodes(settings));
  return previousSundayEntries(previousSchedule,employeeId).map(e=>works.has(e.code));
}

function sundayCycleSeed(previousSchedule:Schedule|null|undefined, employeeId:number, settings:AppSettings, currentEntries:ScheduleEntry[]):number {
  const t1=codeFor(settings,'sunday_work_1','T1');
  const t2=codeFor(settings,'sunday_work_2','T2');
  const works=new Set(workCodes(settings));
  const prev=previousSundayEntries(previousSchedule,employeeId);
  const last=prev.at(-1);
  if(last){
    if(!works.has(last.code)) return 0;
    if(last.code===t1) return 1;
    if(last.code===t2) return 2;
    return 1;
  }
  // Na implantação inicial não existe mês anterior. Se o encarregado informar
  // manualmente T2 no primeiro domingo do mês-base, preservamos esse ponto de
  // entrada do ciclo em vez de forçar T1.
  const first=currentEntries.filter(e=>e.employee_id===employeeId&&isSundayIso(e.date)).sort((a,b)=>a.date.localeCompare(b.date))[0];
  return first?.code===t2?1:0;
}

/**
 * Normaliza o ciclo dominical e a natureza das folgas sem recriar horários.
 * - T1 -> T2 -> F reinicia o contador visual.
 * - segunda após domingo trabalhado = FDA.
 * - terça a sábado antes de domingo trabalhado = FD.
 * - sem referência de domingo/feriado = FC.
 * FF, férias, banco de horas e demais ausências não são alterados.
 */
export function reconcileSundayCycleAndRestCodes(params:{
  year:number;
  month:number;
  entries:ScheduleEntry[];
  employees:Employee[];
  settings:AppSettings;
  previousSchedule?:Schedule|null;
}):ScheduleEntry[] {
  const {year,month,employees,settings,previousSchedule}=params;
  const t1=codeFor(settings,'sunday_work_1','T1');
  const t2=codeFor(settings,'sunday_work_2','T2');
  const sundayOff=codeFor(settings,'sunday_off','F');
  const fd=codeFor(settings,'weekly_off','FD');
  const fda=codeFor(settings,'sunday_off_adjustment','FDA');
  const fc=codeFor(settings,'granted_off','FC');
  const ff=codeFor(settings,'holiday_off','FF');
  const workSet=new Set(workCodes(settings));
  const ordinaryRest=new Set([sundayOff,fd,fda,fc]);
  const entries=params.entries.map(e=>({...e}));
  const map=new Map(entries.map(e=>[`${e.employee_id}|${e.date}`,e] as [string,ScheduleEntry]));
  const prevMap=new Map((previousSchedule?.entries??[]).map(e=>[`${e.employee_id}|${e.date}`,e] as [string,ScheduleEntry]));
  const targetEmployees=employees.filter(e=>e.active);

  for(const emp of targetEmployees){
    let cycle=sundayCycleSeed(previousSchedule,emp.id,settings,entries);
    const sundayEntries=entries.filter(e=>e.employee_id===emp.id&&isSundayIso(e.date)).sort((a,b)=>a.date.localeCompare(b.date));
    for(const entry of sundayEntries){
      if(workSet.has(entry.code)){
        const desired=cycle===0?t1:t2;
        if(!entry.locked)entry.code=desired;
        cycle=desired===t1?1:2;
      }else if(ordinaryRest.has(entry.code)){
        if(!entry.locked)entry.code=sundayOff;
        entry.shift_id=null;
        cycle=0;
      }
    }

    const empEntries=entries.filter(e=>e.employee_id===emp.id).sort((a,b)=>a.date.localeCompare(b.date));
    for(const entry of empEntries){
      const d=new Date(`${entry.date}T12:00:00`);
      const weekday=mondayWeekday(d);
      if(entry.locked||weekday===7||entry.code===ff||!ordinaryRest.has(entry.code)) continue;
      if(weekday===1){
        const prev=new Date(d); prev.setDate(prev.getDate()-1);
        const prevIso=`${prev.getFullYear()}-${String(prev.getMonth()+1).padStart(2,'0')}-${String(prev.getDate()).padStart(2,'0')}`;
        const sunday=map.get(`${emp.id}|${prevIso}`)??prevMap.get(`${emp.id}|${prevIso}`);
        entry.code=sunday&&workSet.has(sunday.code)?fda:fc;
        entry.shift_id=null;
        continue;
      }
      // terça a sábado: procura o domingo seguinte da mesma semana.
      const nextSunday=new Date(d); nextSunday.setDate(nextSunday.getDate()+(7-weekday));
      const nextIso=`${nextSunday.getFullYear()}-${String(nextSunday.getMonth()+1).padStart(2,'0')}-${String(nextSunday.getDate()).padStart(2,'0')}`;
      let next=map.get(`${emp.id}|${nextIso}`);
      let linkedToWorkedSunday=!!next&&workSet.has(next.code);
      if(!next&&nextSunday.getMonth()+1!==month){
        // Borda do mês: inferimos o próximo domingo pelo ciclo T1/T2/F já
        // consolidado neste mês. Isso evita transformar a última semana em um
        // novo ciclo só porque virou o calendário.
        let endCycle=sundayCycleSeed(previousSchedule,emp.id,settings,entries);
        for(const se of sundayEntries){
          if(se.date>=entry.date) break;
          if(workSet.has(se.code)) endCycle=se.code===t1?1:2; else endCycle=0;
        }
        linkedToWorkedSunday=endCycle<2;
      }
      entry.code=linkedToWorkedSunday?fd:fc;
      entry.shift_id=null;
    }
  }
  return entries;
}

function sundayRuleIssues(params: {
  year: number;
  month: number;
  employees: Employee[];
  entries: ScheduleEntry[];
  settings: AppSettings;
  previousEntries?: ScheduleEntry[];
}): GenerationIssue[] {
  const { year, month, employees, entries, settings } = params;
  const rules = sundaySettings(settings);
  const WORK_CODES = workCodes(settings);
  const issues: GenerationIssue[] = [];
  const sundays = Array.from({ length: daysInMonth(year, month) }, (_, i) => {
    const date = new Date(year, month - 1, i + 1);
    return { iso: isoDate(year, month, i + 1), weekday: mondayWeekday(date) };
  }).filter(d => d.weekday === 7);
  const counts: number[] = [];

  for (const emp of employees) {
    const worked = sundays.filter(d => entries.some(e => e.employee_id === emp.id && e.date === d.iso && WORK_CODES.includes(e.code)));
    counts.push(worked.length);
    if (rules.monthlyMax > 0 && worked.length > rules.monthlyMax) {
      issues.push({ severity: 'critical', employee_id: emp.id, message: `${emp.name}: está escalado em ${worked.length} domingos; o máximo mensal configurado é ${rules.monthlyMax}.` });
    }
    if (rules.maxConsecutive > 0) {
      const prevSundays=(params.previousEntries??[]).filter(e=>e.employee_id===emp.id&&isSundayIso(e.date)).sort((a,b)=>a.date.localeCompare(b.date));
      let seq=0;
      for(let i=prevSundays.length-1;i>=0;i--){if(WORK_CODES.includes(prevSundays[i].code))seq++;else break;}
      for (const d of sundays) {
        const isWorked=entries.some(e=>e.employee_id===emp.id&&e.date===d.iso&&WORK_CODES.includes(e.code));
        seq=isWorked?seq+1:0;
        if(seq>rules.maxConsecutive){issues.push({severity:'critical',date:d.iso,employee_id:emp.id,message:`${emp.name}: excedeu ${rules.maxConsecutive} domingo(s) trabalhado(s) consecutivamente.`});break;}
      }
    }
    if (emp.gender === 'F' && rules.femaleAlternate) {
      const prevSundays=(params.previousEntries??[]).filter(e=>e.employee_id===emp.id&&isSundayIso(e.date)).sort((a,b)=>a.date.localeCompare(b.date));
      const prevLast=prevSundays.at(-1);
      const firstCurrent=sundays[0];
      if(prevLast&&firstCurrent&&WORK_CODES.includes(prevLast.code)&&entries.some(e=>e.employee_id===emp.id&&e.date===firstCurrent.iso&&WORK_CODES.includes(e.code))){
        issues.push({ severity:'critical', date:firstCurrent.iso, employee_id:emp.id, message:`${emp.name}: alternância dominical atravessou o mês com dois domingos consecutivos trabalhados.` });
      }
      for (let i = 1; i < sundays.length; i++) {
        const prevWorked = entries.some(e => e.employee_id === emp.id && e.date === sundays[i - 1].iso && WORK_CODES.includes(e.code));
        const currWorked = entries.some(e => e.employee_id === emp.id && e.date === sundays[i].iso && WORK_CODES.includes(e.code));
        if (prevWorked && currWorked) {
          issues.push({ severity: 'critical', date: sundays[i].iso, employee_id: emp.id, message: `${emp.name}: regra dominical feminina exige alternância; há dois domingos consecutivos trabalhados.` });
        }
      }
    }
  }

  if (counts.length) {
    const spread = Math.max(...counts) - Math.min(...counts);
    if (spread > 1) {
      issues.push({ severity: 'warning', message: `Distribuição de domingos desequilibrada: há diferença de ${spread} domingo(s) trabalhado(s) entre colaboradores. Recalcule ou revise as exceções.` });
    }
  }
  return issues;
}

export function generateSchedule(params: {
  year: number;
  month: number;
  departmentId: number;
  employees: Employee[];
  shifts: ShiftTemplate[];
  coverage: CoverageRule[];
  focusDays: FocusDay[];
  holidays: Holiday[];
  holidayCompensations?: HolidayCompensation[];
  absences: Absence[];
  settings: AppSettings;
  jobTitle?: string;
  previousSchedule?: Schedule | null;
}): GenerationResult {
  const { year, month, departmentId, shifts, focusDays, holidays, absences, settings } = params;
  const holidayCompensations=params.holidayCompensations??[];
  const selectedJobTitle = params.jobTitle?.trim() || '';
  // Ao gerar somente uma função, regras gerais do setor não podem ser aplicadas
  // como se representassem o mínimo daquela função. Usamos somente coberturas
  // explicitamente cadastradas para a função selecionada.
  const coverage = selectedJobTitle
    ? params.coverage.filter(r => !!r.job_title && r.job_title.trim().toLocaleLowerCase('pt-BR') === selectedJobTitle.toLocaleLowerCase('pt-BR'))
    : params.coverage;
  const WORK_CODES=workCodes(settings);
  const CODE_TR=codeFor(settings,'work_normal','TR'), CODE_T1=codeFor(settings,'sunday_work_1','T1'), CODE_T2=codeFor(settings,'sunday_work_2','T2'), CODE_F=codeFor(settings,'sunday_off','F'), CODE_FD=codeFor(settings,'weekly_off','FD'), CODE_FDA=codeFor(settings,'sunday_off_adjustment','FDA'), CODE_FC=codeFor(settings,'granted_off','FC'), CODE_FF=codeFor(settings,'holiday_off','FF');
  const REST_CODES=[CODE_F,CODE_FD,CODE_FDA,CODE_FC];
  const employees = params.employees.filter(e =>
    e.active &&
    e.department_id === departmentId &&
    (!selectedJobTitle || e.job_title.trim().toLocaleLowerCase('pt-BR') === selectedJobTitle.toLocaleLowerCase('pt-BR'))
  );
  const dates = Array.from({ length: daysInMonth(year, month) }, (_, i) => {
    const date = new Date(year, month - 1, i + 1);
    return { date, iso: isoDate(year, month, i + 1), weekday: mondayWeekday(date) };
  });
  const compensationByEmployeeDate = new Map<string, HolidayCompensation>();
  for (const item of holidayCompensations) {
    if (item.status==='cancelled'||!item.compensation_date) continue;
    if (!item.compensation_date.startsWith(`${year}-${String(month).padStart(2,'0')}-`)) continue;
    compensationByEmployeeDate.set(`${item.employee_id}|${item.compensation_date}`,item);
  }
  const issues: GenerationIssue[] = [];
  const off = new Map<string, Set<number>>();
  const forcedSundayWork = new Set<string>();
  const countWorking = new Map<string, number>();
  const countWorkingByRole = new Map<string, number>();

  for (const emp of employees) {
    off.set(String(emp.id), new Set(
      dates.map((d, idx) => holidayForDate(holidays, d.iso)?.store_open === false ? idx : -1).filter(idx => idx >= 0)
    ));
  }

  dates.forEach(d => {
    const closed = holidayForDate(holidays, d.iso)?.store_open === false;
    const available = closed ? [] : employees.filter(emp => !absenceForDate(absences, emp.id, d.iso));
    countWorking.set(d.iso, available.length);
    for (const emp of available) {
      const key = `${d.iso}|${emp.job_title.toLowerCase()}`;
      countWorkingByRole.set(key, (countWorkingByRole.get(key) ?? 0) + 1);
    }
  });

  // Folgas compensatórias de feriado são extras: entram como restrição fixa,
  // mas não consomem a folga semanal normal do 5x2/6x1/etc.
  for (const emp of employees) {
    dates.forEach((d,idx)=>{
      const comp=compensationByEmployeeDate.get(`${emp.id}|${d.iso}`);
      if(!comp) return;
      if(holidayForDate(holidays,d.iso)?.store_open===false||absenceForDate(absences,emp.id,d.iso)) return;
      off.get(String(emp.id))!.add(idx);
      countWorking.set(d.iso,Math.max(0,(countWorking.get(d.iso)??employees.length)-1));
      const roleKey=`${d.iso}|${emp.job_title.toLowerCase()}`;
      countWorkingByRole.set(roleKey,Math.max(0,(countWorkingByRole.get(roleKey)??0)-1));
    });
  }

  // Domingos são distribuídos antes das demais folgas. Todos têm teto mensal e,
  // no perfil feminino, o motor impede dois domingos consecutivos trabalhados.
  const sundayRule = sundaySettings(settings);
  const sundays = dates.map((d, idx) => ({ ...d, idx })).filter(d => d.weekday === 7 && holidayForDate(holidays, d.iso)?.store_open !== false);
  const sundayWorked = new Map<number, number>(employees.map(e => [e.id, 0]));
  const sundayHistory = new Map<number, boolean[]>(employees.map(e=>[e.id,previousSundayWorkHistory(params.previousSchedule,e.id,settings)]));
  const femaleEmployees = employees.filter(e => e.gender === 'F');
  // Distribui colaboradoras em duas fases para evitar concentrar todas as folgas
  // femininas no mesmo domingo quando a alternância estiver ativa.
  const femalePhase = new Map<number, number>(femaleEmployees.map((e, i) => [e.id, i % 2]));
  let sundayCapacityWarningAdded = false;

  sundays.forEach((sunday, sundayIndex) => {
    const available = employees.filter(emp => !absenceForDate(absences, emp.id, sunday.iso));
    const configuredMinimum = minimumHeadcountForWeekday(coverage, departmentId, 7);
    const remainingSundays = sundays.length - sundayIndex;
    const remainingMonthlySlots = sundayRule.monthlyMax>0 ? employees.reduce((sum, emp) => sum + Math.max(0, sundayRule.monthlyMax - (sundayWorked.get(emp.id) ?? 0)), 0) : Number.POSITIVE_INFINITY;
    const fairCapacityForToday = sundayRule.monthlyMax>0 ? Math.ceil(remainingMonthlySlots / Math.max(1, remainingSundays)) : available.length;
    const desiredWorkers = Math.min(available.length, configuredMinimum > 0 ? Math.min(configuredMinimum, fairCapacityForToday) : fairCapacityForToday);
    if (configuredMinimum > 0 && desiredWorkers < configuredMinimum && !sundayCapacityWarningAdded) {
      issues.push({
        severity: 'critical',
        date: sunday.iso,
        message: `A cobertura mínima de domingo (${configuredMinimum}) é incompatível com o teto mensal configurado de ${sundayRule.monthlyMax} domingo(s) por colaborador neste mês.`
      });
      sundayCapacityWarningAdded = true;
    }

    const candidates = available.filter(emp => {
      if (fixedDays(emp).includes(7) || compensationByEmployeeDate.has(emp.id+'|'+sunday.iso)) return false;
      if (sundayRule.monthlyMax>0 && (sundayWorked.get(emp.id) ?? 0) >= sundayRule.monthlyMax) return false;
      const hist=sundayHistory.get(emp.id)??[];
      if (sundayRule.maxConsecutive>0 && hist.slice(-sundayRule.maxConsecutive).length===sundayRule.maxConsecutive && hist.slice(-sundayRule.maxConsecutive).every(Boolean)) return false;
      if (emp.gender === 'F' && sundayRule.femaleAlternate) {
        if (hist.length && hist[hist.length-1]) return false;
        // A fase serve apenas para distribuir o primeiro mês sem histórico.
        // Depois disso a alternância continua pelo domingo real do mês anterior.
        if (!hist.length) {
          const phase=femalePhase.get(emp.id)??0;
          if (sundayIndex % 2 !== phase) return false;
        }
      }
      return true;
    }).sort((a, b) => {
      const ca = sundayWorked.get(a.id) ?? 0;
      const cb = sundayWorked.get(b.id) ?? 0;
      if (ca !== cb) return ca - cb;
      const femalePriorityA = a.gender === 'F' && sundayRule.femaleAlternate ? 0 : 1;
      const femalePriorityB = b.gender === 'F' && sundayRule.femaleAlternate ? 0 : 1;
      if (femalePriorityA !== femalePriorityB) return femalePriorityA - femalePriorityB;
      const pa = preferredDays(a).includes(7) ? 1 : 0;
      const pb = preferredDays(b).includes(7) ? 1 : 0;
      if (pa !== pb) return pa - pb;
      const ai = employees.findIndex(e => e.id === a.id);
      const bi = employees.findIndex(e => e.id === b.id);
      return ((ai + sundayIndex * 3) % Math.max(1, employees.length)) - ((bi + sundayIndex * 3) % Math.max(1, employees.length));
    });

    const wantsSunday=(e:Employee)=>{
      const ix=preferredDays(e).indexOf(7);
      return ix>=0 && ix+fixedDays(e).length<(weeklyLimit(e.schedule_type)??0);
    };
    candidates.sort((a,b)=>Number(wantsSunday(a))-Number(wantsSunday(b)));
    const need=Math.min(desiredWorkers,Math.max(configuredMinimum,candidates.filter(e=>!wantsSunday(e)).length));
    const selected = new Set(candidates.slice(0, need).map(e => e.id));
    if (selected.size < configuredMinimum) {
      issues.push({
        severity: 'critical',
        date: sunday.iso,
        message: `Domingo com cobertura incompatível com as regras configuradas: são necessários ${configuredMinimum}, mas apenas ${selected.size} colaborador(es) podem trabalhar respeitando limites dominicais e alternância aplicável.`
      });
    }

    for (const emp of available) {
      if (selected.has(emp.id)) {
        forcedSundayWork.add(`${emp.id}|${sunday.idx}`);
        sundayWorked.set(emp.id, (sundayWorked.get(emp.id) ?? 0) + 1);
        sundayHistory.get(emp.id)?.push(true);
      } else {
        sundayHistory.get(emp.id)?.push(false);
        off.get(String(emp.id))!.add(sunday.idx);
        countWorking.set(sunday.iso, Math.max(0, (countWorking.get(sunday.iso) ?? available.length) - 1));
        const roleKey = `${sunday.iso}|${emp.job_title.toLowerCase()}`;
        countWorkingByRole.set(roleKey, Math.max(0, (countWorkingByRole.get(roleKey) ?? 0) - 1));
      }
    }
  });

  // Divide o mês em semanas seg-dom e distribui as demais folgas com peso para preferência e foco.
  const weeks: typeof dates[] = [];
  let current: typeof dates = [];
  for (const d of dates) {
    current.push(d);
    if (d.weekday === 7) {
      weeks.push(current);
      current = [];
    }
  }
  if (current.length) weeks.push(current);

  for (const emp of employees) {
    const empOff = off.get(String(emp.id))!;

    // Folga fixa semanal: entra como restrição obrigatória e consome uma das
    // folgas previstas da semana. Se domingo já for folga, o motor não cria
    // uma terceira folga apenas para completar o 5x2.
    if (fixedDays(emp).length) {
      dates.forEach((d, idx) => {
        if (!fixedDays(emp).includes(d.weekday)) return;
        if (holidayForDate(holidays, d.iso)?.store_open === false) return;
        if (absenceForDate(absences, emp.id, d.iso)) return;
        if (forcedSundayWork.has(`${emp.id}|${idx}`)) return;
        if (empOff.has(idx)) return;
        empOff.add(idx);
        const before = countWorking.get(d.iso) ?? employees.length;
        const after = Math.max(0, before - 1);
        countWorking.set(d.iso, after);
        const roleKey = `${d.iso}|${emp.job_title.toLowerCase()}`;
        countWorkingByRole.set(roleKey, Math.max(0, (countWorkingByRole.get(roleKey) ?? 0) - 1));
        const minimum = minimumHeadcountForWeekday(coverage, departmentId, d.weekday);
        if (after < minimum) {
          issues.push({ severity: 'critical', date: d.iso, employee_id: emp.id, message: `${emp.name}: a folga fixa em ${d.iso} reduz a cobertura para ${after}, abaixo do mínimo ${minimum}.` });
        }
      });
    }

  }
  for (const [empIndex,emp] of employees.entries()){
    const empOff=off.get(String(emp.id))!;
    if (emp.schedule_type === 'personalizada' && emp.custom_pattern?.trim()) {
      const pattern = emp.custom_pattern.toUpperCase().replace(/[^TF]/g, '');
      if (pattern.length) {
        dates.forEach((d, idx) => {
          if (pattern[(idx + empIndex) % pattern.length] === 'F' && !forcedSundayWork.has(`${emp.id}|${idx}`)) empOff.add(idx);
        });
        continue;
      }
    }
    if (emp.schedule_type === '12x36') {
      dates.forEach((d, idx) => {
        if ((idx + empIndex) % 2 === 1 && !forcedSundayWork.has(`${emp.id}|${idx}`)) empOff.add(idx);
      });
      continue;
    }

    for (const week of weeks) {
      const preScheduledRest = week.filter(d => {
        const idx = dates.findIndex(x => x.iso === d.iso);
        if (!empOff.has(idx)) return false;
        if (compensationByEmployeeDate.has(`${emp.id}|${d.iso}`)) return false;
        const holiday = holidayForDate(holidays, d.iso);
        return holiday?.store_open !== false || !!holiday.counts_as_rest;
      }).length;
      const baseOff=offPerWeek(emp.schedule_type);
      let targetOff:number;
      const firstWeekday=week[0]?.weekday??1;
      if(firstWeekday!==1&&params.previousSchedule?.entries.some(e=>e.employee_id===emp.id)){
        // A primeira semana do mês continua a semana iniciada no mês anterior.
        // Contamos as folgas já concedidas de segunda até a véspera do dia 1 e
        // geramos apenas o que ainda falta para completar o padrão semanal.
        const firstDate=week[0].date;
        const monday=new Date(firstDate); monday.setDate(monday.getDate()-(firstWeekday-1));
        const monthStart=new Date(year,month-1,1);
        const countsRest=weeklyRestPredicate(settings,holidays,holidayCompensations,absences);
        const previousWeekRest=(params.previousSchedule.entries??[]).filter(e=>{
          if(e.employee_id!==emp.id||!countsRest(e))return false;
          const ed=new Date(`${e.date}T12:00:00`);
          return ed>=monday&&ed<monthStart;
        }).length;
        targetOff=Math.max(0,baseOff-previousWeekRest-preScheduledRest);
      }else{
        // A última semana pode terminar no mês seguinte. O próximo mês usará
        // estes dias como histórico e completará somente as folgas restantes.
        const proportionalOff=week.length===7?baseOff:Math.min(week.length,Math.floor((baseOff*week.length)/7));
        targetOff=Math.max(0,proportionalOff-preScheduledRest);
      }
      const candidates = week.filter(d => {
        const idx = dates.findIndex(x => x.iso === d.iso);
        return holidayForDate(holidays, d.iso)?.store_open !== false
          && !absenceForDate(absences, emp.id, d.iso)
          && !empOff.has(idx)
          && !forcedSundayWork.has(`${emp.id}|${idx}`);
      }).map(d => {
        const idx = dates.findIndex(x => x.iso === d.iso);
        const f = focusForDate(focusDays, departmentId, d.iso, d.weekday);
        const priority=preferredDays(emp).indexOf(d.weekday);const preferredBonus=priority<0?0:-55+priority*18;
        const load = countWorking.get(d.iso) ?? employees.length;
        const eve = eveHolidayLevel(holidays, d.date);
        const holidayLevel = holidayForDate(holidays,d.iso)?.focus_level ?? null;
        const penalty = (f ? focusWeight(settings,f.level) : 0) + (eve ? focusWeight(settings,eve) : 0) + (holidayLevel ? focusWeight(settings,holidayLevel) : 0) + Math.max(0, 9 - load) * 8 + preferredBonus;
        return { ...d, idx, penalty };
      }).sort((a, b) => a.penalty - b.penalty || a.idx - b.idx);

      let chosen = 0;
      for (const c of candidates) {
        if (chosen >= targetOff) break;
        const minForDay = Math.max(0, ...coverage.filter(r => r.department_id === departmentId && r.weekday === c.weekday && !r.shift_category && !r.job_title).map(r => r.minimum), 0);
        const workingAfter = (countWorking.get(c.iso) ?? employees.length) - 1;
        if (workingAfter < minForDay) continue;
        const category=shifts.find(s=>s.id===emp.default_shift_id)?.category;
        if(category&&coverage.some(r=>r.department_id===departmentId&&r.weekday===c.weekday&&r.shift_category===category&&(!r.job_title||r.job_title.toLowerCase()===emp.job_title.toLowerCase())&&employees.filter(other=>other.id!==emp.id&&(!r.job_title||r.job_title.toLowerCase()===other.job_title.toLowerCase())&&shifts.find(s=>s.id===other.default_shift_id)?.category===category&&!off.get(String(other.id))?.has(c.idx)&&!absenceForDate(absences,other.id,c.iso)).length<r.minimum))continue;
        const roleRules = coverage.filter(r => r.department_id === departmentId && r.weekday === c.weekday && !r.shift_category && r.job_title && r.job_title.toLowerCase() === emp.job_title.toLowerCase());
        const roleKey = `${c.iso}|${emp.job_title.toLowerCase()}`;
        const roleAfter = (countWorkingByRole.get(roleKey) ?? 0) - 1;
        if (roleRules.some(r => roleAfter < r.minimum)) continue;
        empOff.add(c.idx);
        countWorking.set(c.iso, workingAfter);
        countWorkingByRole.set(roleKey, roleAfter);
        chosen += 1;
      }
      if (chosen < targetOff) {
        issues.push({ severity: 'warning', employee_id: emp.id, message: `${emp.name}: não foi possível distribuir todas as folgas da semana sem reduzir a cobertura mínima.` });
      }
    }
  }

  const entries: ScheduleEntry[] = [];
  const shiftCounts = new Map<string, number>();
  const lastWork = new Map<number, { date: Date; shift: ShiftTemplate } | null>();
  const sundayWorkCount = new Map<number, number>();

  employees.forEach((emp, empIndex) => {
    const previousLastWork=(params.previousSchedule?.entries??[])
      .filter(e=>e.employee_id===emp.id&&WORK_CODES.includes(e.code)&&e.shift_id!=null)
      .sort((a,b)=>a.date.localeCompare(b.date)).at(-1);
    const previousShift=previousLastWork?shifts.find(s=>s.id===previousLastWork.shift_id):undefined;
    lastWork.set(emp.id, previousLastWork&&previousShift?{date:new Date(`${previousLastWork.date}T12:00:00`),shift:previousShift}:null);
    sundayWorkCount.set(emp.id, 0);
    dates.forEach((d, idx) => {
      const holiday = holidayForDate(holidays, d.iso);
      const isOff = off.get(String(emp.id))!.has(idx);
      if (holiday?.store_open === false) {
        entries.push({ employee_id: emp.id, date: d.iso, code: CODE_FF, shift_id: null, locked: false, note: `Folga no feriado: ${holiday.name}` });
        return;
      }
      const absence = absenceForDate(absences, emp.id, d.iso);
      if (absence) {
        entries.push({ employee_id: emp.id, date: d.iso, code: absenceCode(absence,settings), shift_id: null, locked: false, note: `${absence.absence_type}${absence.note ? `: ${absence.note}` : ''}` });
        return;
      }
      if (isOff) {
        const compensation=compensationByEmployeeDate.get(`${emp.id}|${d.iso}`);
        if(compensation){
          entries.push({employee_id:emp.id,date:d.iso,code:CODE_FF,shift_id:null,locked:false,note:`Folga compensatória do feriado: ${compensation.holiday_name} (${compensation.holiday_date})`});
          return;
        }
        if(holiday){
          entries.push({employee_id:emp.id,date:d.iso,code:CODE_FF,shift_id:null,locked:false,note:`Folga no feriado: ${holiday.name}`});
          return;
        }
        // F = folga NO domingo; FD = folga DE domingo/folga semanal em dia útil.
        // Uma folga dominical encerra o ciclo visual T1/T2; o próximo domingo
        // trabalhado volta a T1, como na escala operacional enviada.
        if (d.weekday === 7) sundayWorkCount.set(emp.id, 0);
        entries.push({ employee_id: emp.id, date: d.iso, code: d.weekday === 7 ? CODE_F : CODE_FD, shift_id: null, locked: false, note: '' });
        return;
      }

      const shiftRules = coverage.filter(r => r.department_id === departmentId && r.weekday === d.weekday && r.shift_category && (!r.job_title || r.job_title.toLowerCase() === emp.job_title.toLowerCase()));
      const deficitRule = shiftRules.find(r => (shiftCounts.get(`${d.iso}|${r.shift_category}|${r.job_title ?? '*'}`) ?? 0) < r.minimum);
      const shift = chooseShift(emp, d.date, shifts, lastWork.get(emp.id) ?? null, settings, empIndex, deficitRule?.shift_category ?? null);
      if (shift) {
        for (const r of shiftRules.filter(r => r.shift_category === shift.category)) {
          const key = `${d.iso}|${r.shift_category}|${r.job_title ?? '*'}`;
          shiftCounts.set(key, (shiftCounts.get(key) ?? 0) + 1);
        }
      }
      if (d.weekday === 7) {
        const count = (sundayWorkCount.get(emp.id) ?? 0) + 1;
        sundayWorkCount.set(emp.id, count);
        entries.push({ employee_id: emp.id, date: d.iso, code: count === 1 ? CODE_T1 : CODE_T2, shift_id: shift?.id ?? null, locked: false, note: '' });
      } else {
        entries.push({ employee_id: emp.id, date: d.iso, code: CODE_TR, shift_id: shift?.id ?? null, locked: false, note: '' });
      }
      if (shift) lastWork.set(emp.id, { date: d.date, shift });
    });
  });

  // Ajusta T1/T2 e classifica FD/FDA/FC usando também o mês anterior.
  // O array é mantido para que todas as validações seguintes usem o estado final.
  const reconciledEntries=reconcileSundayCycleAndRestCodes({year,month,entries,employees,settings,previousSchedule:params.previousSchedule});
  entries.splice(0,entries.length,...reconciledEntries);

  // Validação de cobertura diária, turno e função.
  let coverageOk = 0;
  let coverageChecks = 0;
  for (const d of dates) {
    if (holidayForDate(holidays, d.iso)?.store_open === false) continue;
    const rules = coverage.filter(r => r.department_id === departmentId && r.weekday === d.weekday);
    for (const rule of rules) {
      coverageChecks += 1;
      const workingEntries = entries.filter(e => e.date === d.iso && WORK_CODES.includes(e.code));
      const matching = workingEntries.filter(e => {
        const emp = employees.find(x => x.id === e.employee_id)!;
        const shift = shifts.find(s => s.id === e.shift_id);
        if (rule.job_title && emp.job_title.toLowerCase() !== rule.job_title.toLowerCase()) return false;
        if (rule.shift_category && shift?.category !== rule.shift_category) return false;
        return true;
      }).length;
      if (matching < rule.minimum) {
        issues.push({ severity: 'critical', date: d.iso, message: `Cobertura abaixo do mínimo: ${matching}/${rule.minimum}${rule.shift_category ? ` no turno ${rule.shift_category}` : ''}${rule.job_title ? ` para ${rule.job_title}` : ''}.` });
      } else coverageOk += 1;
    }
  }

  // Validação de dias consecutivos e interjornada.
  for (const emp of employees) {
    const empEntries = entries.filter(e => e.employee_id === emp.id).sort((a, b) => a.date.localeCompare(b.date));
    if (fixedDays(emp).length) {
      for (const e of empEntries) {
        const weekday = mondayWeekday(new Date(`${e.date}T12:00:00`));
        if (fixedDays(emp).includes(weekday) && WORK_CODES.includes(e.code)) {
          issues.push({ severity: 'critical', date: e.date, employee_id: emp.id, message: `${emp.name}: folga fixa de ${['','segunda','terça','quarta','quinta','sexta','sábado','domingo'][weekday]} não foi respeitada.` });
        }
      }
    }
    const previousEmpEntries=(params.previousSchedule?.entries??[]).filter(e=>e.employee_id===emp.id).sort((a,b)=>a.date.localeCompare(b.date));
    let consecutive=0;
    for(let i=previousEmpEntries.length-1;i>=0;i--){if(WORK_CODES.includes(previousEmpEntries[i].code))consecutive++;else break;}
    const previousWorkEntry=previousEmpEntries.filter(e=>WORK_CODES.includes(e.code)&&e.shift_id!=null).at(-1);
    const previousWorkShift=previousWorkEntry?shifts.find(s=>s.id===previousWorkEntry.shift_id):undefined;
    let prevWork: { entry: ScheduleEntry; shift: ShiftTemplate } | null = previousWorkEntry&&previousWorkShift?{entry:previousWorkEntry,shift:previousWorkShift}:null;
    for (const e of empEntries) {
      const working = WORK_CODES.includes(e.code);
      if (!working) {
        consecutive = 0;
        continue;
      }
      consecutive += 1;
      if (consecutive > settings.max_consecutive_days) {
        issues.push({ severity: 'critical', date: e.date, employee_id: emp.id, message: `${emp.name}: excedeu ${settings.max_consecutive_days} dias consecutivos configurados.` });
      }
      const shift = shifts.find(s => s.id === e.shift_id);
      if (shift && prevWork) {
        const prevDate = new Date(`${prevWork.entry.date}T00:00:00`);
        const prevStart = parseTime(prevWork.shift.start_time);
        const prevEndClock = normalizeEnd(prevStart, parseTime(prevWork.shift.end_time));
        const prevEnd = new Date(prevDate.getTime() + prevEndClock * 60000);
        const nextDate = new Date(`${e.date}T00:00:00`);
        const nextStart = new Date(nextDate.getTime() + parseTime(shift.start_time) * 60000);
        const rest = (nextStart.getTime() - prevEnd.getTime()) / 60000;
        const calendarGap = Math.round((nextDate.getTime() - prevDate.getTime()) / 86400000);
        const required = calendarGap > 1 ? settings.weekly_rest_minutes + settings.safety_margin_minutes : settings.min_intershift_minutes + settings.safety_margin_minutes;
        if (rest < required) {
          issues.push({ severity: 'critical', date: e.date, employee_id: emp.id, message: `${emp.name}: descanso entre jornadas ${Math.floor(rest / 60)}h${String(Math.round(rest % 60)).padStart(2, '0')} abaixo do mínimo configurado.` });
        }
      }
      if (shift) prevWork = { entry: e, shift };
    }
  }

  issues.push(...sundayRuleIssues({ year, month, employees, entries, settings, previousEntries: params.previousSchedule?.entries }));

  const incomplete = employees.filter(e => e.gender === 'N' || !e.default_shift_id);
  if (incomplete.length) {
    issues.push({ severity: 'warning', message: `${incomplete.length} colaborador(es) com cadastro incompleto. O rascunho pode ser gerado, mas revise sexo/turno antes do uso operacional.` });
  }

  const focusViolations = entries.filter(e => REST_CODES.includes(e.code)).filter(e => {
    const d = dates.find(x => x.iso === e.date)!;
    const f = focusForDate(focusDays, departmentId, e.date, d.weekday);
    return f && (f.level === 'alto' || f.level === 'critico');
  }).length;

  const preferredTotal = employees.filter(e => e.preferred_weekday).length;
  const preferredHit = employees.filter(e => e.preferred_weekday).filter(emp => entries.some(e => e.employee_id === emp.id && REST_CODES.includes(e.code) && mondayWeekday(new Date(`${e.date}T12:00:00`)) === emp.preferred_weekday)).length;
  const criticalCount = issues.filter(i => i.severity === 'critical').length;
  const legal = criticalCount === 0 ? 100 : Math.max(0, 100 - criticalCount * 12);
  const coverageScore = coverageChecks ? Math.round((coverageOk / coverageChecks) * 100) : 100;
  const focusScore = Math.max(0, 100 - focusViolations * 7);
  const preferences = preferredTotal ? Math.round((preferredHit / preferredTotal) * 100) : 100;
  const sundayCounts = employees.map(emp => entries.filter(e => e.employee_id === emp.id && dates.some(d => d.iso === e.date && d.weekday === 7) && WORK_CODES.includes(e.code)).length);
  const sundaySpread = sundayCounts.length ? Math.max(...sundayCounts) - Math.min(...sundayCounts) : 0;
  const balance = Math.max(65, 100 - issues.filter(i => i.severity === 'warning').length * 3 - sundaySpread * 8);
  const quality = Math.round(legal * 0.35 + coverageScore * 0.30 + balance * 0.15 + focusScore * 0.10 + preferences * 0.10);

  return {
    entries,
    issues,
    quality_score: quality,
    metrics: { legal, coverage: coverageScore, balance, focus: focusScore, preferences }
  };
}

export function validateExistingSchedule(params: {
  year: number;
  month: number;
  departmentId: number;
  employees: Employee[];
  shifts: ShiftTemplate[];
  coverage: CoverageRule[];
  holidays: Holiday[];
  holidayCompensations?: HolidayCompensation[];
  absences: Absence[];
  settings: AppSettings;
  entries: ScheduleEntry[];
  jobTitle?: string;
  previousSchedule?: Schedule | null;
}): GenerationIssue[] {
  const { year, month, departmentId, shifts, holidays, settings, entries } = params;
  const selectedJobTitle = params.jobTitle?.trim() || '';
  const coverage = selectedJobTitle
    ? params.coverage.filter(r => !!r.job_title && r.job_title.trim().toLocaleLowerCase('pt-BR') === selectedJobTitle.toLocaleLowerCase('pt-BR'))
    : params.coverage;
  const WORK_CODES=workCodes(settings);
  const employees = params.employees.filter(e =>
    e.active &&
    e.department_id === departmentId &&
    (!selectedJobTitle || e.job_title.trim().toLocaleLowerCase('pt-BR') === selectedJobTitle.toLocaleLowerCase('pt-BR'))
  );
  const issues: GenerationIssue[] = [];
  const totalDays = daysInMonth(year, month);
  for (let day = 1; day <= totalDays; day++) {
    const date = new Date(year, month - 1, day);
    const weekday = mondayWeekday(date);
    const dateIso = isoDate(year, month, day);
    if (holidayForDate(holidays, dateIso)?.store_open === false) continue;
    for (const rule of coverage.filter(r => r.department_id === departmentId && r.weekday === weekday)) {
      const work = entries.filter(e => e.date === dateIso && WORK_CODES.includes(e.code));
      const matching = work.filter(e => {
        const emp = employees.find(x => x.id === e.employee_id);
        const shift = shifts.find(s => s.id === e.shift_id);
        if (!emp) return false;
        if (rule.job_title && emp.job_title.toLowerCase() !== rule.job_title.toLowerCase()) return false;
        if (rule.shift_category && shift?.category !== rule.shift_category) return false;
        return true;
      }).length;
      if (matching < rule.minimum) issues.push({ severity: 'critical', date: dateIso, message: `Cobertura abaixo do mínimo: ${matching}/${rule.minimum}${rule.shift_category ? ` no turno ${rule.shift_category}` : ''}${rule.job_title ? ` para ${rule.job_title}` : ''}.` });
    }
  }

  for (const emp of employees) {
    const empEntries = entries.filter(e => e.employee_id === emp.id).sort((a, b) => a.date.localeCompare(b.date));
    if (fixedDays(emp).length) {
      for (const e of empEntries) {
        const weekday = mondayWeekday(new Date(`${e.date}T12:00:00`));
        if (fixedDays(emp).includes(weekday) && WORK_CODES.includes(e.code)) {
          issues.push({ severity: 'critical', date: e.date, employee_id: emp.id, message: `${emp.name}: folga fixa de ${['','segunda','terça','quarta','quinta','sexta','sábado','domingo'][weekday]} não foi respeitada.` });
        }
      }
    }
    const previousEmpEntries=(params.previousSchedule?.entries??[]).filter(e=>e.employee_id===emp.id).sort((a,b)=>a.date.localeCompare(b.date));
    let consecutive=0;
    for(let i=previousEmpEntries.length-1;i>=0;i--){if(WORK_CODES.includes(previousEmpEntries[i].code))consecutive++;else break;}
    const previousWorkEntry=previousEmpEntries.filter(e=>WORK_CODES.includes(e.code)&&e.shift_id!=null).at(-1);
    const previousWorkShift=previousWorkEntry?shifts.find(s=>s.id===previousWorkEntry.shift_id):undefined;
    let prevWork: { entry: ScheduleEntry; shift: ShiftTemplate } | null = previousWorkEntry&&previousWorkShift?{entry:previousWorkEntry,shift:previousWorkShift}:null;
    for (const e of empEntries) {
      if (!WORK_CODES.includes(e.code)) {
        consecutive = 0;
        continue;
      }
      consecutive++;
      if (consecutive > settings.max_consecutive_days) issues.push({ severity: 'critical', date: e.date, employee_id: emp.id, message: `${emp.name}: excedeu ${settings.max_consecutive_days} dias consecutivos configurados.` });
      const shift = shifts.find(s => s.id === e.shift_id);
      if (shift && prevWork) {
        const prevDate = new Date(`${prevWork.entry.date}T00:00:00`);
        const prevStart = parseTime(prevWork.shift.start_time);
        const prevEndClock = normalizeEnd(prevStart, parseTime(prevWork.shift.end_time));
        const prevEnd = new Date(prevDate.getTime() + prevEndClock * 60000);
        const nextDate = new Date(`${e.date}T00:00:00`);
        const nextStart = new Date(nextDate.getTime() + parseTime(shift.start_time) * 60000);
        const rest = (nextStart.getTime() - prevEnd.getTime()) / 60000;
        const gap = Math.round((nextDate.getTime() - prevDate.getTime()) / 86400000);
        const required = gap > 1 ? settings.weekly_rest_minutes + settings.safety_margin_minutes : settings.min_intershift_minutes + settings.safety_margin_minutes;
        if (rest < required) issues.push({ severity: 'critical', date: e.date, employee_id: emp.id, message: `${emp.name}: descanso entre jornadas abaixo do mínimo configurado (${Math.floor(rest / 60)}h${String(Math.round(rest % 60)).padStart(2, '0')}).` });
      }
      if (shift) prevWork = { entry: e, shift };
    }
  }

  issues.push(...sundayRuleIssues({ year, month, employees, entries, settings, previousEntries: params.previousSchedule?.entries }));
  return issues;
}
