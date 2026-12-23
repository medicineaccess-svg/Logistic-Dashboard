import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useInsights } from '../InsightsLayout';
import { KpiTile, NoData, Panel, PBI, axisTick, pct, tooltipStyle } from '../pbi';
import { fmtDate, todayISO } from '../../lib/format';

export function InsightsStock() {
  const { stock } = useInsights();

  const m = useMemo(() => {
    const today = todayISO();
    const in90 = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
    const available = stock.reduce((a, s) => a + s.available_quantity, 0);
    const reserved = stock.reduce((a, s) => a + s.reserved_quantity, 0);
    const reorder = stock.reduce((a, s) => a + s.reorder_level, 0);
    const low = stock.filter((s) => s.reorder_level > 0 && s.available_quantity <= s.reorder_level);
    const expiring = stock.filter((s) => s.expiry_date && s.expiry_date >= today && s.expiry_date <= in90);
    const chart = [...stock]
      .sort((a, b) => a.available_quantity - a.reorder_level - (b.available_quantity - b.reorder_level))
      .slice(0, 12)
      .map((s) => ({ name: s.brand_name || s.medicine_name, available: s.available_quantity, reorder: s.reorder_level }));
    return { available, reserved, reorder, low, expiring, chart };
  }, [stock]);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <KpiTile label="Total Available" value={m.available} tone="blue" />
        <KpiTile label="Reorder Level" value={m.reorder} tone="navy" />
        <KpiTile label="Below Reorder" value={m.low.length} tone="red" />
        <KpiTile label="Stock Risk %" value={pct(m.low.length, stock.length, 1)} tone="red" />
        <KpiTile label="Expiring ≤ 90 days" value={m.expiring.length} tone="amber" />
      </div>

      {stock.length === 0 ? (
        <Panel title="Stock vs Reorder Level" className="mt-3">
          <NoData>
            <span>
              No NPP stock items are recorded yet, so there is nothing to chart.<br />
              Add NPP medicines on the <Link to="/stock" className="font-semibold text-[#1E88E5] underline">Stock &amp; inventory</Link> page and this view fills in automatically.
            </span>
          </NoData>
        </Panel>
      ) : (
        <div className="mt-3 grid gap-3 xl:grid-cols-5">
          <Panel title="Available vs Reorder Level (lowest buffer first)" className="xl:col-span-3">
            <div className="h-72">
              <ResponsiveContainer>
                <BarChart data={m.chart} margin={{ top: 8, right: 8, left: -14, bottom: 30 }}>
                  <CartesianGrid vertical={false} stroke={PBI.grid} />
                  <XAxis dataKey="name" tick={{ ...axisTick, fontSize: 10 }} interval={0} angle={-20} textAnchor="end" tickLine={false} />
                  <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend iconSize={8} wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="available" name="Available" fill={PBI.blue} />
                  <Bar dataKey="reorder" name="Reorder level" fill={PBI.blueDark} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
          <Panel title="Items at Risk" className="xl:col-span-2">
            {m.low.length + m.expiring.length === 0 ? <NoData>No items below reorder level or expiring soon.</NoData> : (
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-[13px]">
                  <thead><tr className="border-b-2 border-[#1E88E5] text-left text-[#13216B]"><th className="px-2 py-1">Medicine</th><th className="px-2 py-1 text-right">Avail.</th><th className="px-2 py-1 text-right">Reorder</th><th className="px-2 py-1">Expiry</th></tr></thead>
                  <tbody>
                    {[...new Set([...m.low, ...m.expiring])].map((s, i) => (
                      <tr key={s.id} className={i % 2 ? 'bg-[#F2F4F8]' : ''}>
                        <td className="px-2 py-1">{s.brand_name || s.medicine_name} {s.strength}</td>
                        <td className="tnum px-2 py-1 text-right text-[#E53935]">{s.available_quantity}</td>
                        <td className="tnum px-2 py-1 text-right">{s.reorder_level}</td>
                        <td className="px-2 py-1">{fmtDate(s.expiry_date)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
