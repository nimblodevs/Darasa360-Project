import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { Pool as NeonPool } from '@neondatabase/serverless';
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-serverless';
import type { NeonDatabase } from 'drizzle-orm/neon-serverless';
import * as schema from './schema.ts';

export class PostgresClient {
  public readonly sql: postgres.Sql | null;
  public readonly db: PostgresJsDatabase<typeof schema> | NeonDatabase<typeof schema>;
  private readonly neonPool: NeonPool | null;
  private _available = true;

  constructor(databaseUrl: string) {
    const isNeon = databaseUrl.includes('neon.tech') || databaseUrl.includes('neon.aws');
    if (isNeon) {
      this.sql = null;
      this.neonPool = new NeonPool({ connectionString: databaseUrl });
      this.db = drizzleNeon(this.neonPool, { schema });
    } else {
      this.neonPool = null;
      this.sql = postgres(databaseUrl, {
        max: 20,
        idle_timeout: 20,
        connect_timeout: 10,
        prepare: true,
        ssl: databaseUrl.includes('sslmode=disable') ? false : 'require',
        onnotice: () => undefined,
      });
      this.db = drizzle(this.sql, { schema });
    }
  }

  async healthCheck(): Promise<void> {
    if (this.neonPool) {
      await this.neonPool.query('select 1');
      return;
    }
    await this.sql!`select 1`;
  }

  async migrate(): Promise<string[]> {
    if (this.neonPool) {
      return this.migrateWithNeon();
    }
    return this.migrateWithPostgresJs();
  }

  private async migrateWithNeon(): Promise<string[]> {
    await this.neonPool!.query(`
      create table if not exists schema_migrations (
        name text primary key,
        checksum text not null,
        applied_at timestamptz not null default now()
      )
    `);
    return this.applyMigrations(async (sqlText, checksum, name) => {
      const client = await this.neonPool!.connect();
      try {
        await client.query('begin');
        await client.query(sqlText.replace(/^\s*BEGIN\s*;/i, '').replace(/;\s*COMMIT\s*;\s*$/i, ';'));
        await client.query(
          'insert into schema_migrations (name, checksum) values ($1, $2)',
          [name, checksum]
        );
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw error;
      } finally {
        client.release();
      }
    });
  }

  private async applyMigrations(
    apply: (sqlText: string, checksum: string, name: string) => Promise<void>
  ): Promise<string[]> {
    const migrationDir = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      'docs'
    );
    const files = fs
      .readdirSync(migrationDir)
      .filter((name) => /^\d{4}_.*\.sql$/.test(name))
      .sort();
    const result = await this.neonPool!.query<{ name: string; checksum: string }>(
      'select name, checksum from schema_migrations'
    );
    const appliedByName = new Map(result.rows.map((row) => [row.name, row.checksum]));
    const newlyApplied: string[] = [];

    for (const name of files) {
      const sqlText = fs.readFileSync(path.join(migrationDir, name), 'utf8');
      const checksum = crypto.createHash('sha256').update(sqlText).digest('hex');
      const previousChecksum = appliedByName.get(name);
      if (previousChecksum) {
        if (previousChecksum !== checksum) {
          throw new Error(`Migration checksum mismatch: ${name}`);
        }
        continue;
      }
      await apply(sqlText, checksum, name);
      newlyApplied.push(name);
    }

    return newlyApplied;
  }

  private async migrateWithPostgresJs(): Promise<string[]> {
    await this.sql!`
      create table if not exists schema_migrations (
        name text primary key,
        checksum text not null,
        applied_at timestamptz not null default now()
      )
    `;

    const migrationDir = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      'docs'
    );
    const files = fs
      .readdirSync(migrationDir)
      .filter((name) => /^\d{4}_.*\.sql$/.test(name))
      .sort();
    const applied: Array<{ name: string; checksum: string }> = await this.sql!`
      select name, checksum from schema_migrations
    `;
    const appliedByName = new Map(applied.map((row) => [row.name, row.checksum]));
    const newlyApplied: string[] = [];

    for (const name of files) {
      const sqlText = fs.readFileSync(path.join(migrationDir, name), 'utf8');
      const checksum = crypto.createHash('sha256').update(sqlText).digest('hex');
      const previousChecksum = appliedByName.get(name);
      if (previousChecksum) {
        if (previousChecksum !== checksum) {
          throw new Error(`Migration checksum mismatch: ${name}`);
        }
        continue;
      }

      const transactionSql = sqlText
        .replace(/^\s*BEGIN\s*;/i, '')
        .replace(/;\s*COMMIT\s*;\s*$/i, ';');

      await this.sql!.begin(async (tx) => {
        await tx.unsafe(transactionSql);
        await tx`
          insert into schema_migrations (name, checksum)
          values (${name}, ${checksum})
        `;
      });
      newlyApplied.push(name);
    }

    return newlyApplied;
  }

  get isAvailable(): boolean {
    return this._available;
  }

  async markUnavailable(): Promise<void> {
    this._available = false;
    try {
      await this.close();
    } catch {
      // Ignore close errors when pool failed to connect
    }
  }

  async close(): Promise<void> {
    if (this.neonPool) {
      await this.neonPool.end();
      return;
    }
    await this.sql!.end({ timeout: 5 });
  }
}
