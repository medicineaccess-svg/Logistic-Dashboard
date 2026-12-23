import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useInsights } from '../InsightsLayout';
import { ASSET, InsightCard, KpiTile, NoData, Panel, PBI, SectionTitle, axisTick, pct, tooltipStyle } from '../pbi';
import { countBy, medicineKey } from '../useNppData';

export function InsightsHome() {
  // Home has no slicers (as in the reference report), so it always shows every NPP shipment.
  const { all: rows } = useInsights();
  const navigate = useNavigate();

  const m = useMemo(() => {
    const open = rows.filter((r) => r.is_open);
    const delivered = rows.filter((r) => !r.is_open);
    const stuck = open.filter((r) => r.is_stuck);
    const customs = open.filter((r) => r.current_stage === 'In customs');
    const onHold = open.filter((r) => r.is_on_hold);

    const status = [
      { name: 'Delivered', value: delivered.length, color: '#4DA3F7' },
      { name: 'Stuck', value: stuck.length, color: '#F2101C' },
      { name: 'Open', value: open.length - stuck.length - onHold.filter((r) => !r.is_stuck).length, color: '#10206B' },
      { name: 'On hold', value: onHold.filter((r) => !r.is_stuck).length, color: '#E66C37' },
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
    const unpaid = rows.filter((r) => r.payment_status === 'Unpaid' || r.payment_status === 'Partial');
    return { open, delivered, stuck, customs, onHold, status, months, unpaid, topMeds: meds.slice(0, 5), topMed: meds[0] };
  }, [rows]);

  const total = rows.length;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5 lg:mr-[22%]">
        <KpiTile label="Total Orders" value={total} onClick={() => navigate('/insights/details')} />
        <KpiTile label="Delivered" value={m.delivered.length} tone="blue" />
        <KpiTile label="Open Orders" value={m.open.length} tone="red" />
        <KpiTile label="Stuck Orders" value={m.stuck.length} tone="red" onClick={() => navigate('/shipments?view=stuck')} />
        <KpiTile label="In Customs" value={m.customs.length} tone="red" onClick={() => navigate('/shipments?stage=In%20customs')} />
      </div>

      <SectionTitle>Performance Snapshot</SectionTitle>
      <div className="grid gap-3 lg:grid-cols-3">
        <Panel title="Total Orders by Status">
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

        <Panel title="Total Deliveries by Month" note="Counts shipments with a recorded delivery date.">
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

        <Panel title="Top 5 Medicine by Orders">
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
        <InsightCard title="High Stuck Rate" icon={ASSET.alertRed}>
          {pct(m.stuck.length, m.open.length, 0)} of open shipments stuck{m.stuck.length > 0 ? ' – immediate action needed' : ''}
        </InsightCard>
        <InsightCard title="Payment Watch" icon={ASSET.money}>
          {m.unpaid.length} shipment{m.unpaid.length === 1 ? ' is' : 's are'} unpaid ({pct(m.unpaid.length, total, 0)} of all orders).
        </InsightCard>
        <InsightCard title="Top Medicine" icon={ASSET.bag}>
          {m.topMed ? <>{m.topMed.name} contributes {pct(m.topMed.value, total, 0)} of total NPP shipments.</> : 'No medicines recorded.'}
        </InsightCard>
        <InsightCard title="Customs Watch" icon={ASSET.alertYellow}>
          {m.customs.length} shipment{m.customs.length === 1 ? ' is' : 's are'} in customs; {m.onHold.length} on hold.
        </InsightCard>
      </div>
    </>
  );
}
