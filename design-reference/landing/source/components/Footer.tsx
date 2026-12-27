'use client';

import Link from 'next/link';
import Image from 'next/image';
import { content } from '@/lib/content';
import { siteConfig } from '@/lib/siteConfig';
import { getLogoSrc } from '@/lib/landingLogic';
import { useSite } from '@/components/SiteProvider';
import FooterWordmark from '@/components/ui/FooterWordmark';

export default function Footer() {
  const { theme } = useSite();
  const logoSrc = getLogoSrc(theme);

  return (
    <footer className="bg-[var(--bg)] pt-[48px] md:pt-[72px] pb-0 overflow-x-clip">
      <div className="container-main">
        <div className="grid grid-cols-2 md:grid-cols-[1.6fr_1fr_1fr_1.1fr] gap-x-6 sm:gap-x-8 gap-y-8">
          {/* Column 1: Brand + tagline + subtitle + copyright */}
          <div className="flex flex-col gap-2.5">
            <Link href="/" className="inline-flex items-center gap-2.5 w-fit min-h-[44px] -mt-2">
              <Image
                src={logoSrc}
                alt="Focentia"
                width={22}
                height={28}
                referrerPolicy="no-referrer"
                className="h-[28px] w-auto object-contain"
              />
              <span className="font-heading text-[20px] font-bold text-[var(--text)] leading-none">
                Focentia
              </span>
            </Link>
            <p className="text-[14px] font-medium text-[var(--text)] m-0">
              {content.footer.tagline[0]}
            </p>
            <p className="text-[14px] text-[var(--muted)] m-0 max-w-[280px] leading-relaxed">
              {content.footer.subtitle[0]}
            </p>
            <p className="text-[13px] text-[var(--muted)] mt-3 mb-0">
              © 2026 Focentia
            </p>
          </div>

          {/* Column 2: Explore */}
          <div className="flex flex-col">
            <h2 className="text-[13px] font-semibold text-[var(--text)] mt-0 mb-[14px]">
              {content.footer.colApp[0]}
            </h2>
            <ul className="flex flex-col gap-[10px] m-0 p-0 list-none">
              <li>
                <Link
                  href="/#about"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.nav.about[0]}
                </Link>
              </li>
              <li>
                <Link
                  href="/#how"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.nav.how[0]}
                </Link>
              </li>
              <li>
                <Link
                  href="/#download"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.nav.download[0]}
                </Link>
              </li>
              <li>
                <Link
                  href="/#faq"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.nav.faq[0]}
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 3: Legal */}
          <div className="flex flex-col">
            <h2 className="text-[13px] font-semibold text-[var(--text)] mt-0 mb-[14px]">
              {content.footer.colLegal[0]}
            </h2>
            <ul className="flex flex-col gap-[10px] m-0 p-0 list-none">
              <li>
                <Link
                  href="/privacy"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.footer.privacy[0]}
                </Link>
              </li>
              <li>
                <Link
                  href="/terms"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.footer.terms[0]}
                </Link>
              </li>
              <li>
                <Link
                  href="/permissions"
                  className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px]"
                >
                  {content.footer.permissions[0]}
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 4: Contact */}
          <div className="flex flex-col min-w-0">
            <h2 className="text-[13px] font-semibold text-[var(--text)] mt-0 mb-[14px]">
              {content.footer.colContact[0]}
            </h2>
            <a
              href={`mailto:${siteConfig.contactEmail}`}
              className="footer-link-item text-[14px] text-[var(--muted)] inline-flex items-center min-h-[44px] -my-[10px] break-all sm:break-normal"
            >
              {siteConfig.contactEmail}
            </a>
          </div>
        </div>
      </div>

      <div className="w-full mt-[24px]" data-testid="footer-wordmark">
        <FooterWordmark theme={theme} />
      </div>
    </footer>
  );
}
