import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
const bundle=await build({entryPoints:['src/lib/scheduler.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {generateSchedule,validateExistingSchedule}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const sql=readFileSync('supabase/migrations/20261219144523_vssystem_escala_multi_company_multi_store.sql','utf8');
const settings=JSON.parse(sql.match(/\$json\$(.*?)\$json\$/s)[1]);
test('motor gera todos os dias para funcionários ativos e preserva ausência, folgas e escopo',()=>{
 const employees=[
  {id:1,department_id:101,name:'Pessoa A',registration:'A',gender:'M',job_title:'Atendente',schedule_type:'5x2',custom_pattern:'',daily_target_minutes:480,preferred_weekday:1,day_off_mode:'fixed',default_shift_id:102,active:true,notes:''},
  {id:2,department_id:101,name:'Pessoa B',registration:'B',gender:'F',job_title:'Atendente',schedule_type:'6x1',custom_pattern:'',daily_target_minutes:480,preferred_weekday:null,day_off_mode:'automatic',default_shift_id:102,active:true,notes:''},
  {id:3,department_id:999,name:'Outro setor',registration:'C',gender:'N',job_title:'Atendente',schedule_type:'5x2',custom_pattern:'',daily_target_minutes:480,preferred_weekday:null,day_off_mode:'automatic',default_shift_id:102,active:true,notes:''}
 ];
 const shifts=[{id:102,name:'Diurno',category:'manha',start_time:'08:00',end_time:'17:00',break_minutes:60,target_minutes:480,active:true}];
 const params={year:2027,month:2,departmentId:101,employees,shifts,coverage:[],focusDays:[],holidays:[],holidayCompensations:[],absences:[{employee_id:1,start_date:'2027-02-10',end_date:'2027-02-12',absence_type:'Ferias',active:true,note:''}],settings};
 const r=generateSchedule(params);
 assert.equal(r.entries.length,56);
 assert.equal(new Set(r.entries.map(e=>e.employee_id+'|'+e.date)).size,56);
 assert.ok(r.entries.every(e=>e.employee_id===1||e.employee_id===2));
 assert.equal(r.entries.find(e=>e.employee_id===1&&e.date==='2027-02-11').code,'FR');
 assert.ok(r.entries.some(e=>e.employee_id===1&&e.shift_id===null));
 assert.ok(Number.isFinite(r.quality_score));
 assert.ok(Array.isArray(validateExistingSchedule({...params,entries:r.entries})));
});
