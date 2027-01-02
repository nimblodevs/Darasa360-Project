import type { LibraryCopyWithTitle, LibraryLoanRecord } from './library.types.ts';

function pdfEscape(text: string): string {
  return text
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function buildPdfFromStreams(pageStreams: string[], width = 595, height = 842): Buffer {
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj(''); // placeholder 1
  const pagesId = addObj(''); // placeholder 2
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const fontMonoId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');

  const pageIds: number[] = [];
  for (const stream of pageStreams) {
    const contentBuf = Buffer.from(stream, 'utf8');
    const contentId = addObj(
      `<< /Length ${contentBuf.length} >>\nstream\n${stream}\nendstream`
    );
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${width} ${height}] ` +
        `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R /F3 ${fontMonoId} 0 R >> >> ` +
        `/Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

/** Deterministic vector barcode bars for printable accession labels. */
function drawBarcodeBars(code: string, x: number, y: number, barHeight: number): string {
  let ops = '0 0 0 rg\n';
  let cursor = x;
  const chars = code.split('');
  // Start guard
  ops += `${cursor.toFixed(1)} ${y.toFixed(1)} 1.5 ${barHeight} re f\n`;
  cursor += 3;
  ops += `${cursor.toFixed(1)} ${y.toFixed(1)} 1.5 ${barHeight} re f\n`;
  cursor += 3.5;

  for (let i = 0; i < chars.length; i += 1) {
    const codeVal = chars[i].charCodeAt(0);
    const pattern = [
      (codeVal & 1) ? 2.0 : 1.0,
      (codeVal & 2) ? 1.5 : 1.0,
      (codeVal & 4) ? 2.0 : 1.0,
      (codeVal & 8) ? 1.5 : 1.0,
    ];
    for (let j = 0; j < pattern.length; j += 1) {
      const w = pattern[j];
      if (j % 2 === 0 && cursor < x + 150) {
        ops += `${cursor.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${barHeight} re f\n`;
      }
      cursor += w + 0.6;
    }
  }
  // End guard
  if (cursor < x + 158) {
    ops += `${cursor.toFixed(1)} ${y.toFixed(1)} 1.5 ${barHeight} re f\n`;
    ops += `${(cursor + 3).toFixed(1)} ${y.toFixed(1)} 1.5 ${barHeight} re f\n`;
  }
  return ops;
}

export function buildBarcodeLabelsPdf(schoolName: string, copies: LibraryCopyWithTitle[]): Buffer {
  const cols = 3;
  const rows = 8;
  const perPage = cols * rows;
  const marginX = 28;
  const marginY = 44;
  const cardW = 172;
  const cardH = 90;
  const gapX = 12;
  const gapY = 8;

  const pageStreams: string[] = [];

  for (let start = 0; start < copies.length; start += perPage) {
    const slice = copies.slice(start, start + perPage);
    let stream = '';
    stream += 'BT /F2 9 Tf 0.2 0.25 0.3 rg 28 814 Td (' + pdfEscape(`${schoolName} - Library Barcode Labels`) + ') Tj ET\n';
    stream += 'BT /F1 8 Tf 0.45 0.5 0.55 rg 480 814 Td (' + pdfEscape(`Page ${Math.floor(start / perPage) + 1}`) + ') Tj ET\n';

    slice.forEach((copy, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = marginX + col * (cardW + gapX);
      const y = 842 - marginY - (row + 1) * cardH - row * gapY;

      // Card border
      stream += `0.78 0.82 0.86 RG 0.6 w ${x} ${y} ${cardW} ${cardH} re S\n`;
      // School small header
      stream += `BT /F1 6.5 Tf 0.4 0.45 0.5 rg ${x + 8} ${y + cardH - 13} Td (${pdfEscape(schoolName.slice(0, 32))}) Tj ET\n`;
      // Title
      stream += `BT /F2 7.5 Tf 0.08 0.1 0.15 rg ${x + 8} ${y + cardH - 25} Td (${pdfEscape(copy.title.slice(0, 29))}) Tj ET\n`;
      // Barcode bars
      stream += drawBarcodeBars(copy.barcode, x + 8, y + 26, 28);
      // Barcode text
      stream += `BT /F3 8 Tf 0.1 0.1 0.1 rg ${x + 8} ${y + 15} Td (${pdfEscape(copy.barcode)}) Tj ET\n`;
      // Accession + shelf
      stream += `BT /F1 6.5 Tf 0.35 0.4 0.45 rg ${x + 8} ${y + 6} Td (${pdfEscape(`Acc: ${copy.accessionNumber}${copy.shelfLocation ? `  |  Shelf: ${copy.shelfLocation}` : ''}`)}) Tj ET\n`;
    });

    pageStreams.push(stream);
  }

  return buildPdfFromStreams(pageStreams.length > 0 ? pageStreams : ['BT /F1 11 Tf 40 780 Td (No copies selected.) Tj ET']);
}

export function buildTextbookIssuanceSheetPdf(
  meta: { schoolName: string; className: string; titleLabel: string; generatedAt: string },
  loans: LibraryLoanRecord[]
): Buffer {
  const rowsPerPage = 24;
  const pageStreams: string[] = [];

  for (let start = 0; start < Math.max(1, loans.length); start += rowsPerPage) {
    const slice = loans.slice(start, start + rowsPerPage);
    let stream = '';

    // Header band
    stream += '0.13 0.55 0.13 rg 36 802 523 4 re f\n';
    stream += `BT /F2 13 Tf 0.06 0.1 0.16 rg 36 782 Td (${pdfEscape(meta.schoolName)}) Tj ET\n`;
    stream += `BT /F2 10 Tf 0.25 0.3 0.38 rg 36 765 Td (${pdfEscape(`Termly Textbook Issuance Sheet — ${meta.className}`)}) Tj ET\n`;
    stream += `BT /F1 8.5 Tf 0.4 0.45 0.52 rg 36 750 Td (${pdfEscape(`Title: ${meta.titleLabel}   |   Issued Records: ${loans.length}   |   Generated: ${meta.generatedAt}`)}) Tj ET\n`;

    // Table header
    const headerY = 720;
    stream += `0.94 0.96 0.97 rg 36 ${headerY - 4} 523 19 re f\n`;
    stream += `0.75 0.8 0.85 RG 0.6 w 36 ${headerY - 4} 523 19 re S\n`;
    stream += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 42 ${headerY + 2} Td (#) Tj ET\n`;
    stream += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 62 ${headerY + 2} Td (ADM NO) Tj ET\n`;
    stream += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 122 ${headerY + 2} Td (LEARNER NAME) Tj ET\n`;
    stream += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 265 ${headerY + 2} Td (ACCESSION NO) Tj ET\n`;
    stream += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 345 ${headerY + 2} Td (COND) Tj ET\n`;
    stream += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 390 ${headerY + 2} Td (DUE DATE) Tj ET\n`;
    stream += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 465 ${headerY + 2} Td (SIGN / CHECK) Tj ET\n`;

    if (slice.length === 0) {
      stream += 'BT /F1 9 Tf 0.45 0.5 0.55 rg 42 692 Td (No termly textbook loans recorded for this class filter yet.) Tj ET\n';
    } else {
      slice.forEach((loan, idx) => {
        const y = headerY - 24 - idx * 24;
        stream += `0.86 0.89 0.92 RG 0.4 w 36 ${y - 6} 523 24 re S\n`;
        stream += `BT /F1 7.5 Tf 0.35 0.4 0.45 rg 42 ${y + 3} Td (${start + idx + 1}) Tj ET\n`;
        stream += `BT /F3 7.2 Tf 0.1 0.15 0.2 rg 62 ${y + 3} Td (${pdfEscape(loan.borrowerIdentifier.slice(0, 12))}) Tj ET\n`;
        stream += `BT /F1 7.5 Tf 0.08 0.1 0.15 rg 122 ${y + 3} Td (${pdfEscape(loan.borrowerName.slice(0, 27))}) Tj ET\n`;
        stream += `BT /F3 7.2 Tf 0.1 0.15 0.2 rg 265 ${y + 3} Td (${pdfEscape(loan.accessionNumber.slice(0, 16))}) Tj ET\n`;
        stream += `BT /F1 7.2 Tf 0.25 0.3 0.35 rg 345 ${y + 3} Td (${pdfEscape(loan.conditionOut)}) Tj ET\n`;
        stream += `BT /F3 7.2 Tf 0.25 0.3 0.35 rg 390 ${y + 3} Td (${pdfEscape(loan.dueDate)}) Tj ET\n`;
        stream += `0.5 0.55 0.6 RG 0.5 w 465 ${y + 1} m 546 ${y + 1} l S\n`;
      });
    }

    // Footer sign-off
    stream += 'BT /F1 8 Tf 0.35 0.4 0.45 rg 36 52 Td (Issued By (Librarian): _______________________   Class Teacher: _______________________   Date: _____________) Tj ET\n';
    stream += `BT /F1 7 Tf 0.5 0.55 0.6 rg 500 32 Td (Page ${Math.floor(start / rowsPerPage) + 1}) Tj ET\n`;

    pageStreams.push(stream);
  }

  return buildPdfFromStreams(pageStreams);
}
