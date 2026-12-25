import {ruleText,rulesFor} from './daysOff';
import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AppSettings, Department, Employee, Holiday, Schedule, ScheduleCodeDefinition, ShiftTemplate } from '../types';
import { codeDefByCode, codeFor, scheduleCodes, shiftColor, workCodes } from './config';

const shiftRank: Record<string, number> = { manha: 0, tarde: 1, noite: 2, outro: 3 };
function hexClean(v:string){return v.replace('#','').toUpperCase().padStart(6,'0').slice(-6)}
function rgb(v:string):[number,number,number]{const h=hexClean(v);return [parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)]}
function days(year: number, month: number) { return new Date(year, month, 0).getDate(); }
function iso(year: number, month: number, day: number) { return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`; }
function downloadBlob(blob: Blob, filename: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }

function holidayFor(holidays:Holiday[], date:string){return holidays.find(h=>h.active&&h.date===date)}
function eveHolidayFor(holidays:Holiday[], date:string){
  const d=new Date(`${date}T12:00:00`);d.setDate(d.getDate()+1);
  const next=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  return holidays.find(h=>h.active&&h.date===next&&h.eve_focus_level);
}

function employeeShiftGroup(emp: Employee, schedule: Schedule, shifts: ShiftTemplate[], settings:AppSettings): 'manha'|'tarde'|'noite'|'outro' {
  const configured = shifts.find(s => s.id === emp.default_shift_id);
  if (configured && ['manha','tarde','noite'].includes(configured.category)) return configured.category as 'manha'|'tarde'|'noite';
  const work=workCodes(settings);
  const counts = new Map<string, number>();
  schedule.entries.filter(e => e.employee_id === emp.id && work.includes(e.code)).forEach(e => {
    const category = shifts.find(s => s.id === e.shift_id)?.category;
    if (category && ['manha','tarde','noite'].includes(category)) counts.set(category, (counts.get(category) ?? 0) + 1);
  });
  return ([...counts.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0] as 'manha'|'tarde'|'noite'|undefined) ?? 'outro';
}

function orderedEmployees(schedule: Schedule, department: Department, employees: Employee[], shifts: ShiftTemplate[], settings:AppSettings) {
  return employees.filter(e => e.active && e.department_id === department.id).sort((a,b) => {
    const ga = employeeShiftGroup(a,schedule,shifts,settings), gb = employeeShiftGroup(b,schedule,shifts,settings);
    if (shiftRank[ga] !== shiftRank[gb]) return shiftRank[ga] - shiftRank[gb];
    const sa = shifts.find(s=>s.id===a.default_shift_id)?.start_time ?? '';
    const sb = shifts.find(s=>s.id===b.default_shift_id)?.start_time ?? '';
    return sa.localeCompare(sb) || a.name.localeCompare(b.name,'pt-BR');
  });
}

export async function exportScheduleExcel(schedule: Schedule, department: Department, employees: Employee[], shifts: ShiftTemplate[], settings:AppSettings, scopeLabel?:string, holidays:Holiday[] = []) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`${department.name} ${schedule.month}-${schedule.year}`, { views: [{ state: 'frozen', xSplit: 2, ySplit: 3 }] });
  const totalDays = days(schedule.year, schedule.month);
  const normalWork=codeFor(settings,'work_normal','TR');
  ws.mergeCells(1, 1, 1, totalDays + 2);
  const title = ws.getCell(1, 1); title.value = `${settings.app_name.toUpperCase()} — ${settings.company_name.toUpperCase()} | ${settings.unit_name.toUpperCase()} | ${department.name.toUpperCase()}${scopeLabel?` | ${scopeLabel.toUpperCase()}`:''} | ${String(schedule.month).padStart(2,'0')}/${schedule.year}`; title.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } }; title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF29312D' } }; title.alignment = { horizontal: 'center' };
  const header1 = ['NOME', 'FOLGA']; const header2 = ['', ''];
  for (let d=1; d<=totalDays; d++) {
    const date = new Date(schedule.year, schedule.month-1, d);
    const dateIso=iso(schedule.year,schedule.month,d);
    const holiday=holidayFor(holidays,dateIso);
    const eve=eveHolidayFor(holidays,dateIso);
    header1.push(`${['dom','seg','ter','qua','qui','sex','sáb'][date.getDay()]}${holiday?' • FER':eve?' • VÉSP':''}`);
    header2.push(String(d));
  }
  ws.addRow(header1); ws.addRow(header2);
  [ws.getRow(2), ws.getRow(3)].forEach(row => { row.font = { bold: true }; row.alignment = { horizontal: 'center' }; });
  for(let d=1;d<=totalDays;d++){
    const dateIso=iso(schedule.year,schedule.month,d);
    const isHoliday=!!holidayFor(holidays,dateIso), isEve=!!eveHolidayFor(holidays,dateIso);
    if(isHoliday||isEve){
      const color=isHoliday?'FFFFE1B5':'FFFFF1CB';
      for(const r of [2,3]) ws.getCell(r,d+2).fill={type:'pattern',pattern:'solid',fgColor:{argb:color}};
    }
  }
  orderedEmployees(schedule,department,employees,shifts,settings).forEach(emp => {
    const row: any[] = [emp.name, ruleText(emp,true)];
    for (let d=1; d<=totalDays; d++) { const entry = schedule.entries.find(e => e.employee_id === emp.id && e.date === iso(schedule.year, schedule.month, d)); row.push(!entry ? '—' : entry.code === normalWork ? '' : entry.code); }
    const excelRow = ws.addRow(row);
    const group = employeeShiftGroup(emp,schedule,shifts,settings);
    const groupColor=hexClean(shiftColor(settings,group));
    for (let c=1; c<=2; c++) excelRow.getCell(c).fill = { type:'pattern', pattern:'solid', fgColor:{argb:`FF${groupColor}`} };
    for (let c=3; c<=totalDays+2; c++) {
      const raw=String(excelRow.getCell(c).value??''); const code=raw||normalWork; const def=codeDefByCode(settings,code);
      if(def){excelRow.getCell(c).fill={type:'pattern',pattern:'solid',fgColor:{argb:`FF${hexClean(def.color)}`}};excelRow.getCell(c).font={color:{argb:`FF${hexClean(def.text_color)}`}}}
      excelRow.getCell(c).alignment = { horizontal:'center' };
    }
  });
  const sortedWidth=Math.max(13,...employees.map(e=>rulesFor(e).length*13)); ws.getColumn(1).width = 22; ws.getColumn(2).width = sortedWidth; for(let c=3;c<=totalDays+2;c++) ws.getColumn(c).width=5;
  ws.eachRow(row => row.eachCell(cell => cell.border = { top:{style:'thin',color:{argb:'FFB7B7B7'}}, bottom:{style:'thin',color:{argb:'FFB7B7B7'}}, left:{style:'thin',color:{argb:'FFB7B7B7'}}, right:{style:'thin',color:{argb:'FFB7B7B7'}} }));
  const legend=scheduleCodes(settings).filter((c: ScheduleCodeDefinition)=>c.active&&c.show_in_legend).map((c: ScheduleCodeDefinition)=>`${c.code} ${c.label}`).join(' | ');
  ws.addRow([]); ws.addRow(['Legenda',legend]);
  const buffer = await wb.xlsx.writeBuffer();
  const scopeFile=scopeLabel?`_${scopeLabel.replace(/[^a-zA-Z0-9À-ÿ_-]+/g,'_')}`:'';
  downloadBlob(new Blob([buffer], { type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `Escala_${department.name}${scopeFile}_${String(schedule.month).padStart(2,'0')}_${schedule.year}.xlsx`);
}

export async function exportSchedulePdf(schedule: Schedule, department: Department, employees: Employee[], shifts: ShiftTemplate[], settings:AppSettings, scopeLabel?:string, holidays:Holiday[] = []) {
  const totalDays = days(schedule.year, schedule.month); const normalWork=codeFor(settings,'work_normal','TR');
  const sorted = orderedEmployees(schedule,department,employees,shifts,settings);
  const groupByName = new Map(sorted.map(e=>[e.name,employeeShiftGroup(e,schedule,shifts,settings)]));
  const doc = new jsPDF({ orientation: 'landscape', unit:'mm', format: employees.length > 20 ? 'a3' : 'a4' });
  doc.setFontSize(15); doc.text(`${settings.app_name} — ${settings.company_name} | ${settings.unit_name} | ${department.name}${scopeLabel?` | ${scopeLabel}`:''}`, 14, 12); doc.setFontSize(9); doc.text(`${String(schedule.month).padStart(2,'0')}/${schedule.year}  •  Status: ${({gerada:'RASCUNHO',rascunho:'RASCUNHO',revisao:'FAZER REVISÃO',alterada:'ALTERADA',publicada:'PUBLICADA'})[schedule.status]}  •  ${schedule.quality_score_kind==='structural_completeness'?'Completude':'Nota da geração (não validada)'}: ${schedule.quality_score}/100`, 14, 18);
  const head = [['Nome', ...Array.from({length:totalDays},(_,i)=>{const dateIso=iso(schedule.year,schedule.month,i+1);return holidayFor(holidays,dateIso)?`${i+1}\nFER`:eveHolidayFor(holidays,dateIso)?`${i+1}\nVÉSP`:String(i+1)})]];
  const body = sorted.map(emp => [emp.name, ...Array.from({length:totalDays},(_,i)=>{ const entry=schedule.entries.find(e=>e.employee_id===emp.id&&e.date===iso(schedule.year,schedule.month,i+1)); return !entry?'—':entry.code===normalWork?'':entry.code; })]);
  autoTable(doc, {
    head, body, startY:22, theme:'grid',
    styles:{fontSize:6,cellPadding:1,halign:'center',lineColor:[164,176,168],lineWidth:.15},
    headStyles:{fillColor:[41,49,45],textColor:[255,255,255],lineColor:[118,132,123],lineWidth:.2},
    bodyStyles:{lineColor:[178,188,181],lineWidth:.15},
    columnStyles:{0:{cellWidth:28,halign:'left'}},
    didParseCell(data){
      if(data.section==='head'&&data.column.index>0){
        const day=data.column.index, dateIso=iso(schedule.year,schedule.month,day);
        if(holidayFor(holidays,dateIso)){data.cell.styles.fillColor=[255,225,181];data.cell.styles.textColor=[79,58,24];}
        else if(eveHolidayFor(holidays,dateIso)){data.cell.styles.fillColor=[255,241,203];data.cell.styles.textColor=[79,58,24];}
      }
      if(data.section==='body'&&data.column.index===0){ const group=groupByName.get(String(data.cell.raw))??'outro'; data.cell.styles.fillColor=rgb(shiftColor(settings,group)); }
      if(data.section==='body'&&data.column.index>0){ const code=String(data.cell.raw||normalWork); const def=codeDefByCode(settings,code); if(def){data.cell.styles.fillColor=rgb(def.color);data.cell.styles.textColor=rgb(def.text_color);} }
    }
  });

  const legendDefs=scheduleCodes(settings).filter((c: ScheduleCodeDefinition)=>c.active&&c.show_in_legend);
  const legendStart=(doc as any).lastAutoTable.finalY+6;
  doc.setFontSize(8); doc.setFont('helvetica','bold'); doc.text('Legenda da escala',14,legendStart); doc.setFont('helvetica','normal');
  autoTable(doc,{
    head:[['Nome','Sigla']],
    body:legendDefs.map(c=>[c.label,c.code]),
    startY:legendStart+2,
    theme:'grid',
    margin:{left:14,right:14},
    tableWidth:105,
    styles:{fontSize:7,cellPadding:1.6,lineColor:[170,181,174],lineWidth:.15},
    headStyles:{fillColor:[41,49,45],textColor:[255,255,255]},
    columnStyles:{0:{cellWidth:82},1:{cellWidth:23,halign:'center',fontStyle:'bold'}},
    didParseCell(data){
      if(data.section==='body'&&data.column.index===1){
        const code=String(data.cell.raw??''); const def=codeDefByCode(settings,code);
        if(def){data.cell.styles.fillColor=rgb(def.color);data.cell.styles.textColor=rgb(def.text_color);}
      }
    }
  });
  const scopeFile=scopeLabel?`_${scopeLabel.replace(/[^a-zA-Z0-9À-ÿ_-]+/g,'_')}`:'';
  doc.save(`Escala_${department.name}${scopeFile}_${String(schedule.month).padStart(2,'0')}_${schedule.year}.pdf`);
}
