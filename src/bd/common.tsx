import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { FlaskConical, RefreshCw } from 'lucide-react';
import { Button, Card, cx } from '../components/ui';
import type { DelayStatus, NotifStatus } from './api';

export function TestBanner() {
  return (
    <div className="mb-4 flex items-start gap-2 rounded-[12px] border-2 border-[#FB8C00]/50 bg-[#FFF4E5] px-3 py-2 text-[13px] text-[#7A4300]">
      <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>
        <b>Test area.</b> BD employees, owner assignments, stage changes, WhatsApp messages and EOD reports here use a separate test copy of the
        orders. The live dashboard, production orders and Google Sheets are not changed. WhatsApp is in <b>dry-run</b>: messages are logged, not sent.
      </span>
    </div>
  );
}

export function Tabs({ items }: { items: { to: string; label: string; end?: boolean; count?: number }[] }) {
  return (
    <nav className="mb-4 flex flex-wrap gap-2" aria-label="Sections">
      {items.map((i) => (
        <NavLink
          key={i.to}
          to={i.to}
          end={i.end}
          className={({ isActive }) =>
            cx(
              'inline-flex items-center gap-1.5 rounded-[9px] border-2 px-3 py-1.5 text-sm font-semibold transition',
              isActive ? 'border-navy-800 bg-navy-800 text-white' : 'border-line bg-white text-navy-800 hover:border-navy-600',
            )
          }
        >
          {i.label}
          {i.count != null && <span className="rounded-full bg-black/10 px-1.5 text-[11px]">{i.count}</span>}
        </NavLink>
      ))}
    </nav>
  );
}

const DELAY_TONE: Record<DelayStatus, string> = {
  'On track': 'bg-ok/10 text-ok ring-ok/25',
  Warning: 'bg-[#FFF4E5] text-[#B25E00] ring-[#FB8C00]/40',
  Critical: 'bg-err/10 text-err ring-err/30',
  'On hold': 'bg-canvas text-muted ring-line',
  Delivered: 'bg-navy-50 text-navy-700 ring-navy-100',
};
export function DelayBadge({ status }: { status: DelayStatus }) {
  return <span className={cx('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', DELAY_TONE[status])}>{status}</span>;
}

const NOTIF_TONE: Record<NotifStatus, string> = {
  pending: 'bg-navy-50 text-navy-700 ring-navy-100',
  processing: 'bg-navy-50 text-navy-700 ring-navy-100',
  sent: 'bg-ok/10 text-ok ring-ok/25',
  delivered: 'bg-ok/15 text-ok ring-ok/30',
  read: 'bg-ok/20 text-ok ring-ok/30',
  failed: 'bg-err/10 text-err ring-err/30',
  retry_required: 'bg-[#FFF4E5] text-[#B25E00] ring-[#FB8C00]/40',
  dry_run: 'bg-[#EEF0FF] text-[#3B3FB6] ring-[#3B3FB6]/25',
  skipped: 'bg-canvas text-muted ring-line',
};
const NOTIF_LABEL: Record<NotifStatus, string> = {
  pending: 'Pending', processing: 'Processing', sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Failed',
  retry_required: 'Retry required', dry_run: 'Dry run (not sent)', skipped: 'Skipped',
};
export function NotifBadge({ status }: { status: NotifStatus }) {
  return <span className={cx('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', NOTIF_TONE[status])}>{NOTIF_LABEL[status]}</span>;
}

export function LoadState({ loading, error, onRetry, children }: { loading: boolean; error: string | null; onRetry: () => void; children: ReactNode }) {
  if (loading)
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-[14px] border-2 border-line bg-white" />)}
      </div>
    );
  if (error)
    return (
      <Card className="mx-auto mt-8 max-w-lg p-6 text-center text-sm">
        <p className="font-medium text-ink">Couldn't load the test data.</p>
        <p className="mt-1 text-muted">{error}</p>
        <Button className="mt-3" onClick={onRetry}><RefreshCw className="h-4 w-4" /> Retry</Button>
      </Card>
    );
  return <>{children}</>;
}

export function Stat({ label, value, tone = 'blue', sub }: { label: string; value: ReactNode; tone?: 'blue' | 'red' | 'amber' | 'green' | 'navy'; sub?: string }) {
  const c = { blue: 'text-[#48A7FF]', red: 'text-err', amber: 'text-[#F07E2C]', green: 'text-ok', navy: 'text-navy-800' }[tone];
  return (
    <div className="rounded-[14px] border-2 border-line bg-white p-3 text-center shadow-soft">
      <div className="text-[14px] font-bold leading-tight text-navy-800">{label}</div>
      <div className={cx('tnum mt-1 text-[26px] font-semibold leading-tight', c)}>{value}</div>
      {sub && <div className="text-[11px] text-muted">{sub}</div>}
    </div>
  );
}

export function TableWrap({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('max-h-[65vh] overflow-auto', className)}>{children}</div>;
}

/** CSV download that neutralises spreadsheet formulas. */
export function downloadRows(filename: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: unknown) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
