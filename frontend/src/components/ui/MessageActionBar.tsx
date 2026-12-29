'use client';

import { useState, useRef, useEffect } from 'react';
import { Copy, Check, Repeat2, Share2, ThumbsUp, ThumbsDown } from 'lucide-react';

export type MessageVote = 'up' | 'down' | null;

export default function MessageActionBar({
  vote,
  onVote,
  onCopy,
  onShare,
  onRetry,
  limitLeftPercent,
  showLimitLeft = true,
  lang = 'en',
}: {
  vote: MessageVote;
  onVote: (next: MessageVote) => void; // Saves to Dexie + syncs feedback metadata to Supervisor
  onCopy: () => void | Promise<boolean | void>;
  onShare?: () => void | Promise<void>;
  onRetry: () => void;
  limitLeftPercent: number;
  showLimitLeft?: boolean;
  lang?: 'en' | 'bn';
}) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyClick = async () => {
    const res = await onCopy();
    if (res !== false) {
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1600);
    }
  };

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
    gap: 4,
  });

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        rowGap: 4,
        columnGap: 2,
        marginTop: 4,
        maxWidth: '100%',
      }}
    >
      <button
        type="button"
        onClick={() => void handleCopyClick()}
        style={btnStyle(copied)}
        aria-label={copied ? 'Copied' : 'Copy'}
        title={copied ? 'Copied' : 'Copy'}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
        {copied && (
          <span style={{ fontSize: 11, fontWeight: 500 }}>
            {lang === 'bn' ? 'কপি হয়েছে' : 'Copied'}
          </span>
        )}
      </button>
      {onShare && (
        <button
          type="button"
          onClick={() => void onShare()}
          style={btnStyle(false)}
          aria-label={lang === 'bn' ? 'শেয়ার' : 'Share'}
          title={lang === 'bn' ? 'শেয়ার' : 'Share'}
        >
          <Share2 size={14} />
        </button>
      )}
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
        <span
          style={{
            marginLeft: 6,
            fontSize: 10.5,
            color: 'var(--text-muted)',
            opacity: 0.85,
            whiteSpace: 'nowrap',
          }}
        >
          {label}
        </span>
      )}
    </div>
  );
}
