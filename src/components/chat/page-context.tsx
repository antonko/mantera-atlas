'use client';

import { createContext, useContext, useLayoutEffect } from 'react';
import type { ChatContext } from '@/chat/contract';

export type ChatPage = {
  href: string;
  name: string;
  object: NonNullable<ChatContext['object']>;
};

export const ChatPageContext = createContext<(page?: ChatPage) => void>(
  () => {},
);

export function PublishChatPage({
  href,
  name,
  type,
  id,
  environment,
  tab,
}: Omit<ChatPage, 'object'> & ChatPage['object']) {
  const publish = useContext(ChatPageContext);
  useLayoutEffect(() => {
    publish({ href, name, object: { type, id, tab, environment } });
    return () => publish();
  }, [publish, href, name, type, id, tab, environment]);
  return null;
}
