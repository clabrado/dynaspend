// Small SVG charts. No chart library: the shapes are few and the labels must be exact.
import React from "react";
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

export function TrendBars({ days, currency, height = 84, caption }: { days: readonly DayPoint[]; currency: string; height?: number; caption: string }) {
  const bars = bucketDays(days);
  const max = Math.max(...bars.map((b) => b.value), 0);
  const W = 560, pad = 2;
  const bw = bars.length ? W / bars.length : W;
  return (
    <figure className="cb-trend" data-testid="trend">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={caption} preserveAspectRatio="none">
        <line x1="0" y1={height - 0.5} x2={W} y2={height - 0.5} className="cb-axis" />
        {bars.map((b, i) => {
          const h = max > 0 ? Math.max((b.value / max) * (height - 6), b.value > 0 ? 1 : 0) : 0;
          return (
            <rect key={b.label} x={i * bw + pad / 2} y={height - h} width={Math.max(bw - pad, 1)} height={h} className="cb-bar">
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
export const ShareBar = ({ share }: { share: number | null }) => (
  <span className="cb-share" aria-hidden="true"><span style={{ width: `${Math.min(Math.max((share ?? 0) * 100, 0), 100)}%` }} /></span>
);
