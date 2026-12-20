import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';
import { createMockDb } from './mock-db.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _mockDb: ReturnType<typeof createMockDb> | undefined;
}

function resolveSslConfig(connectionString?: string): PoolConfig['ssl'] {
  const dbSsl = (process.env['DB_SSL'] || '').trim().toLowerCase();
  if (dbSsl === 'false' || dbSsl === '0' || dbSsl === 'disable') {
    return false;
  }
  if (dbSsl === 'true' || dbSsl === '1' || dbSsl === 'require') {
    return { rejectUnauthorized: false };
  }
  if (connectionString) {
    if (/sslmode=disable/i.test(connectionString)) {
      return false;
    }
    // Managed PostgreSQL providers (Supabase, Render Postgres) require TLS
    return { rejectUnauthorized: false };
  }
  return false;
}

function resolvePoolMax(): number {
  const parsed = Number(process.env['DB_POOL_MAX']);
  if (Number.isInteger(parsed) && parsed > 0 && parsed <= 50) {
    return parsed;
  }
  return 10;
}

export const createPool = () => {
  const databaseUrl = (process.env['DATABASE_URL'] || '').trim();
  const sqlHost = (process.env['SQL_HOST'] || '').trim();

  if (!databaseUrl && !sqlHost) {
    return null;
  }

  if (!global._postgresPool) {
    const config: PoolConfig = databaseUrl
      ? {
          connectionString: databaseUrl,
          ssl: resolveSslConfig(databaseUrl),
          max: resolvePoolMax(),
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 15000,
        }
      : {
          host: sqlHost,
          port: Number(process.env['DB_PORT'] || process.env['SQL_PORT']) || 5432,
          user: process.env['SQL_USER'],
          password: process.env['SQL_PASSWORD'],
          database: process.env['SQL_DB_NAME'],
          ssl: resolveSslConfig(),
          max: resolvePoolMax(),
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 15000,
        };

    global._postgresPool = new Pool(config);

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle PostgreSQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export const pool: Pool | null = createPool();
export const isMockDb = !pool;

let dbInstance: any;
if (pool) {
  dbInstance = drizzle(pool, { schema });
} else {
  const isProduction = (process.env['NODE_ENV'] || '').trim().toLowerCase() === 'production';
  const allowMockDb = (process.env['ALLOW_MOCK_DB'] || '').trim().toLowerCase() === 'true';

  if (isProduction && !allowMockDb) {
    throw new Error(
      'Database configuration missing in production. Set DATABASE_URL (recommended for Supabase/Render) or SQL_HOST before starting the server.'
    );
  }

  if (!global._mockDb) {
    console.warn(
      '[Dev/Preview] Neither DATABASE_URL nor SQL_HOST is configured — using in-memory mock database. Do NOT use mock mode in production.'
    );
    global._mockDb = createMockDb();
  }
  dbInstance = global._mockDb;
}

export const db = dbInstance;
