import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { PDFDocument, StandardFonts, rgb, type RGB } from 'pdf-lib';
import QRCode from 'qrcode';
import type { ConfigService } from '../../config/config.service.ts';
import type { ReportCardRecord } from '../parent/index.ts';
import type { ReportCardTemplateRecord } from './exams.types.ts';

function sanitizePdfText(raw: string): string {
  // Standard PDF fonts (Helvetica) support WinAnsi / printable ASCII safely.
  return raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00B0/g, ' deg')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function parseHexColor(hex: string, fallback: RGB): RGB {
  const match = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(hex.trim());
  if (!match) return fallback;
  return rgb(
    Number.parseInt(match[1], 16) / 255,
    Number.parseInt(match[2], 16) / 255,
    Number.parseInt(match[3], 16) / 255
  );
}

function wrapText(text: string, maxChars: number): string[] {
  const cleaned = sanitizePdfText(text).trim();
  if (!cleaned) return [];
  const words = cleaned.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word.slice(0, maxChars);
      continue;
    }
    if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word.slice(0, maxChars);
    }
  }
  if (current) lines.push(current);
  return lines;
}

function schoolInitials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  return letters || 'D3';
}

export interface RenderedReportCardPdf {
  buffer: Buffer;
  filename: string;
  verificationHash: string;
  verificationUrl: string;
  pageCount: number;
}

export interface MergedBundleResult {
  buffer: Buffer;
  totalPages: number;
  blankPagesInserted: number;
}

/**
 * Pure-JS PDF rendering & merging service using pdf-lib + qrcode.
 * Produces real embedded scannable QR codes and exact duplex-safe page breaks
 * without requiring a headless Chromium binary in slim Node containers.
 */
export class ReportCardPdfService {
  private readonly signingSecret: string;
  private readonly appBaseUrl: string;

  constructor(config: ConfigService) {
    this.signingSecret =
      process.env.PDF_SIGNING_SECRET?.trim() ||
      config.get().jwtAccessSecret ||
      crypto.randomBytes(32).toString('hex');
    this.appBaseUrl = config.get().appUrl.replace(/\/+$/, '');
  }

  public computeVerificationHash(input: {
    schoolId: string;
    studentId: string;
    reportCardId: string;
    overallGrade: string;
  }): string {
    const payload = `${input.schoolId}|${input.studentId}|${input.reportCardId}|${input.overallGrade}`;
    return crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload)
      .digest('hex')
      .slice(0, 16)
      .toUpperCase();
  }

  public buildVerificationUrl(verificationHash: string): string {
    return `${this.appBaseUrl}/verify-report/${encodeURIComponent(verificationHash)}`;
  }

  public async renderReportCardPdf(input: {
    schoolName: string;
    campusName: string;
    studentName: string;
    admissionNumber: string;
    gradeLevel: string;
    stream: string | null;
    examCycleName: string;
    reportCard: ReportCardRecord;
    template: ReportCardTemplateRecord;
    signatureImagePng?: Buffer | null;
    signatureId?: string | null;
  }): Promise<RenderedReportCardPdf> {
    const rc = input.reportCard;
    const verificationHash =
      rc.verificationHash && rc.verificationHash.trim()
        ? rc.verificationHash.trim().toUpperCase()
        : this.computeVerificationHash({
            schoolId: rc.schoolId,
            studentId: rc.studentId,
            reportCardId: rc.id,
            overallGrade: rc.overallGrade,
          });
    const verificationUrl = this.buildVerificationUrl(verificationHash);

    const qrPngBuffer = await QRCode.toBuffer(verificationUrl, {
      type: 'png',
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });

    const pdfDoc = await PDFDocument.create();
    pdfDoc.setTitle(`Report Card - ${sanitizePdfText(input.studentName)} - ${sanitizePdfText(rc.termLabel)}`);
    pdfDoc.setAuthor(sanitizePdfText(input.schoolName));
    pdfDoc.setSubject(`Official Academic Report Card (${verificationHash})`);

    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const qrImage = await pdfDoc.embedPng(qrPngBuffer);

    const PAGE_WIDTH = 595.28; // A4 portrait
    const PAGE_HEIGHT = 841.89;
    const MARGIN_X = 36;
    const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
    const brandColor = parseHexColor(input.template.headerColorHex, rgb(0.133, 0.545, 0.133));
    const slate900 = rgb(0.059, 0.09, 0.165);
    const slate600 = rgb(0.278, 0.333, 0.412);
    const slate200 = rgb(0.886, 0.91, 0.941);
    const slate50 = rgb(0.973, 0.98, 0.988);
    const white = rgb(1, 1, 1);

    const pages: ReturnType<typeof pdfDoc.addPage>[] = [];
    const createPage = (continued: boolean) => {
      const page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      pages.push(page);

      // Header band
      page.drawRectangle({
        x: MARGIN_X,
        y: PAGE_HEIGHT - 96,
        width: CONTENT_WIDTH,
        height: 62,
        color: brandColor,
      });

      // School monogram badge
      page.drawRectangle({
        x: MARGIN_X + 12,
        y: PAGE_HEIGHT - 84,
        width: 38,
        height: 38,
        color: white,
      });
      page.drawText(sanitizePdfText(schoolInitials(input.schoolName)), {
        x: MARGIN_X + 20,
        y: PAGE_HEIGHT - 70,
        size: 14,
        font: fontBold,
        color: brandColor,
      });

      page.drawText(sanitizePdfText(input.schoolName), {
        x: MARGIN_X + 62,
        y: PAGE_HEIGHT - 60,
        size: 15,
        font: fontBold,
        color: white,
      });
      page.drawText(
        sanitizePdfText(
          `${continued ? 'Official Report Card (Continued)' : 'Official Student Report Card'} - ${input.examCycleName}`
        ),
        {
          x: MARGIN_X + 62,
          y: PAGE_HEIGHT - 77,
          size: 9,
          font: fontRegular,
          color: rgb(0.92, 0.98, 0.92),
        }
      );

      // Small verification tag on top-right of banner
      page.drawText(sanitizePdfText(`Template v${input.template.version}`), {
        x: PAGE_WIDTH - MARGIN_X - 72,
        y: PAGE_HEIGHT - 56,
        size: 7.5,
        font: fontBold,
        color: rgb(0.9, 0.98, 0.9),
      });
      page.drawText(sanitizePdfText(rc.termLabel), {
        x: PAGE_WIDTH - MARGIN_X - Math.min(180, fontRegular.widthOfTextAtSize(sanitizePdfText(rc.termLabel), 8) + 12),
        y: PAGE_HEIGHT - 77,
        size: 8,
        font: fontRegular,
        color: white,
      });

      return page;
    };

    let page = createPage(false);
    let y = PAGE_HEIGHT - 114;

    // Student info summary card
    page.drawRectangle({
      x: MARGIN_X,
      y: y - 56,
      width: CONTENT_WIDTH,
      height: 58,
      color: slate50,
      borderColor: slate200,
      borderWidth: 0.75,
    });

    const leftMeta = [
      ['LEARNER', input.studentName],
      ['ADMISSION NO', input.admissionNumber],
      ['CAMPUS', input.campusName],
    ];
    leftMeta.forEach(([label, val], idx) => {
      const colX = MARGIN_X + 12 + idx * 175;
      page.drawText(label, { x: colX, y: y - 16, size: 7, font: fontBold, color: slate600 });
      page.drawText(sanitizePdfText(val).slice(0, 28), { x: colX, y: y - 28, size: 9.5, font: fontBold, color: slate900 });
    });

    const streamLabel = `${input.gradeLevel}${input.stream ? ` ${input.stream}` : ''}`;
    const overallLabel = `${rc.overallGrade}${rc.overallScore !== null ? ` (${rc.overallScore}%)` : ''}`;
    const bottomMeta = [
      ['GRADE / STREAM', streamLabel],
      ['CURRICULUM', rc.curriculumCode],
      ['OVERALL PERFORMANCE', overallLabel],
    ];
    bottomMeta.forEach(([label, val], idx) => {
      const colX = MARGIN_X + 12 + idx * 175;
      page.drawText(label, { x: colX, y: y - 40, size: 7, font: fontBold, color: slate600 });
      page.drawText(sanitizePdfText(val).slice(0, 28), {
        x: colX,
        y: y - 51,
        size: 9,
        font: fontBold,
        color: idx === 2 ? brandColor : slate900,
      });
    });

    y -= 78;

    // Section heading: Subject breakdown
    const drawTableHeader = () => {
      page.drawText('SUBJECT / LEARNING AREA BREAKDOWN', {
        x: MARGIN_X,
        y,
        size: 9.5,
        font: fontBold,
        color: slate900,
      });
      y -= 10;
      page.drawRectangle({
        x: MARGIN_X,
        y: y - 18,
        width: CONTENT_WIDTH,
        height: 20,
        color: rgb(0.93, 0.95, 0.97),
        borderColor: slate200,
        borderWidth: 0.6,
      });
      page.drawText('CODE', { x: MARGIN_X + 8, y: y - 12, size: 7.5, font: fontBold, color: slate600 });
      page.drawText('SUBJECT', { x: MARGIN_X + 58, y: y - 12, size: 7.5, font: fontBold, color: slate600 });
      page.drawText('SCORE', { x: MARGIN_X + 230, y: y - 12, size: 7.5, font: fontBold, color: slate600 });
      page.drawText('GRADE', { x: MARGIN_X + 278, y: y - 12, size: 7.5, font: fontBold, color: slate600 });
      page.drawText('REMARKS', { x: MARGIN_X + 340, y: y - 12, size: 7.5, font: fontBold, color: slate600 });
      y -= 20;
    };

    drawTableHeader();

    for (let i = 0; i < rc.subjectResults.length; i++) {
      const subj = rc.subjectResults[i];
      const remarkLines = wrapText(
        [subj.cbcLevel, subj.teacherComment].filter(Boolean).join(' - ') || 'Satisfactory progress.',
        34
      );
      const rowHeight = Math.max(24, 12 + remarkLines.length * 10);

      if (y - rowHeight < 130) {
        page = createPage(true);
        y = PAGE_HEIGHT - 118;
        drawTableHeader();
      }

      if (i % 2 === 1) {
        page.drawRectangle({
          x: MARGIN_X,
          y: y - rowHeight,
          width: CONTENT_WIDTH,
          height: rowHeight,
          color: slate50,
        });
      }
      page.drawLine({
        start: { x: MARGIN_X, y: y - rowHeight },
        end: { x: PAGE_WIDTH - MARGIN_X, y: y - rowHeight },
        thickness: 0.4,
        color: slate200,
      });

      page.drawText(sanitizePdfText(subj.subjectCode).slice(0, 8), {
        x: MARGIN_X + 8,
        y: y - 14,
        size: 8,
        font: fontBold,
        color: slate600,
      });
      page.drawText(sanitizePdfText(subj.subjectName).slice(0, 30), {
        x: MARGIN_X + 58,
        y: y - 14,
        size: 8.5,
        font: fontBold,
        color: slate900,
      });
      page.drawText(subj.score !== null ? `${subj.score}%` : '--', {
        x: MARGIN_X + 230,
        y: y - 14,
        size: 8.5,
        font: fontRegular,
        color: slate900,
      });
      page.drawText(sanitizePdfText(subj.grade).slice(0, 8), {
        x: MARGIN_X + 278,
        y: y - 14,
        size: 8.5,
        font: fontBold,
        color: brandColor,
      });

      remarkLines.slice(0, 3).forEach((line, li) => {
        page.drawText(line, {
          x: MARGIN_X + 340,
          y: y - 13 - li * 10,
          size: 7.5,
          font: fontRegular,
          color: slate600,
        });
      });

      y -= rowHeight;
    }

    y -= 20;

    // Remarks & CBC competencies block
    const commentBlocks: Array<{ title: string; text: string }> = [];
    if (input.template.showCbcCompetencies && rc.cbcCompetencySummary) {
      commentBlocks.push({ title: 'CBC CORE COMPETENCIES', text: rc.cbcCompetencySummary });
    }
    if (rc.classTeacherComment) {
      commentBlocks.push({ title: 'CLASS TEACHER REMARKS', text: rc.classTeacherComment });
    }
    if (rc.principalComment) {
      commentBlocks.push({ title: 'PRINCIPAL / HEAD TEACHER REMARKS', text: rc.principalComment });
    }

    for (const block of commentBlocks) {
      const wrapped = wrapText(block.text, 92);
      const boxH = Math.max(36, 22 + wrapped.length * 11);
      if (y - boxH < 130) {
        page = createPage(true);
        y = PAGE_HEIGHT - 118;
      }
      page.drawRectangle({
        x: MARGIN_X,
        y: y - boxH,
        width: CONTENT_WIDTH,
        height: boxH,
        color: slate50,
        borderColor: slate200,
        borderWidth: 0.6,
      });
      page.drawText(block.title, {
        x: MARGIN_X + 10,
        y: y - 13,
        size: 7.5,
        font: fontBold,
        color: slate600,
      });
      wrapped.forEach((line, idx) => {
        page.drawText(line, {
          x: MARGIN_X + 10,
          y: y - 26 - idx * 11,
          size: 8.5,
          font: fontRegular,
          color: slate900,
        });
      });
      y -= boxH + 10;
    }

    // Verification footer + embedded QR code on the last page
    const qrSize = 72;
    const footerY = 38;
    const lastPage = pages[pages.length - 1];
    lastPage.drawRectangle({
      x: MARGIN_X,
      y: footerY + 14,
      width: CONTENT_WIDTH,
      height: qrSize + 14,
      color: slate50,
      borderColor: slate200,
      borderWidth: 0.75,
    });
    lastPage.drawImage(qrImage, {
      x: MARGIN_X + 10,
      y: footerY + 21,
      width: qrSize,
      height: qrSize,
    });
    lastPage.drawText('DOCUMENT AUTHENTICITY VERIFICATION', {
      x: MARGIN_X + qrSize + 24,
      y: footerY + 73,
      size: 8,
      font: fontBold,
      color: brandColor,
    });
    lastPage.drawText('Scan the QR code to verify this report card against official school records.', {
      x: MARGIN_X + qrSize + 24,
      y: footerY + 60,
      size: 8,
      font: fontRegular,
      color: slate600,
    });
    lastPage.drawText(`Verification Hash: ${verificationHash}`, {
      x: MARGIN_X + qrSize + 24,
      y: footerY + 46,
      size: 8,
      font: fontBold,
      color: slate900,
    });
    lastPage.drawText(sanitizePdfText(verificationUrl).slice(0, 82), {
      x: MARGIN_X + qrSize + 24,
      y: footerY + 34,
      size: 7,
      font: fontRegular,
      color: slate600,
    });
    lastPage.drawText(sanitizePdfText(input.template.footerNote).slice(0, 82), {
      x: MARGIN_X + qrSize + 24,
      y: footerY + 22,
      size: 7,
      font: fontRegular,
      color: slate600,
    });

    // Optional immutable pinned staff signature image on right side of verification footer
    if (input.signatureImagePng && input.signatureImagePng.length > 0) {
      try {
        const sigImg = await pdfDoc.embedPng(input.signatureImagePng);
        const maxSigW = 128;
        const maxSigH = 40;
        const dims = sigImg.scale(1);
        const sigScale = Math.min(maxSigW / dims.width, maxSigH / dims.height, 1);
        const drawW = dims.width * sigScale;
        const drawH = dims.height * sigScale;
        const sigX = PAGE_WIDTH - MARGIN_X - maxSigW - 10;
        const sigLineY = footerY + 36;
        lastPage.drawImage(sigImg, {
          x: sigX + (maxSigW - drawW) / 2,
          y: sigLineY + 2,
          width: drawW,
          height: drawH,
        });
        lastPage.drawLine({
          start: { x: sigX, y: sigLineY },
          end: { x: sigX + maxSigW, y: sigLineY },
          thickness: 0.6,
          color: slate600,
        });
        lastPage.drawText('Authorized Signature', {
          x: sigX + 22,
          y: sigLineY - 9,
          size: 6.5,
          font: fontBold,
          color: slate600,
        });
        if (input.signatureId) {
          lastPage.drawText(sanitizePdfText(`ID: ${input.signatureId.slice(0, 18)}`), {
            x: sigX + 18,
            y: sigLineY - 17,
            size: 5.5,
            font: fontRegular,
            color: slate600,
          });
        }
      } catch {
        // Ignore malformed signature image bytes without breaking PDF generation
      }
    }

    // Stamp page numbers on every page
    const totalPages = pages.length;
    pages.forEach((p, idx) => {
      p.drawLine({
        start: { x: MARGIN_X, y: 34 },
        end: { x: PAGE_WIDTH - MARGIN_X, y: 34 },
        thickness: 0.5,
        color: slate200,
      });
      p.drawText(
        sanitizePdfText(`Darasa360 Official Transcript | Sig ${verificationHash} | Issued ${new Date(rc.publishedAt ?? rc.createdAt).toISOString().slice(0, 10)}`),
        {
          x: MARGIN_X,
          y: 22,
          size: 7.5,
          font: fontRegular,
          color: slate600,
        }
      );
      p.drawText(`Page ${idx + 1} of ${totalPages}`, {
        x: PAGE_WIDTH - MARGIN_X - 54,
        y: 22,
        size: 7.5,
        font: fontBold,
        color: slate600,
      });
    });

    const bytes = await pdfDoc.save();
    const safeAdm = input.admissionNumber.replace(/[^a-zA-Z0-9_-]/g, '');
    const safeTerm = rc.termLabel.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40);
    return {
      buffer: Buffer.from(bytes),
      filename: `report-card-${safeAdm}-${safeTerm}.pdf`,
      verificationHash,
      verificationUrl,
      pageCount: totalPages,
    };
  }

  /**
   * Merges individual student PDF buffers in exact order using pdf-lib.
   * When duplexSafe is true (default), inserts a clean blank verso page after any
   * odd-page student report card so double-sided duplex printing never mixes
   * two learners on the same physical sheet.
   */
  public async mergeReportCardBundlePdf(
    buffers: Buffer[],
    options: { duplexSafe?: boolean } = {}
  ): Promise<MergedBundleResult> {
    const duplexSafe = options.duplexSafe !== false;
    const merged = await PDFDocument.create();
    merged.setTitle('Class / Stream Report Card Print Bundle');
    merged.setProducer('Darasa360 Report Bundle Engine');

    let blankPagesInserted = 0;

    for (const buf of buffers) {
      const source = await PDFDocument.load(buf);
      const indices = source.getPageIndices();
      const copied = await merged.copyPages(source, indices);
      for (const page of copied) {
        merged.addPage(page);
      }

      if (duplexSafe && copied.length % 2 === 1 && buf !== buffers[buffers.length - 1]) {
        const lastSize = copied[copied.length - 1].getSize();
        merged.addPage([lastSize.width, lastSize.height]);
        blankPagesInserted += 1;
      }
    }

    const bytes = await merged.save();
    return {
      buffer: Buffer.from(bytes),
      totalPages: merged.getPageCount(),
      blankPagesInserted,
    };
  }

  /**
   * Builds a standards-compliant ZIP archive (STORE mode, optimal for PDFs)
   * using Node 22 built-in zlib.crc32 with sanitized filenames to prevent zip-slip.
   */
  public buildArchivalZipBuffer(entries: Array<{ filename: string; data: Buffer }>): Buffer {
    const localParts: Buffer[] = [];
    const centralParts: Buffer[] = [];
    let offset = 0;

    const now = new Date();
    const dosTime =
      ((now.getHours() & 0x1f) << 11) |
      ((now.getMinutes() & 0x3f) << 5) |
      ((Math.floor(now.getSeconds() / 2)) & 0x1f);
    const dosDate =
      (((now.getFullYear() - 1980) & 0x7f) << 9) |
      (((now.getMonth() + 1) & 0x0f) << 5) |
      (now.getDate() & 0x1f);

    const usedNames = new Set<string>();

    for (const entry of entries) {
      let safeName = entry.filename
        .replace(/[\\/]+/g, '_')
        .replace(/\.\.+/g, '.')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(0, 120);
      if (!safeName.toLowerCase().endsWith('.pdf')) {
        safeName += '.pdf';
      }
      if (usedNames.has(safeName)) {
        const ext = '.pdf';
        const base = safeName.slice(0, -ext.length);
        let n = 2;
        while (usedNames.has(`${base}_${n}${ext}`)) n += 1;
        safeName = `${base}_${n}${ext}`;
      }
      usedNames.add(safeName);

      const nameBuf = Buffer.from(safeName, 'utf8');
      const data = entry.data;
      const crc = zlib.crc32(data) >>> 0;

      // Local file header (30 bytes + name)
      const localHeader = Buffer.alloc(30);
      localHeader.writeUInt32LE(0x04034b50, 0);
      localHeader.writeUInt16LE(20, 4); // version needed
      localHeader.writeUInt16LE(0, 6); // flags
      localHeader.writeUInt16LE(0, 8); // compression method: STORE
      localHeader.writeUInt16LE(dosTime, 10);
      localHeader.writeUInt16LE(dosDate, 12);
      localHeader.writeUInt32LE(crc, 14);
      localHeader.writeUInt32LE(data.length, 18);
      localHeader.writeUInt32LE(data.length, 22);
      localHeader.writeUInt16LE(nameBuf.length, 26);
      localHeader.writeUInt16LE(0, 28);

      localParts.push(localHeader, nameBuf, data);

      // Central directory header (46 bytes + name)
      const centralHeader = Buffer.alloc(46);
      centralHeader.writeUInt32LE(0x02014b50, 0);
      centralHeader.writeUInt16LE(20, 4); // version made by
      centralHeader.writeUInt16LE(20, 6); // version needed
      centralHeader.writeUInt16LE(0, 8); // flags
      centralHeader.writeUInt16LE(0, 10); // STORE
      centralHeader.writeUInt16LE(dosTime, 12);
      centralHeader.writeUInt16LE(dosDate, 14);
      centralHeader.writeUInt32LE(crc, 16);
      centralHeader.writeUInt32LE(data.length, 20);
      centralHeader.writeUInt32LE(data.length, 24);
      centralHeader.writeUInt16LE(nameBuf.length, 28);
      centralHeader.writeUInt16LE(0, 30); // extra length
      centralHeader.writeUInt16LE(0, 32); // comment length
      centralHeader.writeUInt16LE(0, 34); // disk number
      centralHeader.writeUInt16LE(0, 36); // internal attrs
      centralHeader.writeUInt32LE(0, 38); // external attrs
      centralHeader.writeUInt32LE(offset, 42);

      centralParts.push(centralHeader, nameBuf);
      offset += localHeader.length + nameBuf.length + data.length;
    }

    const centralDir = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralDir.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...localParts, centralDir, eocd]);
  }
}
