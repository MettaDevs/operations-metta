import { z } from 'zod';
import { listParametersSchema } from '../../../platform/http/index.ts';

// Vendor Bank Account BC. is_preferred berarti rekening ini rekening utama vendornya (Preferred Bank Account Code).
export const vendorBankAccountRowSchema = z.object({
    id: z.string(),
    vendor_id: z.string(),
    code: z.string(),
    bank_name: z.string(),
    account_number: z.string(),
    holder_name: z.string(),
    is_preferred: z.boolean(),
    version: z.number(),
});

export const vendorBankAccountListQuerySchema = listParametersSchema.extend({
    vendor_id: z.string(),
});

export const vendorBankAccountInputSchema = z.object({
    vendor_id: z.string(),
    code: z.string(),
    bank_name: z.string(),
    account_number: z.string(),
    holder_name: z.string(),
    version: z.number().optional(),
});

// Rekening vendor yang dirujuk vendor dan pembayaran.
export const vendorBankAccountReferenceSchema = z
    .object({
        id: z.string(),
        code: z.string(),
        bank_name: z.string(),
        account_number: z.string(),
        holder_name: z.string(),
    })
    .nullable();
