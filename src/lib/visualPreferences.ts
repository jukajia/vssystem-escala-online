import { client } from './supabase';
import { defaults, normalizePreferences, type VisualPreferences } from './accessibility';
const cacheKey=(uid:string)=>'vssystem.escala.visual.v1.'+uid;
export function cachedPreferences(uid:string):VisualPreferences {
  try {return normalizePreferences(JSON.parse(localStorage.getItem(cacheKey(uid))??'null'))}catch{return defaults}
}
export function cachePreferences(uid:string,p:VisualPreferences) {
  try{localStorage.setItem(cacheKey(uid),JSON.stringify(p))}catch{/* browser may disallow storage */}
}
export async function loadVisualPreferences(uid:string) {
  const {data,error}=await client().from('escala_visual_preferences').select('mode,high_contrast,icons').eq('user_id',uid).maybeSingle();
  if(error)throw error;
  return data?normalizePreferences({mode:data.mode,highContrast:data.high_contrast,icons:data.icons}):defaults;
}
export async function saveVisualPreferences(uid:string,p:VisualPreferences) {
  const {error}=await client().from('escala_visual_preferences').upsert({user_id:uid,mode:p.mode,high_contrast:p.highContrast,icons:p.icons},{onConflict:'user_id'});
  if(error)throw error;
  cachePreferences(uid,p);
}
