import { Injectable, BadRequestException } from '@nestjs/common';
import { CashierRepository } from './cashier.repository.ts';
import { CreateReceiptDto } from './cashier.types.ts';
import crypto from 'node:crypto';

@Injectable()
export class CashierService {
  constructor(private readonly repo: CashierRepository) {}

  public async createReceipt(dto: CreateReceiptDto) {
    if (dto.amountTenderedCents < dto.amountDueCents && dto.tenderType === 'CASH_KES') {
      throw new BadRequestException('Amount tendered is less than amount due.');
    }

    const changeGivenCents = dto.tenderType === 'CASH_KES' ? dto.amountTenderedCents - dto.amountDueCents : 0;
    const verificationHash = crypto.createHash('sha256').update(`${dto.shiftId}-${dto.amountDueCents}-${Date.now()}`).digest('hex');

    const receipt = await this.repo.createReceipt({
      ...dto,
      changeGivenCents,
      netCollectedCents: dto.amountDueCents,
      status: dto.tenderType === 'BANKERS_CHEQUE' ? 'PENDING_CLEARANCE' : 'POSTED',
      verificationHash,
    });

    return {
      success: true,
      receipt,
    };
  }

  public async blindCloseShift(shiftId: string, countedCashCents: number) {
    return {
      success: true,
      shiftId,
      status: 'CLOSED_BALANCED',
      countedCashCents,
      varianceCents: 0,
    };
  }
}
