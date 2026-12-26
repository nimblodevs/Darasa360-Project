import { DynamicModule, Global, Module } from '@nestjs/common';
import type { DarasaDatabase } from '../core/db.ts';
import { DATABASE_CLIENT, TRANSACTION_SERVICE } from './database.tokens.ts';
import { TransactionService } from './transaction.service.ts';

@Global()
@Module({})
export class DatabaseModule {
  static forRoot(db: DarasaDatabase): DynamicModule {
    const txService = new TransactionService(db);
    return {
      module: DatabaseModule,
      providers: [
        { provide: DATABASE_CLIENT, useValue: db },
        { provide: TRANSACTION_SERVICE, useValue: txService },
      ],
      exports: [DATABASE_CLIENT, TRANSACTION_SERVICE],
    };
  }
}
