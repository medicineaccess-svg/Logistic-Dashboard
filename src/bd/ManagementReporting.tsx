import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CalendarClock, Download, ExternalLink, MessageCircle, Play, RefreshCw, Save, Search } from 'lucide-react';
import { notify } from '../lib/errors';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, StageBadge, cx } from '../components/ui';
import { bdApi, errMsg, fmtIST, useBdData, type BdOrder, type BdSnapshot, type EodReport, type EodRow, type NotifStatus } from './api';
import { DelayBadge, LoadState, NotifBadge, Stat, TableWrap, Tabs, downloadRows } from './common';
import { StageModal } from './BdManagement';

const SECTIONS = [
  { to: '/management', label: 'Daily Overview', end: true },
  { to: '/management/patients', label: 'Patient-wise Report' },
  { to: '/management/bd', label: 'BD Performance' },
  { to: '/management/delayed', label: 'Delayed Orders' },
  { to: '/management/eod', label: 'EOD Report History' },
  { to: '/management/notifications', label: 'WhatsApp Log' },
  { to: '/management/settings', label: 'Automation Settings' },
];

export function ManagementReporting() {
  const { data, error, loading, reload } = useBdData();
  const section = useLocation().pathname.replace(/^\/management\/?/, '') || 'overview';
  return (
    <>
      <PageHeader title="Management Reporting" subtitle="NPP + Rare Disease orders, BD owners, delays, daily EOD reports and WhatsApp activity in one place." />
      <Tabs items={SECTIONS} />
      <LoadState loading={loading} error={error} onRetry={reload}>
        {data && (
          <>
            {section === 'overview' && <Overview data={data} reload={reload} />}
            {section === 'patients' && <Patients data={data} reload={reload} />}
            {section === 'bd' && <BdPerf data={data} />}
            {section === 'delayed' && <Delayed data={data} reload={reload} />}
            {section === 'eod' && <EodHistory data={data} reload={reload} />}
            {section === 'notifications' && <NotificationLog data={data} />}
            {section === 'settings' && <Settings data={data} reload={reload} />}
          </>
        )}
      </LoadState>
    </>
  );
}

const isOpen = (o: BdOrder) => o.delay !== 'Delivered';

function liveKpis(data: BdSnapshot) {
  const open = data.orders.filter(isOpen);
  const today = data.today;
  const istDate = (v: string | null) => (v ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(v)) : '');
  return {
    total_active: open.length,
    npp_active: open.filter((o) => o.dept === 'NPP').length,
    rare_active: open.filter((o) => o.dept === 'RARE_DISEASE').length,
    updated_today: data.orders.filter((o) => istDate(o.updated) === today).length,
    delivered_today: data.orders.filter((o) => o.delivered_on === today).length,
    pending: open.filter((o) => !o.hold).length,
    delayed: open.filter((o) => o.delay === 'Warning' || o.delay === 'Critical').length,
    critical: open.filter((o) => o.delay === 'Critical').length,
    no_owner: open.filter((o) => !o.bd_id).length,
    awaiting_pod: data.orders.filter((o) => o.stage === 'Delivered').length,
    in_customs: open.filter((o) => o.stage === 'In customs').length,
  };
}

/* ----------------------------------------------------------------- Overview */

function Overview({ data, reload }: { data: BdSnapshot; reload: () => void }) {
  const k = liveKpis(data);
  const last = data.eod_reports[0];
  const [busy, setBusy] = useState('');
  const run = async (job: 'refresh' | 'delays' | 'eod') => {
    setBusy(job);
    try {
      const r = await bdApi.run(job);
      if (job === 'refresh') notify.success(`Refreshed from live data: ${r.new_orders ?? 0} new orders, ${r.stage_changes ?? 0} stage changes.`);
      if (job === 'delays') notify.success(`Delay check done: ${r.queued ?? 0} alert(s) logged (duplicates are skipped).`);
      if (job === 'eod') notify.success(r.skipped === 'already_generated' ? "Today's EOD report already exists (see EOD Report History)." : `EOD report generated: ${r.rows} rows.`);
      reload();
    } catch (e) {
      notify.error(errMsg(e));
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="Total Active Orders" value={k.total_active} tone="navy" />
        <Stat label="NPP Orders" value={k.npp_active} sub="active" />
        <Stat label="Rare Disease Orders" value={k.rare_active} sub="active" />
        <Stat label="Updated Today" value={k.updated_today} tone="green" />
        <Stat label="Delivered Today" value={k.delivered_today} tone="green" />
        <Stat label="Pending Orders" value={k.pending} tone="amber" sub="active, not on hold" />
        <Stat label="Delayed Orders" value={k.delayed} tone="red" sub={`${k.critical} critical`} />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open without BD owner" value={k.no_owner} tone="red" />
        <Stat label="In customs" value={k.in_customs} tone="amber" />
        <Stat label="Awaiting POD" value={k.awaiting_pod} tone="navy" sub="delivered, no POD" />
        <Stat label="Last EOD report" value={last ? fmtIST(last.report_date, false) : '—'} tone="navy" sub={last ? `${last.trigger === 'cron' ? 'automatic' : 'manual'} · ${last.row_count} rows` : 'Next: weekday 6:00 PM IST'} />
      </div>
      <Card title="Automation">
        <div className="grid gap-3 p-4 text-sm md:grid-cols-3">
          <div className="rounded-lg border border-line p-3">
            <div className="font-semibold text-navy-800">Live data refresh</div>
            <p className="mt-1 text-muted">Every 5 minutes, stage changes made on the Shipments page or the sheet are picked up here and send the BD's WhatsApp update. Last: {fmtIST(data.settings.last_refresh_at)}</p>
            <Button className="mt-2" loading={busy === 'refresh'} onClick={() => run('refresh')}><RefreshCw className="h-4 w-4" /> Refresh now</Button>
          </div>
          <div className="rounded-lg border border-line p-3">
            <div className="font-semibold text-navy-800">Critical delay alerts</div>
            <p className="mt-1 text-muted">Every hour. More than {data.settings.critical_days} days in a stage → BD owner + management ({data.settings.management_employee_ids.join(', ')}). One alert per order per stage.</p>
            <Button className="mt-2" loading={busy === 'delays'} onClick={() => run('delays')}><Play className="h-4 w-4" /> Check delays now</Button>
          </div>
          <div className="rounded-lg border border-line p-3">
            <div className="font-semibold text-navy-800">EOD report</div>
            <p className="mt-1 text-muted">Monday–Friday at 6:00 PM IST (no Saturday/Sunday). Patient-wise + BD-wise. Google Sheets: {data.settings.sheet_url ? 'configured' : 'not configured yet'}.</p>
            <Button className="mt-2" loading={busy === 'eod'} onClick={() => run('eod')}><CalendarClock className="h-4 w-4" /> Generate today's report</Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

/* ----------------------------------------------------------------- Patient-wise */

function Patients({ data, reload }: { data: BdSnapshot; reload: () => void }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [prog, setProg] = useState('');
  const [bd, setBd] = useState('');
  const [scope, setScope] = useState<'open' | 'all'>('open');
  const [stageFor, setStageFor] = useState<BdOrder | null>(null);
  const owners = useMemo(() => [...new Map(data.orders.filter((o) => o.bd_id).map((o) => [o.bd_id!, o.bd_name!])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [data.orders]);
  const list = data.orders.filter((o) => {
    if (scope === 'open' && !isOpen(o)) return false;
    if (prog && o.dept !== prog) return false;
    if (bd === '__none' ? o.bd_id : bd && o.bd_id !== bd) return false;
    const t = q.trim().toLowerCase();
    return !t || [o.patient, o.code, o.medicine, o.bd_name, o.hospital].some((v) => v?.toLowerCase().includes(t));
  }).sort((a, b) => (a.patient ?? '').localeCompare(b.patient ?? ''));

  const exportCsv = () => downloadRows(`patient_wise_${data.today}.csv`,
    ['Patient Name', 'Order ID', 'Medicine', 'Program', 'BD Owner', 'Current Status', 'Previous Status', 'Last Updated', 'Pending Days', 'Remarks', 'Next Action', 'Delay Status'],
    list.map((o) => [o.patient, o.code, o.medicine, o.type, o.bd_name ?? 'Not assigned', o.stage, o.prev, fmtIST(o.updated), o.pending, o.remarks ?? o.note, o.next, o.delay]));

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patient, order, medicine, BD owner…" className="pl-8" aria-label="Search" />
        </div>
        <Select value={scope} onChange={(e) => setScope(e.target.value as 'open' | 'all')} className="!w-auto" aria-label="Orders"><option value="open">Active orders</option><option value="all">All orders</option></Select>
        <Select value={prog} onChange={(e) => setProg(e.target.value)} className="!w-auto" aria-label="Program"><option value="">NPP + Rare Disease</option><option value="NPP">NPP</option><option value="RARE_DISEASE">Rare Disease</option></Select>
        <Select value={bd} onChange={(e) => setBd(e.target.value)} className="!w-auto max-w-[200px]" aria-label="BD owner">
          <option value="">All BD owners</option><option value="__none">Not assigned</option>
          {owners.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </Select>
        <Button onClick={exportCsv}><Download className="h-4 w-4" /> Export CSV</Button>
      </div>
      {list.length === 0 ? <Empty title="No orders match" /> : (
        <TableWrap>
          <table className="data">
            <thead><tr><th>Patient Name</th><th>Order ID</th><th>Medicine</th><th>Program</th><th>BD Owner</th><th>Current Status</th><th>Last Updated</th><th className="text-right">Pending Days</th><th>Delay</th><th>Remarks</th><th>Next Action</th><th /></tr></thead>
            <tbody>
              {list.map((o) => (
                <tr key={o.id}>
                  <td className="font-medium text-ink">{o.patient ?? '—'}</td>
                  <td><button className="whitespace-nowrap font-mono text-xs font-semibold text-navy-600 hover:underline" onClick={() => navigate(`/shipments/${o.code}`)} title="Open the live order">{o.code}</button></td>
                  <td className="max-w-[160px] truncate">{o.medicine ?? '—'}</td>
                  <td>{o.type}</td>
                  <td className="whitespace-nowrap">{o.bd_name ?? <span className="text-err">Not assigned</span>}</td>
                  <td><StageBadge stage={o.stage} /></td>
                  <td className="whitespace-nowrap text-muted">{fmtIST(o.updated)}</td>
                  <td className="tnum text-right">{o.pending ?? '—'}</td>
                  <td><DelayBadge status={o.delay} /></td>
                  <td className="max-w-[220px] truncate text-muted" title={o.remarks ?? o.note ?? ''}>{o.remarks ?? o.note ?? '—'}</td>
                  <td className="max-w-[180px] truncate text-muted">{o.next ?? '—'}</td>
                  <td><button className="whitespace-nowrap text-xs text-navy-600 hover:underline" onClick={() => setStageFor(o)}>Update stage</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {stageFor && <StageModal order={stageFor} onClose={() => setStageFor(null)} onDone={() => { setStageFor(null); reload(); }} />}
    </Card>
  );
}

/* ----------------------------------------------------------------- BD performance */

function BdPerf({ data }: { data: BdSnapshot }) {
  const [dept, setDept] = useState('');
  const [bd, setBd] = useState('');
  const rows = data.employees.filter((e) => e.total_orders > 0).filter((e) => !dept || e.department === dept || e.department === 'BOTH').filter((e) => !bd || e.id === bd)
    .sort((a, b) => b.active_orders - a.active_orders);
  return (
    <Card title="BD-wise performance" action={<div className="flex gap-2">
      <Select value={dept} onChange={(e) => setDept(e.target.value)} className="!w-auto" aria-label="Department"><option value="">All departments</option><option value="NPP">NPP</option><option value="RARE_DISEASE">Rare Disease</option></Select>
      <Select value={bd} onChange={(e) => setBd(e.target.value)} className="!w-auto max-w-[200px]" aria-label="BD owner"><option value="">All BD owners</option>{data.employees.filter((e) => e.total_orders > 0).map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</Select>
    </div>}>
      {rows.length === 0 ? <Empty title="No BD owners with orders yet" /> : (
        <TableWrap>
          <table className="data">
            <thead><tr><th>BD Owner Name</th><th>Employee ID</th><th>Department</th><th className="text-right">Total Assigned</th><th className="text-right">Active</th><th className="text-right">Delivered</th><th className="text-right">Pending</th><th className="text-right">Delayed</th><th className="text-right">Updated Today</th></tr></thead>
            <tbody>
              {rows.map((e) => {
                const mine = data.orders.filter((o) => o.bd_id === e.id && isOpen(o));
                return (
                  <tr key={e.id}>
                    <td className="font-medium text-ink">{e.full_name}</td>
                    <td className="whitespace-nowrap font-mono text-xs">{e.employee_id}</td>
                    <td>{e.department === 'BOTH' ? 'Both' : e.department === 'NPP' ? 'NPP' : 'Rare Disease'}</td>
                    <td className="tnum text-right">{e.total_orders}</td>
                    <td className="tnum text-right font-semibold">{e.active_orders}</td>
                    <td className="tnum text-right text-ok">{e.delivered_orders}</td>
                    <td className="tnum text-right">{mine.filter((o) => !o.hold).length}</td>
                    <td className={cx('tnum text-right', e.delayed_orders > 0 && 'font-semibold text-err')}>{e.delayed_orders}</td>
                    <td className="tnum text-right">{e.updated_today}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

/* ----------------------------------------------------------------- Delayed */

function Delayed({ data, reload }: { data: BdSnapshot; reload: () => void }) {
  const [level, setLevel] = useState<'all' | 'Critical' | 'Warning' | 'On track'>('all');
  const [stageFor, setStageFor] = useState<BdOrder | null>(null);
  const open = data.orders.filter(isOpen).filter((o) => !o.hold);
  const counts = { 'On track': 0, Warning: 0, Critical: 0 } as Record<string, number>;
  open.forEach((o) => { counts[o.delay] = (counts[o.delay] ?? 0) + 1; });
  const list = open.filter((o) => (level === 'all' ? o.delay === 'Warning' || o.delay === 'Critical' : o.delay === level)).sort((a, b) => (b.pending ?? 0) - (a.pending ?? 0));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        {(['On track', 'Warning', 'Critical'] as const).map((l) => (
          <button key={l} onClick={() => setLevel(level === l ? 'all' : l)} className={cx('rounded-[14px] border-2 bg-white p-3 text-center shadow-soft transition', level === l ? 'border-navy-800' : 'border-line hover:border-navy-600')}>
            <div className="text-[14px] font-bold text-navy-800">{l === 'On track' ? 'Green · On Track' : l === 'Warning' ? `Amber · Warning (> ${data.settings.warn_days} days)` : `Red · Critical (> ${data.settings.critical_days} days)`}</div>
            <div className={cx('tnum mt-1 text-[26px] font-semibold', l === 'On track' ? 'text-ok' : l === 'Warning' ? 'text-[#F07E2C]' : 'text-err')}>{counts[l] ?? 0}</div>
          </button>
        ))}
      </div>
      <Card title={level === 'all' ? 'Delayed orders (warning + critical)' : `${level} orders`}>
        {list.length === 0 ? <Empty title="Nothing here" /> : (
          <TableWrap>
            <table className="data">
              <thead><tr><th>Patient Name</th><th>Order ID</th><th>Program</th><th>BD Owner</th><th>Current Stage</th><th className="text-right">Pending Days</th><th>Status</th><th>Delay Reason</th><th>Next Action</th><th /></tr></thead>
              <tbody>
                {list.map((o) => (
                  <tr key={o.id}>
                    <td className="font-medium text-ink">{o.patient ?? '—'}</td>
                    <td className="whitespace-nowrap font-mono text-xs font-semibold text-navy-800">{o.code}</td>
                    <td>{o.type}</td>
                    <td className="whitespace-nowrap">{o.bd_name ?? <span className="text-err">Not assigned</span>}</td>
                    <td><StageBadge stage={o.stage} /></td>
                    <td className="tnum text-right font-semibold">{o.pending}</td>
                    <td><DelayBadge status={o.delay} /></td>
                    <td className="max-w-[240px] truncate text-muted" title={o.remarks ?? o.note ?? ''}>{o.remarks ?? o.note ?? '—'}</td>
                    <td className="max-w-[180px] truncate text-muted">{o.next ?? '—'}</td>
                    <td><button className="whitespace-nowrap text-xs text-navy-600 hover:underline" onClick={() => setStageFor(o)}>Update stage</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      {stageFor && <StageModal order={stageFor} onClose={() => setStageFor(null)} onDone={() => { setStageFor(null); reload(); }} />}
    </div>
  );
}

/* ----------------------------------------------------------------- EOD history */

function EodHistory({ data, reload }: { data: BdSnapshot; reload: () => void }) {
  const [openReport, setOpenReport] = useState<EodReport | null>(null);
  const [busy, setBusy] = useState(false);
  const generate = async (force: boolean) => {
    setBusy(true);
    try {
      const r = await bdApi.run(force ? 'eod_force' : 'eod');
      notify.success(r.skipped === 'already_generated' ? "Today's report already exists. Use 'Regenerate' to rebuild it." : `Report generated: ${r.rows} rows.`);
      reload();
    } catch (e) {
      notify.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="EOD Report History" action={<div className="flex gap-2">
      <Button loading={busy} onClick={() => generate(false)}><CalendarClock className="h-4 w-4" /> Generate today</Button>
      <Button variant="ghost" disabled={busy} onClick={() => generate(true)}>Regenerate today</Button>
      <a href={data.settings.sheet_url ?? undefined} target="_blank" rel="noreferrer" aria-disabled={!data.settings.sheet_url}
        className={cx('inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm', data.settings.sheet_url ? 'border-line text-ink hover:bg-canvas' : 'pointer-events-none border-line text-muted/60')}
        title={data.settings.sheet_url ? 'Open the reporting Google Sheet' : 'Set the Google Sheet link in Automation Settings'}>
        <ExternalLink className="h-4 w-4" /> Open Google Sheet
      </a>
    </div>}>
      {data.eod_reports.length === 0 ? <Empty title="No EOD reports yet">The first automatic report runs on the next weekday at 6:00 PM IST, or generate one now.</Empty> : (
        <table className="data">
          <thead><tr><th>Report Date</th><th>Generated</th><th>Trigger</th><th className="text-right">Rows</th><th className="text-right">Active</th><th className="text-right">Delayed</th><th className="text-right">Delivered today</th><th>Google Sheets</th><th>Dashboard</th><th /></tr></thead>
          <tbody>
            {data.eod_reports.map((r) => (
              <tr key={r.id}>
                <td className="font-medium">{fmtIST(r.report_date, false)}</td>
                <td className="whitespace-nowrap text-muted">{fmtIST(r.generated_at)}</td>
                <td>{r.trigger === 'cron' ? 'Automatic 6 PM' : 'Manual'}</td>
                <td className="tnum text-right">{r.row_count}</td>
                <td className="tnum text-right">{r.kpis.total_active}</td>
                <td className="tnum text-right text-err">{r.kpis.delayed}</td>
                <td className="tnum text-right text-ok">{r.kpis.delivered_today}</td>
                <td><Badge tone={r.sheets_status === 'synced' ? 'green' : r.sheets_status === 'failed' ? 'red' : 'slate'}>{r.sheets_status === 'not_configured' ? 'Not configured' : r.sheets_status}</Badge></td>
                <td><Badge tone="green">{r.dashboard_status === 'ok' ? 'Saved' : r.dashboard_status}</Badge></td>
                <td><button className="text-xs text-navy-600 hover:underline" onClick={() => setOpenReport(r)}>Open</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {openReport && <EodReportModal report={openReport} onClose={() => setOpenReport(null)} />}
    </Card>
  );
}

function EodReportModal({ report, onClose }: { report: EodReport; onClose: () => void }) {
  const [rows, setRows] = useState<EodRow[] | null>(null);
  const [tab, setTab] = useState<'summary' | 'patients' | 'bd'>('summary');
  useEffect(() => { bdApi.eodRows(report.id).then(setRows).catch((e) => notify.error(errMsg(e))); }, [report.id]);
  const k = report.kpis;
  const byBd = useMemo(() => {
    const m = new Map<string, EodRow[]>();
    (rows ?? []).forEach((r) => { const key = r.bd_owner_name ?? 'Not assigned'; m.set(key, [...(m.get(key) ?? []), r]); });
    return [...m.entries()].sort((a, b) => (a[0] === 'Not assigned' ? 1 : b[0] === 'Not assigned' ? -1 : a[0].localeCompare(b[0])));
  }, [rows]);
  const exportAll = () => {
    if (!rows) return;
    downloadRows(`EOD_${report.report_date}_patient_wise.csv`,
      ['Report Date', 'Patient Name', 'Order ID', 'Medicine Name', 'Order Type', 'BD Owner', 'Current Status', 'Previous Status', 'Last Updated', 'Pending Days', 'Remarks', 'Next Action', 'Delay Status', 'Updated Today', 'Delivered Today'],
      rows.map((r) => [r.report_date, r.patient_name, r.shipment_code, r.medicine_name, r.order_type, r.bd_owner_name ?? 'Not assigned', r.current_stage, r.previous_stage, fmtIST(r.last_updated), r.pending_days, r.remarks, r.next_action, r.delay_status, r.updated_today ? 'Yes' : 'No', r.delivered_today ? 'Yes' : 'No']));
  };
  return (
    <Modal open onClose={onClose} title={`EOD report · ${fmtIST(report.report_date, false)}`} wide footer={<Button onClick={exportAll} disabled={!rows}><Download className="h-4 w-4" /> Export CSV</Button>}>
      <div className="mb-3 flex gap-2">
        {(['summary', 'patients', 'bd'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cx('rounded-lg border px-3 py-1 text-sm', tab === t ? 'border-navy-800 bg-navy-800 text-white' : 'border-line')}>
            {t === 'summary' ? 'Daily Summary' : t === 'patients' ? 'Patient-wise' : 'BD Owner-wise'}
          </button>
        ))}
      </div>
      {tab === 'summary' && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Total Active" value={k.total_active} tone="navy" /><Stat label="NPP" value={k.npp_active} /><Stat label="Rare Disease" value={k.rare_active} />
          <Stat label="Updated Today" value={k.updated_today} tone="green" /><Stat label="Delivered Today" value={k.delivered_today} tone="green" />
          <Stat label="Pending" value={k.pending} tone="amber" /><Stat label="Delayed" value={k.delayed} tone="red" sub={`${k.critical} critical`} />
          <Stat label="Awaiting Import Permit" value={k.awaiting_import_permit} tone="navy" /><Stat label="In Customs" value={k.in_customs} tone="amber" />
          <Stat label="Awaiting Clearance" value={k.awaiting_clearance} tone="navy" sub="shipped, before customs" /><Stat label="Awaiting POD" value={k.awaiting_pod} tone="navy" />
          <Stat label="No BD Owner" value={k.no_bd_owner} tone="red" />
        </div>
      )}
      {tab !== 'summary' && !rows && <p className="text-sm text-muted">Loading…</p>}
      {tab === 'patients' && rows && (
        <TableWrap className="max-h-[55vh]">
          <table className="data">
            <thead><tr><th>Patient Name</th><th>Order ID</th><th>Medicine</th><th>Type</th><th>BD Owner</th><th>Current</th><th>Previous</th><th className="text-right">Pending</th><th>Delay</th><th>Today</th></tr></thead>
            <tbody>
              {[...rows].sort((a, b) => Number(b.updated_today) - Number(a.updated_today) || (a.patient_name ?? '').localeCompare(b.patient_name ?? '')).map((r) => (
                <tr key={r.order_id}>
                  <td className="font-medium">{r.patient_name ?? '—'}</td><td className="whitespace-nowrap font-mono text-xs">{r.shipment_code}</td>
                  <td className="max-w-[150px] truncate">{r.medicine_name ?? '—'}</td><td>{r.order_type}</td><td>{r.bd_owner_name ?? <span className="text-err">Not assigned</span>}</td>
                  <td>{r.current_stage}</td><td className="text-muted">{r.previous_stage ?? '—'}</td><td className="tnum text-right">{r.pending_days ?? '—'}</td>
                  <td><DelayBadge status={r.delay_status} /></td>
                  <td>{r.delivered_today ? <Badge tone="green">Delivered</Badge> : r.updated_today ? <Badge tone="blue">Updated</Badge> : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {tab === 'bd' && rows && (
        <div className="max-h-[55vh] space-y-4 overflow-auto">
          {byBd.map(([name, list]) => (
            <div key={name}>
              <h4 className="mb-1 text-sm font-bold uppercase text-navy-800">BD Owner: {name} <span className="font-normal normal-case text-muted">· {list.length} orders</span></h4>
              <table className="data rounded border border-line">
                <thead><tr><th>Patient</th><th>Order ID</th><th>Medicine</th><th>Status</th><th className="text-right">Pending Days</th><th>Delay</th></tr></thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.order_id}><td>{r.patient_name ?? '—'}</td><td className="whitespace-nowrap font-mono text-xs">{r.shipment_code}</td><td className="max-w-[160px] truncate">{r.medicine_name ?? '—'}</td><td>{r.current_stage}</td><td className="tnum text-right">{r.pending_days ?? '—'}</td><td><DelayBadge status={r.delay_status} /></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

/* ----------------------------------------------------------------- WhatsApp log */

function NotificationLog({ data }: { data: BdSnapshot }) {
  const [status, setStatus] = useState<'' | NotifStatus>('');
  const [kind, setKind] = useState('');
  const [msg, setMsg] = useState<{ title: string; text: string } | null>(null);
  const list = data.notifications.filter((n) => (!status || n.status === status) && (!kind || n.kind === kind));
  const c = data.notification_counts ?? {};
  const open = async (id: number, title: string) => {
    try { setMsg({ title, text: await bdApi.message(id) }); } catch (e) { notify.error(errMsg(e)); }
  };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Dry run (not sent)" value={c.dry_run ?? 0} tone="navy" />
        <Stat label="Sent / delivered" value={(c.sent ?? 0) + (c.delivered ?? 0) + (c.read ?? 0)} tone="green" />
        <Stat label="Pending / retry" value={(c.pending ?? 0) + (c.retry_required ?? 0) + (c.processing ?? 0)} tone="amber" />
        <Stat label="Failed" value={c.failed ?? 0} tone="red" />
        <Stat label="Skipped" value={c.skipped ?? 0} tone="navy" sub="no owner / no WhatsApp" />
      </div>
      <Card title={<span className="flex items-center gap-2"><MessageCircle className="h-4 w-4" /> WhatsApp notification log (latest 500)</span>} action={<div className="flex gap-2">
        <Select value={kind} onChange={(e) => setKind(e.target.value)} className="!w-auto" aria-label="Type"><option value="">All types</option><option value="status_change">Status update</option><option value="delay_critical">Critical delay</option></Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value as NotifStatus | '')} className="!w-auto" aria-label="Status">
          <option value="">All statuses</option>
          {(['dry_run', 'pending', 'sent', 'delivered', 'read', 'failed', 'retry_required', 'skipped'] as NotifStatus[]).map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </Select>
      </div>}>
        {list.length === 0 ? <Empty title="No messages yet">Messages appear here when an order changes stage.</Empty> : (
          <TableWrap>
            <table className="data">
              <thead><tr><th>When</th><th>Type</th><th>Order</th><th>To</th><th>WhatsApp</th><th>Status</th><th>Note</th><th /></tr></thead>
              <tbody>
                {list.map((n) => (
                  <tr key={n.id}>
                    <td className="whitespace-nowrap">{fmtIST(n.created_at)}</td>
                    <td className="whitespace-nowrap">{n.kind === 'status_change' ? 'Status update' : n.kind === 'delay_critical' ? 'Critical delay' : 'Assignment'}</td>
                    <td className="whitespace-nowrap font-mono text-xs font-semibold text-navy-800">{n.shipment_code ?? '—'}</td>
                    <td className="whitespace-nowrap">{n.recipient_name ?? <span className="text-muted">—</span>}</td>
                    <td className="tnum text-muted">{n.recipient_whatsapp ?? '—'}</td>
                    <td><NotifBadge status={n.status} /></td>
                    <td className="max-w-[260px] truncate text-xs text-muted" title={n.last_error ?? ''}>{n.last_error ?? '—'}</td>
                    <td><button className="text-xs text-navy-600 hover:underline" onClick={() => open(n.id, `${n.shipment_code ?? ''} → ${n.recipient_name ?? 'no recipient'}`)}>View message</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      {msg && (
        <Modal open onClose={() => setMsg(null)} title={msg.title}>
          <pre className="whitespace-pre-wrap rounded-lg bg-[#E7FFDB] p-3 font-sans text-[13px] leading-relaxed text-[#111B21]">{msg.text}</pre>
        </Modal>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- Settings */

function Settings({ data, reload }: { data: BdSnapshot; reload: () => void }) {
  const s = data.settings;
  const [warn, setWarn] = useState(String(s.warn_days));
  const [crit, setCrit] = useState(String(s.critical_days));
  const [mgmt, setMgmt] = useState(s.management_employee_ids.join(', '));
  const [mode, setMode] = useState(s.whatsapp_mode);
  const [testNo, setTestNo] = useState(s.test_whatsapp_number ?? '');
  const [delayLive, setDelayLive] = useState(!!s.delay_alerts_live);
  const [sheet, setSheet] = useState(s.sheet_url ?? '');
  const [phoneId, setPhoneId] = useState(s.wa_phone_number_id ?? '');
  const [integ, setInteg] = useState(s.wa_integration ?? 'whatsapp');
  const [sendMode, setSendMode] = useState<'text' | 'template'>(s.wa_send_mode ?? 'text');
  const [tpl, setTpl] = useState(s.wa_template_name ?? '');
  const [tplLang, setTplLang] = useState(s.wa_template_lang ?? 'en');
  const [busy, setBusy] = useState(false);
  const mgmtNames = mgmt.split(',').map((x) => x.trim().toUpperCase()).filter(Boolean).map((id) => data.employees.find((e) => e.employee_id === id)?.full_name ?? `${id} (not found)`);
  const save = async () => {
    const w = Number(warn), c = Number(crit);
    if (!(w >= 1 && c > w)) return notify.error('Critical days must be more than warning days (both at least 1).');
    if (phoneId && !/^[0-9]{6,25}$/.test(phoneId.trim())) return notify.error('WhatsApp phone number ID must be digits only (from Meta → WhatsApp → API setup).');
    if (sendMode === 'template' && !tpl.trim()) return notify.error('Enter the approved template name, or use text mode.');
    if (sheet && !/^https:\/\/docs\.google\.com\/spreadsheets\//.test(sheet.trim())) return notify.error('The Google Sheet link must start with https://docs.google.com/spreadsheets/');
    setBusy(true);
    try {
      await bdApi.saveSettings({ warn_days: w, critical_days: c, management_employee_ids: mgmt.split(',').map((x) => x.trim()).filter(Boolean), whatsapp_mode: mode, test_whatsapp_number: testNo || null, sheet_url: sheet.trim() || null, wa_phone_number_id: phoneId.trim() || null, wa_integration: integ.trim() || 'whatsapp', wa_send_mode: sendMode, wa_template_name: tpl.trim() || null, wa_template_lang: tplLang.trim() || 'en', delay_alerts_live: delayLive });
      notify.success('Settings saved.');
      reload();
    } catch (e) {
      notify.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Automation settings" className="max-w-3xl">
      <div className="grid gap-4 p-4 sm:grid-cols-2">
        <Field label="Warning after (days in same stage)"><Input type="number" min={1} value={warn} onChange={(e) => setWarn(e.target.value)} /></Field>
        <Field label="Critical after (days in same stage)"><Input type="number" min={2} value={crit} onChange={(e) => setCrit(e.target.value)} /></Field>
        <Field label="Management recipients (Employee IDs)" hint={mgmtNames.join(', ')} className="sm:col-span-2"><Input value={mgmt} onChange={(e) => setMgmt(e.target.value)} placeholder="IK039, IK005" /></Field>
        <Field label="WhatsApp sending">
          <Select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
            <option value="dry_run">Dry run – log only, send nothing</option>
            <option value="test_number">Test number – route every message to one number</option>
            <option value="live">Live – send to each BD owner's WhatsApp</option>
          </Select>
        </Field>
        <Field label="Test WhatsApp number" hint="Used only in Test number mode: every message goes to this number instead of the BD (max 20 per hour)."><Input value={testNo} onChange={(e) => setTestNo(e.target.value)} placeholder="+919XXXXXXXXX" /></Field>
        <Field label="Delay alerts on WhatsApp" hint="Off = critical-delay alerts are only logged. On = they are sent to the BD and management every hour.">
          <Select value={delayLive ? 'on' : 'off'} onChange={(e) => setDelayLive(e.target.value === 'on')}>
            <option value="off">Off – log only</option>
            <option value="on">On – send delay alerts</option>
          </Select>
        </Field>
        <Field label="WhatsApp phone number ID (Meta)" hint="Meta → WhatsApp → API setup → Phone number ID. Not a secret."><Input value={phoneId} onChange={(e) => setPhoneId(e.target.value)} placeholder="1234567890…" /></Field>
        <Field label="Chatbot integration name" hint="Name of the WhatsApp integration in the Ikris chatbot API Integration Center."><Input value={integ} onChange={(e) => setInteg(e.target.value)} /></Field>
        <Field label="Message type" hint="Template (logistics_order_status_update) works any time. Text works only within 24 h after the person messaged the business number.">
          <Select value={sendMode} onChange={(e) => setSendMode(e.target.value as 'text' | 'template')}>
            <option value="text">Text (24-hour window)</option>
            <option value="template">Approved template</option>
          </Select>
        </Field>
        <Field label="Template name / language" hint="Only for template mode."><div className="flex gap-2"><Input value={tpl} onChange={(e) => setTpl(e.target.value)} placeholder="order_status_update" /><Input className="w-20" value={tplLang} onChange={(e) => setTplLang(e.target.value)} /></div></Field>
        <Field label="Reporting Google Sheet link" className="sm:col-span-2" hint="Shown as 'Open Google Sheet'. Automatic writing needs a Google service account (not set up yet)."><Input value={sheet} onChange={(e) => setSheet(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" /></Field>
        <div className="rounded-lg bg-mist p-3 text-xs text-muted sm:col-span-2">
          Schedule (Asia/Kolkata): EOD report {s.eod_time} IST, {s.working_days} (no Saturday/Sunday) · live refresh every 15 min · delay check hourly.
        </div>
      </div>
      <div className="flex justify-end border-t border-line p-3"><Button variant="primary" loading={busy} onClick={save}><Save className="h-4 w-4" /> Save settings</Button></div>
    </Card>
  );
}
