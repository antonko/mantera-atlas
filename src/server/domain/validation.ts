import { z } from 'zod';

export const validationCorrections = z.registry<{
  suggest: (value: unknown) => z.JSONType | undefined;
}>();
