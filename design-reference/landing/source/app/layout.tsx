import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, Instrument_Sans } from 'next/font/google';
import './globals.css';
import { SiteProvider } from '@/components/SiteProvider';
import TouchPointerBridge from '@/components/TouchPointerBridge';
import { content } from '@/lib/content';

const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const instrument = Instrument_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-body',
  display: 'swap',
});


const siteTitle = 'Focentia: plan, focus and study';
const siteDescription = content.hero.sub[0];

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: siteTitle,
  description: siteDescription,
  icons: {
    icon: '/logo-navy.png',
    apple: '/logo-navy.png',
  },
  openGraph: {
    title: siteTitle,
    description: siteDescription,
    siteName: 'Focentia',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: siteTitle,
    description: siteDescription,
  },
};

const themeInitScript = `try{if(localStorage.getItem('theme')==='dark')document.documentElement.classList.add('dark');}catch{}`;

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'Focentia',
  applicationCategory: 'EducationalApplication',
  operatingSystem: 'Android, Web',
  description: siteDescription,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${bricolage.variable} ${instrument.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body suppressHydrationWarning>
        <TouchPointerBridge />
        <SiteProvider>{children}</SiteProvider>
      </body>
    </html>
  );
}
