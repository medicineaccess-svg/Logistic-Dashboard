// Power BI–style building blocks for the NPP Insights preview (navy sidebar, white rounded tiles, blue charts).
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cx } from '../components/ui';

export const PBI = {
  navy: '#0B1F5C',
  navyDeep: '#071541',
  title: '#13216B',
  blue: '#1E88E5',
  blueDark: '#0D2A8A',
  sky: '#64B5F6',
  pale: '#BBDEFB',
  red: '#E53935',
  green: '#43A047',
  amber: '#FB8C00',
  purple: '#7B1FA2',
  pink: '#D81B60',
  teal: '#00897B',
  grid: '#E3E8F2',
  text: '#5B6478',
};

/** Categorical palette, Power BI default-like order. */
export const SERIES = [PBI.blue, PBI.blueDark, PBI.purple, PBI.pink, PBI.amber, PBI.teal, PBI.sky, '#8E24AA', '#3949AB', '#F4511E'];

export const axisTick = { fill: PBI.text, fontSize: 11 };
export const tooltipStyle = { borderRadius: 8, border: `1px solid ${PBI.grid}`, fontSize: 12 };

type Tone = 'blue' | 'red' | 'green' | 'amber' | 'navy';
const toneClass: Record<Tone, string> = {
  blue: 'text-[#1E88E5]',
  red: 'text-[#E53935]',
  green: 'text-[#43A047]',
  amber: 'text-[#FB8C00]',
  navy: 'text-[#13216B]',
};

/** KPI tile: bold navy label, big coloured value. */
export function KpiTile({ label, value, tone = 'blue', sub, onClick }: { label: string; value: ReactNode; tone?: Tone; sub?: string; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      className={cx(
        'flex min-h-[92px] flex-col items-center justify-center rounded-2xl border-2 border-[#D5DBE6] bg-white px-3 py-2 text-center shadow-[0_2px_6px_rgba(11,31,92,0.08)]',
        onClick && 'transition hover:-translate-y-0.5 hover:border-[#1E88E5]',
      )}
    >
      <span className="text-[15px] font-bold leading-tight text-[#13216B]">{label}</span>
      <span className={cx('tnum mt-1 text-[28px] font-semibold leading-none', toneClass[tone])}>{value}</span>
      {sub && <span className="mt-1 text-[11px] text-[#5B6478]">{sub}</span>}
    </Tag>
  );
}

/** Visual container with centred bold title, like a Power BI visual. */
export function Panel({ title, children, className, note }: { title: string; children: ReactNode; className?: string; note?: string }) {
  return (
    <section className={cx('flex flex-col rounded-2xl border-2 border-[#D5DBE6] bg-white p-3 shadow-[0_2px_6px_rgba(11,31,92,0.08)]', className)}>
      <h3 className="mb-1 text-center text-[16px] font-bold text-[#13216B]">{title}</h3>
      <div className="min-h-0 flex-1">{children}</div>
      {note && <p className="mt-1 text-center text-[11px] text-[#5B6478]">{note}</p>}
    </section>
  );
}

/** "Quick insight" card: icon + headline + sentence. */
export function InsightCard({ title, icon: Icon, iconClass, children }: { title: string; icon: LucideIcon; iconClass: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border-2 border-[#D5DBE6] bg-white p-3 shadow-[0_2px_6px_rgba(11,31,92,0.08)]">
      <h4 className="text-center font-serif text-[16px] font-bold text-[#13216B]">{title}</h4>
      <div className="mt-2 flex items-center gap-3">
        <Icon className={cx('h-10 w-10 shrink-0', iconClass)} aria-hidden />
        <p className="text-[14px] leading-snug text-[#253449]">{children}</p>
      </div>
    </div>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-2 mt-4 text-[20px] font-bold text-[#13216B]">{children}</h2>;
}

export function NoData({ children }: { children: ReactNode }) {
  return <div className="flex h-full min-h-[160px] items-center justify-center px-4 text-center text-sm text-[#5B6478]">{children}</div>;
}

export function pct(n: number, d: number, digits = 1): string {
  if (!d) return '0%';
  return `${((n / d) * 100).toFixed(digits)}%`;
}
