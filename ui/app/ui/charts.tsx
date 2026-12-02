// Small SVG charts. No chart library: the shapes are few and the labels must be exact.
import React, { useId } from "react";
import type { DayPoint } from "../data/model";
import { fmtMoney } from "../data/format";

export interface Bar { label: string; value: number }

/** Group consecutive days so a long window still reads: at most maxBars bars. */
export function bucketDays(days: readonly DayPoint[], maxBars = 60): Bar[] {
  if (days.length === 0) return [];
  const size = Math.ceil(days.length / maxBars);
  const out: Bar[] = [];
  for (let i = 0; i < days.length; i += size) {
    const part = days.slice(i, i + size);
    const first = part[0].day, last = part[part.length - 1].day;
    out.push({ label: part.length === 1 ? first : `${first} to ${last}`, value: part.reduce((s, p) => s + p.cost, 0) });
  }
  return out;
}

export function TrendBars({ days, currency, height = 96, caption, color = "#2EE59D" }: { days: readonly DayPoint[]; currency: string; height?: number; caption: string; color?: string }) {
  const gid = `tb${useId().replace(/:/g, "")}`;
  const bars = bucketDays(days);
  const max = Math.max(...bars.map((b) => b.value), 0);
  const W = 560, pad = 2;
  const bw = bars.length ? W / bars.length : W;
  return (
    <figure className="cb-trend" data-testid="trend">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={caption} preserveAspectRatio="none">
        <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} /><stop offset="1" stopColor="#1496FF" stopOpacity=".55" /></linearGradient></defs>
        <line x1="0" y1={height - 0.5} x2={W} y2={height - 0.5} className="cb-axis" />
        {bars.map((b, i) => {
          const h = max > 0 ? Math.max((b.value / max) * (height - 6), b.value > 0 ? 1 : 0) : 0;
          return (
            <rect key={b.label} x={i * bw + pad / 2} y={height - h} width={Math.max(bw - pad, 1)} height={h} className="cb-bar" fill={`url(#${gid})`}>
              <title>{`${b.label}: ${fmtMoney(b.value, currency)}`}</title>
            </rect>
          );
        })}
      </svg>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

/** A horizontal share bar inside a table cell. */
export const ShareBar = ({ share, color }: { share: number | null; color?: string }) => (
  <span className="cb-share" aria-hidden="true"><span style={{ width: `${Math.min(Math.max((share ?? 0) * 100, 0), 100)}%`, ...(color ? { background: color } : {}) }} /></span>
);

/** Categorical colours for cost centers and products. The same index always gets the same colour in the donut, the dots and the sparklines. */
export const SERIES_COLORS = ["#2EE59D", "#FFC83D", "#1496FF", "#8B5CF6", "#22D3EE", "#FF6FB5", "#FFA24A", "#B4DC00"] as const;
export const OTHER_COLOR = "#5E7399";
export const seriesColor = (i: number): string => (i < SERIES_COLORS.length ? SERIES_COLORS[i] : OTHER_COLOR);

/** A small line + area chart for a table cell. Shows nothing but a flat dash when there are fewer than two points. */
export function Sparkline({ values, color, label, width = 104, height = 28 }: { values: readonly number[]; color: string; label: string; width?: number; height?: number }) {
  const max = Math.max(...values, 0);
  if (values.length < 2 || max <= 0) return <span className="cb-spark-none" role="img" aria-label={`${label}: no daily trend`}>no trend</span>;
  const pad = 2, step = (width - pad * 2) / (values.length - 1);
  const pts = values.map((v, i) => [pad + i * step, height - pad - (v / max) * (height - pad * 2)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  const id = `sp${Math.abs([...label].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7))}`;
  return (
    <svg className="cb-spark" viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={`${label}: daily trend, peak ${max.toFixed(2)}`} data-testid="spark">
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".45" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d={`${line}L${pts[pts.length - 1][0].toFixed(1)} ${height}L${pts[0][0].toFixed(1)} ${height}Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="2.2" fill={color} />
    </svg>
  );
}

export interface Slice { key: string; label: string; value: number; color: string }

/** Donut of shares. Slices are drawn as stroked arcs; the centre holds the total. Zero and negative slices are dropped. */
export function Donut({ slices, centre, sub, size = 190, caption }: { slices: readonly Slice[]; centre: string; sub: string; size?: number; caption: string }) {
  const live = slices.filter((x) => x.value > 0);
  const sum = live.reduce((t, x) => t + x.value, 0);
  const r = size / 2 - 16, C = 2 * Math.PI * r;
  let acc = 0;
  return (
    <svg className="cb-donut" viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={caption} data-testid="donut">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(120,170,255,.12)" strokeWidth="18" />
      {sum > 0 && live.map((x) => {
        const len = (x.value / sum) * C, gap = live.length > 1 ? Math.min(2.5, len / 3) : 0;
        const el = (
          <circle key={x.key} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={x.color} strokeWidth="18" strokeDasharray={`${Math.max(len - gap, 0.5)} ${C}`} strokeDashoffset={-acc}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}><title>{`${x.label}: ${((x.value / sum) * 100).toFixed(1)}%`}</title></circle>
        );
        acc += len;
        return el;
      })}
      <text x="50%" y="47%" textAnchor="middle" className="cb-donut-v">{centre}</text>
      <text x="50%" y="62%" textAnchor="middle" className="cb-donut-s">{sub}</text>
    </svg>
  );
}

/** The $ mark of the app icon, inline so the header needs no asset. */
export function DollarMark({ size = 30 }: { size?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className="cb-mark" viewBox="0 0 48 48" width={size} height={size} fill="none" role="img" aria-label="DynaSpend">
      <defs>
        <linearGradient id={`${id}g`} gradientUnits="userSpaceOnUse" x1="12" y1="42" x2="38" y2="6"><stop offset="0" stopColor="#12B886" /><stop offset=".55" stopColor="#2EE59D" /><stop offset="1" stopColor="#FFC83D" /></linearGradient>
        <linearGradient id={`${id}r`} gradientUnits="userSpaceOnUse" x1="4" y1="4" x2="44" y2="44"><stop offset="0" stopColor="#1496FF" /><stop offset="1" stopColor="#8B5CF6" /></linearGradient>
      </defs>
      <circle cx="24" cy="24" r="21" stroke={`url(#${id}r)`} strokeWidth="2.2" opacity=".9" />
      <path d="M24 5.5v37" stroke={`url(#${id}g)`} strokeWidth="3.6" strokeLinecap="round" />
      <path d="M32 17c0-3.3-3.6-5.3-8-5.3s-8 2-8 5.3c0 3.7 3.6 4.9 8 6.1s8 2.4 8 6.2c0 3.4-3.6 5.7-8 5.7s-8-2.3-8-5.7" stroke={`url(#${id}g)`} strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
