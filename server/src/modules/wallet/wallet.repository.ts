import { Injectable } from '@nestjs/common';
import type { DarasaDatabase } from '../../core/db.ts';

@Injectable()
export class WalletRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public async getAccountById(id: string) {
    return { id, accountNumber: 'WLT-STU-001', postedBalanceCents: 50000, heldBalanceCents: 0, allowNegativeBalance: false };
  }

  public async createTransaction(txData: any) {
    return { id: 'tx-uuid-123', ...txData };
  }
}
