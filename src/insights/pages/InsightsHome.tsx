import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Landmark, Pill, Users } from 'lucide-react';
import { useInsights } from '../InsightsLayout';
import { InsightCard, KpiTile, NoData, Panel, PBI, SectionTitle, axisTick, pct, tooltipStyle } from '../pbi';
import { countBy, medicineKey } from '../useNppData';

export function InsightsHome() {
  const { rows } = useInsights();
  const navigate = useNavigate();

  const m = useMemo(() => {
    const open = rows.filter((r) => r.is_open);
    const delivered = rows.filter((r) => !r.is_open);
    const stuck = open.filter((r) => r.is_stuck);
    const customs = open.filter((r) => r.current_stage === 'In customs');
    const onHold = open.filter((r) => r.is_on_hold);

    const status = [
      { name: 'Delivered', value: delivered.length, color: PBI.blue },
      { name: 'Open – on track', value: open.length - stuck.length - onHold.filter((r) => !r.is_stuck).length, color: PBI.blueDark },
      { name: 'Stuck', value: stuck.length, color: PBI.red },
      { name: 'On hold', value: onHold.filter((r) => !r.is_stuck).length, color: PBI.amber },
    ].filter((s) => s.value > 0);

    // Deliveries per month, last 6 months
    const months: { key: string; month: string; delivered: number }[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, month: d.toLocaleString('en-IN', { month: 'short' }), delivered: 0 });
    }
    for (const r of rows) {
      const mm = r.delivery_date && months.find((x) => x.key === r.delivery_date!.slice(0, 7));
      if (mm) mm.delivered++;
    }

    const meds = countBy(rows.filter((r) => r.medicine_name && r.medicine_name !== 'Not recorded'), (r) => medicineKey(r.medicine_name));
    const owners = countBy(open, (r) => r.owner_name || 'Unassigned');
    return { open, delivered, stuck, customs, onHold, status, months, topMeds: meds.slice(0, 5), topMed: meds[0], topOwner: owners[0] };
  }, [rows]);

  const total = rows.length;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <KpiTile label="Total Shipments" value={total} onClick={() => navigate('/insights/details')} />
        <KpiTile label="Delivered" value={m.delivered.length} tone="green" />
        <KpiTile label="Open Shipments" value={m.open.length} tone="blue" />
        <KpiTile label="Stuck Shipments" value={m.stuck.length} tone="red" onClick={() => navigate('/shipments?view=stuck')} />
        <KpiTile label="In Customs" value={m.customs.length} tone="red" onClick={() => navigate('/shipments?stage=In%20customs')} />
      </div>

      <SectionTitle>Performance Snapshot</SectionTitle>
      <div className="grid gap-3 lg:grid-cols-3">
        <Panel title="Shipments by Status">
          <div className="h-60">
            {total === 0 ? <NoData>No shipments match the filters.</NoData> : (
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={m.status} dataKey="value" nameKey="name" innerRadius="52%" outerRadius="80%" paddingAngle={1}
                    label={({ value }) => `${value} (${pct(Number(value), total, 1)})`} labelLine={false} fontSize={11}>
                    {m.status.map((s) => <Cell key={s.name} fill={s.color} />)}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </Panel>

        <Panel title="Deliveries by Month" note="Counts shipments with a recorded delivery date.">
          <div className="h-60">
            <ResponsiveContainer>
              <LineChart data={m.months} margin={{ top: 18, right: 16, left: -14, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={PBI.grid} />
                <XAxis dataKey="month" tick={axisTick} tickLine={false} />
                <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Line type="linear" dataKey="delivered" name="Delivered" stroke={PBI.blue} strokeWidth={2.5} dot={{ r: 4, fill: PBI.blue }}>
                  <LabelList dataKey="delivered" position="top" fontSize={11} fill={PBI.text} />
                </Line>
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Top 5 Medicines by Shipments">
          <div className="h-60">
            {m.topMeds.length === 0 ? <NoData>No medicines recorded.</NoData> : (
              <ResponsiveContainer>
                <BarChart data={m.topMeds} layout="vertical" margin={{ top: 4, right: 36, left: 8, bottom: 0 }}>
                  <CartesianGrid horizontal={false} stroke={PBI.grid} />
                  <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="name" width={84} tick={axisTick} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="value" name="Shipments" fill={PBI.blue}>
                    <LabelList dataKey="value" position="right" fontSize={11} fill={PBI.text} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Panel>
      </div>

      <SectionTitle>Quick Insights</SectionTitle>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <InsightCard title="Stuck Rate" icon={AlertTriangle} iconClass="text-[#E53935]">
          <b>{pct(m.stuck.length, m.open.length, 0)}</b> of open shipments have had no update for 5+ days or sat in customs over 7 days
          {m.stuck.length > 0 ? ' — action needed today.' : '.'}
        </InsightCard>
        <InsightCard title="Busiest Owner" icon={Users} iconClass="text-[#1E88E5]">
          {m.topOwner ? <><b>{m.topOwner.name}</b> is handling {m.topOwner.value} of {m.open.length} open shipments ({pct(m.topOwner.value, m.open.length, 0)}).</> : 'No open shipments.'}
        </InsightCard>
        <InsightCard title="Top Medicine" icon={Pill} iconClass="text-[#43A047]">
          {m.topMed ? <><b>{m.topMed.name}</b> accounts for {pct(m.topMed.value, total, 0)} of NPP shipments ({m.topMed.value}).</> : 'No medicines recorded.'}
        </InsightCard>
        <InsightCard title="Customs Watch" icon={Landmark} iconClass="text-[#FB8C00]">
          <b>{m.customs.length}</b> shipment{m.customs.length === 1 ? ' is' : 's are'} in customs; {m.onHold.length} on hold.
        </InsightCard>
      </div>
    </>
  );
}
