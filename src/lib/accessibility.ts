export const modes = ['default','protan','deutan','tritan','mono'] as const;
export type VisualMode = typeof modes[number];
export type VisualPreferences = { mode: VisualMode; highContrast: boolean; icons: boolean };
export const defaults: VisualPreferences = { mode:'default', highContrast:false, icons:true };
export const modeLabels: Record<VisualMode,string> = {
  default:'Padrão do sistema', protan:'Vermelho — protanopia / protanomalia',
  deutan:'Verde — deuteranopia / deuteranomalia', tritan:'Azul — tritanopia / tritanomalia',
  mono:'Monocromático'
};
export function normalizePreferences(value: unknown): VisualPreferences {
  const v = value && typeof value === 'object' ? value as Partial<VisualPreferences> : {};
  return {mode:modes.includes(v.mode as VisualMode)?v.mode!:defaults.mode,
    highContrast:typeof v.highContrast==='boolean'?v.highContrast:defaults.highContrast,
    icons:typeof v.icons==='boolean'?v.icons:defaults.icons};
}
export function luminance(hex:string) {
  const linear = [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=0.04045?c/12.92:((c+.055)/1.055)**2.4);
  return .2126*linear[0]+.7152*linear[1]+.0722*linear[2];
}
export function contrast(a:string,b:string) {
  const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
export function readableColor(bg:string,fg:string) {
  if(!/^#[0-9a-f]{6}$/i.test(bg))return fg;
  if(/^#[0-9a-f]{6}$/i.test(fg)&&contrast(bg,fg)>=4.5)return fg;
  return contrast(bg,'#000000')>=contrast(bg,'#ffffff')?'#000000':'#ffffff';
}
const palettes: Record<Exclude<VisualMode,'default'>,string[]> = {
  protan:['#ffffff','#b9d6f2','#164a80','#ffe0a3','#985000','#e6edf5','#594187','#f5c95d','#d0d5dc','#705210','#e9e9e9'],
  deutan:['#ffffff','#c5e0f7','#174f8d','#fbd3ab','#9a4200','#dfe5f5','#52447c','#f6cf75','#dae0e8','#784400','#eeeeee'],
  tritan:['#ffffff','#cbe7dd','#006353','#ffd4e3','#992b50','#e8dedf','#75405e','#f3b9c0','#d8dddf','#842b36','#eeeeee'],
  mono:['#ffffff','#dedede','#383838','#efefef','#555555','#d0d0d0','#292929','#bdbdbd','#eeeeee','#686868','#f5f5f5']
};
const keyIndex:Record<string,number>={work_normal:0,sunday_work_1:1,sunday_work_2:2,sunday_off:3,weekly_off:4,sunday_off_adjustment:5,granted_off:6,holiday_off:7,vacation:8,bank_off:9};
type Code = {key:string;kind:string;color:string;text_color:string};
export function codeColors(code:Code,p:VisualPreferences) {
  let background = p.mode==='default'?code.color:palettes[p.mode][keyIndex[code.key]??10];
  if(!/^#[0-9a-f]{6}$/i.test(background))background='#ffffff';
  const color=readableColor(background,p.highContrast?'#000000':p.mode==='default'?code.text_color:'#000000');
  return {background,color};
}
export function codeSymbol(key:string,kind:string) {
  if(key==='vacation')return '☀';
  if(key==='sick_note')return '+';
  if(key==='holiday_off')return '◇';
  if(key==='training')return '△';
  if(kind==='rest')return '○';
  if(kind==='work')return '■';
  return '×';
}
export function shiftTint(original:string,p:VisualPreferences,index:number) {
  if(p.mode==='default')return original;
  const colors = p.mode==='mono'?['#f4f4f4','#e7e7e7','#d9d9d9','#f1f1f1']:p.mode==='tritan'?['#e3f4eb','#fce7ed','#dfd4d9','#f1f1f1']:['#eaf3fc','#fff1d5','#dce0ed','#f1f1f1'];
  return colors[index]??colors[3];
}
