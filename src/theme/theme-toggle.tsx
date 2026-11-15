'use client';

import {
  ActionIcon,
  Box,
  useComputedColorScheme,
  useMantineColorScheme,
} from '@mantine/core';
import { MoonIcon } from '@phosphor-icons/react/dist/ssr/Moon';
import { SunIcon } from '@phosphor-icons/react/dist/ssr/Sun';

export function ThemeToggle() {
  const scheme = useComputedColorScheme('light');
  const { setColorScheme } = useMantineColorScheme();
  return (
    <ActionIcon
      variant="default"
      size="lg"
      aria-label="Сменить тему"
      title="Сменить тему"
      onClick={() => setColorScheme(scheme === 'dark' ? 'light' : 'dark')}
    >
      <Box component="span" darkHidden>
        <MoonIcon size={20} aria-hidden="true" />
      </Box>
      <Box component="span" lightHidden>
        <SunIcon size={20} aria-hidden="true" />
      </Box>
    </ActionIcon>
  );
}
