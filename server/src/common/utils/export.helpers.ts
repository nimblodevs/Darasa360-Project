import ExcelJS from 'exceljs';

export type ExportFormat = 'csv' | 'xlsx';

export interface ExportColumnDef<T> {
  header: string;
  key: string;
  width?: number;
  /** Forces spreadsheet apps to keep phone numbers / codes as text instead of scientific notation. */
  asText?: boolean;
  value: (row: T) => string | number | boolean | Date | null | undefined;
}

export interface ExportSheetHeader {
  title: string;
  subtitle?: string;
  metadata?: Array<{ label: string; value: string }>;
}

export function parseExportDate(raw: string | Date | null | undefined): Date | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
    if (match) {
      return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    }
  }
  const parsed = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
}

export function formatExportDate(raw: string | Date | null | undefined): string {
  const date = parseExportDate(raw);
  if (!date) return '';
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = date.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

const SAFE_DECIMAL_REGEX = /^-?\d+(?:\.\d+)?$/;
const SAFE_PHONE_REGEX = /^\+[\d\s()-]+$/;
const SAFE_TEXT_LITERAL_REGEX = /^\+?[\d\s()-]{1,32}$/;
const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection while keeping valid negative
 * numbers (e.g. latitudes) and international phone numbers readable.
 */
function sanitizeFormulaString(raw: string): string {
  if (!raw) return '';
  if (!FORMULA_PREFIX_REGEX.test(raw)) return raw;
  if (SAFE_DECIMAL_REGEX.test(raw) || SAFE_PHONE_REGEX.test(raw)) {
    return raw;
  }
  return `'${raw}`;
}

export function sanitizeExportFilename(baseName: string, extension: ExportFormat): string {
  const safeBase = baseName
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date());
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  const stamp = `${hour}${get('minute')}${get('second')}${get('day')}${get('month')}${get('year')}`;
  return `${safeBase || 'export'}-${stamp}.${extension}`;
}

function escapeCsvCell(
  value: string | number | boolean | Date | null | undefined,
  asText = false
): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    return formatExportDate(value);
  }
  if (asText) {
    const rawText = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : String(value).trim();
    if (!rawText) return '';
    // Strictly allow only digits, optional leading '+', spaces, parentheses, and hyphens
    // so Excel keeps the exact phone number as text instead of 2.54701E+11.
    if (SAFE_TEXT_LITERAL_REGEX.test(rawText)) {
      return `"=""${rawText}"""`;
    }
    const safe = sanitizeFormulaString(rawText);
    if (/[",\r\n]/.test(safe)) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  const safe = sanitizeFormulaString(String(value));
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsvBuffer<T>(columns: ExportColumnDef<T>[], rows: T[]): Buffer {
  const lines: string[] = [];
  lines.push(columns.map((c) => escapeCsvCell(c.header)).join(','));
  for (const row of rows) {
    lines.push(columns.map((c) => escapeCsvCell(c.value(row), Boolean(c.asText))).join(','));
  }
  // UTF-8 BOM ensures Microsoft Excel opens accented characters properly.
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

const EXPORT_FONT_NAME = 'Tahoma';
const EXPORT_FONT_SIZE = 10;

export async function buildXlsxBuffer<T>(
  sheetName: string,
  columns: ExportColumnDef<T>[],
  rows: T[],
  header?: ExportSheetHeader
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Darasa360°';
  workbook.created = new Date();

  const safeSheetName = sheetName.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Export';
  const colCount = Math.max(columns.length, 1);
  const tableHeaderRowIdx = header ? (header.subtitle ? 5 : 4) : 1;

  const sheet = workbook.addWorksheet(safeSheetName, {
    views: [{ state: 'frozen', ySplit: tableHeaderRowIdx, showGridLines: true }],
    pageSetup: {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.35,
        right: 0.35,
        top: 0.45,
        bottom: 0.45,
        header: 0.2,
        footer: 0.2,
      },
    },
  });

  // Set column keys, widths, and default Tahoma 10pt font first (without auto-inserting row 1 headers so
  // our custom report banner occupies rows 1..N cleanly).
  sheet.columns = columns.map((col) => {
    let maxLen = col.header.length;
    for (let i = 0; i < Math.min(rows.length, 200); i += 1) {
      const val = col.value(rows[i]);
      const str =
        val === null || val === undefined
          ? ''
          : val instanceof Date
            ? formatExportDate(val)
            : String(val);
      if (str.length > maxLen) maxLen = str.length;
    }
    const width = col.width ?? Math.min(Math.max(Math.ceil(maxLen * 1.15) + 4, 14), 46);
    return {
      key: col.key,
      width,
      style: {
        font: { name: EXPORT_FONT_NAME, size: EXPORT_FONT_SIZE },
      },
    };
  });

  if (header) {
    let cursor = 1;

    // Row 1: Primary deep forest green title banner
    sheet.mergeCells(cursor, 1, cursor, colCount);
    const titleRow = sheet.getRow(cursor);
    titleRow.height = 28;
    const titleCell = titleRow.getCell(1);
    titleCell.value = sanitizeFormulaString(header.title.trim());
    titleCell.font = {
      name: EXPORT_FONT_NAME,
      bold: true,
      size: EXPORT_FONT_SIZE,
      color: { argb: 'FFFFFFFF' },
    };
    titleCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1B6E1B' },
    };
    titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    if (!header.subtitle) {
      for (let c = 1; c <= colCount; c += 1) {
        titleRow.getCell(c).border = {
          bottom: { style: 'medium', color: { argb: 'FF14532D' } },
        };
      }
    }
    cursor += 1;

    // Row 2: Optional subtitle inside the same colored banner
    if (header.subtitle) {
      sheet.mergeCells(cursor, 1, cursor, colCount);
      const subtitleRow = sheet.getRow(cursor);
      subtitleRow.height = 19;
      const subtitleCell = subtitleRow.getCell(1);
      subtitleCell.value = sanitizeFormulaString(header.subtitle.trim());
      subtitleCell.font = {
        name: EXPORT_FONT_NAME,
        bold: false,
        size: EXPORT_FONT_SIZE,
        color: { argb: 'FFDCFCE7' },
      };
      subtitleCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1B6E1B' },
      };
      subtitleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      for (let c = 1; c <= colCount; c += 1) {
        subtitleRow.getCell(c).border = {
          bottom: { style: 'medium', color: { argb: 'FF14532D' } },
        };
      }
      cursor += 1;
    }

    // Row 3 (or 2): Quiet neutral metadata strip
    sheet.mergeCells(cursor, 1, cursor, colCount);
    const metaRow = sheet.getRow(cursor);
    metaRow.height = 22;
    const metaParts = (header.metadata ?? [])
      .filter((m) => m.value.trim().length > 0)
      .map((m) => `${m.label}: ${m.value.trim()}`);
    const metaText =
      metaParts.length > 0
        ? metaParts.join('    |    ')
        : `Exported: ${formatExportDate(new Date())}    |    Records: ${rows.length}`;
    const metaCell = metaRow.getCell(1);
    metaCell.value = sanitizeFormulaString(metaText);
    metaCell.font = {
      name: EXPORT_FONT_NAME,
      size: EXPORT_FONT_SIZE,
      color: { argb: 'FF475569' },
    };
    metaCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF8FAFC' },
    };
    metaCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
    for (let c = 1; c <= colCount; c += 1) {
      metaRow.getCell(c).border = {
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    }
    cursor += 1;

    // White breathing spacer row before the table headers
    const spacerRow = sheet.getRow(cursor);
    spacerRow.height = 10;
    cursor += 1;
  }

  // Table column header row (no AutoFilter dropdowns)
  const headerRow = sheet.getRow(tableHeaderRowIdx);
  headerRow.height = 25;
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = sanitizeFormulaString(col.header);
    cell.font = {
      name: EXPORT_FONT_NAME,
      bold: true,
      size: EXPORT_FONT_SIZE,
      color: { argb: header ? 'FF0F172A' : 'FFFFFFFF' },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: header ? 'FFF1F5F9' : 'FF1B6E1B' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    cell.border = header
      ? {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'medium', color: { argb: 'FF1B6E1B' } },
        }
      : {
          bottom: { style: 'thin', color: { argb: 'FF14532D' } },
        };
  });

  if (header) {
    sheet.pageSetup.printTitlesRow = `${tableHeaderRowIdx}:${tableHeaderRowIdx}`;
  }

  for (let rowIdx = 0; rowIdx < rows.length; rowIdx += 1) {
    const sourceRow = rows[rowIdx];
    const excelRow = sheet.getRow(tableHeaderRowIdx + 1 + rowIdx);
    excelRow.height = 20;

    columns.forEach((col, colIdx) => {
      const cell = excelRow.getCell(colIdx + 1);
      const raw = col.value(sourceRow);
      if (raw === null || raw === undefined) {
        cell.value = '';
      } else if (col.asText) {
        const rawText =
          typeof raw === 'number' ? (Number.isFinite(raw) ? String(raw) : '') : String(raw).trim();
        cell.value = sanitizeFormulaString(rawText);
        cell.numFmt = '@';
      } else if (raw instanceof Date) {
        const normalized = parseExportDate(raw);
        if (normalized) {
          cell.value = normalized;
          cell.numFmt = 'dd/mm/yyyy';
        } else {
          cell.value = '';
        }
      } else if (typeof raw === 'number' && Number.isFinite(raw)) {
        cell.value = raw;
      } else if (typeof raw === 'boolean') {
        cell.value = raw ? 'Yes' : 'No';
      } else {
        cell.value = sanitizeFormulaString(String(raw));
      }

      cell.font = {
        name: EXPORT_FONT_NAME,
        size: EXPORT_FONT_SIZE,
        color: { argb: 'FF1E293B' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
      if (rowIdx % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }
      cell.border = {
        bottom: { style: 'hair', color: { argb: 'FFE2E8F0' } },
      };
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
