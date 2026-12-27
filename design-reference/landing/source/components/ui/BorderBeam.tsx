'use client';

import { useEffect, useRef, useState } from 'react';
import './effects.css';

/** A light that travels around a perfectly round (pill) border.
 *  Put it inside a `position: relative` element. */
export default function BorderBeam() {
  const ref = useRef<SVGSVGElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = (ref.current?.closest('button, a') as HTMLElement | null) ?? ref.current?.parentElement;
    if (!el) return;
    const measure = () => setBox({ w: el.offsetWidth, h: el.offsetHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const r = Math.max(0, box.h / 2 - 1);
  return (
    <svg ref={ref} aria-hidden="true" className="beam" width={box.w} height={box.h}>
      {box.w > 0 && [0, 1, 2].map((i) => (
        <rect key={i} className={`beam-line beam-${i}`} x={1} y={1} width={box.w - 2} height={box.h - 2} rx={r} ry={r} pathLength={100} />
      ))}
    </svg>
  );
}
