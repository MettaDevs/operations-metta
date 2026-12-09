import { z } from 'zod';
import type { Database } from '../../platform/database/index.ts';
import { onEvent, type EventEnvelope } from '../../platform/events/index.ts';
import {
    SatusehatFailure,
    type FhirResource,
    type IdentityType,
    type SatusehatClient,
} from './satusehat.client.ts';
import {
    encounterIdentifier,
    encounterPayload,
    type Destination,
    type VisitSource,
} from './satusehat.encounter.ts';
import { checkIdentity, type IdentitySource } from './satusehat.identity.ts';
import { readVisitEpisodeOfCareIds } from './satusehat.kia.ts';
import {
    outpatientFacts,
    publishOutpatientSummary,
    type PublishClinical,
    type SummaryReference,
} from './satusehat.outpatient.ts';
import {
    connection,
    facilityArgs,
    sandboxClient,
    scopeArgs,
    type Scope,
} from './satusehat.settings.ts';

export type ReadVisit = (
    db: Database,
    scope: Scope,
    id: string,
) => Promise<VisitSource | undefined>;
export type ReadIdentity = (
    db: Database,
    tenantId: string,
    type: IdentityType,
    id: string,
) => Promise<IdentitySource | undefined>;

const visitEvent = z.object({
    visit_id: z.uuid(),
    registration_number: z.string().min(1).optional(),
    section_kind: z.string().optional(),
});
let registered = false;
export function registerSatusehatEvents() {
    if (registered) return;
    registered = true;
    onEvent('healthcare.visit.registered.v1', 'core', enqueue);
    onEvent('healthcare.visit.changed.v1', 'core', enqueue);
    onEvent('healthcare.visit.completed.v1', 'core', enqueue);
    onEvent('healthcare.visit.cancelled.v1', 'core', enqueue);
    onEvent('healthcare.visit.reopened.v1', 'core', enqueue);
    onEvent('healthcare.prescription.issued.v1', 'core', enqueue);
    onEvent('healthcare.lab.changed.v1', 'core', enqueue);
}

async function enqueue(db: Database, event: EventEnvelope) {
    const parsed = visitEvent.safeParse(event.data);
    if (!parsed.success || !event.legal_entity_id) return;
    const { visit_id, registration_number } = parsed.data;
    if (event.type === 'healthcare.visit.registered.v1') {
        if (parsed.data.section_kind !== 'rawat_jalan' || !registration_number)
            return;
        await db.execute(
            `insert into satusehat_encounters
                (tenant_id, legal_entity_id, visit_id, registration_number, org_unit_id, correlation_id, facility_id, state, issue_code)
             select $1, $2, $3, $4, $5, $6, c.facility_id,
                    case when c.enabled_since <= $7::timestamptz then 'queued' else 'blocked' end,
                    case when c.facility_id is null then 'facility_mapping_required'
                         when c.enabled_since is null or c.enabled_since > $7::timestamptz then 'connection_disabled' end
             from (select 1) seed left join lateral (
                 select p.facility_id, p.enabled_since from satusehat_connections p
                 where p.tenant_id = $1 and p.legal_entity_id = $2
                   and (p.facility_id = $5 or (p.facility_id = p.legal_entity_id and not exists (
                       select 1 from satusehat_connections f where f.tenant_id = p.tenant_id
                         and f.legal_entity_id = p.legal_entity_id and f.facility_id <> f.legal_entity_id
                   )))
                 limit 1
             ) c on true
             where exists (select 1 from satusehat_connections p where p.tenant_id = $1 and p.legal_entity_id = $2)
             on conflict (tenant_id, legal_entity_id, visit_id) do nothing`,
            [
                event.tenant_id,
                event.legal_entity_id,
                visit_id,
                registration_number,
                event.org_unit_id ?? null,
                event.correlation_id,
                event.occurred_at,
            ],
        );
        return;
    }
    await db.execute(
        `update satusehat_encounters set revision = revision + 1, state = case when facility_id is null then 'blocked' else 'queued' end, attempts = 0,
              correlation_id = $4, run_at = now(), updated_at = now()
         where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3`,
        [
            event.tenant_id,
            event.legal_entity_id,
            visit_id,
            event.correlation_id,
        ],
    );
}

const claimSchema = z.object({
    tenant_id: z.uuid(),
    legal_entity_id: z.uuid(),
    visit_id: z.uuid(),
    registration_number: z.string(),
    revision: z.number(),
    claim_id: z.uuid(),
    facility_id: z.uuid(),
    attempts: z.number(),
    create_pending: z.boolean(),
    remote_id: z.string().nullable(),
});
type Job = z.infer<typeof claimSchema>;

async function claim(db: Database) {
    return db.one(
        claimSchema,
        `with next_job as (
             select j.tenant_id, j.legal_entity_id, j.visit_id
             from satusehat_encounters j join satusehat_connections c using (tenant_id, legal_entity_id, facility_id)
             where c.enabled_since is not null and j.state in ('queued', 'retry', 'uncertain') and j.run_at <= now()
               and (j.lease_until is null or j.lease_until <= now())
             order by j.run_at, j.tenant_id, j.visit_id
             limit 1 for update of j skip locked
         )
         update satusehat_encounters j set claim_id = $1, lease_until = now() + interval '5 minutes',
            attempts = j.attempts + 1, updated_at = now()
         from next_job where (j.tenant_id, j.legal_entity_id, j.visit_id) =
            (next_job.tenant_id, next_job.legal_entity_id, next_job.visit_id)
         returning j.*`,
        [Bun.randomUUIDv7()],
    );
}

function claimArgs(job: Job) {
    return [job.tenant_id, job.legal_entity_id, job.visit_id, job.claim_id];
}

async function deliveryCheckpoint(
    db: Database,
    job: Job,
    pending: boolean,
    id?: string,
) {
    const saved = await db.execute(
        `update satusehat_encounters
         set create_pending = $5, remote_id = coalesce($6, remote_id), updated_at = now()
         where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3 and claim_id = $4
           and lease_until > now()`,
        [...claimArgs(job), pending, id ?? null],
    );
    if (!saved) throw new SatusehatFailure('claim_lost');
}

async function finish(
    db: Database,
    job: Job,
    failure?: SatusehatFailure,
    skipped = false,
) {
    const transient =
        failure?.code === 'rate_limited' ||
        failure?.code === 'service_unavailable';
    const delay = Math.max(
        failure?.retrySeconds ?? 0,
        Math.min(3600, 15 * 2 ** Math.min(job.attempts - 1, 8)),
    );
    const state = failure
        ? failure.uncertain
            ? 'uncertain'
            : transient
              ? 'retry'
              : 'blocked'
        : 'sent';
    await db.execute(
        `update satusehat_encounters set
           applied_revision = case when $6 = 'sent' then greatest(applied_revision, $5) else applied_revision end,
           state = case when revision <> $5 then 'queued' else $6 end,
           run_at = case when revision <> $5 then now() else now() + $7 * interval '1 second' end,
           issue_code = $8, issue_field = $9, issue_rule = $10, http_status = $11, issue_resource_key = $12,
           claim_id = null, lease_until = null, updated_at = now()
         where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3 and claim_id = $4`,
        [
            ...claimArgs(job),
            job.revision,
            state,
            Math.min(delay, 86_400),
            failure?.code ?? (skipped ? 'cancelled_before_send' : null),
            failure?.field ?? null,
            failure?.rule ?? null,
            failure?.status ?? null,
            failure?.resourceKey ?? null,
        ],
    );
}

async function identity(
    db: Database,
    scope: Scope,
    key: Uint8Array,
    client: SatusehatClient,
    read: ReadIdentity,
    type: IdentityType,
    id: string,
) {
    const source = await read(db, scope.tenantId, type, id);
    const result = source
        ? await checkIdentity(db, scope, key, client, type, source, {
              useStored: true,
          })
        : null;
    if (result?.status !== 'verified')
        throw new SatusehatFailure(
            (type === 'Patient' ? 'patient_' : 'practitioner_') +
                (result?.status ?? 'missing'),
            type === 'Patient'
                ? 'Encounter.subject'
                : 'Encounter.participant.individual',
        );
    return result.ihs;
}

async function encounterLocations(
    db: Database,
    scope: Scope,
    destinations: Destination[],
) {
    const mappings = await db.rows(
        z.object({
            section_id: z.uuid(),
            room_id: z.uuid().nullable(),
            location_id: z.string(),
        }),
        'select section_id, room_id, location_id from satusehat_locations where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3',
        facilityArgs(scope),
    );
    return destinations.map((destination) => {
        const exact = mappings.find(
            (mapping) =>
                mapping.section_id === destination.section_id &&
                mapping.room_id === destination.room_id,
        );
        if (!exact)
            throw new SatusehatFailure(
                'location_mapping_required',
                'Encounter.location.location',
                undefined,
                '10120',
            );
        return { id: exact.location_id, destination };
    });
}

export function encounterMatches(
    found: FhirResource,
    organization: string,
    number: string,
    ihs: string,
) {
    return (
        found.serviceProvider?.reference === `Organization/${organization}` &&
        found.subject?.reference === `Patient/${ihs}` &&
        found.identifier?.some(
            (id) =>
                id.system === encounterIdentifier(organization) &&
                id.value === number,
        ) === true
    );
}

async function reconcile(
    client: SatusehatClient,
    organization: string,
    number: string,
    ihs: string,
) {
    // Katalog Encounter mendokumentasikan pencarian menurut subject. Cocokkan namespace, NoReg, pasien dan organisasi.
    // Hasil kosong/terpotong tidak membuktikan POST gagal. Tetap tahan dan jangan buat Encounter kedua.
    const result = await client.search('Encounter', { subject: ihs });
    const matches = result.resources.filter((item) =>
        encounterMatches(item, organization, number, ihs),
    );
    const [match, other] = matches;
    if (result.incomplete || !match || other)
        throw new SatusehatFailure(
            'reconciliation_required',
            'Encounter.identifier',
            undefined,
            undefined,
            undefined,
            true,
        );
    return match.id;
}

async function sync(
    db: Database,
    job: Job,
    key: Uint8Array,
    readVisit: ReadVisit,
    readIdentity: ReadIdentity,
    publishClinical: readonly PublishClinical[],
): Promise<boolean> {
    const scope: Scope = {
        tenantId: job.tenant_id,
        legalEntityId: job.legal_entity_id,
        facilityId: job.facility_id,
    };
    const settings = await connection(db, scope);
    if (!settings?.enabled) throw new SatusehatFailure('connection_disabled');
    const visit = await readVisit(db, scope, job.visit_id);
    if (visit?.number !== job.registration_number)
        throw new SatusehatFailure('visit_source_missing');
    if (visit.status === 'batal' && !job.remote_id && !job.create_pending)
        return true;
    const client = sandboxClient(scope, key, settings);
    const patientIhs = await identity(
        db,
        scope,
        key,
        client,
        readIdentity,
        'Patient',
        visit.patient_id,
    );
    let remoteId = job.remote_id ?? undefined;
    if (!remoteId && job.create_pending) {
        remoteId = await reconcile(
            client,
            settings.organization_id,
            visit.number,
            patientIhs,
        );
        await deliveryCheckpoint(db, job, false, remoteId);
    }

    const body = async (
        forUpdate?: string,
        conditionIds: string[] = [],
        complaintIds: string[] = [],
    ) => {
        const destinations = forUpdate
            ? visit.destinations
            : visit.destinations.slice(0, 1);
        const locations = await encounterLocations(
            db,
            scope,
            destinations.map((row) =>
                forUpdate ? row : { ...row, room_id: null },
            ),
        );
        const participants = new Map<string, 'ATND' | 'PART'>();
        for (const row of destinations) {
            const performers = forUpdate
                ? ([
                      [row.scheduled_id, 'ATND'],
                      [row.doctor_id, 'ATND'],
                      [row.nurse_id, 'PART'],
                  ] as const)
                : ([[row.scheduled_id ?? row.doctor_id, 'ATND']] as const);
            for (const [localId, role] of performers) {
                if (!localId) continue;
                const ihs = await identity(
                    db,
                    scope,
                    key,
                    client,
                    readIdentity,
                    'Practitioner',
                    localId,
                );
                if (!participants.has(ihs) || role === 'ATND')
                    participants.set(ihs, role);
            }
        }
        const episodeOfCareIds = forUpdate
            ? await readVisitEpisodeOfCareIds(db, scope, visit.id)
            : [];
        return encounterPayload({
            visit,
            organizationId: settings.organization_id,
            patientIhs,
            locations,
            participants: [...participants].map(([ihs, role]) => ({
                ihs,
                role,
            })),
            conditionIds,
            complaintIds,
            episodeOfCareIds,
            remoteId: forUpdate,
        });
    };

    if (!remoteId) {
        const payload = await body();
        await deliveryCheckpoint(db, job, true);
        try {
            const created = await client.writeEncounter(payload);
            if (
                !encounterMatches(
                    created,
                    settings.organization_id,
                    visit.number,
                    patientIhs,
                )
            )
                throw new SatusehatFailure(
                    'invalid_create_response',
                    'Encounter.identifier',
                    undefined,
                    undefined,
                    undefined,
                    true,
                );
            remoteId = created.id;
        } catch (error) {
            if (error instanceof SatusehatFailure && !error.uncertain)
                await deliveryCheckpoint(db, job, false);
            throw error;
        }
        await deliveryCheckpoint(db, job, false, remoteId);
        if (visit.status === 'terdaftar' && !publishClinical.length)
            return false;
    }
    const current = await client.read('Encounter', remoteId);
    if (
        !encounterMatches(
            current,
            settings.organization_id,
            visit.number,
            patientIhs,
        )
    )
        throw new SatusehatFailure(
            'remote_identity_mismatch',
            'Encounter.identifier',
        );
    const clinical = {
        db,
        scope,
        visit,
        client,
        patientIhs,
        encounterId: remoteId,
        organizationId: settings.organization_id,
        practitioner: (id: string) =>
            identity(db, scope, key, client, readIdentity, 'Practitioner', id),
    };
    let facts: Awaited<ReturnType<typeof outpatientFacts>> | undefined;
    const deliveries: PublishClinical[] = [];
    const published: SummaryReference[] = [];
    const failures: SatusehatFailure[] = [];
    if (visit.status === 'selesai') {
        deliveries.push(async () => {
            facts = await outpatientFacts(clinical, (diagnosis) =>
                linkedCondition(
                    db,
                    scope,
                    visit.id,
                    client,
                    clinical.encounterId,
                    patientIhs,
                    diagnosis,
                ),
            );
        });
    }
    if (visit.status !== 'batal') {
        for (const publish of publishClinical) deliveries.push(publish);
    }
    if (job.remote_id || visit.status !== 'terdaftar') {
        deliveries.push(async () => {
            if (visit.status !== 'selesai' || facts)
                await updateEncounter(
                    client,
                    current,
                    await body(
                        clinical.encounterId,
                        facts?.diagnoses,
                        facts?.primaryComplaints,
                    ),
                    settings.organization_id,
                    visit.number,
                    patientIhs,
                );
            if (facts && !failures.length)
                await publishOutpatientSummary(clinical, facts, published);
        });
    }
    for (const publish of deliveries) {
        try {
            const references = await publish(clinical);
            if (references) published.push(...references);
        } catch (error) {
            if (!(error instanceof SatusehatFailure)) throw error;
            failures.push(error);
        }
    }
    const failure =
        failures.find(
            ({ code, uncertain }) =>
                uncertain ||
                code === 'service_unavailable' ||
                code === 'rate_limited',
        ) ?? failures[0];
    if (failure) throw failure;
    return false;
}

async function updateEncounter(
    client: SatusehatClient,
    current: FhirResource,
    update: ReturnType<typeof encounterPayload>,
    organizationId: string,
    registrationNumber: string,
    patientIhs: string,
) {
    // Pertahankan field/ekstensi yang berada di luar pemetaan Operations. Diagnosis dan cara pulang mengikuti fakta saat ini.
    const {
        diagnosis: _diagnosis,
        hospitalization,
        length: _length,
        meta: _meta,
        ...existing
    } = current;
    const { dischargeDisposition: _disposition, ...otherHospitalization } =
        z.record(z.string(), z.unknown()).safeParse(hospitalization).data ?? {};
    const updated = await client.writeEncounter(
        {
            ...existing,
            ...update,
            ...(Object.keys(otherHospitalization).length
                ? {
                      hospitalization: {
                          ...otherHospitalization,
                          ...update.hospitalization,
                      },
                  }
                : {}),
        },
        current.id,
    );
    if (
        !encounterMatches(
            updated,
            organizationId,
            registrationNumber,
            patientIhs,
        ) ||
        updated.status !== update.status
    )
        throw new SatusehatFailure(
            'invalid_update_response',
            'Encounter.status',
        );
}

async function linkedCondition(
    db: Database,
    scope: Scope,
    visitId: string,
    client: SatusehatClient,
    encounterId: string,
    patientIhs: string,
    diagnosis: VisitSource['diagnoses'][number],
) {
    const row = await db.one(
        z.object({ diagnosis_id: z.uuid(), condition_id: z.string() }),
        `select diagnosis_id, condition_id from satusehat_conditions
         where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3 and diagnosis_id = $4`,
        [...scopeArgs(scope), visitId, diagnosis.id],
    );
    if (!row) return undefined;
    const condition = await client.read('Condition', row.condition_id);
    if (!matchesCondition(condition, encounterId, patientIhs, diagnosis.code))
        throw new SatusehatFailure('condition_mismatch', 'Encounter.diagnosis');
    return row.condition_id;
}

export function matchesCondition(
    condition: FhirResource,
    encounterId: string,
    patientIhs: string,
    icd10: string,
) {
    return (
        condition.encounter?.reference === `Encounter/${encounterId}` &&
        condition.subject?.reference === `Patient/${patientIhs}` &&
        condition.code?.coding?.some(
            (code) =>
                code.system === 'http://hl7.org/fhir/sid/icd-10' &&
                code.code === icd10,
        ) === true
    );
}

export async function processSatusehatEncounter(
    db: Database,
    key: Uint8Array,
    readVisit: ReadVisit,
    readIdentity: ReadIdentity,
    publishClinical: readonly PublishClinical[] = [],
) {
    const job = await claim(db);
    if (!job) return false;
    let skipped: boolean;
    try {
        skipped = await sync(
            db,
            job,
            key,
            readVisit,
            readIdentity,
            publishClinical,
        );
    } catch (error) {
        if (!(error instanceof SatusehatFailure)) throw error;
        if (error.code !== 'claim_lost') await finish(db, job, error);
        return true;
    }
    await finish(db, job, undefined, skipped);
    return true;
}
