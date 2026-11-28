import type { ReactNode } from 'react';
import { LoadError } from '@/components/hostings/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { requirePage } from '@/server/auth/session';
import { getDatabasePool } from '@/server/db/client';
import { reportPublicError } from '@/server/domain/errors';
import { getMcpKey } from '@/server/domain/mcp-keys';
import { oidcConfig } from '@/server/env';
import { KeySettings } from './key-settings';

export const metadata = { title: 'Настройки MCP' };
export const dynamic = 'force-dynamic';

export default async function McpSettingsPage() {
  const user = await requirePage();
  let content: ReactNode;
  try {
    content = (
      <KeySettings
        initialKey={await getMcpKey(getDatabasePool(), user.id)}
        endpoint={`${oidcConfig().origin}/api/mcp`}
      />
    );
  } catch (error) {
    content = (
      <LoadError
        message={
          reportPublicError(error, 'PAGE_LOAD_FAILED', 'mcpSettings').error
            .message
        }
      />
    );
  }
  return (
    <>
      <PageHeader title="Настройки MCP" />
      {content}
    </>
  );
}
