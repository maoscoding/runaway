import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { buildSetupSql } from '../../../scripts/build-setup-sql.mjs';

describe('supabase/setup.sql', () => {
  it('matches the migrations (run `npm run db:setup-sql` after changing a migration)', () => {
    expect(readFileSync('supabase/setup.sql', 'utf8')).toBe(buildSetupSql());
  });
});
