// Dijalankan lewat `runScenario` dengan `--preload ./dom.ts`, jadi DOM sudah terpasang sebelum modul apa pun dimuat.
import assert from 'node:assert/strict';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { DateRangePicker } from '../../src/components/date-range-picker.tsx';
import type { DateRangeValue } from '../../src/components/date-range-picker.tsx';

const root = createRoot(document.getElementById('root')!);
const h = React.createElement;
const tick = () => new Promise((resolve) => setTimeout(resolve, 35));
const values: DateRangeValue[] = [];
const act = (run: () => void) =>
    React.act(async () => {
        run();
        await tick();
    });
const buttonNamed = (name: string) =>
    [...document.querySelectorAll('button')].find(
        (element) => element.textContent.trim() === name,
    );
const calendarDay = (day: string) =>
    [
        ...document.querySelectorAll<HTMLButtonElement>(
            '[data-slot="calendar"] td:not([data-outside="true"]) button',
        ),
    ].find((element) => element.textContent.trim() === day)!;
const trigger = () =>
    document.querySelector<HTMLButtonElement>(
        '[data-slot="date-range-picker"] button',
    )!;

function Harness({ initial }: { initial: DateRangeValue }) {
    const [value, setValue] = React.useState(initial);

    return h(DateRangePicker, {
        label: 'Periode',
        value,
        onValueChange: (next: DateRangeValue) => {
            values.push(next);
            setValue(next);
        },
    });
}

try {
    await act(() =>
        root.render(
            h(Harness, {
                key: 'october',
                initial: { from: '2026-10-05', to: '2026-10-09' },
            }),
        ),
    );
    assert.match(trigger().textContent, /05\/10\/2026 – 09\/10\/2026/);

    await act(() => trigger().click());
    assert.equal(
        document.querySelectorAll('[data-slot="calendar"] table').length,
        1,
        'shows exactly one calendar month',
    );
    assert.equal(
        buttonNamed('Hari ini'),
        undefined,
        'does not render bottom presets',
    );
    assert.equal(
        document.querySelectorAll('[data-slot="calendar"] select').length,
        2,
        'keeps month and year dropdowns',
    );

    // Range starts at 05..09: clicking 12 extends end to 12 instead of wiping 05.
    await act(() => calendarDay('12').click());
    assert.deepEqual(
        values.at(-1),
        { from: '2026-10-05', to: '2026-10-12' },
        'clicking after to extends the existing range',
    );
    // Clicking active endpoint 12 collapses to 12..12; clicking 12 again clears selection.
    await act(() => calendarDay('12').click());
    assert.deepEqual(
        values.at(-1),
        { from: '2026-10-12', to: '2026-10-12' },
        'first click on active endpoint collapses to that day',
    );
    await act(() => calendarDay('12').click());
    assert.deepEqual(
        values.at(-1),
        { from: '', to: '' },
        'second click on active single date clears the selection',
    );

    // Fresh range 1..5 -> extend to 6 -> pick 20..18 backward.
    await act(() => calendarDay('1').click());
    assert.deepEqual(values.at(-1), { from: '2026-10-01', to: '2026-10-01' });
    await act(() => calendarDay('5').click());
    assert.deepEqual(values.at(-1), { from: '2026-10-01', to: '2026-10-05' });
    await act(() => calendarDay('6').click());
    assert.deepEqual(
        values.at(-1),
        { from: '2026-10-01', to: '2026-10-06' },
        'clicking 6 after selecting 1-5 extends to 1-6',
    );
    await act(() => calendarDay('6').click());
    await act(() => calendarDay('6').click());
    assert.deepEqual(values.at(-1), { from: '', to: '' });
    await act(() => calendarDay('20').click());
    await act(() => calendarDay('18').click());
    assert.deepEqual(
        values.at(-1),
        { from: '2026-10-18', to: '2026-10-20' },
        'an earlier second click becomes the start',
    );

    await act(() =>
        root.render(
            h(Harness, {
                key: 'reversed',
                initial: { from: '2026-10-09', to: '2026-10-01' },
            }),
        ),
    );
    assert.equal(trigger().getAttribute('aria-invalid'), 'true');
    await act(() => trigger().click());
    assert.match(
        document.querySelector('[role="alert"]')?.textContent ?? '',
        /tidak boleh sebelum tanggal awal/,
        'a reversed range from the URL shows an error',
    );
} finally {
    React.act(() => {
        root.unmount();
    });
}
