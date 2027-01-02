import { z } from 'zod';

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createStoreSchema = z.object({
  campusId: z.string().min(1).optional(),
  code: z.string().trim().min(2).max(24).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(120),
  storeType: z.enum(['MAIN_STORE', 'CATERING_KITCHEN', 'SCIENCE_LAB', 'ICT_VAULT', 'UNIFORM_SHOP']),
  custodianStaffId: z.string().min(1).optional().nullable(),
});

export const createItemSchema = z.object({
  sku: z.string().trim().min(2).max(40).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(140),
  category: z.enum([
    'CATERING_FOOD',
    'STATIONERY',
    'LAB_CHEMICALS',
    'CLEANING_MAINTENANCE',
    'UNIFORMS_SPORTS',
    'ICT_EQUIPMENT',
    'FURNITURE',
  ]),
  trackingMode: z.enum(['CONSUMABLE_QUANTITY', 'BATCH_EXPIRY', 'SERIALIZED_ASSET']).default('CONSUMABLE_QUANTITY'),
  unitOfMeasure: z.string().trim().min(1).max(30).default('PIECE'),
  reorderLevel: z.number().min(0).default(10),
  minStockLevel: z.number().min(0).default(5),
  glAssetAccountCode: z.string().trim().min(4).max(10).default('1310'),
  glExpenseAccountCode: z.string().trim().min(4).max(10).default('5310'),
  description: z.string().trim().max(300).optional().nullable(),
  openingStoreId: z.string().min(1).optional().nullable(),
  openingQty: z.number().min(0).optional().default(0),
  openingUnitCostCents: z.number().int().min(0).optional().default(0),
  openingBatchNumber: z.string().trim().max(40).optional().nullable(),
  openingExpiryDate: z.string().regex(dateRegex).optional().nullable(),
});

export const createAssetSchema = z.object({
  storeId: z.string().min(1),
  itemId: z.string().min(1),
  assetTag: z.string().trim().min(2).max(40).optional(),
  serialNumber: z.string().trim().max(80).optional().nullable(),
  condition: z.enum(['NEW', 'GOOD', 'FAIR', 'NEEDS_REPAIR', 'CONDEMNED']).default('NEW'),
  unitCostCents: z.number().int().min(0).default(0),
  notes: z.string().trim().max(240).optional().nullable(),
});

export const assignAssetSchema = z.object({
  assignedToStaffId: z.string().min(1).optional().nullable(),
  assignedRoomCode: z.string().trim().max(40).optional().nullable(),
  notes: z.string().trim().max(240).optional().nullable(),
});

export const returnAssetSchema = z.object({
  condition: z.enum(['NEW', 'GOOD', 'FAIR', 'NEEDS_REPAIR', 'CONDEMNED']).default('GOOD'),
  notes: z.string().trim().max(240).optional().nullable(),
});

export const issueStockSchema = z.object({
  storeId: z.string().min(1),
  itemId: z.string().min(1),
  quantity: z.number().positive(),
  departmentCode: z.string().trim().min(2).max(40),
  issuedToStaffId: z.string().min(1).optional().nullable(),
  reason: z.string().trim().min(2).max(240).optional().nullable(),
});

export const writeOffStockSchema = z.object({
  storeId: z.string().min(1),
  itemId: z.string().min(1),
  quantity: z.number().positive(),
  reason: z.string().trim().min(4).max(300),
  batchId: z.string().min(1).optional().nullable(),
});

export const dispatchTransferSchema = z.object({
  fromStoreId: z.string().min(1),
  toStoreId: z.string().min(1),
  itemId: z.string().min(1),
  quantity: z.number().positive(),
  notes: z.string().trim().max(240).optional().nullable(),
});

export const createStocktakeSchema = z.object({
  storeId: z.string().min(1),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const submitStocktakeCountsSchema = z.object({
  counts: z
    .array(
      z.object({
        lineId: z.string().min(1),
        physicalCountedQty: z.number().min(0),
        recountQty: z.number().min(0).optional().nullable(),
      })
    )
    .min(1),
});
