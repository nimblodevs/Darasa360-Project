import type {
  ProcurementGrnRecord,
  ProcurementLpoLineRecord,
  ProcurementWhtRatePct,
} from './procurement.types.ts';

export interface ThreeWayMatchLineInput {
  lpoLineId: string;
  invoicedQty: number;
  invoicedUnitPriceCents: number;
}

export interface ThreeWayMatchInput {
  lpoLines: ProcurementLpoLineRecord[];
  grnsForLpo: ProcurementGrnRecord[];
  invoiceLines: ThreeWayMatchLineInput[];
  invoiceSubtotalCents: number;
  invoiceVatCents: number;
  withholdingTaxRatePct: ProcurementWhtRatePct;
  toleranceCents?: number;
}

export interface ThreeWayMatchResult {
  matched: boolean;
  variances: string[];
  expectedSubtotalCents: number;
  expectedVatCents: number;
  invoiceSubtotalCents: number;
  invoiceVatCents: number;
  grossTotalCents: number;
  withholdingTaxRatePct: ProcurementWhtRatePct;
  withholdingTaxCents: number;
  netPayableCents: number;
}

/**
 * Pure Three-Way Match Engine (LPO <-> Accepted GRN <-> KRA eTIMS Invoice).
 * Verifies quantity <= accepted GRN qty and unit price <= LPO contracted price
 * within configurable tolerance (default 0 cents), then calculates Kenyan WHT.
 */
export function evaluateThreeWayMatch(input: ThreeWayMatchInput): ThreeWayMatchResult {
  const toleranceCents = Math.max(0, Math.round(input.toleranceCents ?? 0));
  const variances: string[] = [];

  const acceptedQtyByLpoLine = new Map<string, number>();
  for (const grn of input.grnsForLpo) {
    for (const gl of grn.lines) {
      acceptedQtyByLpoLine.set(
        gl.lpoLineId,
        Number(((acceptedQtyByLpoLine.get(gl.lpoLineId) ?? 0) + gl.quantityAccepted).toFixed(3))
      );
    }
  }

  let expectedSubtotalCents = 0;
  let expectedVatCents = 0;

  if (input.invoiceLines.length > 0) {
    for (const invLine of input.invoiceLines) {
      const lpoLine = input.lpoLines.find((l) => l.id === invLine.lpoLineId);
      if (!lpoLine) {
        variances.push(`Invoice references unknown LPO line ${invLine.lpoLineId}.`);
        continue;
      }
      const grnAccepted = acceptedQtyByLpoLine.get(lpoLine.id) ?? 0;
      if (invLine.invoicedQty > grnAccepted) {
        variances.push(
          `${lpoLine.description}: invoiced qty (${invLine.invoicedQty}) exceeds GRN accepted qty (${grnAccepted}).`
        );
      }
      if (invLine.invoicedQty > lpoLine.quantityOrdered) {
        variances.push(
          `${lpoLine.description}: invoiced qty (${invLine.invoicedQty}) exceeds LPO ordered qty (${lpoLine.quantityOrdered}).`
        );
      }
      const priceDiff = invLine.invoicedUnitPriceCents - lpoLine.unitPriceCents;
      if (priceDiff > toleranceCents) {
        variances.push(
          `${lpoLine.description}: invoiced unit price (KES ${(invLine.invoicedUnitPriceCents / 100).toFixed(2)}) exceeds LPO price (KES ${(lpoLine.unitPriceCents / 100).toFixed(2)}) by KES ${(priceDiff / 100).toFixed(2)}.`
        );
      }
      const lineSub = Math.round(invLine.invoicedQty * lpoLine.unitPriceCents);
      const lineVat = Math.round((lineSub * lpoLine.vatRatePct) / 100);
      expectedSubtotalCents += lineSub;
      expectedVatCents += lineVat;
    }
  } else {
    // Summary-level match against cumulative accepted GRN value
    for (const lpoLine of input.lpoLines) {
      const grnAccepted = acceptedQtyByLpoLine.get(lpoLine.id) ?? 0;
      const lineSub = Math.round(grnAccepted * lpoLine.unitPriceCents);
      const lineVat = Math.round((lineSub * lpoLine.vatRatePct) / 100);
      expectedSubtotalCents += lineSub;
      expectedVatCents += lineVat;
    }
  }

  if (expectedSubtotalCents <= 0) {
    variances.push('No accepted Goods Received Note (GRN) quantity exists for this LPO yet.');
  }

  const subDiff = input.invoiceSubtotalCents - expectedSubtotalCents;
  if (expectedSubtotalCents > 0 && subDiff > toleranceCents) {
    variances.push(
      `Invoice subtotal (KES ${(input.invoiceSubtotalCents / 100).toFixed(2)}) exceeds matched GRN/LPO subtotal (KES ${(expectedSubtotalCents / 100).toFixed(2)}) by KES ${(subDiff / 100).toFixed(2)}.`
    );
  }

  const vatDiff = input.invoiceVatCents - expectedVatCents;
  if (expectedSubtotalCents > 0 && vatDiff > Math.max(toleranceCents, 100)) {
    variances.push(
      `Invoice VAT (KES ${(input.invoiceVatCents / 100).toFixed(2)}) exceeds expected VAT (KES ${(expectedVatCents / 100).toFixed(2)}).`
    );
  }

  const grossTotalCents = input.invoiceSubtotalCents + input.invoiceVatCents;
  const withholdingTaxCents = Math.round(
    (input.invoiceSubtotalCents * input.withholdingTaxRatePct) / 100
  );
  const netPayableCents = Math.max(0, grossTotalCents - withholdingTaxCents);

  return {
    matched: variances.length === 0,
    variances,
    expectedSubtotalCents,
    expectedVatCents,
    invoiceSubtotalCents: input.invoiceSubtotalCents,
    invoiceVatCents: input.invoiceVatCents,
    grossTotalCents,
    withholdingTaxRatePct: input.withholdingTaxRatePct,
    withholdingTaxCents,
    netPayableCents,
  };
}
