import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useInsights } from '../InsightsLayout';
import { orderDate } from '../useNppData';
import { KpiRow, KpiTile } from '../pbi';
import { fmtDate } from '../../lib/format';
import { cx } from '../../components/ui';

export function InsightsDetails() {
  const { rows } = useInsights();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [payment, setPayment] = useState('All');

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return [...rows]
      .filter((r) => payment === 'All' || r.payment_status === payment)
      .filter((r) => !term || [r.shipment_code, r.patient_name, r.medicine_name, r.hospital_name, r.doctor_name, r.awb_number].some((v) => v?.toLowerCase().includes(term)))
      .sort((a, b) => b.shipment_code.localeCompare(a.shipment_code));
  }, [rows, q, payment]);

  const open = list.filter((r) => r.is_open);
  const payments = [...new Set(rows.map((r) => r.payment_status))].sort();

  return (
    <>
      <KpiRow image>
        <KpiTile label="Shipments" value={list.length} />
        <KpiTile label="Open" value={open.length} />
        <KpiTile label="Stuck" value={open.filter((r) => r.is_stuck).length} tone="red" />
        <KpiTile label="Delivered" value={list.length - open.length} tone="green" />
        <KpiTile label="Unpaid" value={list.filter((r) => r.payment_status === 'Unpaid' || r.payment_status === 'Partial').length} tone="red" />
      </KpiRow>

      <section className="mt-3 rounded-2xl border-2 border-[#D5DBE6] bg-white p-3 shadow-[0_2px_6px_rgba(11,31,92,0.08)]">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-[#5B6478]" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ID, patient, medicine, hospital, doctor, AWB…"
              className="w-full rounded-lg border border-[#D5DBE6] py-1.5 pl-8 pr-2 text-sm focus:border-[#1E88E5] focus:outline-none" aria-label="Search" />
          </div>
          <select value={payment} onChange={(e) => setPayment(e.target.value)} className="rounded-lg border border-[#D5DBE6] px-2 py-1.5 text-sm" aria-label="Payment status">
            <option value="All">All payment statuses</option>
            {payments.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
        <div className="max-h-[62vh] overflow-auto">
          <table className="w-full min-w-[1100px] text-[13px]">
            <thead className="sticky top-0 z-10 bg-white">
              <tr className="border-b-2 border-[#1E88E5] text-left text-[#13216B]">
                {['Shipment ID', 'Order date', 'Stage', 'Patient', 'Hospital', 'Medicine', 'Qty', 'Owner', 'Payment', 'GST', 'Delivery date', 'Days since update', 'Alert'].map((h) => (
                  <th key={h} className="whitespace-nowrap border-r border-[#E3E8F2] px-2 py-1.5 font-bold last:border-r-0">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((r, i) => (
                <tr key={r.id} onClick={() => navigate(`/shipments/${r.shipment_code}`)} className={cx('cursor-pointer whitespace-nowrap hover:bg-[#E3F2FD]', i % 2 ? 'bg-[#F7F9FC]' : '')}>
                  <td className="whitespace-nowrap border-r border-[#E3E8F2] px-2 py-1 font-mono font-semibold text-[#13216B]">{r.shipment_code}</td>
                  <td className="whitespace-nowrap border-r border-[#E3E8F2] px-2 py-1">{fmtDate(orderDate(r))}</td>
                  <td className="whitespace-nowrap border-r border-[#E3E8F2] px-2 py-1">{r.current_stage}</td>
                  <td className="border-r border-[#E3E8F2] px-2 py-1">{r.patient_name ?? '—'}</td>
                  <td className="border-r border-[#E3E8F2] px-2 py-1">{r.hospital_name ?? '—'}</td>
                  <td className="border-r border-[#E3E8F2] px-2 py-1">{r.medicine_name}</td>
                  <td className="border-r border-[#E3E8F2] px-2 py-1">{r.quantity_text ?? '—'}</td>
                  <td className="border-r border-[#E3E8F2] px-2 py-1">{r.owner_name ?? '—'}</td>
                  <td className={cx('border-r border-[#E3E8F2] px-2 py-1', (r.payment_status === 'Unpaid' || r.payment_status === 'Partial') && 'font-semibold text-[#E53935]')}>{r.payment_status}</td>
                  <td className="border-r border-[#E3E8F2] px-2 py-1">{r.gst_status}</td>
                  <td className="whitespace-nowrap border-r border-[#E3E8F2] px-2 py-1">{fmtDate(r.delivery_date)}</td>
                  <td className="tnum border-r border-[#E3E8F2] px-2 py-1 text-right">{r.is_open ? r.days_since_update : '—'}</td>
                  <td className="px-2 py-1 text-[#E53935]">{r.is_open && r.is_stuck ? r.stuck_reason : r.is_on_hold ? `On hold${r.hold_reason ? `: ${r.hold_reason}` : ''}` : ''}</td>
                </tr>
              ))}
              {list.length === 0 && (
                <tr><td colSpan={13} className="px-2 py-8 text-center text-[#5B6478]">No shipments match.</td></tr>
              )}
            </tbody>
            <tfoot className="sticky bottom-0 bg-[#E8ECF3] font-bold">
              <tr><td className="px-2 py-1.5">Total</td><td colSpan={12} className="px-2 py-1.5">{list.length} shipments · {open.length} open</td></tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-1 text-[11px] text-[#5B6478]">Click a row to open the shipment and its full update history.</p>
      </section>
    </>
  );
}
