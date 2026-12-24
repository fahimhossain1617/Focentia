'use client';

import { Copy, Repeat2, ThumbsUp, ThumbsDown } from 'lucide-react';

export type MessageVote = 'up' | 'down' | null;

export default function MessageActionBar({
  vote,
  onVote,
  onCopy,
  onRetry,
  limitLeftPercent,
  showLimitLeft = true,
  lang = 'en',
}: {
  vote: MessageVote;
  onVote: (next: MessageVote) => void; // Saves to Dexie + syncs feedback metadata to Supervisor
  onCopy: () => void;
  onRetry: () => void;
  limitLeftPercent: number;
  showLimitLeft?: boolean;
  lang?: 'en' | 'bn';
}) {
  const safePercent = Math.max(0, Math.min(100, Math.round(limitLeftPercent)));
  const label = lang === 'bn' ? `${safePercent}% লিমিট বাকি` : `${safePercent}% limit left`;
  const btnStyle = (active: boolean) => ({
    background: 'transparent',
    border: 0,
    padding: 4,
    cursor: 'pointer',
    color: active ? 'var(--primary)' : 'var(--text-muted)',
    display: 'inline-flex',
    alignItems: 'center',
  });

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 2, marginTop: 4 }}>
      <button type="button" onClick={onCopy} style={btnStyle(false)} aria-label="Copy" title="Copy">
        <Copy size={14} />
      </button>
      <button type="button" onClick={onRetry} style={btnStyle(false)} aria-label="Retry" title="Retry">
        <Repeat2 size={14} />
      </button>
      <button
        type="button"
        onClick={() => onVote(vote === 'up' ? null : 'up')}
        style={btnStyle(vote === 'up')}
        aria-label="Like"
        aria-pressed={vote === 'up'}
        title="Like"
      >
        <ThumbsUp size={14} fill={vote === 'up' ? 'currentColor' : 'none'} />
      </button>
      <button
        type="button"
        onClick={() => onVote(vote === 'down' ? null : 'down')}
        style={btnStyle(vote === 'down')}
        aria-label="Dislike"
        aria-pressed={vote === 'down'}
        title="Dislike"
      >
        <ThumbsDown size={14} fill={vote === 'down' ? 'currentColor' : 'none'} />
      </button>
      {showLimitLeft && (
        <span style={{ marginLeft: 8, fontSize: 10.5, color: 'var(--text-muted)', opacity: 0.85 }}>
          {label}
        </span>
      )}
    </div>
  );
}
