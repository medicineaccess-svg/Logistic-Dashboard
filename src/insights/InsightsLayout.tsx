import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useOutletContext } from 'react-router-dom';
import { ArrowLeft, Menu, RefreshCw, X } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { AccessDenied } from '../pages/AccessDenied';
import { STAGES } from '../lib/constants';
import { cx, FullPageSpinner } from '../components/ui';
import { EMPTY_SLICERS, PERIOD_LABEL, useNppData, type Period, type Slicers } from './useNppData';
import { ASSET, PBI_FONT } from './pbi';

type Ctx = ReturnType<typeof useNppData> & { slicers: Slicers };
export function useInsights() {
  return useOutletContext<Ctx>();
}

const PAGES = [
  { to: '/insights', label: 'Home', icon: ASSET.home, end: true, big: true },
  { to: '/insights/executive', label: 'Executive overview', icon: ASSET.checklist },
  { to: '/insights/delivery', label: 'Delivery Performance', icon: ASSET.truck, wide: true },
  { to: '/insights/stock', label: 'Inventory Risk', icon: ASSET.inventory },
  { to: '/insights/details', label: 'Order Details', icon: ASSET.checklist },
];

const TITLES: Record<string, [string, string]> = {
  '/insights/executive': ['Page 2:', 'Executive Performance Overview'],
  '/insights/delivery': ['Page 3:', 'Delivery Performance'],
  '/insights/stock': ['Page 4:', 'Inventory Risk'],
  '/insights/details': ['', 'Order Details:'],
};

/** Power BI–style shell for the NPP Insights preview. Read-only: nothing here writes to the database. */
export function InsightsLayout() {
  const { isAdmin, profile } = useAuth();
  const [slicers, setSlicers] = useState<Slicers>(EMPTY_SLICERS);
  const [open, setOpen] = useState(false);
  const data = useNppData(slicers);
  const path = useLocation().pathname.replace(/\/$/, '');
  const isHome = path === '/insights';

  if (!isAdmin && profile?.role !== 'npp') {
    return <AccessDenied message="NPP Insights is only available to the NPP team and admins." />;
  }

  const sidebar = (
    <div className="flex h-full flex-col bg-[#032061] text-white" style={{ fontFamily: PBI_FONT }}>
      <div className="px-2 pb-3 pt-3 text-center">
        <img src={ASSET.truck} alt="" className="mx-auto h-[46px] w-auto" />
        <div className="mt-1 font-serif text-[13px] font-semibold leading-[1.25]">NPP Supply Chain<br />Logistics Analysis</div>
      </div>
      <nav className="flex flex-col gap-[14px] px-[6px] pt-2">
        {PAGES.map((p) => (
          <NavLink
            key={p.to}
            to={p.to}
            end={p.end}
            onClick={() => setOpen(false)}
            className={({ isActive }) =>
              cx(
                'flex h-[42px] items-center gap-1.5 rounded-[9px] border-2 border-white px-2 text-white transition',
                isActive ? 'bg-[#123a8f] shadow-[0_0_0_1px_rgba(255,255,255,0.35)]' : 'hover:bg-white/10',
              )
            }
          >
            <img src={p.icon} alt="" className={cx('shrink-0 object-contain', p.wide ? 'h-[22px] w-[30px]' : 'h-[28px] w-[28px]')} />
            <span className={cx('flex-1 text-center leading-[1.1]', p.big ? 'text-[17px]' : 'text-[14px]')}>{p.label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto space-y-2 px-[6px] pb-3">
        {!isHome && (
          <button
            onClick={() => setSlicers(EMPTY_SLICERS)}
            className="w-full rounded-[9px] border-2 border-[#9AA6BF] bg-[#0a2a73] py-1.5 text-[20px] font-bold leading-tight hover:bg-[#123a8f]"
          >
            Reset Slicers
          </button>
        )}
        <Link to="/" className="flex items-center justify-center gap-1 text-[11px] text-white/70 hover:text-white">
          <ArrowLeft className="h-3 w-3" aria-hidden /> Back to Control Tower
        </Link>
      </div>
    </div>
  );

  const slicerBar = (
    <div className="flex flex-wrap gap-2">
      <Slicer label="Last Update" value={slicers.period} onChange={(v) => setSlicers((s) => ({ ...s, period: v as Period }))}
        options={(Object.keys(PERIOD_LABEL) as Period[]).map((k) => ({ value: k, label: PERIOD_LABEL[k] }))} />
      <Slicer label="Stage" value={slicers.stage} onChange={(v) => setSlicers((s) => ({ ...s, stage: v }))}
        options={[{ value: 'All', label: 'All' }, ...STAGES.map((s) => ({ value: s, label: s }))]} />
      <Slicer label="Owner" value={slicers.owner} onChange={(v) => setSlicers((s) => ({ ...s, owner: v }))}
        options={[{ value: 'All', label: 'All' }, ...data.owners.map((o) => ({ value: o, label: o }))]} />
    </div>
  );

  const t = TITLES[path];

  return (
    <div
      className="flex min-h-screen bg-[#F4F7FC] bg-no-repeat"
      style={{
        fontFamily: PBI_FONT,
        backgroundImage: `url(${isHome ? ASSET.bgHome : ASSET.bgPage})`,
        backgroundSize: 'calc(100% - 150px) auto',
        backgroundPosition: 'right top',
        backgroundAttachment: 'fixed',
      }}
    >
      <aside className="hidden w-[150px] shrink-0 bg-[#032061] lg:block">
        <div className="sticky top-0 h-screen">{sidebar}</div>
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[170px]">
            <button onClick={() => setOpen(false)} className="absolute right-1 top-1 z-10 text-white/80" aria-label="Close menu"><X className="h-5 w-5" /></button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {isHome ? (
          <header className="flex items-start gap-2 px-2 pt-1">
            <button className="mt-2 rounded p-1.5 text-[#10206B] lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
            <div>
              <h1 className="text-[26px] font-extrabold leading-tight tracking-tight text-[#10206B] sm:text-[36px]">NPP Supply Chain Logistics Analysis</h1>
              <p className="text-[17px] text-[#3a8ee6] sm:text-[23px]">End-to-End NPP Shipment Performance Dashboard</p>
            </div>
          </header>
        ) : (
          <header className="flex flex-wrap items-center gap-3 bg-[#0a2470] px-3 py-1.5">
            <button className="rounded p-1.5 text-white lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
            <h1 className="min-w-[220px] flex-1 text-center font-serif text-[20px] font-bold leading-[1.15] text-white sm:text-[22px]">
              {t?.[0] && <>{t[0]}<br /></>}{t?.[1]}
            </h1>
            {slicerBar}
          </header>
        )}

        <main className="flex-1 px-2 pb-4 pt-2 sm:px-3">
          {data.loading ? (
            <FullPageSpinner />
          ) : data.error ? (
            <div className="mx-auto mt-10 max-w-md rounded-xl border-2 border-[#D0D5DE] bg-white p-6 text-center text-sm">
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
    <label className="block w-[185px] rounded-[9px] border-2 border-[#C9CED8] bg-white px-2 pb-1.5 pt-0.5 text-center">
      <span className="block text-[14px] text-[#252423]">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-sm border border-[#C9CED8] bg-white px-1 py-0.5 text-[13px] text-[#605E5C] focus:outline-none"
        aria-label={label}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}
