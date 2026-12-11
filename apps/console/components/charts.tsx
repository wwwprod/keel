'use client';

import { useState } from 'react';
import { fmtValue, type Fmt } from './charts-static';

/** Single-series column chart with a hover tooltip. Thin columns, 4px rounded tops, recessive grid. */
export function Columns({
  data,
  height = 180,
  color = 'var(--color-control)',
  format: fmtKind,
  ariaLabel,
}: {
  data: Array<{ label: string; value: number; detail?: string[] }>;
  height?: number;
  color?: string;
  format?: Fmt;
  ariaLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const format = (v: number) => fmtValue(fmtKind, v);
  const max = Math.max(1, ...data.map((d) => d.value));
  const nice = niceMax(max);
  const W = 640;
  const H = height;
  const padL = 32;
  const padB = 22;
  const innerW = W - padL - 4;
  const innerH = H - padB - 8;
  const step = innerW / Math.max(1, data.length);
  const bw = Math.max(3, Math.min(22, step * 0.55));
  const ticks = [0, nice / 2, nice];
  const labelEvery = Math.ceil(data.length / 8);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => {
          const y = 8 + innerH - (t / nice) * innerH;
          return (
            <g key={t}>
              <line x1={padL} x2={W - 4} y1={y} y2={y} stroke="var(--color-line-2)" />
              <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10.5" fill="var(--color-ink-3)">
                {format(t)}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const h = (d.value / nice) * innerH;
          const x = padL + i * step + (step - bw) / 2;
          const y = 8 + innerH - h;
          const r = Math.min(4, bw / 2, h);
          return (
            <g key={i} onMouseEnter={() => setHover(i)}>
              <rect x={padL + i * step} y={8} width={step} height={innerH} fill="transparent" />
              {h > 0 && (
                <path
                  d={`M${x},${8 + innerH} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${8 + innerH} Z`}
                  fill={color}
                  opacity={hover == null || hover === i ? 1 : 0.45}
                />
              )}
              {i % labelEvery === 0 && (
                <text x={padL + i * step + step / 2} y={H - 6} textAnchor="middle" fontSize="10.5" fill="var(--color-ink-3)">
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
        <line x1={padL} x2={W - 4} y1={8 + innerH} y2={8 + innerH} stroke="var(--color-line)" />
      </svg>
      {hover != null && data[hover] && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-md border border-line bg-panel px-2.5 py-1.5 text-[12px] shadow-sm"
          style={{ left: `${((padL + hover * step + step / 2) / W) * 100}%`, transform: 'translateX(-50%)' }}
        >
          <div className="font-medium">{data[hover].label}</div>
          <div className="num text-ink-2">{format(data[hover].value)}</div>
          {data[hover].detail?.map((l) => (
            <div key={l} className="num text-ink-3">
              {l}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function niceMax(v: number) {
  if (v <= 1) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  const n = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10;
  return n * p;
}

