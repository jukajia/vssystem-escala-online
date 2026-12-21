import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {build} from 'esbuild';
const {outputFiles}=await build({entryPoints:['src/lib/accessibility.ts','src/lib/config.ts'],bundle:true,write:false,outdir:'unused',platform:'node',format:'esm'});
const modules=await Promise.all(outputFiles.map(f=>import('data:text/javascript;base64,'+Buffer.from(f.contents).toString('base64'))));
const visual=modules.find(m=>m.modes),config=modules.find(m=>m.DEFAULT_SCHEDULE_CODES);
test('WCAG 2.2 1.4.3: all schedule codes meet 4.5:1 across five palettes and both contrast settings',()=>{
 for(const mode of visual.modes)for(const highContrast of [false,true])for(const code of config.DEFAULT_SCHEDULE_CODES){
  const style=visual.codeColors(code,{mode,highContrast,icons:true});
  assert.ok(visual.contrast(style.background,style.color)>=4.5,mode+' '+code.key);
  assert.ok(visual.codeSymbol(code.key,code.kind));
 }
});
test('untrusted preferences are normalized; default and custom colors remain available',()=>{
 assert.deepEqual(visual.normalizePreferences({mode:'other',highContrast:'true',icons:0}),visual.defaults);
 assert.deepEqual(visual.normalizePreferences({mode:'mono',highContrast:true,icons:false}),{mode:'mono',highContrast:true,icons:false});
 const c={key:'custom',kind:'rest',color:'#123456',text_color:'#ffffff'};
 assert.equal(visual.codeColors(c,visual.defaults).background,c.color);
 assert.equal(visual.codeColors(c,{...visual.defaults,mode:'mono'}).background,'#f5f5f5');
});
test('RLS: two authenticated users cannot read, insert, update, reassign or delete another user’s preferences',async()=>{
 const db=new PGlite();
 const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
 try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;");
 await db.query('insert into auth.users values ($1),($2)',[a,b]);
 await db.exec(readFileSync('supabase/migrations/20261220235000_visual_preferences.sql','utf8'));
 const as=async uid=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.exec('set role authenticated')};
 await db.exec('set role anon');await assert.rejects(db.query('select * from public.escala_visual_preferences'),/permission denied/);
 await as(a);await db.query("insert into public.escala_visual_preferences(user_id,mode) values ($1,'protan')",[a]);
 await assert.rejects(db.query("insert into public.escala_visual_preferences(user_id,mode) values ($1,'mono')",[b]),/row-level security/);
 await assert.rejects(db.query("update public.escala_visual_preferences set user_id=$1",[b]),/row-level security/);
 await assert.rejects(db.query("update public.escala_visual_preferences set mode='invalid'"),/check constraint/);
 await as(b);assert.equal((await db.query('select * from public.escala_visual_preferences')).rows.length,0);
 await db.query("insert into public.escala_visual_preferences(user_id,mode) values ($1,'tritan')",[b]);
 await db.query("update public.escala_visual_preferences set mode='mono' where user_id=$1",[a]);
 await assert.rejects(db.query("insert into public.escala_visual_preferences(user_id,mode) values ($1,'mono') on conflict(user_id) do update set mode=excluded.mode",[a]),/row-level security/);
 await assert.rejects(db.query('delete from public.escala_visual_preferences where user_id=$1',[a]),/permission denied/);
 await as(a);assert.equal((await db.query('select mode from public.escala_visual_preferences')).rows[0].mode,'protan');
 await db.query("insert into public.escala_visual_preferences(user_id,mode,high_contrast,icons) values ($1,'mono',true,false) on conflict(user_id) do update set mode=excluded.mode,high_contrast=excluded.high_contrast,icons=excluded.icons",[a]);
 assert.deepEqual((await db.query('select mode, high_contrast, icons from public.escala_visual_preferences')).rows[0],{mode:'mono',high_contrast:true,icons:false});
 await db.exec('reset role');await db.query('delete from auth.users where id=$1',[a]);assert.equal((await db.query('select * from public.escala_visual_preferences')).rows.length,1);
 }finally{await db.close()}
});
