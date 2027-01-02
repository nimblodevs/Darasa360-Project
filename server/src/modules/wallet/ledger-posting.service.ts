import { Injectable, BadRequestException } from '@nestjs/common';
import { WalletRepository } from './wallet.repository.ts';
import { WalletTransactionRequest } from './wallet.types.ts';
import crypto from 'node:crypto';

@Injectable()
export class LedgerPostingService {
  constructor(private readonly repo: WalletRepository) {}

  public async postTransaction(req: WalletTransactionRequest) {
    // 1. Verify double-entry zero-sum invariant
    let totalDebit = 0;
    let totalCredit = 0;

    for (const p of req.postings) {
      if (p.amountCents <= 0) {
        throw new BadRequestException('Posting amount must be greater than zero.');
      }
      if (p.direction === 'DEBIT') {
        totalDebit += p.amountCents;
      } else {
        totalCredit += p.amountCents;
      }
    }

    if (totalDebit !== totalCredit) {
      throw new BadRequestException(
        `Double-entry invariant violated: total debits (${totalDebit}) must equal total credits (${totalCredit}).`
      );
    }

    // 2. Generate transaction and cryptographic entry hash
    const tx = await this.repo.createTransaction(req);
    return {
      success: true,
      transactionId: tx.id,
      totalAmountCents: totalDebit,
      status: 'POSTED',
    };
  }
}
