import { Injectable } from '@nestjs/common';
import type { DarasaDatabase } from '../../core/db.ts';

@Injectable()
export class CashierRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public async getTillById(id: string) {
    return { id, tillCode: 'TILL-01', tillName: 'Main Cashier Till', maxDrawerCashCents: 10000000 };
  }

  public async getActiveShift(cashierUserId: string) {
    return null; // mock or active shift
  }

  public async createReceipt(receiptData: any) {
    return { id: 'rcpt-uuid-123', receiptNumber: 'RCP-2027-001', ...receiptData };
  }
}
