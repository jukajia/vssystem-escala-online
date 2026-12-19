import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({mode})=>{
  const env=loadEnv(mode,process.cwd(),'VITE_');
  const key=env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if(key && !key.includes('EXEMPLO')){
    // Prevent accidental release of a privileged database key into the static site.
    let valid=key.startsWith('sb_publishable_');
    if(!valid){
      try { valid=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8')).role==='anon' } catch {}
    }
    if(!valid)throw new Error('Use somente a chave publishable ou anon do Supabase. Nunca use service_role ou secret key.');
  }
  return {base:'./',plugins:[react()],build:{target:'es2022'}};
});
