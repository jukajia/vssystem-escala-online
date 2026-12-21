import {test,expect} from '@playwright/test';
import axe from 'axe-core';
const uid='11111111-1111-4111-8111-111111111111';
const user={id:1,username:'pessoa@example.test',responsible_name:'Pessoa Teste',role:'admin',active:true,department_id:null,workspace_id:'unit-test',company_admin:false,must_change_password:false};
const settings={company_name:'Empresa teste',unit_name:'Matriz',legal_profile_name:'Teste',daily_target_minutes:480,weekly_target_minutes:2400,schedule_codes:[]};
const bootstrap={departments:[{id:1,name:'Geral',active:true}],employees:[],shifts:[],coverage:[],focus_days:[],holidays:[],holiday_compensations:[],absences:[],settings,users:[],audits:[]};
test('profile preferences: keyboard, WCAG checks, preview, save, reload and mobile',async({page})=>{
 let stored:Record<string,unknown>|null=null;
 await page.addInitScript(({uid})=>{
  const session={access_token:'fake-token',refresh_token:'fake-refresh-token',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:{id:uid,email:'pessoa@example.test',aud:'authenticated',app_metadata:{},user_metadata:{},created_at:new Date().toISOString()}};
  localStorage.setItem('sb-127-auth-token',JSON.stringify(session));
 },{uid});
 await page.route('http://127.0.0.1:54321/**',async route=>{
  const req=route.request(); const url=req.url();const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'*'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(url.includes('/rpc/escala_rpc')){const {operation}=req.postDataJSON();const body=operation==='profile'?user:operation==='bootstrap'?bootstrap:operation==='list_stores'?[]:null;return route.fulfill({json:body,headers})}
  if(url.includes('/escala_visual_preferences')){
   if(req.method()==='POST'){stored=req.postDataJSON();return route.fulfill({status:201,headers,body:''})}
   return route.fulfill({json:stored?[stored]:[],headers});
  }
  return route.fulfill({status:404,headers});
 });
 // Explicitly disallow requests to the live database, even if configuration regresses.
 await page.route('https://*.supabase.co/**',route=>route.abort());
 await page.goto('/');
 await page.getByRole('button',{name:'Meu perfil'}).click();
 await expect(page.getByRole('heading',{name:'Acessibilidade visual'})).toBeVisible();
 await expect(page.getByRole('radio',{name:'Padrão do sistema'})).toBeChecked();
 await page.addScriptTag({content:axe.source});
 const audit=async(label:string)=>{
  const result=await page.evaluate(async()=> (await (window as any).axe.run('.visual-panel',{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})).violations.map((v:any)=>({id:v.id,nodes:v.nodes.map((n:any)=>({target:n.target,summary:n.failureSummary}))})));
  expect(result,label).toEqual([]);
 };
 for(const [name,mode] of [['Padrão do sistema','default'],['Vermelho','protan'],['Verde','deutan'],['Azul','tritan'],['Monocromático','mono']]){
  await page.getByRole('radio',{name:new RegExp(name)}).check();
  await audit(name+' preview');
  if(mode!=='default'){
   await page.getByRole('button',{name:'Salvar preferências'}).click();
   await expect(page.locator('.app-shell')).toHaveAttribute('data-visual-mode',mode);
   await audit(name+' applied');
  }
  const contrast=page.getByRole('checkbox',{name:/Alto contraste/});
  await contrast.check();
  await page.getByRole('button',{name:'Salvar preferências'}).click();
  await expect(page.locator('.app-shell')).toHaveAttribute('data-visual-contrast','true');
  await audit(name+' high contrast');
  await contrast.uncheck();
  await page.getByRole('button',{name:'Salvar preferências'}).click();
  await expect(page.locator('.app-shell')).toHaveAttribute('data-visual-contrast','false');
 }
 const contrast=page.getByRole('checkbox',{name:/Alto contraste/});await contrast.focus();await page.keyboard.press('Space');await expect(contrast).toBeChecked();
 await page.getByRole('checkbox',{name:/Ícones/}).uncheck();
 await page.getByRole('button',{name:'Salvar preferências'}).click();
 await expect(page.getByRole('status').filter({hasText:'Preferências salvas'})).toBeVisible();
 await expect(page.locator('.app-shell')).toHaveAttribute('data-visual-mode','mono');
 expect(stored).toEqual({user_id:uid,mode:'mono',high_contrast:true,icons:false});
 await page.reload();await page.getByRole('button',{name:'Meu perfil'}).click();
 await expect(page.getByRole('radio',{name:'Monocromático'})).toBeChecked();await expect(page.getByRole('checkbox',{name:/Ícones/})).not.toBeChecked();
 await page.setViewportSize({width:390,height:844});
 await expect(page.getByRole('heading',{name:'Meu perfil'})).toBeVisible();
 await page.getByRole('button',{name:'Restaurar padrão'}).click();
 await page.getByRole('button',{name:'Salvar preferências'}).click();
 await expect(page.locator('.app-shell')).toHaveAttribute('data-visual-mode','default');
});
