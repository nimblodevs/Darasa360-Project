import crypto from 'node:crypto';
import { generateUuid } from './crypto.ts';
import type { DarasaDatabase } from './db.ts';
import {
  createEmptyInventoryState,
  type InventoryStoreState,
} from '../modules/inventory/index.ts';
import {
  createEmptyProcurementState,
  type ProcurementStoreState,
} from '../modules/procurement/index.ts';

function addDaysYmd(offsetDays: number): string {
  const dt = new Date(Date.now() + offsetDays * 86_400_000);
  return dt.toISOString().slice(0, 10);
}

export function seedSupplyChainDataIfEmpty(db: DarasaDatabase): void {
  const tables = db.tables as typeof db.tables & {
    inventory?: InventoryStoreState;
    procurement?: ProcurementStoreState;
  };
  if (!tables.inventory) tables.inventory = createEmptyInventoryState();
  if (!tables.procurement) tables.procurement = createEmptyProcurementState();

  const now = new Date();
  const nowIso = now.toISOString();
  const today = nowIso.slice(0, 10);
  const year = now.getUTCFullYear();

  let inventoryChanged = false;
  let procurementChanged = false;

  for (const school of db.tables.schools) {
    if (school.deletedAt !== null) continue;
    const campuses = db.tables.campuses.filter(
      (c) => c.schoolId === school.id && c.deletedAt === null
    );
    const primaryCampus = campuses[0];
    if (!primaryCampus) continue;
    const secondaryCampus = campuses[1] ?? primaryCampus;
    const staff = db.tables.staffProfiles.filter((s) => s.schoolId === school.id);
    const storekeeper = staff[0] ?? null;
    const teacher = staff[1] ?? staff[0] ?? null;
    const adminUser =
      db.tables.users.find((u) => u.isPlatformAdmin && u.deletedAt === null) ??
      db.tables.users.find((u) => u.deletedAt === null);
    const actorId = adminUser?.id ?? 'seed-admin';

    // 1. Inventory seed
    if (!tables.inventory.stores.some((s) => s.schoolId === school.id)) {
      const mainStoreId = generateUuid();
      const kitchenStoreId = generateUuid();
      const labStoreId = generateUuid();
      const branchStoreId = secondaryCampus.id !== primaryCampus.id ? generateUuid() : kitchenStoreId;

      tables.inventory.stores.push(
        {
          id: mainStoreId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: primaryCampus.id,
          code: 'STR-MAIN',
          name: 'Central Main Store',
          storeType: 'MAIN_STORE',
          custodianStaffId: storekeeper?.id ?? null,
          custodianName: storekeeper?.fullName ?? 'Samuel Otieno',
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: kitchenStoreId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: primaryCampus.id,
          code: 'STR-KTCH',
          name: 'Boarding Catering & Kitchen Store',
          storeType: 'CATERING_KITCHEN',
          custodianStaffId: teacher?.id ?? null,
          custodianName: teacher?.fullName ?? 'Beatrice Njeri',
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: labStoreId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: primaryCampus.id,
          code: 'STR-LAB',
          name: 'Chemistry & Biology Prep Store',
          storeType: 'SCIENCE_LAB',
          custodianStaffId: teacher?.id ?? null,
          custodianName: teacher?.fullName ?? 'David Kiprop',
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );

      if (secondaryCampus.id !== primaryCampus.id) {
        tables.inventory.stores.push({
          id: branchStoreId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: secondaryCampus.id,
          code: 'STR-BRN',
          name: `${secondaryCampus.name} Store`,
          storeType: 'MAIN_STORE',
          custodianStaffId: null,
          custodianName: 'Branch Storekeeper',
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      const riceId = generateUuid();
      const oilId = generateUuid();
      const acidId = generateUuid();
      const paperId = generateUuid();
      const laptopId = generateUuid();
      const microscopeId = generateUuid();

      tables.inventory.items.push(
        {
          id: riceId,
          organizationId: school.organizationId,
          schoolId: school.id,
          sku: 'FOOD-RICE-50',
          name: 'Pishori Rice (50kg Bag)',
          category: 'CATERING_FOOD',
          trackingMode: 'CONSUMABLE_QUANTITY',
          unitOfMeasure: 'BAG',
          reorderLevel: 15,
          minStockLevel: 8,
          glAssetAccountCode: '1310',
          glExpenseAccountCode: '5310',
          description: 'Mwea Grade 1 boarding dining hall rice.',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: oilId,
          organizationId: school.organizationId,
          schoolId: school.id,
          sku: 'FOOD-OIL-20L',
          name: 'Vegetable Cooking Oil (20L Jerrycan)',
          category: 'CATERING_FOOD',
          trackingMode: 'BATCH_EXPIRY',
          unitOfMeasure: 'JERRYCAN',
          reorderLevel: 10,
          minStockLevel: 5,
          glAssetAccountCode: '1310',
          glExpenseAccountCode: '5310',
          description: 'Fortified vegetable cooking oil — track FEFO expiry.',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: acidId,
          organizationId: school.organizationId,
          schoolId: school.id,
          sku: 'LAB-H2SO4-2L',
          name: 'Sulphuric Acid 98% AR (2.5L Winchester)',
          category: 'LAB_CHEMICALS',
          trackingMode: 'BATCH_EXPIRY',
          unitOfMeasure: 'BOTTLE',
          reorderLevel: 4,
          minStockLevel: 2,
          glAssetAccountCode: '1310',
          glExpenseAccountCode: '5320',
          description: 'KCSE Chemistry practical reagent.',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: paperId,
          organizationId: school.organizationId,
          schoolId: school.id,
          sku: 'STAT-A4-80GSM',
          name: 'A4 Photocopy Paper 80gsm (Box of 5 Reams)',
          category: 'STATIONERY',
          trackingMode: 'CONSUMABLE_QUANTITY',
          unitOfMeasure: 'BOX',
          reorderLevel: 20,
          minStockLevel: 10,
          glAssetAccountCode: '1310',
          glExpenseAccountCode: '5320',
          description: 'Exam printing and staffroom photocopy paper.',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: laptopId,
          organizationId: school.organizationId,
          schoolId: school.id,
          sku: 'ICT-DELL-5420',
          name: 'Dell Latitude 5420 Laptop',
          category: 'ICT_EQUIPMENT',
          trackingMode: 'SERIALIZED_ASSET',
          unitOfMeasure: 'UNIT',
          reorderLevel: 2,
          minStockLevel: 1,
          glAssetAccountCode: '1310',
          glExpenseAccountCode: '5320',
          description: 'Staff teaching & administration laptop.',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: microscopeId,
          organizationId: school.organizationId,
          schoolId: school.id,
          sku: 'LAB-MICRO-01',
          name: 'Compound Optical Microscope',
          category: 'ICT_EQUIPMENT',
          trackingMode: 'SERIALIZED_ASSET',
          unitOfMeasure: 'UNIT',
          reorderLevel: 2,
          minStockLevel: 1,
          glAssetAccountCode: '1310',
          glExpenseAccountCode: '5320',
          description: 'Senior school biology laboratory microscope.',
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );

      // Opening balances (paper intentionally below reorderLevel to trigger low-stock alert!)
      const balances: Array<[string, string, string, number, number, string]> = [
        [kitchenStoreId, riceId, primaryCampus.id, 42, 680000, 'Central Main Store'],
        [kitchenStoreId, oilId, primaryCampus.id, 18, 420000, 'Boarding Catering & Kitchen Store'],
        [labStoreId, acidId, primaryCampus.id, 9, 185000, 'Chemistry & Biology Prep Store'],
        [mainStoreId, paperId, primaryCampus.id, 12, 310000, 'Central Main Store'], // Low stock! (12 <= 20)
        [mainStoreId, laptopId, primaryCampus.id, 4, 8500000, 'Central Main Store'],
        [labStoreId, microscopeId, primaryCampus.id, 6, 2400000, 'Chemistry & Biology Prep Store'],
      ];

      for (const [storeId, itemId, campusId, qty, costCents] of balances) {
        const storeObj = tables.inventory.stores.find((s) => s.id === storeId)!;
        const itemObj = tables.inventory.items.find((i) => i.id === itemId)!;
        tables.inventory.balances.push({
          id: generateUuid(),
          schoolId: school.id,
          campusId,
          storeId,
          itemId,
          quantityOnHand: qty,
          reservedQuantity: 0,
          weightedAvgUnitCostCents: costCents,
          totalValuationCents: qty * costCents,
          updatedAt: nowIso,
        });
        tables.inventory.movements.push({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId,
          storeId,
          storeName: storeObj.name,
          itemId,
          itemName: itemObj.name,
          sku: itemObj.sku,
          movementType: 'OPENING_BALANCE',
          quantityDelta: qty,
          unitCostCents: costCents,
          totalValueCents: qty * costCents,
          balanceAfterQty: qty,
          referenceType: 'OPENING_BALANCE',
          referenceId: itemId,
          departmentCode: null,
          issuedToStaffId: null,
          issuedToStaffName: null,
          reason: 'Opening inventory balance',
          actorUserId: actorId,
          createdAt: nowIso,
        });
      }

      // Batches (1 expiring in 15 days!)
      tables.inventory.batches.push(
        {
          id: generateUuid(),
          schoolId: school.id,
          campusId: primaryCampus.id,
          storeId: kitchenStoreId,
          itemId: oilId,
          itemName: 'Vegetable Cooking Oil (20L Jerrycan)',
          sku: 'FOOD-OIL-20L',
          batchNumber: 'OIL-2026-B04',
          expiryDate: addDaysYmd(15), // 30-day alert
          quantityRemaining: 6,
          unitCostCents: 420000,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: generateUuid(),
          schoolId: school.id,
          campusId: primaryCampus.id,
          storeId: labStoreId,
          itemId: acidId,
          itemName: 'Sulphuric Acid 98% AR (2.5L Winchester)',
          sku: 'LAB-H2SO4-2L',
          batchNumber: 'H2S-2026-09',
          expiryDate: addDaysYmd(280),
          quantityRemaining: 9,
          unitCostCents: 185000,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );

      // Serialized assets
      tables.inventory.assets.push(
        {
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: primaryCampus.id,
          storeId: mainStoreId,
          storeName: 'Central Main Store',
          itemId: laptopId,
          itemName: 'Dell Latitude 5420 Laptop',
          sku: 'ICT-DELL-5420',
          assetTag: `AST-${year}-0001`,
          serialNumber: 'DL5420-KE-88412',
          condition: 'GOOD',
          unitCostCents: 8500000,
          assignedToStaffId: teacher?.id ?? null,
          assignedToStaffName: teacher?.fullName ?? 'Grace Wanjiru',
          assignedRoomCode: 'STAFF-RM-A',
          assignedAt: nowIso,
          notes: 'Assigned for curriculum planning and grading.',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: primaryCampus.id,
          storeId: labStoreId,
          storeName: 'Chemistry & Biology Prep Store',
          itemId: microscopeId,
          itemName: 'Compound Optical Microscope',
          sku: 'LAB-MICRO-01',
          assetTag: `AST-${year}-0002`,
          serialNumber: 'OPT-BIO-2094',
          condition: 'NEW',
          unitCostCents: 2400000,
          assignedToStaffId: null,
          assignedToStaffName: null,
          assignedRoomCode: 'BIO-LAB-1',
          assignedAt: null,
          notes: 'Stored in locked cabinet #2.',
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );

      // Pending inter-campus transfer
      tables.inventory.transfers.push({
        id: generateUuid(),
        organizationId: school.organizationId,
        schoolId: school.id,
        transferNumber: `TRF-${year}-0001`,
        fromStoreId: mainStoreId,
        fromStoreName: 'Central Main Store',
        fromCampusId: primaryCampus.id,
        toStoreId: branchStoreId,
        toStoreName: tables.inventory.stores.find((s) => s.id === branchStoreId)?.name ?? 'Branch Store',
        toCampusId: secondaryCampus.id,
        itemId: paperId,
        itemName: 'A4 Photocopy Paper 80gsm (Box of 5 Reams)',
        sku: 'STAT-A4-80GSM',
        quantity: 3,
        unitCostCents: 310000,
        status: 'IN_TRANSIT',
        dispatchedByUserId: actorId,
        dispatchedAt: nowIso,
        receivedByUserId: null,
        receivedAt: null,
        notes: 'Mid-term exam printing allocation.',
      });

      // Counting blind stocktake ready for count entry
      const stocktakeId = generateUuid();
      tables.inventory.stocktakes.push({
        id: stocktakeId,
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: primaryCampus.id,
        stocktakeNumber: `STK-${year}-0001`,
        storeId: mainStoreId,
        storeName: 'Central Main Store',
        status: 'COUNTING',
        createdByUserId: actorId,
        submittedByUserId: null,
        submittedAt: null,
        approvedByUserId: null,
        approvedAt: null,
        totalVarianceValueCents: 0,
        notes: 'Quarterly blind physical count.',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      tables.inventory.stocktakeLines.push(
        {
          id: generateUuid(),
          stocktakeId,
          itemId: paperId,
          sku: 'STAT-A4-80GSM',
          itemName: 'A4 Photocopy Paper 80gsm (Box of 5 Reams)',
          unitOfMeasure: 'BOX',
          systemSnapshotQty: 12,
          snapshotUnitCostCents: 310000,
          physicalCountedQty: null,
          recountQty: null,
          varianceQty: null,
          varianceValueCents: null,
        },
        {
          id: generateUuid(),
          stocktakeId,
          itemId: laptopId,
          sku: 'ICT-DELL-5420',
          itemName: 'Dell Latitude 5420 Laptop',
          unitOfMeasure: 'UNIT',
          systemSnapshotQty: 4,
          snapshotUnitCostCents: 8500000,
          physicalCountedQty: null,
          recountQty: null,
          varianceQty: null,
          varianceValueCents: null,
        }
      );

      inventoryChanged = true;
    }

    // 2. Procurement seed
    if (!tables.procurement.vendors.some((v) => v.schoolId === school.id)) {
      const v1Id = generateUuid();
      const v2Id = generateUuid();
      const v3Id = generateUuid();

      tables.procurement.vendors.push(
        {
          id: v1Id,
          organizationId: school.organizationId,
          schoolId: school.id,
          vendorCode: 'VND-0001',
          legalName: 'Mwea Heritage Foods Ltd',
          tradingName: 'Mwea Foods',
          kraPin: 'P051284901K',
          isEtimsRegistered: true,
          vatRegistered: true,
          taxComplianceCertNumber: 'KRA-TCC-2026-8812',
          taxComplianceCertExpiry: addDaysYmd(210),
          contactPerson: 'Peter Kariuki',
          phone: '+254722410992',
          email: 'orders@mweafoods.co.ke',
          bankCode: '01',
          branchCode: '012',
          bankAccountNumber: '1102948571',
          bankName: 'KCB Bank',
          mpesaPaybillNumber: '522533',
          mpesaAccountRef: 'MWEA2026',
          mpesaTillNumber: null,
          categories: ['CATERING'],
          status: 'ACTIVE',
          blacklistReason: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: v2Id,
          organizationId: school.organizationId,
          schoolId: school.id,
          vendorCode: 'VND-0002',
          legalName: 'Savannah Lab & Educational Supplies Ltd',
          tradingName: 'Savannah Edu',
          kraPin: 'P051993412M',
          isEtimsRegistered: true,
          vatRegistered: true,
          taxComplianceCertNumber: 'KRA-TCC-2026-4401',
          taxComplianceCertExpiry: addDaysYmd(120),
          contactPerson: 'Alice Mwende',
          phone: '+254733890123',
          email: 'sales@savannahedu.co.ke',
          bankCode: '11',
          branchCode: '004',
          bankAccountNumber: '01100293847100',
          bankName: 'Co-operative Bank',
          mpesaPaybillNumber: '400200',
          mpesaAccountRef: 'SAVANNAH',
          mpesaTillNumber: null,
          categories: ['LAB_SUPPLIES', 'STATIONERY', 'ICT'],
          status: 'ACTIVE',
          blacklistReason: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: v3Id,
          organizationId: school.organizationId,
          schoolId: school.id,
          vendorCode: 'VND-0003',
          legalName: 'Rift Valley Printers & Stationers',
          tradingName: 'RV Printers',
          kraPin: 'P052110845B',
          isEtimsRegistered: false,
          vatRegistered: true,
          taxComplianceCertNumber: 'KRA-TCC-2025-1190',
          taxComplianceCertExpiry: addDaysYmd(-14), // Expired TCC demo!
          contactPerson: 'John Kiprono',
          phone: '+254711220334',
          email: 'info@rvprinters.co.ke',
          bankCode: '68',
          branchCode: '018',
          bankAccountNumber: '0180293847561',
          bankName: 'Equity Bank',
          mpesaPaybillNumber: null,
          mpesaAccountRef: null,
          mpesaTillNumber: '5510293',
          categories: ['STATIONERY'],
          status: 'ACTIVE',
          blacklistReason: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );

      const bFoodId = generateUuid();
      const bLabId = generateUuid();
      const bRepairsId = generateUuid();
      tables.procurement.budgets.push(
        {
          id: bFoodId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: primaryCampus.id,
          academicYear: year,
          termLabel: 'Term 1',
          voteheadCode: 'BOARDING_FOOD',
          voteheadName: 'Boarding Food & Kitchen Supplies',
          glExpenseAccountCode: '5310',
          allocatedCents: 180_000_000, // KES 1,800,000
          encumberedCents: 22_040_000, // locked by approved LPO below
          spentCents: 45_000_000,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: bLabId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: primaryCampus.id,
          academicYear: year,
          termLabel: 'Term 1',
          voteheadCode: 'TUITION_LAB',
          voteheadName: 'Tuition, Stationery & Science Labs',
          glExpenseAccountCode: '5320',
          allocatedCents: 95_000_000, // KES 950,000
          encumberedCents: 0,
          spentCents: 18_500_000,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: bRepairsId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: primaryCampus.id,
          academicYear: year,
          termLabel: 'Term 1',
          voteheadCode: 'REPAIRS_MAINTENANCE',
          voteheadName: 'Repairs, Maintenance & Utilities',
          glExpenseAccountCode: '5410',
          allocatedCents: 60_000_000, // KES 600,000
          encumberedCents: 0,
          spentCents: 12_000_000,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );

      // Submitted requisition
      tables.procurement.requisitions.push({
        id: generateUuid(),
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: primaryCampus.id,
        requisitionNumber: `REQ-${year}-0001`,
        departmentCode: 'SCIENCE',
        voteheadCode: 'TUITION_LAB',
        title: 'Mid-Term Exam Paper & Chemistry Reagents Restock',
        justification: 'A4 paper balance fell below 20-box reorder threshold ahead of CAT 2.',
        lines: [
          {
            id: generateUuid(),
            itemId: tables.inventory.items.find((i) => i.sku === 'STAT-A4-80GSM')?.id ?? null,
            storeId: tables.inventory.stores.find((s) => s.code === 'STR-MAIN')?.id ?? null,
            description: 'A4 Photocopy Paper 80gsm (Box of 5 Reams)',
            unitOfMeasure: 'BOX',
            quantity: 25,
            estimatedUnitPriceCents: 310000,
            estimatedTotalCents: 7_750_000,
          },
        ],
        estimatedTotalCents: 7_750_000,
        status: 'SUBMITTED',
        requestedByUserId: actorId,
        submittedAt: nowIso,
        reviewedByUserId: null,
        reviewedAt: null,
        returnReason: null,
        linkedRfqId: null,
        linkedLpoId: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      // RFQ with 3 competitive bids ready for award
      const rfqId = generateUuid();
      tables.procurement.rfqs.push({
        id: rfqId,
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: primaryCampus.id,
        rfqNumber: `RFQ-${year}-0001`,
        requisitionId: null,
        voteheadCode: 'TUITION_LAB',
        title: 'Supply of 40 Boxes A4 Photocopy Paper & Lab Glassware',
        closingDate: addDaysYmd(5),
        estimatedTotalCents: 14_000_000, // > KES 50,000 threshold -> 3 bids required
        minBidsRequired: 3,
        status: 'EVALUATING',
        awardedBidId: null,
        awardedVendorId: null,
        awardJustification: null,
        createdByUserId: actorId,
        awardedByUserId: null,
        awardedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      tables.procurement.rfqBids.push(
        {
          id: generateUuid(),
          rfqId,
          schoolId: school.id,
          vendorId: v2Id,
          vendorName: 'Savannah Lab & Educational Supplies Ltd',
          vendorKraPin: 'P051993412M',
          quotedSubtotalCents: 12_200_000,
          vatIncluded: true,
          vatCents: 1_952_000,
          quotedTotalCents: 14_152_000,
          deliveryLeadDays: 3,
          warrantyTerms: 'Replacement for damaged cartons within 7 days',
          quotationRef: 'QTN-SAV-991',
          submittedAt: nowIso,
        },
        {
          id: generateUuid(),
          rfqId,
          schoolId: school.id,
          vendorId: v1Id,
          vendorName: 'Mwea Heritage Foods Ltd',
          vendorKraPin: 'P051284901K',
          quotedSubtotalCents: 13_000_000,
          vatIncluded: true,
          vatCents: 2_080_000,
          quotedTotalCents: 15_080_000,
          deliveryLeadDays: 5,
          warrantyTerms: 'Standard delivery terms',
          quotationRef: 'QTN-MWEA-204',
          submittedAt: nowIso,
        },
        {
          id: generateUuid(),
          rfqId,
          schoolId: school.id,
          vendorId: v3Id,
          vendorName: 'Rift Valley Printers & Stationers',
          vendorKraPin: 'P052110845B',
          quotedSubtotalCents: 11_800_000,
          vatIncluded: true,
          vatCents: 1_888_000,
          quotedTotalCents: 13_688_000,
          deliveryLeadDays: 7,
          warrantyTerms: 'No warranty on paper goods',
          quotationRef: 'QTN-RVP-112',
          submittedAt: nowIso,
        }
      );

      // Approved & Issued LPO with SHA-256 verification hash
      const lpo1Id = generateUuid();
      const riceItem = tables.inventory.items.find((i) => i.sku === 'FOOD-RICE-50');
      const kitchenStore = tables.inventory.stores.find((s) => s.code === 'STR-KTCH');
      const sub1 = 19_000_000;
      const vat1 = 3_040_000;
      const tot1 = sub1 + vat1; // KES 220,400
      const hash1 = crypto
        .createHash('sha256')
        .update(`${lpo1Id}:${school.id}:P051284901K:${tot1}:${year}`)
        .digest('hex');

      tables.procurement.lpos.push({
        id: lpo1Id,
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: primaryCampus.id,
        lpoNumber: `LPO-${year}-0001`,
        vendorId: v1Id,
        vendorName: 'Mwea Heritage Foods Ltd',
        vendorKraPin: 'P051284901K',
        budgetId: bFoodId,
        voteheadCode: 'BOARDING_FOOD',
        requisitionId: null,
        rfqId: null,
        isStockOrder: true,
        expenseAccountCode: '5310',
        expectedDeliveryDate: addDaysYmd(4),
        termsAndConditions: 'Deliver to Boarding Catering Store between 8:00 AM and 4:00 PM with valid KRA eTIMS invoice.',
        subtotalCents: sub1,
        vatCents: vat1,
        totalCents: tot1,
        encumberedCents: tot1,
        status: 'ISSUED_TO_VENDOR',
        verificationHash: hash1,
        createdByUserId: 'seed-officer',
        submittedByUserId: 'seed-officer',
        submittedAt: nowIso,
        returnedByUserId: null,
        returnedAt: null,
        returnReason: null,
        approvedByUserId: actorId,
        approvedAt: nowIso,
        issuedAt: nowIso,
        cancelledReason: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      tables.procurement.lpoLines.push({
        id: generateUuid(),
        lpoId: lpo1Id,
        itemId: riceItem?.id ?? null,
        storeId: kitchenStore?.id ?? null,
        description: 'Pishori Rice (50kg Bag)',
        unitOfMeasure: 'BAG',
        quantityOrdered: 25,
        quantityDelivered: 0,
        unitPriceCents: 760000,
        vatRatePct: 16,
        lineSubtotalCents: sub1,
        lineVatCents: vat1,
        lineTotalCents: tot1,
      });

      // Second LPO in SUBMITTED state (maker-checker demo — created by 'seed-officer' so admin can approve!)
      const lpo2Id = generateUuid();
      const sub2 = 4_500_000;
      const vat2 = 720_000;
      const tot2 = sub2 + vat2;
      tables.procurement.lpos.push({
        id: lpo2Id,
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: primaryCampus.id,
        lpoNumber: `LPO-${year}-0002`,
        vendorId: v2Id,
        vendorName: 'Savannah Lab & Educational Supplies Ltd',
        vendorKraPin: 'P051993412M',
        budgetId: bLabId,
        voteheadCode: 'TUITION_LAB',
        requisitionId: null,
        rfqId: null,
        isStockOrder: true,
        expenseAccountCode: '5320',
        expectedDeliveryDate: addDaysYmd(10),
        termsAndConditions: 'Deliver sealed laboratory chemicals with MSDS sheets and eTIMS invoice.',
        subtotalCents: sub2,
        vatCents: vat2,
        totalCents: tot2,
        encumberedCents: 0,
        status: 'SUBMITTED',
        verificationHash: null,
        createdByUserId: 'seed-officer',
        submittedByUserId: 'seed-officer',
        submittedAt: today + 'T08:00:00.000Z',
        returnedByUserId: null,
        returnedAt: null,
        returnReason: null,
        approvedByUserId: null,
        approvedAt: null,
        issuedAt: null,
        cancelledReason: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      tables.procurement.lpoLines.push({
        id: generateUuid(),
        lpoId: lpo2Id,
        itemId: tables.inventory.items.find((i) => i.sku === 'LAB-H2SO4-2L')?.id ?? null,
        storeId: tables.inventory.stores.find((s) => s.code === 'STR-LAB')?.id ?? null,
        description: 'Sulphuric Acid 98% AR (2.5L Winchester)',
        unitOfMeasure: 'BOTTLE',
        quantityOrdered: 10,
        quantityDelivered: 0,
        unitPriceCents: 450000,
        vatRatePct: 16,
        lineSubtotalCents: sub2,
        lineVatCents: vat2,
        lineTotalCents: tot2,
      });

      procurementChanged = true;
    }
  }

  if (inventoryChanged) db.flushInventoryState();
  if (procurementChanged) db.flushProcurementState();
}
