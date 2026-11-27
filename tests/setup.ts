import './auth-fixtures';
import { beforeEach } from 'vitest';
import { assertTestDatabase } from '@/server/db/safety';

beforeEach(async () => {
  await assertTestDatabase();
});
