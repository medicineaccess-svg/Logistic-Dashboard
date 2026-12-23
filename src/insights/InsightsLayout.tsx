import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useOutletContext } from 'react-router-dom';
import { ArrowLeft, Boxes, ClipboardList, Home, LayoutDashboard, RefreshCw, RotateCcw, Truck, X, Menu } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { AccessDenied } from '../pages/AccessDenied';
import { STAGES } from '../lib/constants';
import { cx, FullPageSpinner } from '../components/ui';
import { EMPTY_SLICERS, PERIOD_LABEL, useNppData, type Period, type Slicers } from './useNppData';

type Ctx = ReturnType<typeof useNppData> & { slicers: Slicers };
export function useInsights() {
  return useOutletContext<Ctx>();
}

const PAGES = [
  { to: '/insights', label: 'Home', icon: Home, end: true },
  { to: '/insights/executive', label: 'Executive overview', icon: LayoutDashboard },
  { to: '/insights/delivery', label: 'Delivery performance', icon: Truck },
  { to: '/insights/stock', label: 'Stock risk', icon: Boxes },
  { to: '/insights/details', label: 'Shipment details', icon: ClipboardList },
];

const TITLES: Record<string, string> = {
  '/insights': 'NPP Logistics Analysis',
  '/insights/executive': 'Page 2: Executive Performance Overview',
  '/insights/delivery': 'Page 3: Delivery Performance',
  '/insights/stock': 'Page 4: Stock Risk',
  '/insights/details': 'Shipment Details',
};

/** Power BI–style shell for the NPP Insights preview. Read-only: nothing here writes to the database. */
export function InsightsLayout() {
  const { isAdmin, profile } = useAuth();
  const [slicers, setSlicers] = useState<Slicers>(EMPTY_SLICERS);
  const [open, setOpen] = useState(false);
  const data = useNppData(slicers);
  const { pathname } = useLocation();
  const isHome = pathname === '/insights' || pathname === '/insights/';

  if (!isAdmin && profile?.role !== 'npp') {
    return <AccessDenied message="NPP Insights is only available to the NPP team and admins." />;
  }

  const sidebar = (
    <div className="flex h-full flex-col bg-gradient-to-b from-[#0B1F5C] to-[#071541] text-white">
      <div className="px-3 pb-2 pt-4 text-center">
        <Truck className="mx-auto h-10 w-10" aria-hidden />
        <div className="mt-1 font-serif text-[14px] font-bold leading-tight">NPP Logistics<br />Analysis</div>
        <div className="mt-1 inline-block rounded bg-[#FB8C00] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">Preview</div>
      </div>
      <nav className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-3 py-3">
        {PAGES.map((p) => (
          <NavLink
            key={p.to}
            to={p.to}
            end={p.end}
            onClick={() => setOpen(false)}
            className={({ isActive }) =>
              cx(
                'flex items-center gap-2.5 rounded-xl border-2 border-white/90 px-3 py-2 text-[14px] font-semibold leading-tight transition',
                isActive ? 'bg-white/20 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.6)]' : 'hover:bg-white/10',
              )
            }
          >
            <p.icon className="h-6 w-6 shrink-0" aria-hidden />
            <span className="flex-1 text-center">{p.label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="space-y-2 px-3 pb-4">
        <button
          onClick={() => setSlicers(EMPTY_SLICERS)}
          className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-white/90 py-2 text-[16px] font-bold hover:bg-white/10"
        >
          <RotateCcw className="h-4 w-4" aria-hidden /> Reset slicers
        </button>
        <Link to="/" className="flex items-center justify-center gap-1.5 text-[12px] text-white/75 hover:text-white">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back to Control Tower
        </Link>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#EEF3FB]">
      <aside className="sticky top-0 hidden h-screen w-[176px] shrink-0 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-56">
            <button onClick={() => setOpen(false)} className="absolute right-2 top-2 z-10 text-white/80" aria-label="Close menu"><X className="h-5 w-5" /></button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Title band with slicers */}
        <header className={cx('flex flex-wrap items-center gap-3 px-4 py-2.5', isHome ? 'bg-transparent' : 'bg-gradient-to-r from-[#0B1F5C] to-[#13216B]')}>
          <button className={cx('rounded p-1.5 lg:hidden', isHome ? 'text-[#13216B]' : 'text-white')} onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className={cx('font-extrabold leading-tight', isHome ? 'text-[26px] text-[#13216B] sm:text-[32px]' : 'font-serif text-[20px] text-white sm:text-[22px]')}>
              {TITLES[pathname.replace(/\/$/, '')] ?? 'NPP Insights'}
            </h1>
            {isHome && <p className="text-[16px] text-[#1E88E5] sm:text-[20px]">End-to-End NPP Shipment Performance Dashboard</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Slicer label="Period" value={slicers.period} onChange={(v) => setSlicers((s) => ({ ...s, period: v as Period }))}
              options={(Object.keys(PERIOD_LABEL) as Period[]).map((k) => ({ value: k, label: PERIOD_LABEL[k] }))} />
            <Slicer label="Stage" value={slicers.stage} onChange={(v) => setSlicers((s) => ({ ...s, stage: v }))}
              options={[{ value: 'All', label: 'All' }, ...STAGES.map((s) => ({ value: s, label: s }))]} />
            <Slicer label="Owner" value={slicers.owner} onChange={(v) => setSlicers((s) => ({ ...s, owner: v }))}
              options={[{ value: 'All', label: 'All' }, ...data.owners.map((o) => ({ value: o, label: o }))]} />
          </div>
        </header>

        <main className="flex-1 px-4 pb-6 pt-2">
          {data.loading ? (
            <FullPageSpinner />
          ) : data.error ? (
            <div className="mx-auto mt-10 max-w-md rounded-2xl border-2 border-[#D5DBE6] bg-white p-6 text-center text-sm">
              We couldn't load NPP data.
              <button onClick={data.reload} className="mx-auto mt-3 flex items-center gap-1.5 rounded-lg border px-3 py-1.5"><RefreshCw className="h-4 w-4" /> Retry</button>
            </div>
          ) : (
            <Outlet context={{ ...data, slicers } satisfies Ctx} />
          )}
        </main>
      </div>
    </div>
  );
}

function Slicer({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <label className="block w-[150px] rounded-xl border-2 border-[#D5DBE6] bg-white px-2 pb-1 pt-0.5 text-center shadow-sm">
      <span className="block text-[13px] text-[#253449]">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded border border-[#D5DBE6] bg-white px-1 py-0.5 text-[13px] text-[#253449] focus:outline-none"
        aria-label={label}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}
