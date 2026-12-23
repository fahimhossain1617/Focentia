'use client';

import { useEffect, useRef, useState } from 'react';
import {
  BUILDING_PLAN,
  COLS,
  ROWS,
  emptyBoard,
  resolveTargetPieces,
  stamp,
  type Board,
} from './buildingBlocksPlan';
import TextShimmer from './TextShimmer';
import s from './TetrisLoader.module.css';

type Props = {
  title: string;
  stepText: string;
  progress: number;
  step?: 1 | 2 | 3 | 4;
  cellSize?: number;
  gap?: number;
};

export default function TetrisLoader({
  title,
  stepText,
  progress,
  step,
  cellSize = 3,
  gap = 1,
}: Props) {
  const [view, setView] = useState<Board>(emptyBoard);
  const boardRef = useRef<Board>(emptyBoard());
  const nextIdxRef = useRef(0);

  const targetPieces = resolveTargetPieces(progress, step);

  useEffect(() => {
    // If a brand-new job restarts below the current stack, reset cleanly.
    if (targetPieces < nextIdxRef.current) {
      boardRef.current = emptyBoard();
      nextIdxRef.current = 0;
    }

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduced) {
      let b = boardRef.current;
      for (let i = nextIdxRef.current; i < targetPieces; i++) {
        const p = BUILDING_PLAN[i];
        b = stamp(b, p.shape, p.x, p.landY, p.id);
      }
      boardRef.current = b;
      nextIdxRef.current = targetPieces;
      setView(b);
      return;
    }

    let y = 0;
    let timer: ReturnType<typeof setTimeout>;
    const next = (fn: () => void, ms: number) => {
      timer = setTimeout(fn, ms);
    };

    const tick = () => {
      if (typeof document !== 'undefined' && document.hidden) return next(tick, 350);
      if (nextIdxRef.current >= targetPieces) {
        setView(boardRef.current);
        return; // Hold stacked bricks permanently in place
      }
      const cur = BUILDING_PLAN[nextIdxRef.current];
      setView(stamp(boardRef.current, cur.shape, cur.x, y, cur.id));
      if (y < cur.landY) {
        y++;
        return next(tick, 48);
      }
      boardRef.current = stamp(boardRef.current, cur.shape, cur.x, cur.landY, cur.id);
      nextIdxRef.current++;
      y = 0;
      next(tick, 85);
    };

    tick();
    return () => clearTimeout(timer);
  }, [targetPieces]);

  return (
    <div className={s.inlineRow} role="status" aria-label={`${title} — ${stepText}`}>
      <div
        className={s.board}
        style={{
          gridTemplateColumns: `repeat(${COLS}, ${cellSize}px)`,
          gridTemplateRows: `repeat(${ROWS}, ${cellSize}px)`,
          gap,
        }}
      >
        {view.flat().map((v, i) => (
          <span key={i} className={s.cell} data-v={v} />
        ))}
      </div>
      <div className={s.meta}>
        <div className={s.title}>{title}</div>
        {progress >= 1 ? (
          <div className={s.doneSub}>{stepText}</div>
        ) : (
          <TextShimmer className={s.sub}>{stepText}</TextShimmer>
        )}
      </div>
    </div>
  );
}
