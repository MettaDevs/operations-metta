import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const script = join(import.meta.dir, '..', '..', 'scripts', 'check-i18n.ts');
let root: string;

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'check-i18n-'));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function write(path: string, text: string) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
}

function check(targetRoot = root) {
    const result = Bun.spawnSync([process.execPath, script, targetRoot], {
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return {
        exitCode: result.exitCode,
        stdout: result.stdout.toString(),
        stderr: result.stderr.toString(),
    };
}

test('check:i18n rejects missing translation keys and mismatched placeholders then accepts valid catalogs', () => {
    write(
        'packages/ui/src/locale/en.ts',
        `export const uiEnCatalog = { Simpan: 'Save', 'Item {count}': 'Items {wrong}' };\n`,
    );
    write(
        'src/platform/i18n/en.ts',
        `export const coreEnCatalog = { Keluar: 'Log out' };\n`,
    );
    write(
        'src/platform/sample.tsx',
        `const label = t('Belum ada di katalog'); const save = t('Simpan');\n`,
    );

    const rejected = check();
    expect(rejected.exitCode).toBe(1);
    expect(rejected.stderr).toContain('Belum ada di katalog');
    expect(rejected.stderr).toContain('ketidakcocokan parameter');

    write(
        'packages/ui/src/locale/en.ts',
        `export const uiEnCatalog = { Simpan: 'Save', 'Item {count}': '{count} items' };\n`,
    );
    write(
        'src/platform/sample.tsx',
        `const label = t('Keluar'); const save = t('Simpan');\n`,
    );

    const accepted = check();
    expect(accepted.exitCode).toBe(0);
    expect(accepted.stderr).toBe('');
});

test('check:i18n passes on the real repository catalogs', () => {
    const repoRoot = join(import.meta.dir, '..', '..');
    const result = check(repoRoot);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
});
