import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { All, Controller, Get, Header } from '@nestjs/common';
import { ApiError } from '../../../common/errors/app-error.ts';

const serverDocsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..',
  'docs'
);

@Controller()
export class SystemController {
  @Get('migrations/0001_foundation.sql')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  migration0001() {
    return this.readMigration('0001_foundation.sql');
  }

  @Get('migrations/0002_students.sql')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  migration0002() {
    return this.readMigration('0002_students.sql');
  }

  @Get('migrations/0003_academics.sql')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  migration0003() {
    return this.readMigration('0003_academics.sql');
  }

  @All('finance')
  deferredFinanceRoot() {
    throw new ApiError(501, 'NOT_IMPLEMENTED', 'Deferred to Phase 5 per Darasa360 roadmap.');
  }

  @All('attendance')
  deferredAttendanceRoot() {
    throw new ApiError(501, 'NOT_IMPLEMENTED', 'Deferred to Phase 6 per Darasa360 roadmap.');
  }

  private readMigration(filename: string): string {
    const sqlPath = path.resolve(serverDocsDir, filename);
    if (!fs.existsSync(sqlPath)) {
      throw new ApiError(404, 'MIGRATION_NOT_FOUND', 'Migration file not found.');
    }
    return fs.readFileSync(sqlPath, 'utf8');
  }
}
