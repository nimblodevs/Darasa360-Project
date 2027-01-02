import { Controller, Get, Post, Body, Param } from '@nestjs/common';
import { LedgerPostingService } from './ledger-posting.service.ts';
import { WalletRepository } from './wallet.repository.ts';

@Controller('v1/wallet')
export class WalletController {
  constructor(
    private readonly ledgerService: LedgerPostingService,
    private readonly walletRepo: WalletRepository
  ) {}

  @Get('accounts/:id')
  public async getAccount(@Param('id') id: string) {
    return this.walletRepo.getAccountById(id);
  }

  @Post('pos/charge')
  public async posCharge(@Body() body: any) {
    return this.ledgerService.postTransaction({
      schoolId: body.schoolId,
      idempotencyKey: body.idempotencyKey,
      txType: 'POS_PURCHASE',
      narration: body.narration || 'Canteen POS Purchase',
      postings: body.postings,
    });
  }
}
