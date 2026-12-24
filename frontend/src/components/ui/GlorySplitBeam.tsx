'use client';

import { useId } from 'react';
import s from './GlorySplitBeam.module.css';

export default function GlorySplitBeam({
  caption,
  usedFeatures,
}: {
  caption: string;
  usedFeatures: string[];
}) {
  const uid = useId().replace(/:/g, '');
  const hasAllThree =
    usedFeatures.includes('planner') &&
    usedFeatures.includes('notes') &&
    usedFeatures.includes('blocker');

  if (!hasAllThree) return null;

  return (
    <div className={s.card}>
      <div className={s.caption}>{caption}</div>
      <svg viewBox="0 0 320 132" width="100%" height="122" style={{ display: 'block', overflow: 'visible' }}>
        <defs>
          <radialGradient id={`sphere-${uid}`} cx="34%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#8BB8F2" />
            <stop offset="45%" stopColor="#3A67B0" />
            <stop offset="100%" stopColor="#142544" />
          </radialGradient>
          <linearGradient id={`core-${uid}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#3A67B0" />
            <stop offset="50%" stopColor="#A9CBF5" />
            <stop offset="100%" stopColor="#EAF3FF" />
          </linearGradient>
          <filter id={`glow-${uid}`} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <path d="M 60 66 L 122 66" fill="none" stroke="var(--border)" strokeWidth="2" />
        <path d="M 122 66 C 154 66, 166 24, 206 24" fill="none" stroke="var(--border)" strokeWidth="1.8" />
        <path d="M 122 66 L 206 66" fill="none" stroke="var(--border)" strokeWidth="1.8" />
        <path d="M 122 66 C 154 66, 166 108, 206 108" fill="none" stroke="var(--border)" strokeWidth="1.8" />

        <path
          d="M 60 66 L 122 66"
          fill="none"
          stroke={`url(#core-${uid})`}
          strokeWidth="3"
          strokeLinecap="round"
          filter={`url(#glow-${uid})`}
          className={s.trunkPulse}
        />
        <circle
          cx="122"
          cy="66"
          r="5.5"
          fill="var(--secondary)"
          fillOpacity="0.3"
          filter={`url(#glow-${uid})`}
          className={s.junctionFlare}
        />
        <circle cx="122" cy="66" r="2.6" fill="var(--primary)" />

        <path
          d="M 122 66 C 154 66, 166 24, 206 24"
          fill="none"
          stroke={`url(#core-${uid})`}
          strokeWidth="2.5"
          strokeLinecap="round"
          filter={`url(#glow-${uid})`}
          className={s.branchPulse}
        />
        <path
          d="M 122 66 L 206 66"
          fill="none"
          stroke={`url(#core-${uid})`}
          strokeWidth="2.5"
          strokeLinecap="round"
          filter={`url(#glow-${uid})`}
          className={s.branchPulse}
        />
        <path
          d="M 122 66 C 154 66, 166 108, 206 108"
          fill="none"
          stroke={`url(#core-${uid})`}
          strokeWidth="2.5"
          strokeLinecap="round"
          filter={`url(#glow-${uid})`}
          className={s.branchPulse}
        />

        <circle
          cx="38"
          cy="66"
          r="24"
          fill={`url(#sphere-${uid})`}
          stroke="var(--secondary)"
          strokeOpacity="0.5"
          strokeWidth="1.2"
        />
        <ellipse cx="34" cy="54" rx="12" ry="5.5" fill="#FFFFFF" fillOpacity="0.22" />
        <text x="38" y="70" textAnchor="middle" fill="#F5F7FA" fontSize="11.5" fontWeight="700">
          Glory
        </text>

        {[
          { y: 10, label: 'Planner' },
          { y: 52, label: 'Notes' },
          { y: 94, label: 'Blocker' },
        ].map((node) => (
          <g key={node.label}>
            <rect
              x="206"
              y={node.y}
              width="98"
              height="28"
              rx="9"
              fill="var(--surface)"
              stroke="var(--secondary)"
              strokeWidth="1.1"
              className={s.targetGlow}
            />
            <text x="255" y={node.y + 18} textAnchor="middle" fill="var(--text)" fontSize="11" fontWeight="600">
              {node.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
