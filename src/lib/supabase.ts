import { createClient } from '@supabase/supabase-js';
import { publicConfig } from './publicConfig';
const envUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const envKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
const url = envUrl && !envUrl.includes('SEU-PROJETO') ? envUrl : publicConfig.url;
const key = envKey && !envKey.includes('EXEMPLO') ? envKey : publicConfig.publishableKey;
export const configured = !!(url && key && key.startsWith('sb_publishable_'));
export const supabase = configured ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }) : null;
export function client() { if (!supabase) throw new Error('Conexão não configurada. Solicite ao administrador a configuração do Supabase.'); return supabase; }
const storageKey='vssystem.escala.unidade';
let selectedWorkspace:string|null=null;
try { selectedWorkspace=sessionStorage.getItem(storageKey); } catch {}
export function activeWorkspace(){return selectedWorkspace;}
export function clearWorkspace(){selectedWorkspace=null;try{sessionStorage.removeItem(storageKey)}catch{}}
export function selectWorkspace(id:string){
  // Reload prevents asynchronous operations from the old tab from changing scope.
  try{sessionStorage.setItem(storageKey,id)}catch{throw new Error('Permita armazenamento de sessão para alternar a unidade.')}
  window.location.reload();
}
export async function rpc<T>(operation: string, args: Record<string, unknown> = {}, workspaceOverride?: string): Promise<T> {
  const {data,error} = await client().rpc('escala_rpc',{operation,args:{...args,...((workspaceOverride??selectedWorkspace)?{workspaceId:workspaceOverride??selectedWorkspace}:{})}});
  if(error) {
    if(error.message.includes('ASSINATURA_SOMENTE_CONSULTA')) throw new Error('Assinatura sem acesso de edição. Seus dados continuam disponíveis para consulta.');
    if(error.message.includes('ASSINATURA_LIMITE_LOJAS')) throw new Error('Contrate uma loja adicional antes de cadastrá-la.');
    throw new Error(error.message);
  }
  return data as T;
}
