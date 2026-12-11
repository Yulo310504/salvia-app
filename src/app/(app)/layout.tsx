import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import { logoUrl, themeCss } from '@/lib/theme';
import { StaffPush } from '@/components/StaffPush';
import { Sidebar } from '@/components/Sidebar';
import { createClient } from '@/lib/supabase/server';

async function signOut() {
  'use server';
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { profile, tenant } = await getContext();
  return (
    <div className="flex min-h-screen flex-col bg-bg font-sans md:flex-row">
      <style>{themeCss(tenant.theme)}</style>
      <Sidebar profile={profile} appName={tenant.theme.appName || tenant.name} logo={logoUrl(tenant.theme.logoPath)} signOut={signOut} pushSetup={<StaffPush tenantId={tenant.id} />} />
      <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-7">{children}</main>
    </div>
  );
}
