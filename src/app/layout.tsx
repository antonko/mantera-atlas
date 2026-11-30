import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import '@mantine/spotlight/styles.css';
import '@/theme/styles.css';
import './globals.css';
import { ColorSchemeScript, mantineHtmlProps } from '@mantine/core';
import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { headers } from 'next/headers';
import { version } from '@/app-version';
import { AppShell } from '@/components/shell/app-shell';
import { currentSession, currentSessionMarker } from '@/server/auth/session';
import { ThemeProvider } from '@/theme/provider';

const halvar = localFont({
  src: [
    { path: '../theme/fonts/halvar-mittelschrift-400.woff2', weight: '400' },
    { path: '../theme/fonts/halvar-mittelschrift-500.woff2', weight: '500' },
    { path: '../theme/fonts/halvar-mittelschrift-700.woff2', weight: '700' },
  ],
  variable: '--font-halvar',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'Страница не найдена — Atlas',
    template: '%s — Atlas',
  },
  description: 'Системы, сервисы и инфраструктура в одном пространстве',
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const path = (await headers()).get('x-atlas-path')?.split('?')[0];
  const user = path === '/login' ? undefined : await currentSession();
  const session = user ? await currentSessionMarker() : undefined;
  return (
    <html lang="ru" {...mantineHtmlProps} className={halvar.variable}>
      <head>
        <ColorSchemeScript defaultColorScheme="light" />
      </head>
      <body>
        <ThemeProvider>
          {user && session ? (
            <AppShell user={user} session={session} version={version}>
              {children}
            </AppShell>
          ) : (
            children
          )}
        </ThemeProvider>
      </body>
    </html>
  );
}
