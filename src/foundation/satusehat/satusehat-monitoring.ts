import type { TranslateFn } from '@operations-metta/ui/i18n';
import { z } from 'zod';

export const deliveryStates = [
    'queued',
    'processing',
    'retry',
    'blocked',
    'uncertain',
    'sent',
] as const;
export const deliveryStatusSchema = z.enum(['pending', ...deliveryStates]);
export type DeliveryStatus = z.infer<typeof deliveryStatusSchema>;

export function deliveryStatusLabel(
    status: DeliveryStatus,
    t: TranslateFn,
): string {
    switch (status) {
        case 'pending':
            return t('Belum terkirim');
        case 'queued':
            return t('Dalam antrean');
        case 'processing':
            return t('Sedang dikirim');
        case 'retry':
            return t('Menunggu percobaan ulang');
        case 'blocked':
            return t('Perlu diperiksa');
        case 'uncertain':
            return t('Perlu rekonsiliasi');
        case 'sent':
            return t('Terkirim');
    }
}
