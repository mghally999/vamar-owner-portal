/**
 * Input schemas for staff data entry. Every API body, query and param is validated with
 * one of these (or a schema derived from them). Output row types come from the db package.
 */
import { z } from 'zod';
import { MAX_BULK_CHEQUES } from '../bank-statement.js';
import {
  auditReasonSchema,
  chequeCountSchema,
  emailSchema,
  filsNonNegativeSchema,
  filsSchema,
  longText,
  ownerPhoneSchema,
  phoneE164Schema,
  plainDateSchema,
  shareBpSchema,
  shortText,
  uuidSchema,
} from './common.js';
import {
  chequeStatusSchema,
  disputeStatusSchema,
  disputeTypeSchema,
  langSchema,
  staffRoleSchema,
  unitTypeSchema,
} from './enums.js';

// Identity and bank details (owner and tenant profiles) ---------------------------------------

/** Emirates ID (784-YYYY-NNNNNNN-N) or another national ID: digits and dashes. */
export const nationalIdSchema = z
  .string()
  .trim()
  .regex(/^[0-9][0-9 -]{4,28}[0-9]$/, { message: 'ID number: digits and dashes only' });
/** Passport number: letters and digits. */
export const passportNoSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{5,20}$/, { message: 'Passport number: 5 to 20 letters and digits' });
/** IBAN, stored without spaces and upper case (AE + 21 digits for UAE banks). */
export const ibanSchema = z
  .string()
  .transform((s) => s.replace(/\s+/g, '').toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$/, { message: 'Invalid IBAN' }));
/** Bank account number: letters, digits and dashes. */
export const bankAccountNoSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9-]{4,34}$/, { message: 'Account number: 4 to 34 letters and digits' });

/** Profile details kept for an owner beyond the sign-in phone; all optional. */
const ownerProfileFields = {
  emiratesId: nationalIdSchema.nullable(),
  passportNo: passportNoSchema.nullable(),
  nationality: shortText.nullable(),
  /** Another number to reach the owner; the sign-in phone stays `phoneE164`. */
  altPhone: phoneE164Schema.nullable(),
  address: longText,
  bankName: shortText.nullable(),
  bankAccountName: shortText.nullable(),
  iban: ibanSchema.nullable(),
  bankAccountNo: bankAccountNoSchema.nullable(),
  notes: longText,
};

// Owners -------------------------------------------------------------------------------------

export const createOwnerSchema = z.object({
  nameAr: shortText,
  nameEn: shortText,
  phoneE164: ownerPhoneSchema(),
  email: emailSchema.nullable().default(null),
  preferredLang: langSchema.default('ar'),
  emiratesId: ownerProfileFields.emiratesId.default(null),
  passportNo: ownerProfileFields.passportNo.default(null),
  nationality: ownerProfileFields.nationality.default(null),
  altPhone: ownerProfileFields.altPhone.default(null),
  address: ownerProfileFields.address.default(''),
  bankName: ownerProfileFields.bankName.default(null),
  bankAccountName: ownerProfileFields.bankAccountName.default(null),
  iban: ownerProfileFields.iban.default(null),
  bankAccountNo: ownerProfileFields.bankAccountNo.default(null),
  notes: ownerProfileFields.notes.default(''),
});
export type CreateOwnerInput = z.infer<typeof createOwnerSchema>;

/**
 * The phone is the owner's login identity; it changes only through the dedicated admin action.
 * No defaults here: a field the request leaves out is left as it is.
 */
export const updateOwnerSchema = z
  .object({
    nameAr: shortText,
    nameEn: shortText,
    email: emailSchema.nullable(),
    preferredLang: langSchema,
    ...ownerProfileFields,
  })
  .partial();
export type UpdateOwnerInput = z.infer<typeof updateOwnerSchema>;

export const changeOwnerPhoneSchema = z.object({
  phoneE164: ownerPhoneSchema(),
  reason: z.string().trim().min(3).max(500),
});
export type ChangeOwnerPhoneInput = z.infer<typeof changeOwnerPhoneSchema>;

// Buildings and units ----------------------------------------------------------------------

export const createBuildingSchema = z.object({
  nameAr: shortText,
  nameEn: shortText,
  area: shortText,
  address: longText.default(''),
  notes: longText.default(''),
});
export type CreateBuildingInput = z.infer<typeof createBuildingSchema>;

export const updateBuildingSchema = createBuildingSchema.partial();

export const createUnitSchema = z.object({
  buildingId: uuidSchema,
  unitNo: z.string().trim().min(1).max(30),
  type: unitTypeSchema,
  bedrooms: z.number().int().min(0).max(20).nullable().default(null),
  sizeSqft: z.number().int().positive().max(1_000_000).nullable().default(null),
});
export type CreateUnitInput = z.infer<typeof createUnitSchema>;

export const updateUnitSchema = createUnitSchema.omit({ buildingId: true }).partial().extend({
  active: z.boolean().optional(),
});

/** Replace the current owners of a unit. Shares must sum to 10000 bp (checked in the service). */
export const setUnitOwnersSchema = z.object({
  fromDate: plainDateSchema,
  owners: z
    .array(z.object({ ownerId: uuidSchema, shareBp: shareBpSchema }))
    .min(1)
    .max(20),
});
export type SetUnitOwnersInput = z.infer<typeof setUnitOwnersSchema>;

// Tenants ------------------------------------------------------------------------------------

const tenantFields = {
  name: shortText,
  phone: phoneE164Schema.nullable(),
  email: emailSchema.nullable(),
  company: shortText.nullable(),
  emiratesId: nationalIdSchema.nullable(),
  passportNo: passportNoSchema.nullable(),
  nationality: shortText.nullable(),
  notes: longText,
};

export const createTenantSchema = z.object({
  name: tenantFields.name,
  phone: tenantFields.phone.default(null),
  email: tenantFields.email.default(null),
  company: tenantFields.company.default(null),
  emiratesId: tenantFields.emiratesId.default(null),
  passportNo: tenantFields.passportNo.default(null),
  nationality: tenantFields.nationality.default(null),
  notes: tenantFields.notes.default(''),
});
export type CreateTenantInput = z.infer<typeof createTenantSchema>;

/** No defaults: a field the request leaves out is left as it is. */
export const updateTenantSchema = z.object(tenantFields).partial();
export type UpdateTenantInput = z.infer<typeof updateTenantSchema>;

// Contracts and the cheque grid --------------------------------------------------------------

export const chequeGridRowSchema = z.object({
  seq: z.number().int().min(1).max(12),
  dueDate: plainDateSchema,
  amountFils: filsSchema.nullable(),
  chequeNo: z.string().trim().max(40).nullable(),
  bankName: z.string().trim().max(120).nullable(),
});
export type ChequeGridRowInput = z.infer<typeof chequeGridRowSchema>;

export const createContractSchema = z
  .object({
    unitId: uuidSchema,
    tenantId: uuidSchema,
    startDate: plainDateSchema,
    endDate: plainDateSchema,
    annualRentFils: filsSchema,
    chequeCount: chequeCountSchema,
    ejariNo: z.string().trim().max(60).nullable().default(null),
    notes: longText.default(''),
    /** Grid rows; when omitted the API generates the schedule with empty amounts. */
    cheques: z.array(chequeGridRowSchema).max(12).optional(),
  })
  .refine((c) => c.endDate >= c.startDate, {
    message: 'endDate must be on or after startDate',
    path: ['endDate'],
  })
  .refine((c) => c.cheques === undefined || c.cheques.length === c.chequeCount, {
    message: 'cheques must have exactly chequeCount rows',
    path: ['cheques'],
  });
export type CreateContractInput = z.infer<typeof createContractSchema>;

export const updateContractSchema = z.object({
  tenantId: uuidSchema.optional(),
  startDate: plainDateSchema.optional(),
  endDate: plainDateSchema.optional(),
  annualRentFils: filsSchema.optional(),
  ejariNo: z.string().trim().max(60).nullable().optional(),
  notes: longText.optional(),
  cheques: z.array(chequeGridRowSchema).max(12).optional(),
});

/** Activating a draft. `reason` is required when the grid total differs from the annual rent. */
export const activateContractSchema = z.object({
  totalMismatchReason: auditReasonSchema.optional(),
});

// Cheques ------------------------------------------------------------------------------------

export const chequeStatusChangeSchema = z.object({
  to: chequeStatusSchema,
  note: longText.default(''),
  bounceReason: z.string().trim().max(500).optional(),
  /** Admin correction of a terminal status. */
  overrideReason: auditReasonSchema.optional(),
  /** Required when `to` is `replaced`: the replacement cheque created in the same transaction. */
  replacement: z
    .object({
      dueDate: plainDateSchema,
      amountFils: filsSchema,
      chequeNo: z.string().trim().min(1).max(40),
      bankName: z.string().trim().min(1).max(120),
    })
    .optional(),
});
export type ChequeStatusChangeInput = z.infer<typeof chequeStatusChangeSchema>;

/**
 * One status change applied to many cheques at once (the cheque list's bulk bar and bank
 * statement matching). All or nothing: if any cheque cannot make the move, none is changed.
 * `date` is the bank's date for the deposit, clearance or return; a cancellation has no bank
 * date, as with a single cancel.
 */
export const BULK_CHEQUE_STATUSES = ['deposited', 'cleared', 'bounced', 'cancelled'] as const;
export const bulkChequeStatusChangeSchema = z
  .object({
    ids: z.array(uuidSchema).min(1).max(MAX_BULK_CHEQUES),
    status: z.enum(BULK_CHEQUE_STATUSES),
    date: plainDateSchema.optional(),
    reason: z.string().trim().max(500).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.status === 'cancelled' || v.date !== undefined, {
    message: 'A date is required',
    path: ['date'],
  })
  .refine((v) => v.status !== 'bounced' || Boolean(v.reason), {
    message: 'A bounce reason is required',
    path: ['reason'],
  });
export type BulkChequeStatusChangeInput = z.infer<typeof bulkChequeStatusChangeSchema>;

export const updateChequeSchema = z.object({
  dueDate: plainDateSchema.optional(),
  amountFils: filsSchema.nullable().optional(),
  chequeNo: z.string().trim().max(40).nullable().optional(),
  bankName: z.string().trim().max(120).nullable().optional(),
});

// Disputes -----------------------------------------------------------------------------------

export const createDisputeSchema = z.object({
  unitId: uuidSchema,
  contractId: uuidSchema.nullable().default(null),
  tenantId: uuidSchema.nullable().default(null),
  type: disputeTypeSchema,
  amountClaimedFils: filsNonNegativeSchema.nullable().default(null),
  nextHearingDate: plainDateSchema.nullable().default(null),
  notes: longText.default(''),
});
export type CreateDisputeInput = z.infer<typeof createDisputeSchema>;

export const updateDisputeSchema = z.object({
  status: disputeStatusSchema.optional(),
  amountClaimedFils: filsNonNegativeSchema.nullable().optional(),
  nextHearingDate: plainDateSchema.nullable().optional(),
  notes: longText.optional(),
});

export const createDisputeUpdateSchema = z.object({
  note: z.string().trim().min(1).max(5000),
  visibleToOwner: z.boolean().default(false),
});

// Staff --------------------------------------------------------------------------------------

export const inviteStaffSchema = z.object({
  email: emailSchema,
  name: shortText,
  role: staffRoleSchema,
});

export const updateStaffSchema = z.object({
  name: shortText.optional(),
  role: staffRoleSchema.optional(),
  active: z.boolean().optional(),
  totpRequired: z.boolean().optional(),
});
