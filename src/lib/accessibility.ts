import { createContext, useContext } from 'react';
import type { ScheduleCodeDefinition } from '../types';

export const visualModes = ['standard','protanopia','deuteranopia','tritanopia','monochrome','high-contrast'] as const;
export type VisualMode = typeof visualModes[number];
export type VisualPreferences = { mode: VisualMode; icons: boolean };
export const defaultVisual: VisualPreferences = { mode: 'standard', icons: false };
export const VisualContext = createContext<VisualPreferences>(defaultVisual);
export const useVisual = () => useContext(VisualContext);
export function normalizeVisual(value: unknown): VisualPreferences {
  const v = value as Partial<VisualPreferences> | null;
  return { mode: visualModes.includes(v?.mode as VisualMode) ? v!.mode! : 'standard', icons: v?.icons === true };
}

type Category = 'work' | 'rest' | 'absence' | 'informative';
const palettes: Record<Exclude<VisualMode,'standard'>, Record<Category,string>> = {
  protanopia: {work:'#d7ecff',rest:'#f7da82',absence:'#e3d6f5',informative:'#e6e8eb'},
  deuteranopia: {work:'#d1eafa',rest:'#f5cf81',absence:'#e8d8f7',informative:'#e5e7eb'},
  tritanopia: {work:'#e2f2e6',rest:'#f5c5d0',absence:'#eddfc0',informative:'#e5e7eb'},
  monochrome: {work:'#ffffff',rest:'#c8c8c8',absence:'#e5e5e5',informative:'#eeeeee'},
  'high-contrast': {work:'#ffffff',rest:'#111111',absence:'#ffde00',informative:'#e8e8e8'},
};
export function luminance(hex: string): number {
  const channels = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4);
  return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];
}
export function contrast(a:string,b:string):number {
  const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
export function accessibleCode(code: ScheduleCodeDefinition, mode: VisualMode) {
  const background = mode==='standard' && /^#[0-9a-f]{6}$/i.test(code.color) ? code.color : mode==='standard' ? '#ffffff' : palettes[mode][code.kind] ?? '#eeeeee';
  const preferred = /^#[0-9a-f]{6}$/i.test(code.text_color) ? code.text_color : '#111111';
  const text = mode==='standard' && contrast(background,preferred)>=4.5 ? preferred : contrast(background,'#000000')>=4.5 ? '#000000' : '#ffffff';
  return {...code,color:background,text_color:text};
}
export const categorySymbol: Record<Category,string> = {work:'●',rest:'◆',absence:'▲',informative:'■'};
