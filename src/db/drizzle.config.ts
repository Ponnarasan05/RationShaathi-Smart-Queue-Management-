import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = (process.env['DATABASE_URL'] || '').trim();
const sqlHost = (process.env['SQL_HOST'] || '').trim();
const sqlDbName = (process.env['SQL_DB_NAME'] || '').trim();
const user = (process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'] || '').trim();
const password = process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD'] || '';
const dbSslEnv = (process.env['DB_SSL'] || '').trim().toLowerCase();

const isGenerateCommand = process.argv.some((arg) => arg === 'generate');

function resolveDbSsl(hasUrl: boolean) {
  if (dbSslEnv === 'false' || dbSslEnv === '0' || dbSslEnv === 'disable') {
    return false;
  }
  if (dbSslEnv === 'true' || dbSslEnv === '1' || dbSslEnv === 'require') {
    return { rejectUnauthorized: false };
  }
  if (hasUrl && !/sslmode=disable/i.test(databaseUrl)) {
    return { rejectUnauthorized: false };
  }
  return false;
}

function buildDbCredentials() {
  if (databaseUrl) {
    return {
      url: databaseUrl,
      ssl: resolveDbSsl(true),
    };
  }

  if (sqlHost && sqlDbName && user && password) {
    return {
      host: sqlHost,
      port: Number(process.env['DB_PORT'] || process.env['SQL_PORT']) || 5432,
      user,
      password,
      database: sqlDbName,
      ssl: resolveDbSsl(false),
    };
  }

  if (isGenerateCommand) {
    // Offline SQL generation does not connect to a database server.
    return {
      url: 'postgresql://placeholder:placeholder@localhost:5432/rationshaathi',
    };
  }

  throw new Error(
    'Database credentials missing. Set DATABASE_URL (recommended for Supabase) or SQL_HOST, SQL_DB_NAME, SQL_ADMIN_USER, and SQL_ADMIN_PASSWORD.'
  );
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: buildDbCredentials(),
  verbose: true,
});
