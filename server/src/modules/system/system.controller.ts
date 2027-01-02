import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { All, Body, Controller, Get, Header, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { ApiError } from '../../common/errors/app-error.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  buildCsvBuffer,
  buildXlsxBuffer,
  formatExportDate,
  sanitizeExportFilename,
  type ExportColumnDef,
} from '../../common/utils/export.helpers.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../common/utils/http.helpers.ts';

const serverDocsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..',
  'docs'
);

const cellValueSchema = z.union([
  z.string().max(4000),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

const tableExportSchema = z.object({
  format: z.enum(['csv', 'xlsx']).default('xlsx'),
  filename: z.string().trim().max(120).optional(),
  title: z.string().trim().max(160).optional(),
  subtitle: z.string().trim().max(160).optional(),
  headers: z.array(z.string().trim().max(120)).min(1).max(60),
  rows: z.array(z.array(cellValueSchema).max(60)).max(5000),
});

@Controller()
export class SystemController {
  @Post('exports/table')
  @UseGuards(JwtAuthGuard)
  async exportTable(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin && !ctx.organizationId && !ctx.permissions.includes('audit.export')) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Select an organization context to export records.');
    }
    const parsed = tableExportSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid table export payload.');
    }
    const body = parsed.data;
    const baseName = body.filename || body.title || 'darasa360-export';
    const filename = sanitizeExportFilename(baseName, body.format);

    const columns: ExportColumnDef<Array<string | number | boolean | null>>[] = body.headers.map(
      (header, idx) => ({
        header: header || `Column ${idx + 1}`,
        key: `col_${idx}`,
        value: (row) => row[idx] ?? '',
      })
    );

    if (body.format === 'xlsx') {
      const buffer = await buildXlsxBuffer(body.title || 'Export', columns, body.rows, {
        title: body.title || 'Darasa360° Export',
        subtitle: body.subtitle || undefined,
        metadata: [
          ...(ctx.email ? [{ label: 'Exported by', value: ctx.email }] : []),
          { label: 'Exported', value: formatExportDate(new Date()) },
          { label: 'Records', value: String(body.rows.length) },
        ],
      });
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .send(buffer);
    }

    const csv = buildCsvBuffer(columns, body.rows);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(csv);
  }

  @Get('migrations/0001_foundation.sql')
  @UseGuards(JwtAuthGuard)
  @Header('Content-Type', 'text/plain; charset=utf-8')
  migration0001(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      throw new ApiError(403, 'PLATFORM_ADMIN_REQUIRED', 'Only platform administrators can access database migrations.');
    }
    return this.readMigration('0001_foundation.sql');
  }

  @Get('migrations/0002_students.sql')
  @UseGuards(JwtAuthGuard)
  @Header('Content-Type', 'text/plain; charset=utf-8')
  migration0002(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      throw new ApiError(403, 'PLATFORM_ADMIN_REQUIRED', 'Only platform administrators can access database migrations.');
    }
    return this.readMigration('0002_students.sql');
  }

  @Get('migrations/0003_academics.sql')
  @UseGuards(JwtAuthGuard)
  @Header('Content-Type', 'text/plain; charset=utf-8')
  migration0003(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      throw new ApiError(403, 'PLATFORM_ADMIN_REQUIRED', 'Only platform administrators can access database migrations.');
    }
    return this.readMigration('0003_academics.sql');
  }

  @Get('migrations/0004_request_id.sql')
  @UseGuards(JwtAuthGuard)
  @Header('Content-Type', 'text/plain; charset=utf-8')
  migration0004(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      throw new ApiError(403, 'PLATFORM_ADMIN_REQUIRED', 'Only platform administrators can access database migrations.');
    }
    return this.readMigration('0004_request_id.sql');
  }

  @All('finance')
  deferredFinanceRoot() {
    throw new ApiError(501, 'NOT_IMPLEMENTED', 'Deferred to Phase 5 per Darasa360° roadmap.');
  }

  @All('attendance')
  deferredAttendanceRoot() {
    throw new ApiError(501, 'NOT_IMPLEMENTED', 'Deferred to Phase 6 per Darasa360° roadmap.');
  }

  private readMigration(filename: string): string {
    const sqlPath = path.resolve(serverDocsDir, filename);
    const rootWithSep = serverDocsDir.endsWith(path.sep) ? serverDocsDir : `${serverDocsDir}${path.sep}`;
    if (!sqlPath.startsWith(rootWithSep) || !fs.existsSync(sqlPath)) {
      throw new ApiError(404, 'MIGRATION_NOT_FOUND', 'Migration file not found.');
    }
    return fs.readFileSync(sqlPath, 'utf8');
  }
}
