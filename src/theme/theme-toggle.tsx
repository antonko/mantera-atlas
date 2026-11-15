'use client';

import { useComputedColorScheme, useMantineColorScheme } from '@mantine/core';
import styles from '../app/page.module.css';

export function ThemeToggle() {
  const scheme = useComputedColorScheme('light');
  const { setColorScheme } = useMantineColorScheme();
  return (
    <button
      type="button"
      className={styles.themeToggle}
      onClick={() => setColorScheme(scheme === 'dark' ? 'light' : 'dark')}
    >
      Сменить тему
    </button>
  );
}
