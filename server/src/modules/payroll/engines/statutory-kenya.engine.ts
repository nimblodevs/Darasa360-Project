import type { KenyaStatutoryRateConfig } from '../payroll.types.ts';

/**
 * Verified Kenyan 2026 Statutory Configuration:
 * - NSSF Year 4 (effective Feb 1, 2026): 6% Tier I (KES 9,000) + 6% Tier II (KES 9,001–108,000), max KES 6,480 each
 * - SHIF/SHA: 2.75% of gross pay, min KES 300/mo, pre-tax deduction
 * - Affordable Housing Levy (AHL): 1.5% employee + 1.5% employer, pre-tax deduction
 * - Tax Laws (Amendment) Act 2024 caps:
 *     * Combined NSSF + RBA Pension: lowest of actual, 30% of pensionable pay, or KES 30,000/mo
 *     * Post-Retirement Medical Fund: up to KES 15,000/mo
 *     * Owner-occupier mortgage interest: up to KES 30,000/mo
 *     * Standalone SHIF/AHL tax reliefs repealed (now pre-tax allowable deductions)
 * - PAYE 2026 bands: 10% (24k), 25% (8,333), 30% (467,667), 32.5% (300k), 35% (>800k)
 * - Personal relief: KES 2,400/mo (residents only); Insurance relief: 15% up to KES 5,000/mo
 * - NITA Levy: KES 50/employee/month (employer only)
 */
export const KENYA_2026_STATUTORY_CONFIG: KenyaStatutoryRateConfig = {
  id: 'default-kenya-2026',
  schoolId: null,
  label: 'Kenya Statutory Rates 2026 (NSSF Year 4)',
  effectiveFrom: '2026-02-01',
  nssf: {
    tier1LimitCents: 900_000, // KES 9,000
    tier2LimitCents: 10_800_000, // KES 108,000
    employeeRateBps: 600, // 6.00%
    employerRateBps: 600, // 6.00%
    effectiveFrom: '2026-02-01',
  },
  shif: {
    employeeRateBps: 275, // 2.75%
    minimumCents: 30_000, // KES 300
    effectiveFrom: '2024-10-01',
  },
  housingLevy: {
    employeeRateBps: 150, // 1.50%
    employerRateBps: 150, // 1.50%
    effectiveFrom: '2024-03-19',
  },
  paye: {
    bands: [
      { bandWidthCents: 2_400_000, rateBps: 1000 }, // First KES 24,000 @ 10%
      { bandWidthCents: 833_300, rateBps: 2500 }, // Next KES 8,333 @ 25%
      { bandWidthCents: 46_766_700, rateBps: 3000 }, // Next KES 467,667 (up to 500k) @ 30%
      { bandWidthCents: 30_000_000, rateBps: 3250 }, // Next KES 300,000 (up to 800k) @ 32.5%
      { bandWidthCents: null, rateBps: 3500 }, // Above KES 800,000 @ 35%
    ],
    effectiveFrom: '2023-07-01',
    reliefsEffectiveFrom: '2024-12-27',
    monthlyPersonalReliefCents: 240_000, // KES 2,400
    insuranceReliefRateBps: 1500, // 15%
    maxMonthlyInsuranceReliefCents: 500_000, // KES 5,000
    maxAllowablePensionCents: 3_000_000, // KES 30,000
    maxPensionPercentBps: 3000, // 30%
    maxPostRetirementMedicalFundCents: 1_500_000, // KES 15,000
    maxAllowableMortgageInterestCents: 3_000_000, // KES 30,000
    disabilityExemptionCents: 15_000_000, // KES 150,000
  },
  nitaEmployerLevyCents: 5_000, // KES 50
  nitaEffectiveFrom: '2024-01-01',
  rtgsThresholdCents: 100_000_000, // KES 1,000,000
  rtgsEffectiveFrom: '2024-01-01',
  createdAt: '2026-02-01T00:00:00.000Z',
};

export interface StatutoryCalculationInput {
  grossPayCents: number;
  pensionablePayCents?: number;
  nonCashBenefitsCents?: number;
  nssfTier1Only?: boolean;
  isResident?: boolean;
  isPrimaryEmployee?: boolean;
  staffEmployerType?: 'BOM' | 'TSC_SECONDED';
  secondaryFlatPayeRateBps?: number | null;
  hasDisabilityExemption?: boolean;
  voluntaryPensionCents?: number;
  employerRbaMatchCents?: number;
  postRetirementMedicalFundCents?: number;
  mortgageInterestCents?: number;
  qualifyingInsurancePremiumCents?: number;
  helbDeductionCents?: number;
  saccoDeductionCents?: number;
  advanceRecoveryCents?: number;
  otherPostTaxDeductionsCents?: number;
}

export interface StatutoryCalculationBreakdown {
  grossPayCents: number;
  pensionablePayCents: number;
  nssfTier1EmployeeCents: number;
  nssfTier2EmployeeCents: number;
  nssfTotalEmployeeCents: number;
  nssfTier1EmployerCents: number;
  nssfTier2EmployerCents: number;
  nssfTotalEmployerCents: number;
  shifEmployeeCents: number;
  housingLevyEmployeeCents: number;
  housingLevyEmployerCents: number;
  voluntaryPensionCents: number;
  employerRbaMatchCents: number;
  excessEmployerPensionBenefitCents: number;
  allowablePensionCents: number;
  postRetirementMedicalFundCents: number;
  allowableMedicalFundCents: number;
  mortgageInterestCents: number;
  allowableMortgageInterestCents: number;
  disabilityExemptionAppliedCents: number;
  allowableDeductionsCents: number;
  taxableIncomeCents: number;
  grossPayeCents: number;
  personalReliefCents: number;
  insuranceReliefCents: number;
  netPayeCents: number;
  helbDeductionCents: number;
  saccoDeductionCents: number;
  advanceRecoveryCents: number;
  otherPostTaxDeductionsCents: number;
  totalStatutoryDeductionsCents: number;
  totalDeductionsCents: number;
  netPayCents: number;
  nitaEmployerLevyCents: number;
  totalEmployerContributionsCents: number;
  totalCostToCompanyCents: number;
}

function applyBps(amountCents: number, bps: number): number {
  if (amountCents <= 0 || bps <= 0) return 0;
  return Math.round((amountCents * bps) / 10_000);
}

/**
 * Pure, deterministic integer-cent Kenyan 2026 payroll & PAYE calculation engine.
 */
export function calculateKenyaPayroll(
  input: StatutoryCalculationInput,
  config: KenyaStatutoryRateConfig = KENYA_2026_STATUTORY_CONFIG
): StatutoryCalculationBreakdown {
  const grossPayCents = Math.max(0, Math.round(input.grossPayCents));
  const nonCashBenefitsCents = Math.max(0, Math.round(input.nonCashBenefitsCents ?? 0));
  const pensionablePayCents = Math.max(
    0,
    Math.round(input.pensionablePayCents ?? grossPayCents)
  );

  // 1. NSSF (Year 4: Tier I up to 9k, Tier II 9k–108k)
  const tier1Earnings = Math.min(pensionablePayCents, config.nssf.tier1LimitCents);
  const tier2Earnings = input.nssfTier1Only
    ? 0
    : Math.max(
        0,
        Math.min(pensionablePayCents, config.nssf.tier2LimitCents) - config.nssf.tier1LimitCents
      );

  const nssfTier1EmployeeCents = applyBps(tier1Earnings, config.nssf.employeeRateBps);
  const nssfTier2EmployeeCents = applyBps(tier2Earnings, config.nssf.employeeRateBps);
  const nssfTotalEmployeeCents = nssfTier1EmployeeCents + nssfTier2EmployeeCents;

  const nssfTier1EmployerCents = applyBps(tier1Earnings, config.nssf.employerRateBps);
  const nssfTier2EmployerCents = applyBps(tier2Earnings, config.nssf.employerRateBps);
  const nssfTotalEmployerCents = nssfTier1EmployerCents + nssfTier2EmployerCents;

  // 2. SHIF / SHA (2.75%, minimum KES 300 when gross > 0)
  const rawShif = applyBps(grossPayCents, config.shif.employeeRateBps);
  const shifEmployeeCents =
    grossPayCents > 0 ? Math.max(config.shif.minimumCents, rawShif) : 0;

  // 3. Affordable Housing Levy (1.5% employee + 1.5% employer)
  const housingLevyEmployeeCents = applyBps(grossPayCents, config.housingLevy.employeeRateBps);
  const housingLevyEmployerCents = applyBps(grossPayCents, config.housingLevy.employerRateBps);

  // 4. Pre-tax allowable deductions (Tax Laws Amendment Act 2024)
  // Combined NSSF + voluntary RBA pension capped at lowest of actual, 30% pensionable pay, or KES 30,000/mo
  const voluntaryPensionCents = Math.max(0, Math.round(input.voluntaryPensionCents ?? 0));
  const employerRbaMatchCents = Math.max(0, Math.round(input.employerRbaMatchCents ?? 0));
  const actualCombinedPension = nssfTotalEmployeeCents + voluntaryPensionCents;
  const pctPensionCap = applyBps(pensionablePayCents, config.paye.maxPensionPercentBps);
  const maxCombinedPensionCap = Math.min(pctPensionCap, config.paye.maxAllowablePensionCents);
  const allowablePensionCents = Math.min(actualCombinedPension, maxCombinedPensionCap);

  // Employer RBA matching contributions exceeding remaining combined KES 30,000 / 30% cap are a taxable benefit
  const remainingEmployerExemptCap = Math.max(0, maxCombinedPensionCap - actualCombinedPension);
  const excessEmployerPensionBenefitCents =
    grossPayCents > 0 && employerRbaMatchCents > 0
      ? Math.max(0, employerRbaMatchCents - remainingEmployerExemptCap)
      : 0;
  const totalTaxableBaseCents = grossPayCents + nonCashBenefitsCents + excessEmployerPensionBenefitCents;

  // Post-Retirement Medical Fund (up to KES 15,000/mo)
  const postRetirementMedicalFundCents = Math.max(
    0,
    Math.round(input.postRetirementMedicalFundCents ?? 0)
  );
  const allowableMedicalFundCents = Math.min(
    postRetirementMedicalFundCents,
    config.paye.maxPostRetirementMedicalFundCents
  );

  // Owner-occupier mortgage interest (up to KES 30,000/mo)
  const mortgageInterestCents = Math.max(0, Math.round(input.mortgageInterestCents ?? 0));
  const allowableMortgageInterestCents = Math.min(
    mortgageInterestCents,
    config.paye.maxAllowableMortgageInterestCents
  );

  // NCPWD Disability Exemption (first KES 150,000/mo)
  const disabilityExemptionAppliedCents = input.hasDisabilityExemption
    ? Math.min(totalTaxableBaseCents, config.paye.disabilityExemptionCents)
    : 0;

  const allowableDeductionsCents =
    allowablePensionCents +
    shifEmployeeCents +
    housingLevyEmployeeCents +
    allowableMedicalFundCents +
    allowableMortgageInterestCents +
    disabilityExemptionAppliedCents;

  const taxableIncomeCents = Math.max(0, totalTaxableBaseCents - allowableDeductionsCents);

  // 5. PAYE computation
  // For primary employment (default), use graduated Kenyan PAYE bands.
  // For secondary employment (e.g. TSC-seconded teachers receiving school top-up/remedial/duty allowances),
  // suppress personal relief and optionally apply a flat marginal PAYE rate so basic-salary lower bands are not duplicated.
  const isPrimaryEmployee = input.isPrimaryEmployee !== false;
  const secondaryRateBps =
    !isPrimaryEmployee &&
    typeof input.secondaryFlatPayeRateBps === 'number' &&
    input.secondaryFlatPayeRateBps >= 0 &&
    input.secondaryFlatPayeRateBps <= 10_000
      ? Math.round(input.secondaryFlatPayeRateBps)
      : null;

  let grossPayeCents = 0;
  if (secondaryRateBps !== null) {
    grossPayeCents = applyBps(taxableIncomeCents, secondaryRateBps);
  } else {
    let remaining = taxableIncomeCents;
    for (const band of config.paye.bands) {
      if (remaining <= 0) break;
      const slice = band.bandWidthCents === null ? remaining : Math.min(remaining, band.bandWidthCents);
      grossPayeCents += applyBps(slice, band.rateBps);
      remaining -= slice;
    }
  }

  // Personal relief (primary residents only) + Insurance relief (15%, max KES 5,000/mo)
  const isResident = input.isResident !== false;
  const personalReliefCents =
    grossPayCents > 0 && isResident && isPrimaryEmployee ? config.paye.monthlyPersonalReliefCents : 0;
  const rawInsuranceRelief = applyBps(
    Math.max(0, Math.round(input.qualifyingInsurancePremiumCents ?? 0)),
    config.paye.insuranceReliefRateBps
  );
  const insuranceReliefCents =
    grossPayCents > 0 ? Math.min(rawInsuranceRelief, config.paye.maxMonthlyInsuranceReliefCents) : 0;

  const netPayeCents = Math.max(0, grossPayeCents - personalReliefCents - insuranceReliefCents);

  // 6. Post-tax deductions & Net Pay
  const helbDeductionCents = Math.max(0, Math.round(input.helbDeductionCents ?? 0));
  const saccoDeductionCents = Math.max(0, Math.round(input.saccoDeductionCents ?? 0));
  const advanceRecoveryCents = Math.max(0, Math.round(input.advanceRecoveryCents ?? 0));
  const otherPostTaxDeductionsCents = Math.max(0, Math.round(input.otherPostTaxDeductionsCents ?? 0));

  const totalStatutoryDeductionsCents =
    nssfTotalEmployeeCents + shifEmployeeCents + housingLevyEmployeeCents + netPayeCents;

  const totalDeductionsCents =
    totalStatutoryDeductionsCents +
    voluntaryPensionCents +
    postRetirementMedicalFundCents +
    helbDeductionCents +
    saccoDeductionCents +
    advanceRecoveryCents +
    otherPostTaxDeductionsCents;

  const netPayCents = grossPayCents - totalDeductionsCents;

  // 7. Employer Levies & Cost-to-Company
  const nitaEmployerLevyCents = grossPayCents > 0 ? config.nitaEmployerLevyCents : 0;
  const totalEmployerContributionsCents =
    nssfTotalEmployerCents +
    housingLevyEmployerCents +
    employerRbaMatchCents +
    nitaEmployerLevyCents;
  const totalCostToCompanyCents = grossPayCents + totalEmployerContributionsCents;

  return {
    grossPayCents,
    pensionablePayCents,
    nssfTier1EmployeeCents,
    nssfTier2EmployeeCents,
    nssfTotalEmployeeCents,
    nssfTier1EmployerCents,
    nssfTier2EmployerCents,
    nssfTotalEmployerCents,
    shifEmployeeCents,
    housingLevyEmployeeCents,
    housingLevyEmployerCents,
    voluntaryPensionCents,
    employerRbaMatchCents,
    excessEmployerPensionBenefitCents,
    allowablePensionCents,
    postRetirementMedicalFundCents,
    allowableMedicalFundCents,
    mortgageInterestCents,
    allowableMortgageInterestCents,
    disabilityExemptionAppliedCents,
    allowableDeductionsCents,
    taxableIncomeCents,
    grossPayeCents,
    personalReliefCents,
    insuranceReliefCents,
    netPayeCents,
    helbDeductionCents,
    saccoDeductionCents,
    advanceRecoveryCents,
    otherPostTaxDeductionsCents,
    totalStatutoryDeductionsCents,
    totalDeductionsCents,
    netPayCents,
    nitaEmployerLevyCents,
    totalEmployerContributionsCents,
    totalCostToCompanyCents,
  };
}
