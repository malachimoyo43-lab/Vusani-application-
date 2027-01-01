import { defineConfig } from 'drizzle-kit';
import 'dotenv/config';
import { resolveDbConfig, toDrizzleCredentials } from './src/db/config.ts';

const dbConfig = resolveDbConfig();

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: toDrizzleCredentials(dbConfig),
  verbose: true,
});
