import type {
  ProcurementLpoWithLines,
  ProcurementVendorRecord,
} from './procurement.types.ts';

function pdfEscape(text: string): string {
  return text
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function fmtKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function buildPdfFromStreams(pageStreams: string[]): Buffer {
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };
  const catalogId = addObj('');
  const pagesId = addObj('');
  const f1 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const f2 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const f3 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');
  const pageIds: number[] = [];
  for (const stream of pageStreams) {
    const buf = Buffer.from(stream, 'utf8');
    const cId = addObj(`<< /Length ${buf.length} >>\nstream\n${stream}\nendstream`);
    pageIds.push(
      addObj(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >> >> /Contents ${cId} 0 R >>`
      )
    );
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${i + 1} obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

/**
 * Generates a tamper-evident pure-TS PDF Local Purchase Order (LPO) with
 * deterministic vector verification bars derived from its SHA-256 hash.
 */
export function buildLpoPdf(
  schoolName: string,
  lpo: ProcurementLpoWithLines,
  vendor: ProcurementVendorRecord | undefined
): Buffer {
  let s = '';
  // Accent header strip (#228B22)
  s += '0.13 0.55 0.13 rg 36 802 523 4 re f\n';
  s += `BT /F2 14 Tf 0.06 0.1 0.16 rg 36 780 Td (${pdfEscape(schoolName)}) Tj ET\n`;
  s += `BT /F2 11 Tf 0.13 0.48 0.13 rg 36 762 Td (${pdfEscape('LOCAL PURCHASE ORDER (LPO)')}) Tj ET\n`;
  s += `BT /F2 10 Tf 0.08 0.12 0.18 rg 390 780 Td (${pdfEscape(lpo.lpoNumber)}) Tj ET\n`;
  s += `BT /F1 8 Tf 0.35 0.4 0.45 rg 390 766 Td (${pdfEscape(`Status: ${lpo.status}`)}) Tj ET\n`;
  s += `BT /F1 8 Tf 0.35 0.4 0.45 rg 390 754 Td (${pdfEscape(`Delivery Due: ${lpo.expectedDeliveryDate}`)}) Tj ET\n`;

  // Supplier & Votehead info boxes
  s += '0.96 0.97 0.98 rg 36 680 265 62 re f\n';
  s += '0.82 0.85 0.89 RG 0.5 w 36 680 265 62 re S\n';
  s += 'BT /F2 7.5 Tf 0.35 0.4 0.45 rg 46 728 Td (SUPPLIER / VENDOR) Tj ET\n';
  s += `BT /F2 9 Tf 0.06 0.1 0.16 rg 46 714 Td (${pdfEscape(lpo.vendorName.slice(0, 42))}) Tj ET\n`;
  s += `BT /F3 7.5 Tf 0.25 0.3 0.35 rg 46 701 Td (${pdfEscape(`KRA PIN: ${lpo.vendorKraPin}`)}) Tj ET\n`;
  s += `BT /F1 7.5 Tf 0.35 0.4 0.45 rg 46 689 Td (${pdfEscape(`eTIMS: ${vendor?.isEtimsRegistered ? 'Registered' : 'Pending'}  |  Phone: ${vendor?.phone ?? 'N/A'}`)}) Tj ET\n`;

  s += '0.96 0.97 0.98 rg 312 680 247 62 re f\n';
  s += '0.82 0.85 0.89 RG 0.5 w 312 680 247 62 re S\n';
  s += 'BT /F2 7.5 Tf 0.35 0.4 0.45 rg 322 728 Td (BUDGET & CONTROL) Tj ET\n';
  s += `BT /F2 9 Tf 0.06 0.1 0.16 rg 322 714 Td (${pdfEscape(`Votehead: ${lpo.voteheadCode}`)}) Tj ET\n`;
  s += `BT /F1 7.5 Tf 0.25 0.3 0.35 rg 322 701 Td (${pdfEscape(`Type: ${lpo.isStockOrder ? 'Stock Receipt (GRN -> Inventory)' : 'Direct Service / Expense'}`)}) Tj ET\n`;
  s += `BT /F1 7.5 Tf 0.35 0.4 0.45 rg 322 689 Td (${pdfEscape(`GL Account: ${lpo.isStockOrder ? '1310' : lpo.expenseAccountCode}`)}) Tj ET\n`;

  // Line items header
  const hy = 648;
  s += `0.94 0.96 0.97 rg 36 ${hy - 4} 523 20 re f\n`;
  s += `0.75 0.8 0.85 RG 0.6 w 36 ${hy - 4} 523 20 re S\n`;
  s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 44 ${hy + 3} Td (#) Tj ET\n`;
  s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 64 ${hy + 3} Td (ITEM DESCRIPTION) Tj ET\n`;
  s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 268 ${hy + 3} Td (UNIT) Tj ET\n`;
  s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 320 ${hy + 3} Td (QTY) Tj ET\n`;
  s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 370 ${hy + 3} Td (UNIT PRICE) Tj ET\n`;
  s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 438 ${hy + 3} Td (VAT %) Tj ET\n`;
  s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 480 ${hy + 3} Td (LINE TOTAL) Tj ET\n`;

  let y = hy - 22;
  lpo.lines.slice(0, 14).forEach((line, idx) => {
    s += `0.86 0.89 0.92 RG 0.4 w 36 ${y - 6} 523 22 re S\n`;
    s += `BT /F1 7.5 Tf 0.35 0.4 0.45 rg 44 ${y + 2} Td (${idx + 1}) Tj ET\n`;
    s += `BT /F1 7.8 Tf 0.08 0.1 0.15 rg 64 ${y + 2} Td (${pdfEscape(line.description.slice(0, 38))}) Tj ET\n`;
    s += `BT /F1 7.2 Tf 0.3 0.35 0.4 rg 268 ${y + 2} Td (${pdfEscape(line.unitOfMeasure)}) Tj ET\n`;
    s += `BT /F3 7.5 Tf 0.1 0.15 0.2 rg 320 ${y + 2} Td (${line.quantityOrdered}) Tj ET\n`;
    s += `BT /F3 7.5 Tf 0.1 0.15 0.2 rg 365 ${y + 2} Td (${pdfEscape(fmtKes(line.unitPriceCents))}) Tj ET\n`;
    s += `BT /F3 7.5 Tf 0.3 0.35 0.4 rg 442 ${y + 2} Td (${line.vatRatePct}%) Tj ET\n`;
    s += `BT /F3 7.5 Tf 0.06 0.1 0.16 rg 476 ${y + 2} Td (${pdfEscape(fmtKes(line.lineTotalCents))}) Tj ET\n`;
    y -= 22;
  });

  // Totals block
  const ty = Math.max(200, y - 16);
  s += `0.97 0.98 0.99 rg 355 ${ty - 52} 204 62 re f\n`;
  s += `0.78 0.82 0.86 RG 0.6 w 355 ${ty - 52} 204 62 re S\n`;
  s += `BT /F1 8 Tf 0.3 0.35 0.4 rg 366 ${ty - 4} Td (Subtotal:) Tj ET\n`;
  s += `BT /F3 8 Tf 0.1 0.15 0.2 rg 455 ${ty - 4} Td (${pdfEscape(fmtKes(lpo.subtotalCents))}) Tj ET\n`;
  s += `BT /F1 8 Tf 0.3 0.35 0.4 rg 366 ${ty - 21} Td (VAT (16%):) Tj ET\n`;
  s += `BT /F3 8 Tf 0.1 0.15 0.2 rg 455 ${ty - 21} Td (${pdfEscape(fmtKes(lpo.vatCents))}) Tj ET\n`;
  s += `BT /F2 9 Tf 0.06 0.1 0.16 rg 366 ${ty - 40} Td (GRAND TOTAL:) Tj ET\n`;
  s += `BT /F2 9 Tf 0.13 0.48 0.13 rg 450 ${ty - 40} Td (${pdfEscape(fmtKes(lpo.totalCents))}) Tj ET\n`;

  // Terms
  if (lpo.termsAndConditions) {
    s += `BT /F2 7.5 Tf 0.3 0.35 0.4 rg 36 ${ty - 4} Td (TERMS & DELIVERY INSTRUCTIONS) Tj ET\n`;
    s += `BT /F1 7.2 Tf 0.25 0.3 0.35 rg 36 ${ty - 18} Td (${pdfEscape(lpo.termsAndConditions.slice(0, 72))}) Tj ET\n`;
    if (lpo.termsAndConditions.length > 72) {
      s += `BT /F1 7.2 Tf 0.25 0.3 0.35 rg 36 ${ty - 30} Td (${pdfEscape(lpo.termsAndConditions.slice(72, 144))}) Tj ET\n`;
    }
  }

  // Tamper-evident verification bar code strip
  const hash = lpo.verificationHash ?? 'DRAFT-UNVERIFIED';
  s += '0.96 0.97 0.98 rg 36 92 523 68 re f\n';
  s += '0.78 0.82 0.86 RG 0.5 w 36 92 523 68 re S\n';
  s += 'BT /F2 7.5 Tf 0.13 0.48 0.13 rg 46 144 Td (AUTHENTICITY VERIFICATION — DARASA360 PROCUREMENT CONTROL) Tj ET\n';
  s += `BT /F3 7 Tf 0.2 0.25 0.3 rg 46 130 Td (${pdfEscape(`SHA-256: ${hash}`)}) Tj ET\n`;
  s += `BT /F1 7 Tf 0.35 0.4 0.45 rg 46 116 Td (${pdfEscape(`Verify online at /verify-lpo/${hash.slice(0, 32)}...`)}) Tj ET\n`;
  s += 'BT /F1 6.8 Tf 0.4 0.45 0.5 rg 46 102 Td (Invoices MUST include valid KRA eTIMS control unit number and reference this LPO number.) Tj ET\n';

  // Deterministic vector barcode bars from hash
  let bx = 430;
  for (let i = 0; i < Math.min(36, hash.length); i += 1) {
    const code = hash.charCodeAt(i);
    const barW = (code % 3 === 0 ? 2 : 1) * 1.1;
    if (code % 2 === 0) {
      s += `0.08 0.12 0.18 rg ${bx.toFixed(1)} 104 ${barW.toFixed(1)} 36 re f\n`;
    }
    bx += barW + 1.4;
  }

  // Sign-off footer
  s += 'BT /F1 7.8 Tf 0.35 0.4 0.45 rg 36 56 Td (Prepared By: _____________________   Approved By (Principal/BoM): _____________________   Stamp/Date: ___________) Tj ET\n';
  return buildPdfFromStreams([s]);
}
