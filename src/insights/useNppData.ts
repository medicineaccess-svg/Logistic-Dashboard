import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { ShipmentOverview, StockItem } from '../lib/types';
import { useRealtimeRefresh } from '../hooks/useRealtime';

const COLUMNS =
  'id,shipment_code,patient_name,hospital_name,doctor_name,medicine_name,quantity_text,current_stage,owner_name,payment_status,outstanding_amount,currency,gst_status,is_foc,delivery_date,pod_received,is_on_hold,hold_reason,is_open,is_stuck,stuck_reason,days_since_update,days_in_stage,last_activity_at,created_at,order_placed_date,stage_order,awb_number,status_text';

export type NppRow = Pick<
  ShipmentOverview,
  | 'id'
  | 'shipment_code'
  | 'patient_name'
  | 'hospital_name'
  | 'doctor_name'
  | 'medicine_name'
  | 'quantity_text'
  | 'current_stage'
  | 'owner_name'
  | 'payment_status'
  | 'outstanding_amount'
  | 'currency'
  | 'gst_status'
  | 'is_foc'
  | 'delivery_date'
  | 'pod_received'
  | 'is_on_hold'
  | 'hold_reason'
  | 'is_open'
  | 'is_stuck'
  | 'stuck_reason'
  | 'days_since_update'
  | 'days_in_stage'
  | 'last_activity_at'
  | 'created_at'
  | 'order_placed_date'
  | 'stage_order'
  | 'awb_number'
  | 'status_text'
>;

export interface Slicers {
  /** 'All' or a month 'YYYY-MM' of the order date. */
  orderMonth: string;
  stage: string;
  owner: string;
}
export const EMPTY_SLICERS: Slicers = { orderMonth: 'All', stage: 'All', owner: 'All' };

/**
 * Order date = the date the order was placed when recorded, otherwise the date the shipment was entered
 * in the Control Tower. (Rows imported from the old sheet carry their import date.)
 */
export function orderDate(r: Pick<NppRow, 'order_placed_date' | 'created_at'>): string {
  return (r.order_placed_date ?? r.created_at ?? '').slice(0, 10);
}

export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' });
}

/** NPP shipments only (department = 'NPP'), read-only, kept live via Realtime. RLS still applies. */
export function useNppData(slicers: Slicers) {
  const [all, setAll] = useState<NppRow[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    const [{ data, error: e1 }, { data: sdata, error: e2 }] = await Promise.all([
      supabase.from('shipment_overview').select(COLUMNS).eq('department', 'NPP').is('archived_at', null).limit(5000),
      supabase.from('medicine_stock').select('*').eq('department', 'NPP').limit(2000),
    ]);
    if (e1 || e2) setError(true);
    setAll((data as unknown as NppRow[] | null) ?? []);
    setStock((sdata as unknown as StockItem[] | null) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useRealtimeRefresh('npp-insights', ['shipments', 'payments', 'medicine_stock'], load);

  const rows = useMemo(
    () =>
      all.filter((r) => {
        if (slicers.stage !== 'All' && r.current_stage !== slicers.stage) return false;
        if (slicers.owner !== 'All' && (r.owner_name || 'Unassigned') !== slicers.owner) return false;
        if (slicers.orderMonth !== 'All' && orderDate(r).slice(0, 7) !== slicers.orderMonth) return false;
        return true;
      }),
    [all, slicers],
  );

  const owners = useMemo(() => [...new Set(all.map((r) => r.owner_name || 'Unassigned'))].sort(), [all]);

  const orderMonths = useMemo(() => [...new Set(all.map((r) => orderDate(r).slice(0, 7)).filter(Boolean))].sort().reverse(), [all]);

  return { rows, all, stock, owners, orderMonths, loading, error, reload: load };
}

/** Normalise free-text medicine names so "Trodelvy" and "trodelvy" group together. */
export function medicineKey(name: string): string {
  const base = name.replace(/\(.*$/, '').trim().split(/\s+/)[0] ?? name;
  return base.charAt(0).toUpperCase() + base.slice(1).toLowerCase();
}

export function countBy<T>(items: T[], key: (t: T) => string): { name: string; value: number }[] {
  const m = new Map<string, number>();
  for (const it of items) {
    const k = key(it);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}

export function stuckBucket(reason: string | null): string {
  if (!reason) return 'Other';
  if (/customs/i.test(reason)) return 'In customs > 7 days';
  const m = reason.match(/(\d+)\s*days/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 60) return 'No update 60+ days';
    if (n >= 15) return 'No update 15–59 days';
    return 'No update 5–14 days';
  }
  return reason;
}
