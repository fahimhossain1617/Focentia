'use client';

import './landing.css';
import { SiteProvider } from '@/components/landing/SiteProvider';
import TouchPointerBridge from '@/components/landing/TouchPointerBridge';
import Navbar from '@/components/landing/Navbar';
import HeroSection from '@/components/landing/HeroSection';
import MiddleBandSection from '@/components/landing/MiddleBandSection';
import DownloadSection, { InstallInstructions } from '@/components/landing/DownloadSection';
import DotGridBand from '@/components/landing/DotGridBand';
import PermissionsList from '@/components/landing/PermissionsList';
import QuestionsSection from '@/components/landing/QuestionsSection';
import Footer from '@/components/landing/Footer';

export default function LandingPage() {
  return (
    <SiteProvider>
      <TouchPointerBridge />
      <Navbar />
      <main>
        <HeroSection />
        <MiddleBandSection />
        <DownloadSection />
        <DotGridBand testId="lower-dot-grid-bg">
          <InstallInstructions />
          <PermissionsList />
          <QuestionsSection />
        </DotGridBand>
      </main>
      <Footer />
    </SiteProvider>
  );
}
