// BD Management / Management Reporting (production, admin only).
// All calls go to public.bd_* functions (schema bd). Stage changes go through public.update_shipment_stage.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Stage } from '../lib/constants';

export type BdDept = 'NPP' | 'RARE_DISEASE' | 'BOTH';
export type DelayStatus = 'On track' | 'Warning' | 'Critical' | 'On hold' | 'Delivered';

export interface BdEmployee {
  id: string;
  employee_id: string;
  full_name: string;
  email: string | null;
  mobile_number: string;
  whatsapp_number: string;
  department: BdDept;
  designation: string | null;
  reporting_manager: string | null;
  reporting_manager_whatsapp: string | null;
  joining_date: string | null;
  status: 'Active' | 'Inactive';
  whatsapp_enabled: boolean;
  created_at: string;
  updated_at: string;
  total_orders: number;
  active_orders: number;
  delivered_orders: number;
  delayed_orders: number;
  updated_today: number;
}

export interface BdOrder {
  id: string;
  code: string;
  dept: 'NPP' | 'RARE_DISEASE';
  type: 'NPP' | 'Rare Disease';
  patient: string | null;
  hospital: string | null;
  medicine: string | null;
  qty: string | null;
  stage: Stage;
  prev: Stage | null;
  entered: string;
  updated: string;
  note: string | null;
  remarks: string | null;
  next: string | null;
  hold: boolean;
  delivered_on: string | null;
  legacy_owner: string | null;
  bd_id: string | null;
  bd_name: string | null;
  bd_emp: string | null;
  pending: number | null;
  delay: DelayStatus;
}

export interface BdHistory {
  id: number;
  order_id: string;
  shipment_code: string;
  prev_name: string | null;
  new_name: string | null;
  reason: string | null;
  changed_by_name: string | null;
  changed_at: string;
}

export interface BdUpdate {
  id: number;
  order_id: string;
  shipment_code: string;
  previous_stage: Stage | null;
  new_stage: Stage;
  remarks: string | null;
  next_action: string | null;
  source: 'app' | 'production_sync';
  updated_by_name: string | null;
  updated_at: string;
}

export type NotifStatus = 'pending' | 'processing' | 'sent' | 'delivered' | 'read' | 'failed' | 'retry_required' | 'dry_run' | 'skipped';
export interface BdNotification {
  id: number;
  kind: 'status_change' | 'delay_critical' | 'assignment';
  order_id: string | null;
  shipment_code: string | null;
  recipient_employee_id: string | null;
  recipient_name: string | null;
  recipient_whatsapp: string | null;
  status: NotifStatus;
  attempts: number;
  last_error: string | null;
  provider_message_id: string | null;
  created_at: string;
}

export interface BdImportLog {
  id: number;
  file_name: string | null;
  mode: string;
  total: number;
  added: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: { row: number; employee_id: string; name: string; reason: string }[];
  imported_by_name: string | null;
  imported_at: string;
}

export interface EodKpis {
  total_active: number;
  npp_active: number;
  rare_active: number;
  updated_today: number;
  delivered_today: number;
  pending: number;
  delayed: number;
  critical: number;
  awaiting_import_permit: number;
  in_customs: number;
  awaiting_clearance: number;
  awaiting_pod: number;
  no_bd_owner: number;
}
export interface EodReport {
  id: number;
  report_date: string;
  generated_at: string;
  trigger: 'cron' | 'manual';
  kpis: EodKpis;
  row_count: number;
  sheets_status: string;
  dashboard_status: string;
}
export interface EodRow {
  report_date: string;
  order_id: string;
  shipment_code: string;
  patient_name: string | null;
  medicine_name: string | null;
  order_type: string;
  bd_employee_id: string | null;
  bd_owner_name: string | null;
  current_stage: string;
  previous_stage: string | null;
  last_updated: string | null;
  pending_days: number | null;
  remarks: string | null;
  next_action: string | null;
  delay_status: DelayStatus;
  updated_today: boolean;
  delivered_today: boolean;
}

export interface BdSettings {
  warn_days: number;
  critical_days: number;
  eod_time: string;
  timezone: string;
  working_days: string;
  management_employee_ids: string[];
  whatsapp_mode: 'dry_run' | 'test_number' | 'live';
  test_whatsapp_number: string | null;
  sheet_url: string | null;
  last_refresh_at: string | null;
  wa_phone_number_id?: string | null;
  wa_integration?: string;
  wa_send_mode?: 'text' | 'template';
  wa_template_name?: string | null;
  wa_template_lang?: string;
  test_hourly_cap?: number;
  delay_alerts_live?: boolean;
}

export interface BdSnapshot {
  today: string;
  settings: BdSettings;
  employees: BdEmployee[];
  orders: BdOrder[];
  history: BdHistory[];
  updates: BdUpdate[];
  notifications: BdNotification[];
  notification_counts: Partial<Record<NotifStatus, number>> | null;
  imports: BdImportLog[];
  eod_reports: EodReport[];
}

export interface ImportRowResult {
  row: number;
  status: 'new' | 'update' | 'unchanged' | 'exists_skipped' | 'invalid';
  errors: string[];
  data: Record<string, string | null>;
  changes: Record<string, { from: unknown; to: unknown }>;
}
export interface ImportResult {
  total: number;
  new: number;
  update: number;
  unchanged: number;
  exists_skipped: number;
  invalid: number;
  duplicates: number;
  applied: boolean;
  rows: ImportRowResult[];
  failures: { row: number; employee_id: string; name: string; reason: string }[];
}

/** Messages from the bd_* functions are written for people (validation, duplicates), so they are shown as-is. */
export function errMsg(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e ?? '');
  if (/failed to fetch|network/i.test(m)) return 'Network problem. Check your connection and retry.';
  return m || 'Something went wrong. Please retry.';
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message || 'Request failed');
  return data as T;
}

export const bdApi = {
  snapshot: () => rpc<BdSnapshot>('bd_snapshot'),
  eodRows: (reportId: number) => rpc<EodRow[]>('bd_eod_rows', { p_report_id: reportId }),
  message: (id: number) => rpc<string>('bd_notification_message', { p_id: id }),
  saveEmployee: (p: Record<string, unknown>, id?: string) => rpc<string>('bd_save_employee', { p, p_id: id ?? null }),
  setStatus: (id: string, status: 'Active' | 'Inactive', reassignTo?: string | null) =>
    rpc<number>('bd_set_employee_status', { p_id: id, p_status: status, p_reassign_to: reassignTo ?? null }),
  importEmployees: (rows: Record<string, unknown>[], mode: 'new_only' | 'new_and_update', file: string, apply: boolean) =>
    rpc<ImportResult>('bd_import_employees', { p_rows: rows, p_mode: mode, p_file: file, p_apply: apply }),
  assign: (orderIds: string[], bdId: string | null, reason?: string) =>
    rpc<number>('bd_assign_orders', { p_orders: orderIds, p_bd: bdId, p_reason: reason ?? null }),
  updateStage: (orderId: string, stage: Stage, remarks?: string, next?: string) =>
    rpc<void>('bd_update_stage', { p_order: orderId, p_stage: stage, p_remarks: remarks ?? null, p_next: next ?? null }),
  saveSettings: (p: Partial<BdSettings>) => rpc<void>('bd_save_settings', { p }),
  run: (job: 'refresh' | 'delays' | 'eod' | 'eod_force', date?: string) => rpc<Record<string, unknown>>('bd_run', { p_job: job, p_date: date ?? null }),
};

/** Loads the whole BD snapshot; refreshes every 60 s while the page is open. */
export function useBdData() {
  const [data, setData] = useState<BdSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      setData(await bdApi.snapshot());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
    const t = setInterval(reload, 60_000);
    return () => clearInterval(t);
  }, [reload]);

  return { data, error, loading, reload };
}

export const DEPT_NAME: Record<BdDept | 'NPP' | 'RARE_DISEASE', string> = { NPP: 'NPP', RARE_DISEASE: 'Rare Disease', BOTH: 'Both' };

export function fmtIST(v: string | null | undefined, withTime = true): string {
  if (!v) return '—';
  const d = new Date(v.length === 10 ? `${v}T00:00:00+05:30` : v);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(d);
}
