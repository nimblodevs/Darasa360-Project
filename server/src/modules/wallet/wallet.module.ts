import { Module } from '@nestjs/common';
import { WalletController } from './wallet.controller.ts';
import { LedgerPostingService } from './ledger-posting.service.ts';
import { WalletRepository } from './wallet.repository.ts';
import { DatabaseModule } from '../../database/database.module.ts';

@Module({
  imports: [DatabaseModule],
  controllers: [WalletController],
  providers: [LedgerPostingService, WalletRepository],
  exports: [LedgerPostingService],
})
export class WalletModule {}
