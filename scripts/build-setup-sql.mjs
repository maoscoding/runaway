// Combines supabase/migrations/*.sql (oldest first) into supabase/setup.sql,
// one file to paste into the Supabase SQL editor. Run: npm run db:setup-sql
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function buildSetupSql(root = process.cwd()) {
  const dir = join(root, 'supabase', 'migrations');
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const header = [
    '-- Runaway: complete database setup for a NEW, empty Supabase project.',
    '-- Paste this whole file into Supabase > SQL Editor > New query, then press Run. Run it once only.',
    '-- Generated from supabase/migrations/ by `npm run db:setup-sql`. Do not edit by hand.',
    '',
  ].join('\n');
  return header + files.map((f) => `\n-- ===== ${f} =====\n\n${readFileSync(join(dir, f), 'utf8')}`).join('');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(join(process.cwd(), 'supabase', 'setup.sql'), buildSetupSql());
  console.log('Wrote supabase/setup.sql');
}
