'use client';

import { type CSSVariablesResolver, createTheme } from '@mantine/core';

export const theme = createTheme({
  fontFamily:
    'var(--font-halvar), Bahnschrift, Roboto, "Helvetica Neue", Arial, sans-serif',
  primaryColor: 'red',
  defaultRadius: 'md',
  headings: { sizes: { h1: { fontSize: '1.875rem', lineHeight: '1.2' } } },
});

export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    '--atlas-ground': '#EAEEF6',
    '--atlas-surface': '#FFFFFF',
    '--atlas-well': '#F4F6FB',
    '--atlas-hover': '#F4F6FB',
    '--atlas-text': '#3E4252',
    '--atlas-muted': '#636A80',
    '--atlas-border': '#636A80',
    '--atlas-divider': '#EAEEF6',
    '--atlas-accent': '#DC3521',
    '--atlas-accent-hover': '#C02B18',
    '--atlas-on-accent': '#FFFFFF',
    '--atlas-link': '#C02B18',
    '--atlas-error': '#C02B18',
    '--atlas-focus': '#3E4252',
    '--atlas-selected': '#3E4252',
    '--atlas-on-selected': '#FFFFFF',
    '--mantine-color-body': '#EAEEF6',
    '--mantine-color-text': '#3E4252',
  },
  dark: {
    '--atlas-ground': '#0C0D14',
    '--atlas-surface': '#1D202D',
    '--atlas-well': '#13151F',
    '--atlas-hover': '#2C303D',
    '--atlas-text': '#E4E8F1',
    '--atlas-muted': '#A7AEC0',
    '--atlas-border': '#858B9D',
    '--atlas-divider': '#343948',
    '--atlas-accent': '#DC3521',
    '--atlas-accent-hover': '#C02B18',
    '--atlas-on-accent': '#FFFFFF',
    '--atlas-link': '#F37370',
    '--atlas-error': '#F37370',
    '--atlas-focus': '#E4E8F1',
    '--atlas-selected': '#343948',
    '--atlas-on-selected': '#E4E8F1',
    '--mantine-color-body': '#0C0D14',
    '--mantine-color-text': '#E4E8F1',
  },
});
