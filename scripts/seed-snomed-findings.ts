import { SQL } from 'bun';
import { readFileSync } from 'node:fs';
import { z } from 'zod';

const CORPUS_PATH =
    process.env.SNOMED_CORPUS_PATH ??
    'D:/puskesmas/dev-puskesmas/.docs/snomed-research-20261006/excel-anamnesis-20261009/corpus.json';
const BRANCH = process.env.SNOMED_BRANCH ?? 'MAIN/2026-09-01';
const DB_HOST = process.env.DB_HOST ?? '127.0.0.1';
const DB_PORT = Number(process.env.DB_PORT ?? 55498);
const DB_USER = process.env.DB_USERNAME ?? 'ci';
const DB_PASS = process.env.DB_PASSWORD ?? 'ci-only-not-a-secret';
const DATABASES = (
    process.env.SNOMED_DATABASES ??
    'operations_dev_klinik_contoh_production,operations_dev_klinik_contoh_demo'
)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

function canon(s: string): string {
    return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseEntry(code: string, doc: string) {
    const terms = doc
        .split(';')
        .map((t) => t.trim())
        .filter(Boolean);
    const fsn =
        terms.find((t) =>
            /\((?:finding|disorder|situation|event)\)$/.test(t),
        ) ??
        terms[0] ??
        code;
    const preferred =
        terms.find(
            (t) => !/\((?:finding|disorder|situation|event)\)$/.test(t),
        ) ?? fsn.replace(/\s*\((?:finding|disorder|situation|event)\)$/, '');
    const synonyms = terms.join('; ');
    const aliases = new Set<string>();
    for (const t of terms) {
        const stripped = t.replace(
            /\s*\((?:finding|disorder|situation|event)\)$/,
            '',
        );
        const c = canon(stripped);
        if (c.length >= 2 && c.length <= 280) aliases.add(c);
    }
    return {
        kode: code.trim(),
        preferred_term: preferred.slice(0, 300),
        fsn: fsn.slice(0, 350),
        synonyms,
        aliases: Array.from(aliases),
    };
}

const corpusSchema = z.object({
    codes: z.array(z.string()),
    documents: z.array(z.string()),
});
const raw = corpusSchema.parse(JSON.parse(readFileSync(CORPUS_PATH, 'utf8')));
const entries = raw.codes.map((code, idx) =>
    parseEntry(code, raw.documents[idx] ?? ''),
);
console.log(
    `Parsed ${entries.length} SNOMED Clinical Finding concepts from ${CORPUS_PATH}`,
);

for (const database of DATABASES) {
    const started = performance.now();
    const sql = new SQL({
        host: DB_HOST,
        port: DB_PORT,
        database,
        username: DB_USER,
        password: DB_PASS,
    });
    const existing =
        await sql`SELECT count(*)::int AS c FROM sim_ref_snomed_finding`;
    if (existing[0]?.c >= entries.length) {
        console.log(
            `[${database}] already seeded (${existing[0].c} concepts), skipping.`,
        );
        await sql.close();
        continue;
    }

    const BATCH = 1500;
    for (let i = 0; i < entries.length; i += BATCH) {
        const chunk = entries.slice(i, i + BATCH);
        const kodes = chunk.map((e) => e.kode);
        const pts = chunk.map((e) => e.preferred_term);
        const fsns = chunk.map((e) => e.fsn);
        const syns = chunk.map((e) => e.synonyms);
        await sql.unsafe(
            `INSERT INTO sim_ref_snomed_finding (kode, preferred_term, fsn, synonyms, branch)
             SELECT k, p, f, s, $5
             FROM unnest($1::varchar[], $2::varchar[], $3::varchar[], $4::text[]) AS t(k, p, f, s)
             ON CONFLICT (kode) DO UPDATE SET
               preferred_term = EXCLUDED.preferred_term,
               fsn = EXCLUDED.fsn,
               synonyms = EXCLUDED.synonyms,
               branch = EXCLUDED.branch`,
            [kodes, pts, fsns, syns, BRANCH],
        );

        const aliasNorms: string[] = [];
        const aliasKodes: string[] = [];
        for (const e of chunk) {
            for (const a of e.aliases) {
                aliasNorms.push(a);
                aliasKodes.push(e.kode);
            }
        }
        if (aliasNorms.length > 0) {
            await sql.unsafe(
                `INSERT INTO sim_ref_snomed_finding_alias (alias_norm, kode)
                 SELECT a, k
                 FROM unnest($1::varchar[], $2::varchar[]) AS t(a, k)
                 ON CONFLICT DO NOTHING`,
                [aliasNorms, aliasKodes],
            );
        }
    }

    const finalCnt =
        await sql`SELECT count(*)::int AS c FROM sim_ref_snomed_finding`;
    const aliasCnt =
        await sql`SELECT count(*)::int AS c FROM sim_ref_snomed_finding_alias`;
    const elapsedSec = ((performance.now() - started) / 1000).toFixed(1);
    console.log(
        `[${database}] seeded ${finalCnt[0].c} concepts + ${aliasCnt[0].c} aliases in ${elapsedSec}s`,
    );
    await sql.close();
}
