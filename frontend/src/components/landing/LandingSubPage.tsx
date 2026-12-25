'use client';

import './landing.css';
import { SiteProvider } from '@/components/landing/SiteProvider';
import TouchPointerBridge from '@/components/landing/TouchPointerBridge';
import Navbar from '@/components/landing/Navbar';
import Footer from '@/components/landing/Footer';
import LegalDocView from '@/components/landing/LegalDocView';
import PermissionsList from '@/components/landing/PermissionsList';

export default function LandingSubPage({
  page,
}: {
  page: 'privacy' | 'terms' | 'permissions';
}) {
  return (
    <SiteProvider>
      <TouchPointerBridge />
      <Navbar />
      <main>
        {page === 'permissions' ? (
          <PermissionsList singleColumn asH1 />
        ) : (
          <LegalDocView docKey={page} />
        )}
      </main>
      <Footer />
    </SiteProvider>
  );
}
