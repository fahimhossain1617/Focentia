import type { ReactNode } from 'react';
import s from './GloryBeam.module.css';

export default function GloryBeam({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  // Render the "+" attachment menu OUTSIDE this wrapper so overflow:hidden never clips it.
  return (
    <div className={s.wrap} data-on={active ? '' : undefined}>
      {children}
      <span aria-hidden className={s.track}>
        <span className={s.glow} />
        <span className={s.edge} />
      </span>
    </div>
  );
}
