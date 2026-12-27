'use client';

import React, { type KeyboardEvent } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, GoogleDriveIcon, YoutubeIcon } from '@hugeicons/core-free-icons';

export interface ComposerInlineLinkRowProps {
  kind: 'drive' | 'youtube';
  draftUrl: string;
  onDraftUrlChange: (value: string) => void;
  onSubmit: (url: string) => void;
  onClose: () => void;
  lang?: 'bn' | 'en';
}

export const ComposerInlineLinkRow: React.FC<ComposerInlineLinkRowProps> = ({
  kind,
  draftUrl,
  onDraftUrlChange,
  onSubmit,
  onClose,
  lang = 'en',
}) => {
  const isDrive = kind === 'drive';
  const placeholder = isDrive
    ? 'https://drive.google.com/...'
    : 'https://www.youtube.com/watch?v=...';
  const ariaLabel = isDrive
    ? lang === 'bn'
      ? 'Google Drive লিংক'
      : 'Google Drive link'
    : lang === 'bn'
      ? 'YouTube ভিডিও লিংক'
      : 'YouTube video link';
  const addLabel = lang === 'bn' ? 'যোগ' : 'Add';
  const closeLabel = lang === 'bn' ? 'বন্ধ করো' : 'Close link input';

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      onSubmit(draftUrl);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        width: '100%',
        minWidth: 0,
        padding: '2px 2px 6px 2px',
        marginBottom: '4px',
        borderBottom: '1px solid color-mix(in srgb, var(--border) 75%, transparent)',
        background: 'transparent',
        boxSizing: 'border-box',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          color: 'var(--secondary-ink, var(--text-muted))',
        }}
      >
        <HugeiconsIcon
          icon={isDrive ? GoogleDriveIcon : YoutubeIcon}
          size={16}
          strokeWidth={1.8}
        />
      </span>

      <input
        type="url"
        className="ff-bare-input"
        value={draftUrl}
        onChange={(e) => onDraftUrlChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoFocus
        autoComplete="off"
        spellCheck={false}
        style={{
          flex: '1 1 auto',
          minWidth: 0,
          width: '100%',
          height: '26px',
          padding: 0,
          margin: 0,
          background: 'transparent',
          backgroundColor: 'transparent',
          border: 0,
          borderRadius: 0,
          outline: 'none',
          boxShadow: 'none',
          color: 'var(--text)',
          fontSize: '13px',
          lineHeight: '20px',
        }}
      />

      <button
        type="button"
        onClick={() => onSubmit(draftUrl)}
        style={{
          height: '26px',
          padding: '0 10px',
          borderRadius: '999px',
          background: 'var(--primary)',
          color: 'var(--on-primary)',
          fontSize: '12px',
          fontWeight: 600,
          lineHeight: 1,
          border: 0,
          cursor: 'pointer',
          flexShrink: 0,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          whiteSpace: 'nowrap',
        }}
      >
        {addLabel}
      </button>

      <button
        type="button"
        onClick={onClose}
        aria-label={closeLabel}
        style={{
          width: '24px',
          height: '24px',
          minWidth: '24px',
          minHeight: '24px',
          borderRadius: '999px',
          background: 'transparent',
          border: 0,
          color: 'var(--text-muted)',
          cursor: 'pointer',
          padding: 0,
          flexShrink: 0,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.9} />
      </button>
    </div>
  );
};

export default ComposerInlineLinkRow;
