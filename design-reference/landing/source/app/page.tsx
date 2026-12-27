import Navbar from '@/components/Navbar';
import HeroSection from '@/components/HeroSection';
import MiddleBandSection from '@/components/MiddleBandSection';
import DownloadSection, { InstallInstructions } from '@/components/DownloadSection';
import DotGridBand from '@/components/DotGridBand';
import PermissionsList from '@/components/PermissionsList';
import QuestionsSection from '@/components/QuestionsSection';
import Footer from '@/components/Footer';

export default function HomePage() {
  return (
    <>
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
    </>
  );
}
