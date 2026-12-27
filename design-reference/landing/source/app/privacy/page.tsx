import type { Metadata } from 'next';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import LegalDocView from '@/components/LegalDocView';

export const metadata: Metadata = {
  title: 'Privacy Policy — Focentia',
};

export default function PrivacyPage() {
  return (
    <>
      <Navbar />
      <main>
        <LegalDocView docKey="privacy" />
      </main>
      <Footer />
    </>
  );
}
