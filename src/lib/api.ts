import type { BillingStatus, Absence, BootstrapData, CompanyDepartment, Department, CashierHistoryBundle, CashierDailyHistory, CashierHourlyHistory, CashierScenario, CoverageRule, Employee, FocusDay, Holiday, HolidayCompensation, LoginResult, Schedule, ShiftTemplate, User, StoreWorkspace } from '../types';
import type { VisualPreferences } from './accessibility';
import { client, rpc, supabase, activeWorkspace, clearWorkspace, selectWorkspace } from './supabase';

export const api = {
 mode: 'Online / Supabase',
 getVisualPreferences: () => rpc<VisualPreferences>('get_visual_preferences'),
 saveVisualPreferences: async (preferences:VisualPreferences) => {await rpc<VisualPreferences>('save_visual_preferences',{preferences});},
 billingStatus: () => rpc<BillingStatus>('billing_status'),
 onboardingStatus: () => rpc<{approved:boolean}>('onboarding_status'),
 acceptInvite: (code:string) => rpc<User>('accept_invite',{code}),
 profile: () => rpc<User|null>('profile'),
 listStores:()=>rpc<StoreWorkspace[]>('list_stores'),
 createStore:(name:string)=>rpc<StoreWorkspace>('create_store',{name}),
 activeWorkspace, clearWorkspace, selectWorkspace,
 createWorkspace: (name:string,unit:string,owner:string) => rpc<User>('create_workspace',{name,unit,owner}),
 async login(email:string,password:string):Promise<LoginResult> {
   const {error}=await client().auth.signInWithPassword({email,password});
   if(error) throw new Error('E-mail ou senha inválidos, ou e-mail ainda não confirmado.');
   const user=await rpc<User|null>('profile');
   return {user: user as User};
 },
 async signUp(email:string,password:string) {
   const {data,error}=await client().auth.signUp({email,password,options:{emailRedirectTo:window.location.origin+window.location.pathname}});
   if(error) throw new Error(error.message);
   return !!data.session;
 },
 async changePassword(_id:number,password:string) {
   const {error}=await client().auth.updateUser({password}); if(error) throw new Error(error.message); return true;
 },
 async resetPassword(email:string){const {error}=await client().auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+window.location.pathname});if(error)throw new Error(error.message);},
 async logout(){if(supabase){const {error}=await supabase.auth.signOut();if(error)throw new Error(error.message);}},
 bootstrap:()=>rpc<BootstrapData>('bootstrap'),
 saveEmployee:(employee:Partial<Employee>)=>rpc<boolean>('save_employee',{employee}),
 setEmployeeActive:(id:number,active:boolean)=>rpc<boolean>('set_employee_active',{id,active}),
 deleteEmployee:(id:number)=>rpc<boolean>('delete_employee',{id}),
 saveUser:(user:unknown,workspaceId?:string)=>rpc<{ok:boolean;invite_code?:string;expires_at?:string}>('save_user',{user},workspaceId),
 listCompanyUsers:()=>rpc<User[]>('list_company_users'),
 listStoreDepartments:(workspaceId:string)=>rpc<Department[]>('list_store_departments',{},workspaceId),
 listCompanyDepartments:()=>rpc<CompanyDepartment[]>('list_company_departments'),
 linkCompanyDepartment:(name:string,storeIds:string[])=>rpc<number>('link_company_department',{name,storeIds}),
 saveDepartment:(name:string)=>rpc<boolean>('save_department',{name}),
 saveCoverage:(rule:Partial<CoverageRule>)=>rpc<boolean>('save_coverage',{rule}),
 deleteCoverage:(id:number)=>rpc<boolean>('delete_coverage',{id}),
 saveFocus:(day:Partial<FocusDay>)=>rpc<boolean>('save_focus',{day}),
 deleteFocus:(id:number)=>rpc<boolean>('delete_focus',{id}),
 saveHoliday:(day:Partial<Holiday>)=>rpc<boolean>('save_holiday',{day}),
 saveHolidayCompensation:(item:HolidayCompensation)=>rpc<boolean>('save_holiday_compensation',{item}),
 deleteHoliday:(id:number)=>rpc<boolean>('delete_holiday',{id}),
 saveAbsence:(item:Partial<Absence>)=>rpc<boolean>('save_absence',{item}),
 deleteAbsence:(id:number)=>rpc<boolean>('delete_absence',{id}),
 saveShift:(shift:Partial<ShiftTemplate>)=>rpc<boolean>('save_shift',{shift}),
 saveSettings:(settings:unknown)=>rpc<boolean>('save_settings',{settings}),
 listCashierScenarios:()=>rpc<CashierScenario[]>('list_cashier_scenarios'),
 saveCashierScenario:(scenario:CashierScenario)=>rpc<CashierScenario>('save_cashier_scenario',{scenario}),
 deleteCashierScenario:(id:number)=>rpc<boolean>('delete_cashier_scenario',{id}),
 listCashierHistory:(startDate:string,endDate:string)=>rpc<CashierHistoryBundle>('list_cashier_history',{startDate,endDate}),
 importCashierHistory:(kind:'daily'|'hourly',rows:Array<CashierDailyHistory|CashierHourlyHistory>,sourceLabel:string)=>rpc<number>('import_cashier_history',{kind,rows,sourceLabel}),
 loadSchedule:(departmentId:number,year:number,month:number)=>rpc<Schedule|null>('load_schedule',{departmentId,year,month}),
 saveSchedule:(schedule:Schedule,_username:string,_responsibleName:string,reason='')=>rpc<boolean>('save_schedule',{schedule,reason}),
 requestScheduleRevision:(departmentId:number,year:number,month:number,requesterName:string,reason:string,note='')=>rpc<boolean>('request_schedule_revision',{departmentId,year,month,requesterName,reason,note}),
 addAudit:(_username:string,_responsibleName:string,action:string,entity:string,entityId:string,oldValue:string,newValue:string,reason:string)=>rpc<boolean>('add_audit',{action,entity,entityId,oldValue,newValue,reason}),
 async createBackup():Promise<string>{
   const data=await rpc<unknown>('export_workspace');
   const name='VSSystem_Escala_Backup_'+new Date().toISOString().slice(0,10)+'.json';
   const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download=name;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);return name;
 }
};
