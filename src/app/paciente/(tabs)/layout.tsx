import { getPatientContext } from '@/lib/patient';
import { themeCss } from '@/lib/theme';
import type { Metadata, Viewport } from 'next';
import { BottomNav } from './nav';

export const metadata: Metadata = {
  manifest: '/paciente/manifest.webmanifest',
  appleWebApp: { capable: true, statusBarStyle: 'default' },
  icons: { apple: '/paciente/icone/180', icon: '/paciente/icone/96' },
};
export const viewport: Viewport = { themeColor: '#f6f7f5', width: 'device-width', initialScale: 1 };

export default async function PatientLayout({ children }: { children: React.ReactNode }) {
  const { tenant } = await getPatientContext();
  return (
    <div className="mx-auto flex min-h-screen max-w-[480px] flex-col bg-bg font-sans">
      <style>{themeCss(tenant.theme)}</style>
      <main className="flex flex-1 flex-col gap-4 px-4 pb-28 pt-6">{children}</main>
      <BottomNav />
    </div>
  );
}
