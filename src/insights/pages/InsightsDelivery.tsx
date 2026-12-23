import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Circle, Diamond, Triangle } from 'lucide-react';
import { useInsights } from '../InsightsLayout';
import { KpiTile, NoData, Panel, PBI, axisTick, pct, tooltipStyle } from '../pbi';
import { countBy, stuckBucket, type NppRow } from '../useNppData';
import { OPEN_STAGES, type Stage } from '../../lib/constants';

const GROUPS: { label: string; stages: Stage[] }[] = [
  { label: 'Pre-shipment', stages: ['Inquiry', 'Payment received', 'Import permit', 'CDEC form signed', 'CDEC approved', 'Order placed'] },
  { label: 'Shipped', stages: ['Shipped'] },
  { label: 'In customs', stages: ['In customs'] },
  { label: 'Cleared', stages: ['Cleared'] },
];

const AGE_BUCKETS = [
  { label: '0–2 days', min: 0, max: 2 },
  { label: '3–4 days', min: 3, max: 4 },
  { label: '5–14 days', min: 5, max: 14 },
  { label: '15–59 days', min: 15, max: 59 },
  { label: '60+ days', min: 60, max: Infinity },
];

export function InsightsDelivery() {
  const { rows } = useInsights();

  const m = useMemo(() => {
    const open = rows.filter((r) => r.is_open);
    const stuck = open.filter((r) => r.is_stuck);
    const avgAge = open.length ? open.reduce((a, r) => a + (r.days_since_update ?? 0), 0) / open.length : 0;
    const podPending = rows.filter((r) => r.current_stage === 'Delivered' && !r.pod_received);
    const customs = open.filter((r) => r.current_stage === 'In customs');

    const owners = [...new Set(open.map((r) => r.owner_name || 'Unassigned'))].sort();
    const matrix = owners.map((o) => {
      const mine = open.filter((r) => (r.owner_name || 'Unassigned') === o);
      return { owner: o, cells: GROUPS.map((g) => cell(mine.filter((r) => g.stages.includes(r.current_stage)))), total: cell(mine) };
    });
    const totals = { cells: GROUPS.map((g) => cell(open.filter((r) => g.stages.includes(r.current_stage)))), total: cell(open) };

    const reasons = countBy(stuck, (r) => stuckBucket(r.stuck_reason));
    const byStage = OPEN_STAGES.map((s) => {
      const at = open.filter((r) => r.current_stage === s);
      return { stage: s, days: at.length ? Math.round(at.reduce((a, r) => a + (r.days_in_stage ?? 0), 0) / at.length) : 0, n: at.length };
    }).filter((d) => d.n > 0);
    const age = AGE_BUCKETS.map((b) => ({ label: b.label, count: open.filter((r) => r.days_since_update >= b.min && r.days_since_update <= b.max).length, late: b.min >= 5 }));
    return { open, stuck, avgAge, podPending, customs, matrix, totals, reasons, byStage, age };
  }, [rows]);

  const onTrack = m.open.length - m.stuck.length;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <KpiTile label="On-Track %" value={pct(onTrack, m.open.length, 1)} tone="green" sub={`${onTrack} of ${m.open.length} open`} />
        <KpiTile label="Stuck Shipments" value={m.stuck.length} tone="red" />
        <KpiTile label="Avg Days Since Update" value={m.avgAge.toFixed(1)} tone="amber" sub="Open shipments" />
        <KpiTile label="In Customs" value={m.customs.length} tone="red" />
        <KpiTile label="POD Pending" value={m.podPending.length} tone="blue" sub="Delivered, no POD" />
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-5">
        <section className="overflow-x-auto rounded-2xl border-2 border-[#D5DBE6] bg-white p-3 shadow-[0_2px_6px_rgba(11,31,92,0.08)] xl:col-span-3">
          <h3 className="mb-1 text-center text-[16px] font-bold text-[#13216B]">On-Track % by Owner and Stage Group</h3>
          {m.matrix.length === 0 ? <NoData>No open shipments.</NoData> : (
            <table className="w-full min-w-[520px] text-[13px]">
              <thead>
                <tr className="border-b-2 border-[#1E88E5] text-[#13216B]">
                  <th className="px-2 py-1.5 text-left font-bold">Owner</th>
                  {GROUPS.map((g) => <th key={g.label} className="px-2 py-1.5 text-right font-bold">{g.label}</th>)}
                  <th className="px-2 py-1.5 text-right font-bold">Total</th>
                </tr>
              </thead>
              <tbody>
                {m.matrix.map((r, i) => (
                  <tr key={r.owner} className={i % 2 ? 'bg-[#F2F4F8]' : ''}>
                    <td className="px-2 py-1 font-semibold text-[#253449]">{r.owner}</td>
                    {r.cells.map((c, j) => <MatrixCell key={j} c={c} />)}
                    <td className="tnum px-2 py-1 text-right font-bold">{r.total.n ? pct(r.total.ok, r.total.n, 1) : '—'}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-[#D5DBE6] bg-[#E8ECF3] font-bold">
                  <td className="px-2 py-1">Total</td>
                  {m.totals.cells.map((c, j) => <td key={j} className="tnum px-2 py-1 text-right">{c.n ? pct(c.ok, c.n, 1) : '—'}</td>)}
                  <td className="tnum px-2 py-1 text-right">{pct(m.totals.total.ok, m.totals.total.n, 1)}</td>
                </tr>
              </tbody>
            </table>
          )}
          <p className="mt-2 flex flex-wrap justify-center gap-3 text-[11px] text-[#5B6478]">
            <span className="flex items-center gap-1"><Circle className="h-3 w-3 fill-[#43A047] text-[#43A047]" /> 75%+ on track</span>
            <span className="flex items-center gap-1"><Triangle className="h-3 w-3 fill-[#FB8C00] text-[#FB8C00]" /> 40–74%</span>
            <span className="flex items-center gap-1"><Diamond className="h-3 w-3 fill-[#E53935] text-[#E53935]" /> under 40%</span>
            <span>· shipment count in brackets</span>
          </p>
        </section>

        <Panel title="Stuck Shipments by Reason" className="xl:col-span-2">
          <div className="h-64">
            {m.reasons.length === 0 ? <NoData>Nothing is stuck.</NoData> : (
              <ResponsiveContainer>
                <BarChart data={m.reasons} layout="vertical" margin={{ top: 4, right: 36, left: 8, bottom: 0 }}>
                  <CartesianGrid horizontal={false} stroke={PBI.grid} />
                  <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="name" width={150} tick={axisTick} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="value" name="Shipments" fill={PBI.blue}><LabelList dataKey="value" position="right" fontSize={12} fill={PBI.text} /></Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Panel>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Panel title="Avg Days in Current Stage">
          <div className="h-60">
            {m.byStage.length === 0 ? <NoData>No open shipments.</NoData> : (
              <ResponsiveContainer>
                <BarChart data={m.byStage} margin={{ top: 18, right: 8, left: -14, bottom: 30 }}>
                  <CartesianGrid vertical={false} stroke={PBI.grid} />
                  <XAxis dataKey="stage" tick={{ ...axisTick, fontSize: 10 }} tickLine={false} interval={0} angle={-20} textAnchor="end" />
                  <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v, _n, p) => [`${v} days (${(p.payload as { n: number }).n} shipments)`, 'Avg']} />
                  <Bar dataKey="days" fill={PBI.blue}>
                    {m.byStage.map((d) => <Cell key={d.stage} fill={d.stage === 'In customs' ? PBI.amber : PBI.blue} />)}
                    <LabelList dataKey="days" position="top" fontSize={11} fill={PBI.text} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Panel>

        <Panel title="Open Shipments by Days Since Last Update" note="5+ days without an update counts as stuck.">
          <div className="h-60">
            <ResponsiveContainer>
              <BarChart data={m.age} margin={{ top: 18, right: 8, left: -14, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={PBI.grid} />
                <XAxis dataKey="label" tick={axisTick} tickLine={false} />
                <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="count" name="Shipments">
                  {m.age.map((d) => <Cell key={d.label} fill={d.late ? PBI.red : PBI.blue} />)}
                  <LabelList dataKey="count" position="top" fontSize={11} fill={PBI.text} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>
    </>
  );
}

function cell(list: NppRow[]) {
  return { n: list.length, ok: list.filter((r) => !r.is_stuck).length };
}

function MatrixCell({ c }: { c: { n: number; ok: number } }) {
  if (!c.n) return <td className="px-2 py-1 text-right text-[#9AA3B5]">—</td>;
  const share = c.ok / c.n;
  const Icon = share >= 0.75 ? Circle : share >= 0.4 ? Triangle : Diamond;
  const color = share >= 0.75 ? 'fill-[#43A047] text-[#43A047]' : share >= 0.4 ? 'fill-[#FB8C00] text-[#FB8C00]' : 'fill-[#E53935] text-[#E53935]';
  return (
    <td className="tnum px-2 py-1 text-right">
      <span className="inline-flex items-center gap-1.5">
        <Icon className={`h-3.5 w-3.5 ${color}`} aria-hidden />
        {(share * 100).toFixed(1)}% <span className="text-[11px] text-[#5B6478]">({c.n})</span>
      </span>
    </td>
  );
}
