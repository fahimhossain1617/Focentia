'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Plus } from 'lucide-react';
import { content } from '@/lib/landing/content';

function FaqItem({
  question,
  answer,
}: {
  question: string;
  answer: string;
}) {
  const [domOpen, setDomOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const onSummaryClick = (e: MouseEvent<HTMLElement>) => {
    e.preventDefault();
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!expanded) {
      setDomOpen(true);
      if (reduced) {
        setExpanded(true);
      } else {
        requestAnimationFrame(() => {
          setExpanded(true);
        });
      }
    } else {
      setExpanded(false);
      if (reduced) {
        setDomOpen(false);
      } else {
        timerRef.current = window.setTimeout(() => {
          setDomOpen(false);
          timerRef.current = null;
        }, 280);
      }
    }
  };

  return (
    <details
      open={domOpen}
      data-expanded={expanded ? 'true' : 'false'}
      className="bg-transparent"
    >
      <summary
        onClick={onSummaryClick}
        aria-expanded={expanded}
        className="px-1 py-4 min-h-[54px] flex items-center justify-between gap-4 cursor-pointer select-none text-[var(--text)]"
      >
        <span className="font-heading text-[19px] sm:text-[20px] font-semibold leading-snug">
          {question}
        </span>
        <span
          aria-hidden="true"
          className="w-8 h-8 flex items-center justify-center shrink-0 text-[var(--secondary)]"
        >
          <Plus
            size={18}
            strokeWidth={1.9}
            className="transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ transform: expanded ? 'rotate(45deg)' : 'rotate(0deg)' }}
          />
        </span>
      </summary>

      <div
        className="grid transition-[grid-template-rows] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ gridTemplateRows: expanded ? '1fr' : '0fr' }}
      >
        <div className="overflow-hidden">
          <p className="px-1 pb-4 pt-0 text-[16px] text-[var(--muted)] m-0 leading-relaxed">
            {answer}
          </p>
        </div>
      </div>
    </details>
  );
}

export default function QuestionsSection() {
  return (
    <section id="faq" className="section-space-flush-top">
      <div className="container-main">
        <div className="max-w-[720px] mx-auto">
          <h2 className="section-title text-[var(--text)] text-center mt-0 mb-[32px]">
            {content.faq.title[0]}
          </h2>

          <div className="flex flex-col gap-[8px]">
            {content.faq.items.map((item) => (
              <FaqItem
                key={item.q[0]}
                question={item.q[0]}
                answer={item.a[0]}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
