export interface WacCalculationInput {
  existingQty: number;
  existingUnitCostCents: number;
  receivedQty: number;
  receivedUnitCostCents: number;
}

export interface WacCalculationResult {
  newTotalQty: number;
  newWeightedAvgUnitCostCents: number;
  newTotalValuationCents: number;
}

/**
 * Recomputes Weighted Average Cost (WAC) in integer cents whenever stock is received.
 * Issues and transfers leave `weightedAvgUnitCostCents` unchanged.
 */
export function recalculateWeightedAverageCost(
  input: WacCalculationInput
): WacCalculationResult {
  const existingQty = Math.max(0, input.existingQty);
  const receivedQty = Math.max(0, input.receivedQty);
  const newTotalQty = Number((existingQty + receivedQty).toFixed(3));

  if (newTotalQty <= 0) {
    return {
      newTotalQty: 0,
      newWeightedAvgUnitCostCents: 0,
      newTotalValuationCents: 0,
    };
  }

  const existingValueCents = Math.round(existingQty * input.existingUnitCostCents);
  const receivedValueCents = Math.round(receivedQty * input.receivedUnitCostCents);
  const newTotalValuationCents = existingValueCents + receivedValueCents;
  const newWeightedAvgUnitCostCents = Math.round(newTotalValuationCents / newTotalQty);

  return {
    newTotalQty,
    newWeightedAvgUnitCostCents,
    newTotalValuationCents,
  };
}

export function computeStocktakeVariance(
  systemSnapshotQty: number,
  effectiveCountedQty: number,
  snapshotUnitCostCents: number
): { varianceQty: number; varianceValueCents: number } {
  const varianceQty = Number((effectiveCountedQty - systemSnapshotQty).toFixed(3));
  const varianceValueCents = Math.round(varianceQty * snapshotUnitCostCents);
  return { varianceQty, varianceValueCents };
}
