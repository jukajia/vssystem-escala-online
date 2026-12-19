import type { AppSettings, ScheduleCodeDefinition } from '../types';

export const DEFAULT_SCHEDULE_CODES: ScheduleCodeDefinition[] = [
  { key:'work_normal', code:'TR', label:'Trabalho normal', description:'Dia normal de trabalho.', color:'#ffffff', text_color:'#26322c', kind:'work', active:true, show_in_legend:false, sort_order:10 },
  { key:'sunday_work_1', code:'T1', label:'1º domingo trabalhado', description:'Primeiro domingo trabalhado dentro do ciclo/controle visual.', color:'#9ec6ed', text_color:'#18344c', kind:'work', active:true, show_in_legend:true, sort_order:20 },
  { key:'sunday_work_2', code:'T2', label:'2º domingo trabalhado', description:'Segundo domingo trabalhado dentro do ciclo/controle visual.', color:'#4e7fb8', text_color:'#ffffff', kind:'work', active:true, show_in_legend:true, sort_order:30 },
  { key:'sunday_off', code:'F', label:'Folga no domingo', description:'Domingo em que o colaborador está de folga.', color:'#ff5b5b', text_color:'#ffffff', kind:'rest', active:true, show_in_legend:true, sort_order:40 },
  { key:'weekly_off', code:'FD', label:'Folga de domingo', description:'Folga de terça a sábado vinculada ao próximo domingo trabalhado.', color:'#35b85c', text_color:'#ffffff', kind:'rest', active:true, show_in_legend:true, sort_order:50 },
  { key:'sunday_off_adjustment', code:'FDA', label:'Folga de domingo anterior', description:'Folga usada exclusivamente na segunda-feira quando referencia o domingo trabalhado imediatamente anterior.', color:'#2f9250', text_color:'#ffffff', kind:'rest', active:true, show_in_legend:true, sort_order:55 },
  { key:'granted_off', code:'FC', label:'Folga concedida', description:'Folga semanal sem vínculo com domingo ou feriado, usada quando não se aplica FD, FDA ou FF.', color:'#8b5aad', text_color:'#ffffff', kind:'rest', active:true, show_in_legend:true, sort_order:60 },
  { key:'holiday_off', code:'FF', label:'Folga de feriado', description:'Folga no próprio feriado ou folga compensatória vinculada a um feriado trabalhado.', color:'#f39c35', text_color:'#ffffff', kind:'rest', active:true, show_in_legend:true, sort_order:65 },
  { key:'vacation', code:'FR', label:'Férias', description:'Colaborador em período de férias.', color:'#fff33a', text_color:'#2b2b2b', kind:'absence', active:true, show_in_legend:true, sort_order:70 },
  { key:'bank_off', code:'FB', label:'Folga banco', description:'Folga relacionada a banco de horas.', color:'#dd1f62', text_color:'#ffffff', kind:'rest', active:true, show_in_legend:true, sort_order:80 },
  { key:'sick_note', code:'AT', label:'Atestado', description:'Ausência justificada por atestado.', color:'#e7edf1', text_color:'#43515a', kind:'absence', active:true, show_in_legend:false, sort_order:90 },
  { key:'leave', code:'AF', label:'Afastamento', description:'Colaborador afastado.', color:'#e7edf1', text_color:'#43515a', kind:'absence', active:true, show_in_legend:false, sort_order:100 },
  { key:'license', code:'LIC', label:'Licença', description:'Colaborador em licença.', color:'#e7edf1', text_color:'#43515a', kind:'absence', active:true, show_in_legend:false, sort_order:110 },
  { key:'training', code:'TRN', label:'Treinamento', description:'Colaborador em treinamento.', color:'#e7edf1', text_color:'#43515a', kind:'absence', active:true, show_in_legend:false, sort_order:120 }
];

export function scheduleCodes(settings: AppSettings): ScheduleCodeDefinition[] {
  const saved = Array.isArray(settings.schedule_codes) && settings.schedule_codes.length ? settings.schedule_codes : [];
  // Migração tolerante: novas siglas entram automaticamente sem apagar cores/siglas personalizadas já salvas.
  const codes = DEFAULT_SCHEDULE_CODES.map(def=>{
    const current=saved.find(c=>c.key===def.key);
    if(!current) return def;
    // Migração sem apagar personalizações: corrigimos apenas os textos antigos
    // conhecidos; sigla, cores, ativação e ordem permanecem exatamente como
    // estavam salvas no banco da unidade.
    if(def.key==='weekly_off'&&current.label==='Folga de domingo'&&current.description==='Folga semanal concedida em dia útil dentro do ciclo.') return {...current,label:def.label,description:def.description};
    if(def.key==='sunday_off_adjustment'&&current.label==='Folga de domingo adicional') return {...current,label:def.label,description:def.description};
    if(def.key==='granted_off'&&current.label==='Folga concedida'&&current.description==='Folga concedida fora do padrão normal da escala.') return {...current,label:def.label,description:def.description};
    return current;
  });
  for(const custom of saved) if(!codes.some(c=>c.key===custom.key)) codes.push(custom);
  return [...codes].sort((a,b)=>a.sort_order-b.sort_order);
}

export function codeDefByKey(settings: AppSettings, key: string): ScheduleCodeDefinition | undefined {
  return scheduleCodes(settings).find(c=>c.key===key);
}

export function codeFor(settings: AppSettings, key: string, fallback: string): string {
  return codeDefByKey(settings,key)?.code?.trim() || fallback;
}

export function codeDefByCode(settings: AppSettings, code: string): ScheduleCodeDefinition | undefined {
  return scheduleCodes(settings).find(c=>c.code===code);
}

export function workCodes(settings: AppSettings): string[] {
  return scheduleCodes(settings).filter(c=>c.active&&c.kind==='work').map(c=>c.code);
}

export function restCodes(settings: AppSettings): string[] {
  return scheduleCodes(settings).filter(c=>c.active&&c.kind==='rest').map(c=>c.code);
}

export function focusWeight(settings: AppSettings, level: string): number {
  const map: Record<string,number> = {
    normal: settings.focus_weight_normal ?? 0,
    baixo: settings.focus_weight_low ?? 8,
    medio: settings.focus_weight_medium ?? 20,
    alto: settings.focus_weight_high ?? 45,
    critico: settings.focus_weight_critical ?? 80
  };
  return map[level] ?? 0;
}

export function shiftColor(settings: AppSettings, group: string): string {
  if(group==='manha') return settings.shift_color_morning || '#eef7e8';
  if(group==='tarde') return settings.shift_color_afternoon || '#d9ebcf';
  if(group==='noite') return settings.shift_color_night || '#bdd9ae';
  return settings.shift_color_other || '#f2f4f2';
}
