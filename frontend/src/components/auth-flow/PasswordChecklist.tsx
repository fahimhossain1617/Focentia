'use client';

import React from 'react';
import { Check, Circle } from 'lucide-react';
import { evaluatePasswordRules } from '@/lib/auth-flow/passwordRules';

export interface PasswordChecklistProps {
  password: string;
  confirmPassword: string;
  highlightMissing?: boolean;
}

const RULE_ITEMS: Array<{
  key: keyof Pick<
    ReturnType<typeof evaluatePasswordRules>,
    'minLength' | 'hasUppercase' | 'hasLowercase' | 'hasNumber' | 'hasSymbol' | 'passwordsMatch'
  >;
  label: string;
}> = [
  { key: 'minLength', label: 'At least 8 characters' },
  { key: 'hasUppercase', label: 'One capital letter (A-Z)' },
  { key: 'hasLowercase', label: 'One small letter (a-z)' },
  { key: 'hasNumber', label: 'One number (0-9)' },
  { key: 'hasSymbol', label: 'One symbol (like ! @ # ?)' },
  { key: 'passwordsMatch', label: 'Both passwords match' },
];

export default function PasswordChecklist({
  password,
  confirmPassword,
  highlightMissing = false,
}: PasswordChecklistProps) {
  const rules = evaluatePasswordRules(password, confirmPassword);

  return (
    <ul
      data-testid="password-rules-checklist"
      aria-label="Password requirements"
      className="grid grid-cols-2 gap-x-2.5 gap-y-1 pt-0.5 text-[11.5px] leading-[1.3]"
    >
      {RULE_ITEMS.map((item) => {
        const met = rules[item.key];
        const showError = highlightMissing && !met;
        return (
          <li
            key={item.key}
            data-rule={item.key}
            data-met={met ? 'true' : 'false'}
            className="flex items-center gap-1.5 min-w-0 transition-colors duration-150"
            style={{
              color: met
                ? 'var(--success, #2E9B73)'
                : showError
                  ? 'var(--error, var(--danger, #DC2626))'
                  : 'var(--muted, var(--text-muted, #52627A))',
              opacity: met || showError ? 1 : 0.72,
            }}
          >
            {met ? (
              <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2.6} aria-hidden="true" />
            ) : (
              <Circle className="w-2.5 h-2.5 shrink-0 opacity-65" strokeWidth={2.2} aria-hidden="true" />
            )}
            <span className="truncate font-medium">{item.label}</span>
          </li>
        );
      })}
    </ul>
  );
}
