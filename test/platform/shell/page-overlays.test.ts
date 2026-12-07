import { expect, test } from 'bun:test';
import {
    pushPageOverlay,
    removePageOverlay,
    type PageOverlayEntry,
} from '../../../src/platform/shell/page-overlays.tsx';

function idSequence(): () => string {
    let n = 0;
    return () => {
        n += 1;
        return `overlay-${n}`;
    };
}

test('pushPageOverlay stacks distinct pages in order so nested search lookups work', () => {
    const nextId = idSequence();
    let stack: readonly PageOverlayEntry[] = [];

    stack = pushPageOverlay(
        stack,
        { href: '/sysadmin/address-book/vendors', title: 'Vendor' },
        nextId,
    );
    stack = pushPageOverlay(
        stack,
        { href: '/inventory/units-of-measure', title: 'Satuan' },
        nextId,
    );

    expect(stack).toEqual([
        {
            id: 'overlay-1',
            href: '/sysadmin/address-book/vendors',
            title: 'Vendor',
        },
        {
            id: 'overlay-2',
            href: '/inventory/units-of-measure',
            title: 'Satuan',
        },
    ]);
});

test('pushPageOverlay focuses an already open page by moving it to the top without duplicating', () => {
    const nextId = idSequence();
    let stack: readonly PageOverlayEntry[] = [];

    stack = pushPageOverlay(
        stack,
        { href: '/sysadmin/address-book/vendors', title: 'Vendor' },
        nextId,
    );
    stack = pushPageOverlay(
        stack,
        { href: '/inventory/units-of-measure', title: 'Satuan' },
        nextId,
    );
    stack = pushPageOverlay(
        stack,
        { href: '/sysadmin/address-book/vendors', title: 'Vendor' },
        nextId,
    );

    expect(stack.map((item) => item.id)).toEqual(['overlay-2', 'overlay-1']);
});

test('removePageOverlay pops only the closed layer and preserves underlying layers', () => {
    const stack: readonly PageOverlayEntry[] = [
        {
            id: 'overlay-1',
            href: '/sysadmin/address-book/vendors',
            title: 'Vendor',
        },
        {
            id: 'overlay-2',
            href: '/inventory/units-of-measure',
            title: 'Satuan',
        },
    ];

    expect(removePageOverlay(stack, 'overlay-2')).toEqual([
        {
            id: 'overlay-1',
            href: '/sysadmin/address-book/vendors',
            title: 'Vendor',
        },
    ]);
    expect(removePageOverlay(stack, 'overlay-99')).toEqual(stack);
});
