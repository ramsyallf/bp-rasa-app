import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Inter, Manrope } from 'next/font/google';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { RasaStoreProvider } from '@/store/rasaStore';
import { AppShell } from '@/components/layout/AppShell';
import './globals.css';

const manrope = Manrope({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  variable: '--font-manrope',
});

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: 'RASA — Order-to-Procurement Intelligence',
  description:
    'From Every Order to Smarter Purchasing. Prototipe MVP AI-Powered Operational Intelligence untuk usaha katering kecil dan menengah.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={`${manrope.variable} ${inter.variable}`} suppressHydrationWarning>
      <body className="min-h-screen bg-[#F8FAF6] font-sans text-[#1F2937] antialiased" suppressHydrationWarning>
        <TooltipProvider>
          <RasaStoreProvider>
            <Suspense fallback={<div className="min-h-screen bg-[#F8FAF6]" />}>
              <AppShell>{children}</AppShell>
            </Suspense>
            <Toaster position="top-center" richColors closeButton />
          </RasaStoreProvider>
        </TooltipProvider>
      </body>
    </html>
  );
}
