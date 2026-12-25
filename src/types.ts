export type Role = 'admin' | 'rh' | 'gerente' | 'subgerente' | 'encarregado';
export type ScheduleType = '5x2' | '4x3' | '6x1' | '12x36' | 'personalizada';
export type FocusLevel = 'normal' | 'baixo' | 'medio' | 'alto' | 'critico';
export type ScheduleStatus = 'rascunho' | 'gerada' | 'publicada' | 'alterada' | 'revisao';
export type DemandLevel = 'baixo' | 'medio' | 'alto' | 'critico';
export type DayOffMode = 'automatic' | 'preferred' | 'fixed';

export interface User {
  id: number;
  username: string;
  role: Role;
  department_id: number | null;
  department_name?: string | null;
  responsible_name: string;
  active: boolean;
  must_change_password: boolean;
  company_admin?: boolean;
  workspace_id?: string;
  workspace_name?: string;
  job_title?: string;
}

export interface StoreWorkspace { id: string; name: string; company_name: string; }

export interface CompanyDepartment { name: string; store_ids: string[]; }

export interface Department {
  id: number;
  name: string;
  active: boolean;
}

export interface Employee {
  id: number;
  department_id: number;
  department_name?: string;
  name: string;
  registration: string;
  gender: 'F' | 'M' | 'N';
  job_title: string;
  schedule_type: ScheduleType;
  custom_pattern: string;
  daily_target_minutes: number;
  preferred_weekday: number | null; // 1=seg ... 7=dom
  day_off_mode: DayOffMode | `rules-v1:${string}`;
  default_shift_id: number | null;
  active: boolean;
  notes: string;
}

export interface ShiftTemplate {
  id: number;
  name: string;
  category: 'manha' | 'tarde' | 'noite' | 'domingo' | 'personalizado';
  start_time: string;
  end_time: string;
  break_minutes: number;
  target_minutes: number;
  active: boolean;
}

export interface CoverageRule {
  id: number;
  department_id: number;
  weekday: number;
  shift_category: string | null;
  job_title: string | null;
  minimum: number;
}

export interface FocusDay {
  id: number;
  department_id: number | null;
  date: string | null;
  weekday: number | null;
  label: string;
  level: FocusLevel;
  active: boolean;
}

export type AbsenceType = 'Ferias' | 'Atestado' | 'Afastamento' | 'Licenca' | 'Treinamento' | 'Banco de Horas' | 'Outro';
export interface Absence {
  id: number;
  employee_id: number;
  start_date: string;
  end_date: string;
  absence_type: AbsenceType;
  note: string;
  active: boolean;
}

export type HolidayCompensationMode = 'none' | 'cct_indemnity' | 'paid_100' | 'paid_50_plus_day_off';

export interface Holiday {
  id: number;
  date: string;
  name: string;
  kind: 'nacional' | 'estadual' | 'municipal' | 'interno';
  store_open: boolean;
  counts_as_rest: boolean;
  focus_level: FocusLevel | null;
  eve_focus_level: FocusLevel | null;
  compensation_mode: HolidayCompensationMode;
  compensation_deadline_days: number;
  active: boolean;
}

export interface HolidayCompensation {
  id: number;
  holiday_id: number;
  employee_id: number;
  holiday_date: string;
  holiday_name: string;
  compensation_date: string | null;
  status: 'pending' | 'scheduled' | 'cancelled';
  note: string;
  created_at: string;
  updated_at: string;
}

export type ScheduleCodeKind = 'work' | 'rest' | 'absence' | 'informative';
export interface ScheduleCodeDefinition {
  key: string; // chave interna estável; não editar
  code: string; // sigla visível e gravada na escala
  label: string;
  description: string;
  color: string;
  text_color: string;
  kind: ScheduleCodeKind;
  active: boolean;
  show_in_legend: boolean;
  sort_order: number;
}

export interface AppSettings {
  app_name: string;
  company_name: string;
  unit_name: string;

  legal_profile_name: string;
  legal_profile_status: string;
  legal_document_type: string;
  legal_document_registration: string;
  legal_valid_from: string;
  legal_valid_to: string;
  legal_region: string;
  legal_notes: string;

  daily_target_minutes: number;
  weekly_target_minutes: number;
  max_consecutive_days: number;
  min_break_minutes: number;
  max_break_minutes: number;
  max_extra_minutes: number;
  max_continuous_minutes: number;
  min_intershift_minutes: number;
  weekly_rest_minutes: number;
  safety_margin_minutes: number;
  point_tolerance_minutes: number;

  night_start_time: string;
  night_end_time: string;
  night_hour_real_seconds: number;

  max_sundays_per_month: number; // 0 = desativado
  max_consecutive_worked_sundays: number; // 0 = desativado
  female_alternate_sundays: boolean;
  prefer_sunday_rest: boolean;

  focus_weight_normal: number;
  focus_weight_low: number;
  focus_weight_medium: number;
  focus_weight_high: number;
  focus_weight_critical: number;

  shift_color_morning: string;
  shift_color_afternoon: string;
  shift_color_night: string;
  shift_color_other: string;

  block_legal_violations: boolean;
  block_coverage_on_publish: boolean;
  allow_admin_rh_exception: boolean;
  require_reason_after_publish: boolean;
  rh_edit_timeout_minutes: number;
  backup_retention_count: number;

  cashier_productivity_per_hour: number;
  cashier_buffer_percent: number;
  cashier_daily_medium_revenue: number;
  cashier_daily_high_revenue: number;
  cashier_daily_critical_revenue: number;
  cashier_hour_medium_customers: number;
  cashier_hour_high_customers: number;
  cashier_hour_critical_customers: number;
  cashier_convenio_day: number;
  cashier_convenio_next_weekend: boolean;

  schedule_codes: ScheduleCodeDefinition[];
}

export interface ScheduleEntry {
  id?: number;
  schedule_id?: number;
  employee_id: number;
  date: string;
  code: string;
  shift_id: number | null;
  locked: boolean;
  note: string;
}

export interface Schedule {
  id?: number;
  department_id: number;
  year: number;
  month: number;
  status: ScheduleStatus;
  version: number;
  quality_score: number;
  quality_score_kind?: 'structural_completeness';
  generated_at?: string;
  published_at?: string | null;
  updated_at?: string | null;
  review_requested_by?: string | null;
  review_requested_at?: string | null;
  review_requested_user?: string | null;
  review_reason?: string | null;
  review_note?: string | null;
  review_closed_at?: string | null;
  review_round?: number;
  entries: ScheduleEntry[];
}

export interface AuditLog {
  id: number;
  created_at: string;
  username: string;
  responsible_name: string;
  action: string;
  entity: string;
  entity_id: string;
  old_value: string;
  new_value: string;
  reason: string;
}

export interface BillingStatus {
  state: 'trial' | 'active' | 'grace' | 'readonly';
  can_write: boolean;
  trial_ends_at: string;
  paid_until: string | null;
  grace_ends_at: string | null;
  store_count?: number;
  unit_price_cents?: number;
  monthly_price_cents?: number;
  paid_store_limit?: number;
  can_add_store?: boolean;
  sandbox_enabled?: boolean;
  payment_review?: boolean;
}
export interface BootstrapData {
  billing?: BillingStatus;
  departments: Department[];
  employees: Employee[];
  shifts: ShiftTemplate[];
  coverage: CoverageRule[];
  focus_days: FocusDay[];
  holidays: Holiday[];
  holiday_compensations: HolidayCompensation[];
  absences: Absence[];
  settings: AppSettings;
  users: User[];
  audits: AuditLog[];
}

export interface ServerIdentity {
  unit_code: string;
  unit_name: string;
  brand_name: string;
  server_ip: string;
  detected: boolean;
}

export interface LoginResult {
  user: User;
}

export interface GenerationIssue {
  severity: 'critical' | 'warning' | 'info';
  date?: string;
  employee_id?: number;
  message: string;
}

export interface GenerationResult {
  entries: ScheduleEntry[];
  issues: GenerationIssue[];
  quality_score: number;
  metrics: {
    legal: number;
    coverage: number;
    balance: number;
    focus: number;
    preferences: number;
  };
}



export interface CashierDailyHistory {
  id?: number;
  date: string;
  revenue: number;
  customers: number;
  source_label: string;
  note: string;
}

export interface CashierHourlyHistory {
  id?: number;
  date: string;
  time: string;
  revenue: number;
  customers: number;
  source_label: string;
}

export interface CashierHistoryBundle {
  daily: CashierDailyHistory[];
  hourly: CashierHourlyHistory[];
}

export interface CashierHourlyDemand {
  time: string;
  customers: number;
  revenue: number;
  available_operators: number;
  manual_required_operators: number | null;
}

export interface CashierDayPlan {
  date: string;
  customers: number;
  revenue: number;
  level: DemandLevel;
  adjustment_percent: number;
  store_open: boolean;
  note: string;
  hourly: CashierHourlyDemand[];
}

export interface CashierScenario {
  id?: number;
  name: string;
  department_id: number;
  start_date: string;
  end_date: string;
  source_label: string;
  productivity_per_hour: number;
  buffer_percent: number;
  created_by: string;
  updated_at?: string;
  days: CashierDayPlan[];
}
