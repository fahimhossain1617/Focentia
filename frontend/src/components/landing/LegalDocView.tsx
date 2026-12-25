import { content } from '@/lib/landing/content';
import { siteConfig } from '@/lib/landing/siteConfig';

export default function LegalDocView({ docKey }: { docKey: 'privacy' | 'terms' }) {
  const doc = content[docKey];

  return (
    <article className="pt-[calc(112px+env(safe-area-inset-top))] pb-[72px] md:pt-[calc(140px+env(safe-area-inset-top))] md:pb-[96px]">
      <div className="w-full max-w-[720px] mx-auto pl-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))]">
        <header className="mb-10 pb-6 border-b border-[var(--border)]">
          <h1 className="section-title text-[var(--text)] mb-3">
            {doc.title[0]}
          </h1>
          <p className="text-[14px] text-[var(--muted)] m-0">
            {doc.updated[0]}
          </p>
        </header>

        <div className="flex flex-col gap-8">
          {doc.sections.map((sec) => (
            <section key={sec.t[0]} className="flex flex-col gap-2">
              <h2 className="font-heading text-[22px] font-semibold text-[var(--text)] m-0">
                {sec.t[0]}
              </h2>
              <p className="text-[17px] text-[var(--muted)] m-0">
                {sec.b[0]}
              </p>
            </section>
          ))}
        </div>

        <div className="mt-10 pt-6 border-t border-[var(--border)]">
          <a
            href={`mailto:${siteConfig.contactEmail}`}
            className="text-[16px] font-medium text-[var(--primary)] hover:underline"
          >
            {siteConfig.contactEmail}
          </a>
        </div>
      </div>
    </article>
  );
}
