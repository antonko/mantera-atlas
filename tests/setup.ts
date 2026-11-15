import { beforeEach } from 'vitest';
import { assertTestDatabase } from '../src/server/db/safety';

beforeEach(async () => {
  await assertTestDatabase();
});
