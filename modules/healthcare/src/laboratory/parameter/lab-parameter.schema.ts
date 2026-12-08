import { z } from 'zod';

export const labChargeTimings = ['saat_order', 'saat_selesai'] as const;
export type LabChargeTiming = (typeof labChargeTimings)[number];

export function isLabChargeTiming(
    value: string | null | undefined,
): value is LabChargeTiming {
    return value === 'saat_order' || value === 'saat_selesai';
}

export const labParameterRowSchema = z.object({
    charge_timing: z.enum(labChargeTimings),
    hold_cashier_until_complete: z.boolean(),
    version: z.number().nullable(),
    can_update: z.boolean(),
});

export const labParameterInputSchema = z.object({
    charge_timing: z.enum(labChargeTimings),
    hold_cashier_until_complete: z.boolean(),
    version: z.number().optional(),
});
