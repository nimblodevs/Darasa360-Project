import { DynamicModule, Global, Module } from '@nestjs/common';
import type { DarasaDatabase } from '../core/db.ts';
import { DATABASE_CLIENT, POSTGRES_CLIENT, TRANSACTION_SERVICE } from './database.tokens.ts';
import { TransactionService } from './transaction.service.ts';
import type { PostgresClient } from './postgres.client.ts';

@Global()
@Module({})
export class DatabaseModule {
  static forRoot(db: DarasaDatabase, postgres: PostgresClient | null = null): DynamicModule {
    const txService = new TransactionService(db);
    return {
      module: DatabaseModule,
      providers: [
        { provide: DATABASE_CLIENT, useValue: db },
        { provide: POSTGRES_CLIENT, useValue: postgres },
        { provide: TRANSACTION_SERVICE, useValue: txService },
      ],
      exports: [DATABASE_CLIENT, POSTGRES_CLIENT, TRANSACTION_SERVICE],
    };
  }
}
