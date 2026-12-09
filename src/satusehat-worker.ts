import { z } from 'zod';
import {
    readSatusehatAllergies,
    readSatusehatCarePlans,
    readSatusehatClinicalHistory,
    readSatusehatIdentity,
    readSatusehatImmunizations,
    readSatusehatKia,
    readSatusehatLab,
    readSatusehatPrescriptions,
    readSatusehatProcedures,
    readSatusehatVisit,
} from '../modules/healthcare/src/index.ts';
import {
    readSatusehatDispenses,
    readSatusehatPrescriptionReviews,
} from '../modules/pharmacy/src/index.ts';
import {
    processSatusehatEncounter,
    publishSatusehatAllergies,
    publishSatusehatCarePlans,
    publishSatusehatClinicalHistory,
    publishSatusehatImmunizations,
    publishSatusehatKia,
    publishSatusehatLab,
    publishSatusehatPharmacy,
    publishSatusehatProcedures,
} from './foundation/satusehat/index.ts';
import { loadConfig } from './platform/config/index.ts';
import {
    createPool,
    Database,
    sqlErrorCode,
} from './platform/database/index.ts';

const config = loadConfig();
const runtime = createPool(config);
const pools = new Map([[config.DB_DATABASE, runtime]]);
const pollMs = 2_000;
const shutdown = new AbortController();
const isStopping = () => shutdown.signal.aborted;
let wake: (() => void) | undefined;
for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.on(signal, () => {
        shutdown.abort();
        wake?.();
    });

async function databases() {
    if (!config.BASE_DOMAIN) return [config.DB_DATABASE];
    const routes = z.array(z.object({ database_name: z.string() })).parse(
        await runtime`select distinct database_name from environment_routes
                      where disabled_at is null and database_name is not null`,
    );
    return [
        ...new Set([
            config.DB_DATABASE,
            ...routes.map((row) => row.database_name),
        ]),
    ];
}

try {
    while (!isStopping()) {
        let worked = false;
        try {
            const active = await databases();
            for (const [name, pool] of pools) {
                if (active.includes(name)) continue;
                await pool.end({ timeout: 5 });
                pools.delete(name);
            }
            for (const name of active) {
                if (isStopping()) break;
                let pool = pools.get(name);
                if (!pool) {
                    pool = createPool({
                        ...config,
                        DB_DATABASE: name,
                        DB_POOL_SIZE: 1,
                    });
                    pools.set(name, pool);
                }
                try {
                    const reserved = await pool.reserve();
                    try {
                        const db = new Database(
                            reserved,
                            config.TRACE_FILE,
                            Bun.randomUUIDv7(),
                        );
                        const available = await db.one(
                            z.object({ ready: z.boolean() }),
                            "select to_regclass('public.satusehat_encounters') is not null as ready",
                        );
                        if (available?.ready)
                            worked =
                                (await processSatusehatEncounter(
                                    db,
                                    config.key,
                                    readSatusehatVisit,
                                    readSatusehatIdentity,
                                    [
                                        async (context) =>
                                            (
                                                await publishSatusehatAllergies(
                                                    context,
                                                    readSatusehatAllergies,
                                                )
                                            ).map((id) => ({
                                                section: 'allergies',
                                                reference:
                                                    'AllergyIntolerance/' + id,
                                            })),
                                        (context) =>
                                            publishSatusehatClinicalHistory(
                                                context,
                                                readSatusehatClinicalHistory,
                                            ),
                                        (context) =>
                                            publishSatusehatProcedures(
                                                context,
                                                readSatusehatProcedures,
                                            ),
                                        (context) =>
                                            publishSatusehatCarePlans(
                                                context,
                                                readSatusehatCarePlans,
                                            ),
                                        (context) =>
                                            publishSatusehatPharmacy(
                                                context,
                                                readSatusehatPrescriptions,
                                                readSatusehatDispenses,
                                                readSatusehatPrescriptionReviews,
                                            ),
                                        (context) =>
                                            publishSatusehatLab(
                                                context,
                                                readSatusehatLab,
                                            ),
                                        async (context) => {
                                            await publishSatusehatImmunizations(
                                                context,
                                                readSatusehatImmunizations,
                                            );
                                        },
                                        async (context) =>
                                            (
                                                await publishSatusehatKia(
                                                    context,
                                                    readSatusehatKia,
                                                )
                                            ).references,
                                    ],
                                )) || worked;
                    } finally {
                        reserved.release();
                    }
                } catch (error) {
                    process.stderr.write(
                        JSON.stringify({
                            event: 'satusehat-worker-error',
                            code: sqlErrorCode(error) ?? 'internal',
                        }) + '\n',
                    );
                }
            }
        } catch (error) {
            process.stderr.write(
                JSON.stringify({
                    event: 'satusehat-worker-discovery-error',
                    code: sqlErrorCode(error) ?? 'internal',
                }) + '\n',
            );
        }
        if (worked || isStopping()) continue;
        await new Promise<void>((done) => {
            const timer = setTimeout(done, pollMs);
            wake = () => {
                clearTimeout(timer);
                done();
            };
        });
        wake = undefined;
    }
} finally {
    await Promise.all(
        [...pools.values()].map((pool) => pool.end({ timeout: 5 })),
    );
}
