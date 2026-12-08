import { z } from 'zod';
import { listParametersSchema } from '../../../platform/http/index.ts';
import { bankAccountReferenceSchema } from '../../bank/index.ts';
import { vendorBankAccountReferenceSchema } from '../vendor-bank-account/vendor-bank-account.schema.ts';

export const vendorPaymentStatuses = [
    'draf',
    'diposting',
    'dibatalkan',
] as const;

const amount = z.union([z.number(), z.string()]);

export const vendorPaymentInputSchema = z.object({
    vendor_id: z.string(),
    posting_date: z.string(),
    payment_method_id: z.string(),
    bank_account_id: z.string().nullable().optional(),
    // Recipient Bank Account BC. Tidak dikirim berarti tetap selama vendornya sama, dan rekening utama vendor untuk
    // pembayaran baru atau vendor yang diganti; pembayaran tunai selalu tanpa rekening tujuan.
    recipient_bank_account_id: z.string().nullable().optional(),
    reference: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    lines: z
        .array(
            z.object({
                id: z.string().nullable().optional(),
                entry_id: z.string(),
                amount,
            }),
        )
        .max(500),
    version: z.number().optional(),
});

export const vendorPaymentSuggestionInputSchema = z.object({
    last_due_date: z.string(),
    vendor_id: z.string().nullable().optional(),
    posting_date: z.string(),
    payment_method_id: z.string(),
    bank_account_id: z.string().nullable().optional(),
});

export const paymentMethodChoiceSchema = z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    cash: z.boolean(),
});

export const vendorPaymentRowSchema = z.object({
    id: z.string(),
    number: z.string(),
    status: z.enum(vendorPaymentStatuses),
    vendor: z.object({ id: z.string(), number: z.string(), name: z.string() }),
    posting_date: z.string(),
    payment_method: paymentMethodChoiceSchema,
    bank_account: bankAccountReferenceSchema,
    recipient_bank_account: vendorBankAccountReferenceSchema,
    bank: z.string().nullable(),
    reference: z.string().nullable(),
    description: z.string().nullable(),
    amount: z.string(),
    posted_at: z.string().nullable(),
    reversed_at: z.string().nullable(),
    version: z.number(),
});

export const openEntryKinds = ['faktur', 'nota_kredit'] as const;

// amount bertanda sama dengan sisa entrinya: negatif untuk kredit yang dipakai (Amount to Apply BC).
export const vendorPaymentLineRowSchema = z.object({
    id: z.string(),
    line_no: z.number(),
    entry_id: z.string(),
    kind: z.enum(openEntryKinds),
    invoice_id: z.string().nullable(),
    credit_memo_id: z.string().nullable(),
    document_number: z.string(),
    vendor_document_number: z.string(),
    entry_posting_date: z.string(),
    due_date: z.string(),
    entry_amount: z.string(),
    remaining: z.string(),
    amount: z.string(),
});

export const vendorPaymentListQuerySchema = listParametersSchema.extend({
    status: z.enum(vendorPaymentStatuses).optional(),
});

export const openEntriesQuerySchema = z.object({
    vendor_id: z.string(),
    payment_id: z.string().optional(),
});

// Apply Entries.
export const openEntryChoiceSchema = z.object({
    entry_id: z.string(),
    kind: z.enum(openEntryKinds),
    invoice_id: z.string().nullable(),
    credit_memo_id: z.string().nullable(),
    document_number: z.string(),
    vendor_document_number: z.string(),
    posting_date: z.string(),
    due_date: z.string(),
    amount: z.string(),
    remaining: z.string(),
    on_drafts: z.string(),
    open: z.string(),
});
