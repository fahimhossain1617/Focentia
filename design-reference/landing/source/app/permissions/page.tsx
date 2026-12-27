import type { Metadata } from 'next';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import PermissionsList from '@/components/PermissionsList';

export const metadata: Metadata = {
  title: 'Permissions — Focentia',
};

export default function PermissionsPage() {
  return (
    <>
      <Navbar />
      <main>
        <PermissionsList singleColumn asH1 />
      </main>
      <Footer />
    </>
  );
}
