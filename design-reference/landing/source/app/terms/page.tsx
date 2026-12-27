import type { Metadata } from 'next';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import LegalDocView from '@/components/LegalDocView';

export const metadata: Metadata = {
  title: 'Terms and Conditions — Focentia',
};

export default function TermsPage() {
  return (
    <>
      <Navbar />
      <main>
        <LegalDocView docKey="terms" />
      </main>
      <Footer />
    </>
  );
}
