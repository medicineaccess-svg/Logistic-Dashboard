import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useInsights } from '../InsightsLayout';
import { ASSET, InsightCard, KpiTile, NoData, Panel, PBI, SectionTitle, axisTick, pct, tooltipStyle } from '../pbi';
import { countBy, medicineKey, type NppRow } from '../useNppData';

/**
 * Home is laid out like a Power BI page: a fixed 1055 × 674 canvas (the reference report minus its sidebar)
 * with every visual at the same position as in the reference, scaled to the window width. That keeps the
 * globe, truck and boxes in the background image exactly where the reference has them.
 * Below CANVAS_MIN_WIDTH (phones, narrow windows) it falls back to a stacked layout.
 */
const CANVAS_W = 1055;
const CANVAS_H = 674;
const CANVAS_MIN_WIDTH = 820;

// Positions measured from the reference screenshot (assets/home_page.png), in canvas pixels.
const POS = {
  kpis: [5, 168, 330, 493, 656].map((left) => ({ left, top: 90, width: 148, height: 70 })),
  snapshotTitle: { left: 10, top: 194 },
  panels: [
    { left: 7, top: 237, width: 340, height: 210 },
    { left: 360, top: 237, width: 333, height: 210 },
    { left: 704, top: 237, width: 344, height: 210 },
  ],
  insightsTitle: { left: 10, top: 452 },
  insights: [5, 267, 531, 794].map((left) => ({ left, top: 490, width: 256, height: 114 })),
};

export function InsightsHome() {
  // Home has no slicers (as in the reference report), so it always shows every NPP shipment.
  const { all: rows } = useInsights();
  const m = useHomeMetrics(rows);
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const canvas = width >= CANVAS_MIN_WIDTH;
  const scale = width / CANVAS_W;

  return (
    <div ref={wrap} className="w-full">
      {width === 0 ? null : canvas ? (
        <div style={{ height: CANVAS_H * scale }} className="relative overflow-hidden">
          <div
            className="absolute left-0 top-0 origin-top-left bg-[#F4F7FC]"
            style={{
              width: CANVAS_W,
              height: CANVAS_H,
              transform: `scale(${scale})`,
              backgroundImage: `url(${ASSET.bgHome})`,
              backgroundSize: '100% 100%',
            }}
          >
            <h1 className="absolute left-[7px] top-[-2px] whitespace-nowrap text-[38px] font-extrabold tracking-tight text-[#10206B]">NPP Supply Chain Logistics Analysis</h1>
            <p className="absolute left-[8px] top-[48px] whitespace-nowrap text-[24px] text-[#3a8ee6]">End-to-End NPP Shipment Performance Dashboard</p>

            {m.kpis.map((k, i) => (
              <Box key={k.label} pos={POS.kpis[i]}><KpiTile {...k} /></Box>
            ))}

            <h2 className="absolute text-[22px] font-bold text-[#10206B]" style={POS.snapshotTitle}>Performance Snapshot</h2>
            <Box pos={POS.panels[0]}><StatusPanel m={m} h={168} /></Box>
            <Box pos={POS.panels[1]}><MonthPanel m={m} h={168} /></Box>
            <Box pos={POS.panels[2]}><MedicinePanel m={m} h={168} /></Box>

            <h2 className="absolute text-[22px] font-bold text-[#10206B]" style={POS.insightsTitle}>Quick Insights</h2>
            {m.insights.map((c, i) => (
              <Box key={c.title} pos={POS.insights[i]}><InsightCard title={c.title} icon={c.icon}>{c.text}</InsightCard></Box>
            ))}
          </div>
        </div>
      ) : (
        <div className="px-1">
          <h1 className="text-[26px] font-extrabold leading-tight text-[#10206B]">NPP Supply Chain Logistics Analysis</h1>
          <p className="text-[17px] text-[#3a8ee6]">End-to-End NPP Shipment Performance Dashboard</p>
          <div className="mt-2 grid grid-cols-2 gap-3">
            {m.kpis.map((k) => <KpiTile key={k.label} {...k} />)}
          </div>
          <SectionTitle>Performance Snapshot</SectionTitle>
          <div className="grid gap-3">
            <StatusPanel m={m} h={230} />
            <MonthPanel m={m} h={230} />
            <MedicinePanel m={m} h={230} />
          </div>
          <SectionTitle>Quick Insights</SectionTitle>
          <div className="grid gap-3">
            {m.insights.map((c) => <InsightCard key={c.title} title={c.title} icon={c.icon}>{c.text}</InsightCard>)}
          </div>
        </div>
      )}
    </div>
  );
}

function Box({ pos, children }: { pos: CSSProperties; children: ReactNode }) {
  return <div className="absolute [&>*]:h-full" style={pos}>{children}</div>;
}

type Metrics = ReturnType<typeof useHomeMetrics>;

function useHomeMetrics(rows: NppRow[]) {
  const navigate = useNavigate();
  return useMemo(() => {
    const total = rows.length;
    const open = rows.filter((r) => r.is_open);
    const delivered = rows.filter((r) => !r.is_open);
    const stuck = open.filter((r) => r.is_stuck);
    const customs = open.filter((r) => r.current_stage === 'In customs');
    const onHold = open.filter((r) => r.is_on_hold);
    const holdOnly = onHold.filter((r) => !r.is_stuck).length;

    const status = [
      { name: 'Delivered', value: delivered.length, color: '#4DA3F7' },
      { name: 'Stuck', value: stuck.length, color: '#F2101C' },
      { name: 'Open', value: open.length - stuck.length - holdOnly, color: '#10206B' },
      { name: 'On hold', value: holdOnly, color: '#E66C37' },
    ].filter((s) => s.value > 0);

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
    const topMed = meds[0];

    return {
      total,
      status,
      months,
      topMeds: meds.slice(0, 5),
      kpis: [
        { label: 'Total Orders', value: total, tone: 'blue' as const, onClick: () => navigate('/insights/details') },
        { label: 'Delivered', value: delivered.length, tone: 'blue' as const },
        { label: 'Open Orders', value: open.length, tone: 'red' as const },
        { label: 'Stuck Orders', value: stuck.length, tone: 'red' as const, onClick: () => navigate('/shipments?view=stuck') },
        { label: 'In Customs', value: customs.length, tone: 'red' as const, onClick: () => navigate('/shipments?stage=In%20customs') },
      ],
      insights: [
        { title: 'High Stuck Rate', icon: ASSET.alertRed, text: `${pct(stuck.length, open.length, 0)} of open orders stuck${stuck.length ? ' – immediate action needed' : ''}` },
        { title: 'Payment Watch', icon: ASSET.money, text: `${unpaid.length} order${unpaid.length === 1 ? ' is' : 's are'} unpaid (${pct(unpaid.length, total, 0)} of all orders).` },
        { title: 'Top Medicine', icon: ASSET.bag, text: topMed ? `${topMed.name} contributes ${pct(topMed.value, total, 0)} of total NPP orders.` : 'No medicines recorded.' },
        { title: 'Customs Watch', icon: ASSET.alertYellow, text: `${customs.length} order${customs.length === 1 ? ' is' : 's are'} in customs; ${onHold.length} on hold.` },
      ],
    };
  }, [rows, navigate]);
}

function StatusPanel({ m, h }: { m: Metrics; h: number }) {
  return (
    <Panel title="Total Orders by Status">
      <div style={{ height: h }}>
        {m.total === 0 ? <NoData>No shipments yet.</NoData> : (
          <ResponsiveContainer>
            <PieChart>
              <Pie data={m.status} dataKey="value" nameKey="name" innerRadius="50%" outerRadius="78%" startAngle={90} endAngle={-270}
                label={({ value, percent }) => (Number(percent) >= 0.05 ? `${value} (${pct(Number(value), m.total, 2)})` : '')} labelLine={false} fontSize={10} isAnimationActive={false}>
                {m.status.map((s) => <Cell key={s.name} fill={s.color} />)}
              </Pie>
              <Tooltip contentStyle={tooltipStyle} />
              <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          </ResponsiveContainer>
        )}
      </div>
    </Panel>
  );
}

function MonthPanel({ m, h }: { m: Metrics; h: number }) {
  return (
    <Panel title="Total Deliveries by Month">
      <div style={{ height: h }}>
        <ResponsiveContainer>
          <LineChart data={m.months} margin={{ top: 16, right: 18, left: -14, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={PBI.grid} />
            <XAxis dataKey="month" tick={axisTick} tickLine={false} />
            <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
            <Tooltip contentStyle={tooltipStyle} />
            <Line type="linear" dataKey="delivered" name="Delivered" stroke={PBI.blue} strokeWidth={2.5} dot={{ r: 4, fill: PBI.blue }} isAnimationActive={false}>
              <LabelList dataKey="delivered" position="top" fontSize={11} fill="#252423" />
            </Line>
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

function MedicinePanel({ m, h }: { m: Metrics; h: number }) {
  return (
    <Panel title="Top 5 Medicine by Orders">
      <div style={{ height: h }}>
        {m.topMeds.length === 0 ? <NoData>No medicines recorded.</NoData> : (
          <ResponsiveContainer>
            <BarChart data={m.topMeds} layout="vertical" margin={{ top: 4, right: 30, left: 4, bottom: 0 }}>
              <CartesianGrid horizontal={false} stroke={PBI.grid} />
              <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="name" width={78} tick={axisTick} tickLine={false} axisLine={false} />
              <Tooltip contentStyle={tooltipStyle} />
              <Bar dataKey="value" name="Orders" fill={PBI.blue} barSize={16} isAnimationActive={false}>
                <LabelList dataKey="value" position="right" fontSize={11} fill="#252423" />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </Panel>
  );
}
