import { Global, Module } from '@nestjs/common';
import { JwtAuthGuard } from './guards/auth.guard.ts';

@Global()
@Module({
  providers: [JwtAuthGuard],
  exports: [JwtAuthGuard],
})
export class CommonModule {}
