import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

// Penjaga katalog i18n: memastikan setiap kunci `t('...')` pada kode yang sudah dimigrasi ada di katalog `en` dan
// parameter `{...}` di kunci cocok dengan terjemahannya. Argumen pertama mengganti akar repo, dipakai test.

const root = resolve(process.argv[2] ?? join(import.meta.dir, '..'));
const shown = (path: string) => relative(root, path).replaceAll(sep, '/');
const violations: string[] = [];

type CatalogEntry = string | Record<string, string>;

function files(directory: string, pattern: RegExp): string[] {
    if (!existsSync(directory)) return [];
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.name === 'node_modules') return [];
        if (entry.isDirectory()) return files(path, pattern);
        return pattern.test(entry.name) ? [path] : [];
    });
}

function sourceFolders(parent: string): string[] {
    if (!existsSync(parent)) return [];
    return readdirSync(parent, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(parent, entry.name, 'src'));
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCatalog(raw: unknown): Record<string, CatalogEntry> {
    const out: Record<string, CatalogEntry> = {};
    if (!isPlainRecord(raw)) return out;
    for (const [key, value] of Object.entries(raw)) {
        if (typeof value === 'string') {
            out[key] = value;
        } else if (isPlainRecord(value)) {
            const variants: Record<string, string> = {};
            for (const [ctx, text] of Object.entries(value)) {
                if (typeof text === 'string') variants[ctx] = text;
            }
            out[key] = variants;
        }
    }
    return out;
}

async function loadCatalogFile(
    filePath: string,
): Promise<{ name: string; catalog: Record<string, CatalogEntry> } | null> {
    if (!existsSync(filePath)) return null;
    const url = `${pathToFileURL(filePath).href}?t=${Date.now()}-${Math.random()}`;
    const imported: unknown = await import(url);
    if (!isPlainRecord(imported)) return null;
    for (const [exportName, exportValue] of Object.entries(imported)) {
        if (isPlainRecord(exportValue)) {
            return {
                name: `${shown(filePath)} (${exportName})`,
                catalog: parseCatalog(exportValue),
            };
        }
    }
    return null;
}

function placeholders(text: string): string[] {
    const found = new Set<string>();
    for (const match of text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)) {
        if (match[1]) found.add(match[1]);
    }
    return [...found].sort();
}

const catalogPaths = [
    join(root, 'packages/ui/src/locale/en.ts'),
    join(root, 'src/platform/i18n/en.ts'),
    ...sourceFolders(join(root, 'modules')).map((dir) =>
        join(dir, 'locale/en.ts'),
    ),
];

const loadedCatalogs: {
    name: string;
    catalog: Record<string, CatalogEntry>;
}[] = [];
for (const path of catalogPaths) {
    const loaded = await loadCatalogFile(path);
    if (loaded) loadedCatalogs.push(loaded);
}

const mergedCatalog: Record<string, CatalogEntry> = {};
for (const { name, catalog } of loadedCatalogs) {
    for (const [key, entry] of Object.entries(catalog)) {
        mergedCatalog[key] = entry;
        const expected = placeholders(key);
        const variants: [string, string][] =
            typeof entry === 'string'
                ? [['default', entry]]
                : Object.entries(entry);
        for (const [ctx, translation] of variants) {
            const actual = placeholders(translation);
            if (JSON.stringify(expected) !== JSON.stringify(actual)) {
                violations.push(
                    `${name}: ketidakcocokan parameter untuk ${JSON.stringify(key)} (${ctx}): kunci=${JSON.stringify(expected)}, terjemahan=${JSON.stringify(actual)}`,
                );
            }
        }
    }
}

const codeFiles = [
    join(root, 'src'),
    ...sourceFolders(join(root, 'modules')),
    ...sourceFolders(join(root, 'packages')),
].flatMap((folder) => files(folder, /\.(ts|tsx)$/));

const translatorNames = new Set([
    't',
    'defaultTranslator',
    'translate',
    'translateMessage',
]);

for (const file of codeFiles) {
    const rel = shown(file);
    const source = ts.createSourceFile(
        file,
        readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
        file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const visit = (node: ts.Node) => {
        if (
            ts.isCallExpression(node) &&
            ts.isIdentifier(node.expression) &&
            translatorNames.has(node.expression.text)
        ) {
            const name = node.expression.text;
            const keyArg =
                name === 'translateMessage'
                    ? node.arguments[1]
                    : node.arguments[0];
            const ctxArg =
                name === 'translateMessage'
                    ? node.arguments[3]
                    : node.arguments[2];
            if (keyArg && ts.isStringLiteralLike(keyArg)) {
                const key = keyArg.text;
                const entry = mergedCatalog[key];
                const line =
                    source.getLineAndCharacterOfPosition(node.getStart(source))
                        .line + 1;
                if (entry === undefined) {
                    violations.push(
                        `${rel}:${line}: kunci terjemahan ${JSON.stringify(key)} belum ada di katalog \`en\`.`,
                    );
                } else if (
                    ctxArg &&
                    ts.isStringLiteralLike(ctxArg) &&
                    typeof entry === 'object' &&
                    entry[ctxArg.text] === undefined &&
                    entry.default === undefined
                ) {
                    violations.push(
                        `${rel}:${line}: konteks ${JSON.stringify(ctxArg.text)} untuk ${JSON.stringify(key)} belum ada di katalog \`en\`.`,
                    );
                }
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
}

if (violations.length) {
    console.error(violations.join('\n'));
    console.error(`${violations.length} i18n rule violation(s).`);
    process.exit(1);
}
console.log(
    `i18n catalogs hold (${Object.keys(mergedCatalog).length} keys across ${loadedCatalogs.length} catalog(s), ${codeFiles.length} source files).`,
);
