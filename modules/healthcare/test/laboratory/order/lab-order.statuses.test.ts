import { describe, expect, test } from 'bun:test';
import {
    canTransitionLabOrder,
    isLabOrderEditableClinically,
} from '../../../src/laboratory/order/lab-order.statuses.ts';

describe('lab order status state machine', () => {
    test('allows valid forward transitions', () => {
        expect(canTransitionLabOrder('menunggu', 'diproses')).toBe(true);
        expect(canTransitionLabOrder('menunggu', 'selesai')).toBe(true);
        expect(canTransitionLabOrder('menunggu', 'batal')).toBe(true);
        expect(canTransitionLabOrder('diproses', 'selesai')).toBe(true);
        expect(canTransitionLabOrder('diproses', 'batal')).toBe(true);
    });

    test('blocks transitions out of terminal states', () => {
        expect(canTransitionLabOrder('selesai', 'menunggu')).toBe(false);
        expect(canTransitionLabOrder('selesai', 'diproses')).toBe(false);
        expect(canTransitionLabOrder('selesai', 'batal')).toBe(false);
        expect(canTransitionLabOrder('batal', 'menunggu')).toBe(false);
        expect(canTransitionLabOrder('batal', 'diproses')).toBe(false);
        expect(canTransitionLabOrder('batal', 'selesai')).toBe(false);
    });

    test('keeps clinical results editable until cancelled', () => {
        expect(isLabOrderEditableClinically('menunggu')).toBe(true);
        expect(isLabOrderEditableClinically('diproses')).toBe(true);
        expect(isLabOrderEditableClinically('selesai')).toBe(true);
        expect(isLabOrderEditableClinically('batal')).toBe(false);
    });
});
