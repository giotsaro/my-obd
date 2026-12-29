import { useLayoutEffect, useRef, useState } from 'react';
import { dayOf, sum } from './format';
import type { Trip } from './types';

const MIN_H = 190;
const LEFT = 42;
const TOP = 10;

/** Kilometres a day, or for the last 12 months when `days` is 0. */
export function Chart({ trips, days }: { trips: Trip[]; days: number }) {
  const [shown, setShown] = useState<number>();
  const box = useRef<HTMLDivElement>(null);
  // Drawn at its real size, so that the text keeps its own.
  const [[W, H], setSize] = useState([340, MIN_H]);
  const FLOOR = H - 24;
  useLayoutEffect(() => {
    const o = new ResizeObserver(([e]) => setSize([Math.max(200, Math.round(e.contentRect.width)), Math.max(MIN_H, Math.round(e.contentRect.height))]));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  const now = new Date();
  const bars = Array.from({ length: days || 12 }, (_, i) => {
    const back = (days || 12) - 1 - i;
    const d = days ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - back) : new Date(now.getFullYear(), now.getMonth() - back, 1);
    const name = (x: Date) => (days ? dayOf(x) : dayOf(x).slice(3));
    return { name: name(d), short: days ? dayOf(d).slice(0, 5) : dayOf(d).slice(3, 5), km: sum(trips.filter((t) => name(new Date(t.id)) === name(d)), (t) => t.km) };
  });
  const top = Math.max(1, ...bars.map((b) => b.km));
  const step = 10 ** Math.floor(Math.log10(top));
  const max = [1, 2, 5, 10].map((k) => k * step).find((x) => x >= top)!;
  const y = (km: number) => FLOOR - (km / max) * (FLOOR - TOP);
  const slot = (W - LEFT) / bars.length;
  const width = Math.min(24, slot - 2);
  const every = Math.ceil(bars.length / 6);
  const middle = (i: number) => LEFT + slot * i + slot / 2;
  const text = (i: number) => `${bars[i].name}: ${bars[i].km.toFixed(1)} კმ`;

  return (
    <div className="card chart-card">
      <h2>{days ? 'კილომეტრი დღეების მიხედვით' : 'კილომეტრი, ბოლო 12 თვე'}</h2>
      <div className="chart" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label="გავლილი კილომეტრები">
          {[0, max / 2, max].map((v) => (
            <g key={v}>
              <line className="axis" x1={LEFT} x2={W} y1={y(v)} y2={y(v)} />
              <text x={LEFT - 8} y={y(v) + 4} textAnchor="end">{v}</text>
            </g>
          ))}
          {bars.map((b, i) => {
            const h = Math.max(1, FLOOR - y(b.km));
            const r = Math.min(4, h, width / 2);
            const x = middle(i) - width / 2;
            return (
              <g key={b.name} className="slot" tabIndex={0} role="img" aria-label={text(i)} onPointerEnter={() => setShown(i)} onPointerLeave={() => setShown(undefined)} onFocus={() => setShown(i)} onBlur={() => setShown(undefined)} onClick={() => setShown(i)}>
                <rect x={LEFT + slot * i} y={0} width={slot} height={FLOOR} fill="transparent" />
                {b.km > 0 && <path className="bar" d={`M${x} ${FLOOR}v${r - h}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`} />}
              </g>
            );
          })}
          {bars.map((b, i) => (bars.length - 1 - i) % every === 0 && <text key={b.name} x={middle(i)} y={H - 6} textAnchor="middle">{b.short}</text>)}
        </svg>
        {shown !== undefined && bars[shown] && (
          <div className="tip" style={{ left: `${Math.min(82, Math.max(18, (middle(shown) / W) * 100))}%` }}>{text(shown)}</div>
        )}
      </div>
    </div>
  );
}
