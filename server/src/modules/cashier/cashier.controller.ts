import { Controller, Get, Post, Body, Param } from '@nestjs/common';
import { CashierService } from './cashier.service.ts';

@Controller('v1/cashier')
export class CashierController {
  constructor(private readonly service: CashierService) {}

  @Post('receipts/fee-payment')
  public async createFeeReceipt(@Body() body: any) {
    return this.service.createReceipt(body);
  }

  @Post('shifts/:shiftId/blind-close')
  public async blindClose(@Param('shiftId') shiftId: string, @Body() body: any) {
    return this.service.blindCloseShift(shiftId, body.countedCashCents);
  }
}
