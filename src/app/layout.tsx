import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'Painel do nutricionista', robots: { index: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;700&family=Inter:wght@400;600;700&family=Nunito+Sans:wght@400;600;700&family=DM+Sans:wght@400;600;700&display=swap" />
      </head>
      <body>{children}</body>
    </html>
  );
}
