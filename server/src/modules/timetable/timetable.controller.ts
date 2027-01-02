import { Controller, Get, Post, Put, Body, Param } from '@nestjs/common';
import { TimetableService } from './timetable.service.ts';

@Controller('v1/timetable')
export class TimetableController {
  constructor(private readonly service: TimetableService) {}

  @Post('timetables/:id/auto-generate')
  public async autoGenerate(@Param('id') id: string) {
    return this.service.autoGenerateTimetable(id);
  }

  @Get('my-schedule')
  public async getMySchedule() {
    return { success: true, schedule: [] };
  }
}
