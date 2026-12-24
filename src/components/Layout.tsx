import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  Briefcase,
  ClipboardList,
  ClipboardCheck,
  CreditCard,
  FileClock,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plus,
  Search,
  Settings,
  TrendingUp,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { DEPT_LABEL, ROLE_LABEL } from '../lib/constants';
import { useRealtimeStatus } from '../hooks/useRealtime';
import { BrandLogo, cx } from './ui';
import { SheetSyncButton } from './SheetSyncButton';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  show?: boolean;
}

export function Layout({ children }: { children: ReactNode }) {
  const { profile, isAdmin, scope, setScope, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  const here = location.pathname + location.search;
  const { status } = useRealtimeStatus();

  const canNpp = isAdmin || profile?.role === 'npp';
  const canRare = isAdmin || profile?.role === 'rare_disease';

  const items: NavItem[] = [
    { to: '/', label: 'Overview', icon: LayoutDashboard },
    { to: '/shipments', label: isAdmin ? 'All shipments' : 'Shipments', icon: Package },
    { to: '/shipments?dept=NPP', label: 'NPP shipments', icon: Truck, show: isAdmin && canNpp },
    { to: '/shipments?dept=RARE_DISEASE', label: 'Recordati shipments', icon: Truck, show: isAdmin && canRare },
    { to: '/shipments?view=stuck', label: 'Stuck & alerts', icon: AlertTriangle },
    { to: '/shipments?view=permits', label: 'Import permits & CDEC', icon: ClipboardCheck },
    { to: '/payments', label: 'Payments', icon: CreditCard },
    { to: '/stock', label: 'Stock & inventory', icon: Boxes },
    { to: '/sales', label: 'Monthly sales', icon: TrendingUp, show: canRare },
    { to: '/reports', label: 'Reports', icon: BarChart3 },
    { to: '/bd', label: 'BD Management', icon: Briefcase, show: isAdmin },
    { to: '/management', label: 'Management Reporting', icon: ClipboardList, show: isAdmin },
    { to: '/team', label: 'Team', icon: Users, show: isAdmin },
    { to: '/audit', label: 'Audit log', icon: FileClock, show: isAdmin },
    { to: '/settings', label: 'Settings', icon: Settings, show: isAdmin },
  ];

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    navigate(term ? `/shipments?q=${encodeURIComponent(term)}` : '/shipments');
    setOpen(false);
  };

  const nav = (
    <nav className="flex flex-1 flex-col gap-2 overflow-y-auto px-2.5 py-3">
      {items
        .filter((i) => i.show !== false)
        .map((i) => (
          <Link
            key={i.to}
            to={i.to}
            onClick={() => setOpen(false)}
            aria-current={here === i.to ? 'page' : undefined}
            className={cx(
              'flex items-center gap-2.5 rounded-[9px] border-2 border-white/90 px-2.5 py-[7px] text-[13px] font-semibold text-white transition-colors duration-150',
              here === i.to ? 'bg-[#123a8f] shadow-[0_0_0_1px_rgba(255,255,255,0.35)]' : 'hover:bg-white/10',
            )}
          >
            <i.icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
            <span className="flex-1 text-center leading-tight">{i.label}</span>
          </Link>
        ))}
    </nav>
  );

  const today = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date());

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-[#032061] text-white lg:flex">
        <Brand />
        {nav}
        <SidebarFooter />
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-navy-900/30" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 animate-rise flex-col bg-aubergine text-white">
            <div className="flex items-center justify-between pr-3">
              <Brand />
              <button onClick={() => setOpen(false)} className="rounded p-1 text-white/80 hover:text-white" aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
            <SidebarFooter />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col bg-[#F4F7FC] bg-no-repeat" style={{ backgroundImage: 'url(/theme/bg-page.jpg)', backgroundSize: '100% auto', backgroundPosition: 'right bottom', backgroundAttachment: 'fixed' }}>
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 bg-[#0a2470] px-4 text-white shadow-md">
          <button className="rounded p-1.5 text-white hover:bg-white/10 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <form onSubmit={onSearch} className="relative hidden max-w-md flex-1 sm:block">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search shipment ID, patient, medicine, hospital, AWB…"
              className="w-full rounded-[9px] border-2 border-[#C9CED8] bg-white py-1 pl-8 pr-3 text-sm text-ink focus:border-navy-600 focus:outline-none"
              aria-label="Search shipments"
            />
          </form>
          <div className="ml-auto flex items-center gap-3">
            {isAdmin ? (
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as typeof scope)}
                className="rounded-[9px] border-2 border-[#C9CED8] bg-white px-2 py-1 text-sm text-ink"
                aria-label="Department"
              >
                <option value="ALL">All departments</option>
                <option value="NPP">{DEPT_LABEL.NPP}</option>
                <option value="RARE_DISEASE">{DEPT_LABEL.RARE_DISEASE}</option>
              </select>
            ) : (
              scope !== 'ALL' && <span className="hidden rounded-lg bg-white/15 px-2 py-1 text-xs font-semibold text-white sm:inline">{DEPT_LABEL[scope]}</span>
            )}
            <span
              className={cx('hidden items-center gap-1.5 text-xs md:flex', status === 'live' ? 'text-[#7CE38B]' : status === 'offline' ? 'text-[#FF8A8A]' : 'text-white/70')}
              title={status === 'live' ? 'Live updates connected' : status === 'offline' ? 'Live updates disconnected – data may be stale' : 'Connecting…'}
            >
              <span className={cx('h-2 w-2 rounded-full', status === 'live' ? 'bg-[#7CE38B]' : status === 'offline' ? 'bg-[#FF8A8A]' : 'bg-white/40')} />
              {status === 'live' ? 'Live' : status === 'offline' ? 'Offline' : '…'}
            </span>
            <span className="hidden text-xs text-white/75 xl:inline">{today}</span>
            <SheetSyncButton />
            <button onClick={() => navigate('/shipments?new=1')} className="inline-flex items-center gap-1 rounded-[9px] border-2 border-white bg-[#118DFF] px-3 py-1 text-sm font-semibold text-white transition hover:bg-[#0B6FD6]">
              <Plus className="h-4 w-4" /> <span className="hidden sm:inline">New shipment</span>
            </button>
            <div className="hidden text-right leading-tight md:block">
              <div className="text-sm font-medium text-white">{profile?.full_name}</div>
              <div className="text-xs text-white/70">{profile ? ROLE_LABEL[profile.role] : ''}</div>
            </div>
            {isAdmin && (
              <button onClick={() => navigate('/account/password')} className="rounded-lg p-1.5 text-white/85 hover:bg-white/10" title="Change password" aria-label="Change password">
                <KeyRound className="h-4 w-4" />
              </button>
            )}
            <button onClick={() => signOut().then(() => navigate('/login'))} className="rounded-lg p-1.5 text-white/85 hover:bg-white/10" title="Sign out" aria-label="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>
        <main key={location.pathname} className="mx-auto w-full max-w-[1400px] flex-1 animate-rise p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}

function Brand() {
  return (
    <div className="px-3 pb-1 pt-3 text-center">
      <div className="flex items-center justify-center rounded-lg bg-white px-3 py-1.5">
        <BrandLogo className="h-7" />
      </div>
      <img src="/theme/truck.png" alt="" className="mx-auto mt-2 h-9 w-auto" />
      <div className="font-serif text-[13px] font-semibold leading-tight text-white">Logistics Control Tower</div>
    </div>
  );
}

function SidebarFooter() {
  const { profile } = useAuth();
  if (!profile) return null;
  return (
    <div className="flex items-center gap-2.5 border-t border-white/25 px-4 py-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#48A7FF] text-xs font-semibold text-[#032061]">
        {profile.full_name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
      </div>
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[13px] font-medium text-white">{profile.full_name}</div>
        <div className="truncate text-[11px] text-white/70">{ROLE_LABEL[profile.role]} · {profile.email}</div>
        {profile.role === 'admin' && <Link to="/account/password" className="text-[11px] text-[#9CCBFF] hover:underline">Change password</Link>}
      </div>
    </div>
  );
}
