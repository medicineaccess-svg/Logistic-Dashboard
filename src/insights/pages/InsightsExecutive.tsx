import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, ResponsiveContainer, Tooltip, Treemap, XAxis, YAxis } from 'recharts';
import { useInsights } from '../InsightsLayout';
import { KpiTile, NoData, Panel, PBI, SERIES, axisTick, pct, tooltipStyle } from '../pbi';
import { countBy, medicineKey } from '../useNppData';
import { OPEN_STAGES } from '../../lib/constants';
import { monthStartISO } from '../../lib/format';

export function InsightsExecutive() {
  const { rows } = useInsights();
  const navigate = useNavigate();

  const m = useMemo(() => {
    const open = rows.filter((r) => r.is_open);
    const stuck = open.filter((r) => r.is_stuck);
    const ms = monthStartISO();
    const deliveredMonth = rows.filter((r) => r.delivery_date && r.delivery_date >= ms);
    const unpaid = rows.filter((r) => r.payment_status === 'Unpaid' || r.payment_status === 'Partial');

    const meds = countBy(rows.filter((r) => r.medicine_name !== 'Not recorded'), (r) => medicineKey(r.medicine_name));
    const treemap = [...meds.slice(0, 9), ...(meds.length > 9 ? [{ name: 'Others', value: meds.slice(9).reduce((a, b) => a + b.value, 0) }] : [])]
      .map((d, i) => ({ ...d, fill: SERIES[i % SERIES.length] }));

    const pipeline = OPEN_STAGES.map((stage) => ({ stage, count: open.filter((r) => r.current_stage === stage).length })).filter((p) => p.count > 0);
    const payment = countBy(rows, (r) => r.payment_status);

    const ownerMap = new Map<string, { owner: string; open: number; stuck: number }>();
    for (const r of open) {
      const k = r.owner_name || 'Unassigned';
      const e = ownerMap.get(k) ?? { owner: k, open: 0, stuck: 0 };
      if (r.is_stuck) e.stuck++;
      else e.open++;
      ownerMap.set(k, e);
    }
    const owners = [...ownerMap.values()].sort((a, b) => b.open + b.stuck - a.open - a.stuck).slice(0, 6);
    const hospitals = countBy(rows.filter((r) => r.hospital_name), (r) => r.hospital_name!.trim()).slice(0, 5);
    return { open, stuck, deliveredMonth, unpaid, treemap, pipeline, payment, owners, hospitals };
  }, [rows]);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <KpiTile label="Total Shipments" value={rows.length} tone="navy" />
        <KpiTile label="Open Shipments" value={m.open.length} tone="navy" />
        <KpiTile label="Delivered This Month" value={m.deliveredMonth.length} tone="green" />
        <KpiTile label="Stuck %" value={pct(m.stuck.length, m.open.length, 2)} tone="red" sub={`${m.stuck.length} of ${m.open.length} open`} />
        <KpiTile label="Unpaid Orders" value={m.unpaid.length} tone="amber" onClick={() => navigate('/payments?view=outstanding')} />
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Panel title="Total Shipments by Medicine">
          <div className="h-64">
            {m.treemap.length === 0 ? <NoData>No medicines recorded.</NoData> : (
              <ResponsiveContainer>
                <Treemap data={m.treemap} dataKey="value" nameKey="name" stroke="#fff" isAnimationActive={false} content={<TreeCell />} />
              </ResponsiveContainer>
            )}
          </div>
        </Panel>

        <Panel title="Open Shipments by Stage">
          <div className="h-64">
            {m.pipeline.length === 0 ? <NoData>No open shipments.</NoData> : (
              <ResponsiveContainer>
                <BarChart data={m.pipeline} layout="vertical" margin={{ top: 4, right: 36, left: 8, bottom: 0 }}>
                  <CartesianGrid horizontal={false} stroke={PBI.grid} />
                  <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="stage" width={116} tick={axisTick} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="count" name="Shipments" fill={PBI.blue} cursor="pointer"
                    onClick={(d) => { const s = (d as unknown as { stage?: string }).stage; if (s) navigate(`/shipments?stage=${encodeURIComponent(s)}`); }}>
                    <LabelList dataKey="count" position="right" fontSize={11} fill={PBI.text} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Panel>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Panel title="Shipments by Payment Status" note={m.payment.find((p) => p.name === 'Unknown') ? '"Unknown" = no payment recorded yet in the sheet.' : undefined}>
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={m.payment} margin={{ top: 18, right: 8, left: -14, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={PBI.grid} />
                <XAxis dataKey="name" tick={axisTick} tickLine={false} />
                <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="value" name="Shipments">
                  {m.payment.map((p) => <Cell key={p.name} fill={p.name === 'Unpaid' || p.name === 'Partial' ? PBI.red : p.name === 'Unknown' ? PBI.pale : PBI.blue} />)}
                  <LabelList dataKey="value" position="top" fontSize={11} fill={PBI.text} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Open and Stuck by Owner">
          <div className="h-56">
            {m.owners.length === 0 ? <NoData>No open shipments.</NoData> : (
              <ResponsiveContainer>
                <BarChart data={m.owners} margin={{ top: 18, right: 8, left: -14, bottom: 24 }}>
                  <CartesianGrid vertical={false} stroke={PBI.grid} />
                  <XAxis dataKey="owner" tick={{ ...axisTick, fontSize: 10 }} tickLine={false} interval={0} angle={-25} textAnchor="end" />
                  <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend iconSize={8} verticalAlign="top" wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="open" name="On track" fill={PBI.blue}><LabelList dataKey="open" position="top" fontSize={10} fill={PBI.text} /></Bar>
                  <Bar dataKey="stuck" name="Stuck" fill={PBI.blueDark}><LabelList dataKey="stuck" position="top" fontSize={10} fill={PBI.text} /></Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Panel>

        <Panel title="Top 5 Hospitals by Shipments">
          <div className="h-56">
            {m.hospitals.length === 0 ? <NoData>No hospitals recorded.</NoData> : (
              <ResponsiveContainer>
                <BarChart data={m.hospitals} layout="vertical" margin={{ top: 4, right: 30, left: 8, bottom: 0 }}>
                  <CartesianGrid horizontal={false} stroke={PBI.grid} />
                  <XAxis type="number" allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="name" width={110} tick={{ ...axisTick, fontSize: 10 }} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="value" name="Shipments" fill={PBI.blue}><LabelList dataKey="value" position="right" fontSize={11} fill={PBI.text} /></Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Panel>
      </div>
    </>
  );
}

interface TreeCellProps { x?: number; y?: number; width?: number; height?: number; name?: string; value?: number; fill?: string; depth?: number }
function TreeCell({ x = 0, y = 0, width = 0, height = 0, name, value, fill, depth }: TreeCellProps) {
  if (depth === 0) return null;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} fill={fill} stroke="#fff" strokeWidth={2} />
      {width > 50 && height > 28 && (
        <>
          <text x={x + 6} y={y + 16} fill="#fff" fontSize={11} fontWeight={600}>{name}</text>
          <text x={x + 6} y={y + height - 8} fill="#fff" fontSize={14}>{value}</text>
        </>
      )}
    </g>
  );
}
