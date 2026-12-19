import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import { createMockDb } from './mock-db.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _mockDb: ReturnType<typeof createMockDb> | undefined;
}

export const createPool = () => {
  if (!process.env['SQL_HOST']) {
    return null;
  }
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

let dbInstance: any;
if (pool) {
  dbInstance = drizzle(pool, { schema });
} else {
  if (!global._mockDb) {
    console.warn(
      '[AI Studio] SQL_HOST not configured — using in-memory database mock. Provision Cloud SQL for persistent storage.'
    );
    global._mockDb = createMockDb();
  }
  dbInstance = global._mockDb;
}

export const db = dbInstance;
