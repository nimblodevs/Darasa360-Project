import type { InventoryAssetRecord, InventoryStocktakeWithLines } from './inventory.types.ts';

function pdfEscape(text: string): string {
  return text
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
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
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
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
 * Generates a Blind Physical Stocktake Count Sheet PDF.
 * Intentionally HIDES systemSnapshotQty from the counting team to prevent confirmation bias.
 */
export function buildBlindStocktakeSheetPdf(
  schoolName: string,
  stocktake: InventoryStocktakeWithLines
): Buffer {
  const perPage = 22;
  const pages: string[] = [];

  for (let start = 0; start < Math.max(1, stocktake.lines.length); start += perPage) {
    const slice = stocktake.lines.slice(start, start + perPage);
    let s = '';
    s += '0.13 0.55 0.13 rg 36 802 523 4 re f\n';
    s += `BT /F2 13 Tf 0.06 0.1 0.16 rg 36 782 Td (${pdfEscape(schoolName)}) Tj ET\n`;
    s += `BT /F2 10 Tf 0.2 0.25 0.32 rg 36 765 Td (${pdfEscape(`BLIND PHYSICAL COUNT SHEET — ${stocktake.stocktakeNumber}`)}) Tj ET\n`;
    s += `BT /F1 8.5 Tf 0.4 0.45 0.52 rg 36 750 Td (${pdfEscape(`Store: ${stocktake.storeName}   |   System quantities intentionally hidden for independent count`)}) Tj ET\n`;

    const hy = 720;
    s += `0.94 0.96 0.97 rg 36 ${hy - 4} 523 19 re f\n`;
    s += `0.75 0.8 0.85 RG 0.6 w 36 ${hy - 4} 523 19 re S\n`;
    s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 42 ${hy + 2} Td (#) Tj ET\n`;
    s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 64 ${hy + 2} Td (SKU) Tj ET\n`;
    s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 160 ${hy + 2} Td (ITEM DESCRIPTION) Tj ET\n`;
    s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 335 ${hy + 2} Td (UNIT) Tj ET\n`;
    s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 390 ${hy + 2} Td (PHYSICAL COUNT) Tj ET\n`;
    s += `BT /F2 7.5 Tf 0.15 0.2 0.25 rg 475 ${hy + 2} Td (RECOUNT) Tj ET\n`;

    slice.forEach((line, idx) => {
      const y = hy - 25 - idx * 25;
      s += `0.86 0.89 0.92 RG 0.4 w 36 ${y - 6} 523 25 re S\n`;
      s += `BT /F1 7.5 Tf 0.35 0.4 0.45 rg 42 ${y + 3} Td (${start + idx + 1}) Tj ET\n`;
      s += `BT /F3 7.2 Tf 0.1 0.15 0.2 rg 64 ${y + 3} Td (${pdfEscape(line.sku.slice(0, 18))}) Tj ET\n`;
      s += `BT /F1 7.8 Tf 0.08 0.1 0.15 rg 160 ${y + 3} Td (${pdfEscape(line.itemName.slice(0, 34))}) Tj ET\n`;
      s += `BT /F1 7.2 Tf 0.3 0.35 0.4 rg 335 ${y + 3} Td (${pdfEscape(line.unitOfMeasure)}) Tj ET\n`;
      s += `0.7 0.74 0.78 RG 0.5 w 390 ${y - 2} 72 16 re S\n`;
      s += `0.7 0.74 0.78 RG 0.5 w 475 ${y - 2} 72 16 re S\n`;
    });

    s += 'BT /F1 8 Tf 0.35 0.4 0.45 rg 36 52 Td (Counted By: ______________________   Witness: ______________________   Date: _____________) Tj ET\n';
    pages.push(s);
  }

  return buildPdfFromStreams(pages);
}

export function buildAssetTagsPdf(schoolName: string, assets: InventoryAssetRecord[]): Buffer {
  let s = '';
  s += `BT /F2 10 Tf 0.15 0.2 0.25 rg 32 812 Td (${pdfEscape(`${schoolName} — Fixed Asset Register Tags`)}) Tj ET\n`;
  assets.slice(0, 24).forEach((asset, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = 32 + col * 182;
    const y = 788 - (row + 1) * 90;
    s += `0.78 0.82 0.86 RG 0.6 w ${x} ${y} 170 80 re S\n`;
    s += `BT /F2 8 Tf 0.08 0.1 0.15 rg ${x + 8} ${y + 62} Td (${pdfEscape(asset.assetTag)}) Tj ET\n`;
    s += `BT /F1 7 Tf 0.3 0.35 0.4 rg ${x + 8} ${y + 49} Td (${pdfEscape(asset.itemName.slice(0, 30))}) Tj ET\n`;
    s += `BT /F3 6.5 Tf 0.35 0.4 0.45 rg ${x + 8} ${y + 36} Td (${pdfEscape(`S/N: ${asset.serialNumber ?? 'N/A'}`)}) Tj ET\n`;
    s += `BT /F1 6.5 Tf 0.25 0.3 0.35 rg ${x + 8} ${y + 22} Td (${pdfEscape(`Store: ${asset.storeName.slice(0, 26)}`)}) Tj ET\n`;
    s += `BT /F1 6 Tf 0.45 0.5 0.55 rg ${x + 8} ${y + 10} Td (${pdfEscape(`Condition: ${asset.condition}`)}) Tj ET\n`;
  });
  return buildPdfFromStreams([s]);
}
