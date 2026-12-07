import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { applyCoreErpTheme } from '../src/theme.ts';

function parseCssCustomProperties(block: string): Map<string, string> {
    const vars = new Map<string, string>();
    for (const match of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
        const [, name, value] = match;
        if (name && value) {
            vars.set(name, value.trim());
        }
    }
    return vars;
}

function oklchLightness(value: string): number {
    const match = /^oklch\(\s*([\d.]+)/.exec(value);
    assert.ok(match?.[1], `Expected oklch() color, got "${value}"`);
    return Number(match[1]);
}

test('applyCoreErpTheme toggles .dark, data-font, and colorScheme on documentElement', () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const previousDescriptor = Object.getOwnPropertyDescriptor(
        globalThis,
        'document',
    );
    Object.defineProperty(globalThis, 'document', {
        configurable: true,
        writable: true,
        value: dom.window.document,
    });

    try {
        const root = dom.window.document.documentElement;

        applyCoreErpTheme();
        assert.equal(root.classList.contains('dark'), false);
        assert.equal(root.dataset.font, 'poppins');
        assert.equal(root.style.colorScheme, 'light');

        applyCoreErpTheme({ appearance: 'dark', font: 'geist' });
        assert.equal(root.classList.contains('dark'), true);
        assert.equal(root.dataset.font, 'geist');
        assert.equal(root.style.colorScheme, 'dark');

        applyCoreErpTheme({ appearance: 'light', font: 'poppins' });
        assert.equal(root.classList.contains('dark'), false);
        assert.equal(root.dataset.font, 'poppins');
        assert.equal(root.style.colorScheme, 'light');
    } finally {
        if (previousDescriptor) {
            Object.defineProperty(globalThis, 'document', previousDescriptor);
        } else {
            delete (globalThis as { document?: Document }).document;
        }
        dom.window.close();
    }
});

test('styles.css defines semantic tokens and distinct Variant 4 dark surface levels', async () => {
    const css = await Bun.file(
        join(import.meta.dir, '..', 'src', 'styles.css'),
    ).text();

    const themeBlock = /@theme\s*\{([\s\S]*?)\n\}/.exec(css)?.[1];
    assert.ok(themeBlock, 'styles.css must define @theme');
    for (const token of [
        '--color-surface-shell',
        '--color-control',
        '--color-control-foreground',
        '--color-control-border',
        '--color-control-placeholder',
        '--color-control-focus',
        '--color-tooltip',
        '--color-tooltip-foreground',
        '--color-tooltip-border',
    ]) {
        assert.ok(themeBlock.includes(token), `@theme must register ${token}`);
    }

    const darkBlock = /\.dark\s*\{([\s\S]*?)\n\}/.exec(css)?.[1];
    assert.ok(darkBlock, 'styles.css must define .dark');
    const darkVars = parseCssCustomProperties(darkBlock);

    const surfaces = [
        '--surface-shell',
        '--sidebar',
        '--background',
        '--card',
        '--popover',
    ].map((name) => {
        const value = darkVars.get(name);
        assert.ok(value, `.dark must define ${name}`);
        return oklchLightness(value);
    });
    assert.equal(
        new Set(surfaces).size,
        5,
        'Dark surfaces must have 5 distinct lightness levels',
    );
    assert.ok(
        surfaces[0]! < surfaces[1]! &&
            surfaces[1]! < surfaces[2]! &&
            surfaces[2]! < surfaces[3]! &&
            surfaces[3]! < surfaces[4]!,
        `Dark surfaces must ascend from shell to popover: ${surfaces.join(', ')}`,
    );

    const primaryFg = darkVars.get('--primary-foreground');
    assert.ok(primaryFg, '.dark must define --primary-foreground');
    assert.ok(
        oklchLightness(primaryFg) < 0.3,
        `.dark --primary-foreground must stay dark for light primary fill, got ${primaryFg}`,
    );

    assert.match(css, /\[data-slot='date-picker-trigger'\]/);
    assert.match(css, /\[data-slot='floating-label'\]/);
    assert.match(
        css,
        /\[data-seamless-header\]\s*\{[\s\S]*?--data-table-header-background:\s*var\(--surface-shell\)/,
    );
});

test('components contain zero hardcoded light surface or semi-transparent dark input regressions', async () => {
    const componentsDir = join(import.meta.dir, '..', 'src', 'components');
    const files = readdirSync(componentsDir).filter((file) =>
        file.endsWith('.tsx'),
    );
    assert.ok(files.length > 0);

    const forbidden = [
        /\bbg-white\b/,
        /\bborder-slate-200\b/,
        /\btext-slate-900\b/,
        /dark:bg-input\/30/,
    ];

    for (const file of files) {
        const source = await Bun.file(join(componentsDir, file)).text();
        for (const pattern of forbidden) {
            assert.doesNotMatch(
                source,
                pattern,
                `${file} must not contain ${pattern}`,
            );
        }
    }
});
