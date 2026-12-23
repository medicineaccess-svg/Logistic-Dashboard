// Power BI–style building blocks for the NPP Insights preview, matched to the
// enterprise-supply-chain-logistics-analysis report (navy sidebar, white bordered tiles, blue visuals).
import type { ReactNode } from 'react';
import { cx } from '../components/ui';

export const PBI_FONT = "'DIN Alternate', 'DIN', 'Segoe UI', 'Segoe UI Semibold', Tahoma, Arial, sans-serif";

/** Images taken from the reference report's assets folder, served from /public/insights. */
export const ASSET = {
  bgHome: '/insights/bg-home.jpg',
  bgPage: '/insights/bg-page.jpg',
  truck: '/insights/truck.png',
  home: '/insights/home.png',
  checklist: '/insights/check-list.png',
  inventory: '/insights/inventory.png',
  transport: '/insights/transportation.png',
  alertRed: '/insights/alert-red.png',
  alertYellow: '/insights/alert-yellow.png',
  money: '/insights/money.png',
  bag: '/insights/bag.png',
};

export const PBI = {
  navy: '#032061',
  title: '#10206B',
  blue: '#118DFF',
  kpiBlue: '#48A7FF',
  blueDark: '#12239E',
  sky: '#6BB8FF',
  pale: '#BFDFFF',
  red: '#E81123',
  kpiRed: '#D32F2F',
  green: '#3BD43B',
  amber: '#E66C37',
  purple: '#6B007B',
  pink: '#E044A7',
  teal: '#0F9D8A',
  gold: '#D9B300',
  grid: '#E6E6E6',
  text: '#605E5C',
};

/** Power BI default theme order. */
export const SERIES = ['#6B007B', '#744EC2', '#E044A7', '#118DFF', '#E66C37', '#12239E', '#D9B300', '#D64550', '#1AAB40', '#197278'];

export const axisTick = { fill: PBI.text, fontSize: 11 };
export const tooltipStyle = { borderRadius: 6, border: `1px solid #C8C6C4`, fontSize: 12 };

type Tone = 'blue' | 'red' | 'green' | 'amber' | 'navy';
const toneColor: Record<Tone, string> = {
  blue: PBI.kpiBlue,
  red: PBI.kpiRed,
  green: '#3BD43B',
  amber: '#F07E2C',
  navy: '#252423',
};

const tile = 'rounded-[14px] border-2 border-[#C9CED8] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.08)]';

/** KPI card: bold navy label, large coloured value. */
export function KpiTile({ label, value, tone = 'blue', sub, onClick }: { label: string; value: ReactNode; tone?: Tone; sub?: string; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={cx(tile, 'flex min-h-[74px] flex-col items-center justify-center px-2 py-1.5 text-center', onClick && 'transition hover:border-[#118DFF]')}>
      <span className="text-[16px] font-bold leading-tight text-[#10206B]">{label}</span>
      <span className="tnum mt-0.5 text-[26px] font-medium leading-tight" style={{ color: toneColor[tone] }}>{value}</span>
      {sub && <span className="text-[11px] leading-tight text-[#605E5C]">{sub}</span>}
    </Tag>
  );
}

/** KPI row. On report pages the cargo ship + truck illustration sits at the right, as in the reference. */
export function KpiRow({ children, image = false, className }: { children: ReactNode; image?: boolean; className?: string }) {
  return (
    <div className={cx('flex items-stretch gap-3', className)}>
      <div className="grid flex-1 grid-cols-2 gap-3 md:grid-cols-5">{children}</div>
      {image && <img src={ASSET.transport} alt="" className="hidden h-[96px] w-auto shrink-0 self-center object-contain md:block" />}
    </div>
  );
}

/** Visual container with a centred bold title, like a Power BI visual. */
export function Panel({ title, children, className, note }: { title: string; children: ReactNode; className?: string; note?: string }) {
  return (
    <section className={cx(tile, 'flex flex-col px-3 pb-2 pt-1.5', className)}>
      <h3 className="text-center text-[18px] font-bold leading-tight text-[#10206B]">{title}</h3>
      <div className="min-h-0 flex-1">{children}</div>
      {note && <p className="text-center text-[11px] text-[#605E5C]">{note}</p>}
    </section>
  );
}

/** "Quick insight" card: picture icon + serif headline + sentence. */
export function InsightCard({ title, icon, children }: { title: string; icon: string; children: ReactNode }) {
  return (
    <div className={cx(tile, 'px-3 pb-3 pt-1.5')}>
      <h4 className="text-center font-serif text-[17px] font-bold text-[#252423]">{title}</h4>
      <div className="mt-2 flex items-center gap-3">
        <img src={icon} alt="" className="h-11 w-11 shrink-0 object-contain" />
        <p className="flex-1 text-center text-[15px] leading-snug text-[#252423]">{children}</p>
      </div>
    </div>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-1.5 mt-3 pl-3 text-[22px] font-bold text-[#10206B]">{children}</h2>;
}

export function NoData({ children }: { children: ReactNode }) {
  return <div className="flex h-full min-h-[160px] items-center justify-center px-4 text-center text-sm text-[#605E5C]">{children}</div>;
}

export function pct(n: number, d: number, digits = 1): string {
  if (!d) return '0%';
  return `${((n / d) * 100).toFixed(digits)}%`;
}
