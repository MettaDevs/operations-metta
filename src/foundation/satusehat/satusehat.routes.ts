import { z } from 'zod';
import { coreWorkspace, type Workspace } from '../../platform/access/index.ts';
import { nowIso, type Database } from '../../platform/database/index.ts';
import {
    abort,
    base,
    coded,
    incrementalList,
    listParametersSchema,
    ok,
    typedBody,
    typedQuery,
    validation,
    type Context,
} from '../../platform/http/index.ts';
import {
    fhirId,
    SatusehatFailure,
    type IdentityType,
} from './satusehat.client.ts';
import { fetchRemoteSatusehatAllergies } from './satusehat.allergy.ts';
import {
    deliveryStates,
    deliveryStatusSchema,
} from './satusehat-monitoring.ts';
import { checkIdentity } from './satusehat.identity.ts';
import {
    outpatientCodeInput,
    outpatientCodeKey,
} from './satusehat.outpatient.ts';
import { dischargeCodeSchema } from './satusehat.encounter.ts';
import {
    encounterMatches,
    matchesCondition,
    type ReadIdentity,
    type ReadVisit,
} from './satusehat.jobs.ts';
import {
    connection,
    facilityArgs,
    sandboxClient,
    scopeArgs,
    sealSecret,
    verifyLocation,
    verifyOrganization,
    type Scope,
} from './satusehat.settings.ts';

type Sources = {
    readVisit: ReadVisit;
    readIdentity: ReadIdentity;
    mapDischarge: (
        db: Database,
        workspace: Workspace,
        id: string,
        code: string | null,
    ) => Promise<void>;
    healthcareWorkspace: (
        context: Context,
        workspace: Workspace,
    ) => Promise<Workspace>;
    authorizeIdentity: (
        context: Context,
        workspace: Workspace,
        type: IdentityType,
        id: string,
    ) => Promise<void>;
    authorizeLocation: (
        db: Database,
        workspace: Workspace,
        section: string,
        room: string | null,
    ) => Promise<string>;
};
const facilityInput = z.object({ facility_id: z.uuid().optional() });
const settingsInput = z
    .object({
        organization_id: fhirId,
        client_id: z.string().trim().min(1).max(200).optional(),
        client_secret: z.string().min(1).max(2000).optional(),
        enabled: z.boolean(),
    })
    .extend(facilityInput.shape);
const identityInput = z
    .object({
        facility_id: z.uuid().optional(),
        ihs: fhirId.optional(),
        confirm_fixture: z.boolean().optional(),
    })
    .refine((row) => !row.confirm_fixture || row.ihs !== undefined, {
        path: ['ihs'],
    });
const locationInput = z.object({
    facility_id: z.uuid().optional(),
    section_id: z.uuid(),
    room_id: z.uuid().nullable().optional(),
    location_id: fhirId,
});
const diagnosisInput = z.object({
    diagnosis_id: z.uuid(),
    condition_id: fhirId,
});
const encounterListInput = listParametersSchema.extend({
    status: deliveryStatusSchema.optional(),
});
const jobOutput = z.object({
    visit_id: z.uuid(),
    facility_id: z.uuid().nullable(),
    registration_number: z.string(),
    org_unit_id: z.uuid().nullable(),
    correlation_id: z.string(),
    state: z.enum(deliveryStates),
    attempts: z.number().int(),
    revision: z.number().int(),
    applied_revision: z.number().int(),
    remote_id: z.string().nullable(),
    issue_code: z.string().nullable(),
    issue_field: z.string().nullable(),
    issue_resource_key: z.string().nullable(),
    issue_rule: z.string().nullable(),
    http_status: z.number().nullable(),
    updated_at: z.string(),
    run_at: z.string(),
});
const jobStateSql =
    "case when lease_until > now() then 'processing' else state end";
const jobColumns = `visit_id, facility_id, registration_number, org_unit_id, correlation_id, attempts, revision, applied_revision,
  ${jobStateSql} as state, remote_id, issue_code,
  issue_field, issue_resource_key, issue_rule, http_status, updated_at, run_at`;
function scopedEncounters(workspace: Workspace) {
    const { clause, bindings } = workspace.filter('j', 1);
    return {
        from: `from satusehat_encounters j where ${clause.replaceAll('j.responsible_org_unit_id', 'j.org_unit_id')}`,
        bindings,
    };
}
const record = z.object({ params: z.object({ id: z.uuid() }) });
const route = (method: 'GET' | 'PUT' | 'POST', suffix: string) =>
    base.route({
        method,
        path: `/api/v1/satusehat${suffix}`,
        inputStructure: 'detailed',
        outputStructure: 'detailed',
    });

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
    const parsed = schema.safeParse(input);
    if (!parsed.success)
        validation(
            Object.fromEntries(
                parsed.error.issues.map((issue) => [
                    issue.path.join('.') || 'body',
                    'Periksa nilai yang diisi.',
                ]),
            ),
        );
    return parsed.data;
}

async function access(
    context: Context,
    action: 'read' | 'update',
    body?: unknown,
) {
    const workspace = await coreWorkspace(context, body);
    workspace.guard('satusehat', action);
    const installed = await context.db.one(
        z.object({ active: z.boolean() }),
        `select true as active from core_module_installations i
         join tenant_app_entitlements e on e.tenant_id = i.tenant_id and e.app_id = i.module_id
         where i.tenant_id = $1 and i.module_id = 'healthcare' and i.status = 'installed'
           and e.status = 'active' and (e.ends_at is null or e.ends_at > current_timestamp)`,
        [workspace.tenantId],
    );
    if (!installed)
        abort(403, 'Layanan Kesehatan belum aktif untuk tenant ini.');
    if (!workspace.legalEntityId)
        validation({ legal_entity_id: 'Pilih legal entity aktif.' });
    const scope: Scope = {
        tenantId: workspace.tenantId,
        legalEntityId: workspace.legalEntityId,
    };
    return { db: context.db, workspace, scope };
}

function key(context: Context) {
    if (!context.appKey) abort(503, 'Kunci aplikasi tidak tersedia.');
    return context.appKey;
}

async function remote<T>(action: () => Promise<T>) {
    try {
        return await action();
    } catch (error) {
        if (!(error instanceof SatusehatFailure)) throw error;
        if (
            error.code === 'service_unavailable' ||
            error.code === 'rate_limited'
        )
            coded(
                503,
                error.code,
                'Sandbox SATUSEHAT sedang tidak dapat dihubungi. Coba lagi nanti.',
            );
        if (
            error.code === 'credentials_or_scope' ||
            error.code === 'credentials_unreadable'
        )
            coded(
                422,
                error.code,
                'Periksa kredensial dan lingkup organisasi Sandbox.',
            );
        if (error.code === 'remote_not_found')
            coded(404, error.code, 'ID tidak ditemukan di Sandbox SATUSEHAT.');
        coded(
            422,
            error.code,
            'Validasi SATUSEHAT gagal. Periksa data atau pemetaan.',
        );
    }
}

async function configured(db: Database, scope: Scope) {
    const settings = await connection(db, scope);
    if (!settings)
        coded(
            409,
            'not_configured',
            'Atur koneksi Sandbox SATUSEHAT untuk fasilitas ini.',
        );
    return settings;
}

async function readJob(
    db: Database,
    scope: Scope,
    workspace: Workspace,
    visitId: string,
) {
    const job = await db.one(
        jobOutput,
        `select ${jobColumns} from satusehat_encounters
        where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3`,
        [...scopeArgs(scope), visitId],
    );
    if (!job || !workspace.allows(scope.legalEntityId, job.org_unit_id))
        abort(404, 'Job Encounter tidak ditemukan.');
    return job;
}

export function satusehatRoutes(sources: Sources) {
    const facilityScope = async (
        context: Context,
        scope: Scope,
        workspace: Workspace,
        body?: unknown,
    ) => {
        const queryId = new URL(context.request.url).searchParams.get(
            'facility_id',
        );
        const parsed = parse(facilityInput, body ?? {});
        const facilityId = parse(
            z.uuid().optional(),
            parsed.facility_id ?? queryId ?? undefined,
        );
        if (facilityId) {
            const clinical = await sources.healthcareWorkspace(
                context,
                workspace,
            );
            clinical.require(scope.legalEntityId, facilityId);
            const exists = await context.db.one(
                z.object({ id: z.uuid() }),
                "select id from organizations where tenant_id = $1 and id = $2 and classification = 'operating_unit' and status = 'active'",
                [scope.tenantId, facilityId],
            );
            if (!exists)
                validation({
                    facility_id: 'Pilih unit kerja fasyankes yang aktif.',
                });
        }
        return { ...scope, facilityId };
    };
    const pinnedScope = (scope: Scope, job: z.output<typeof jobOutput>) => {
        if (!job.facility_id)
            coded(
                409,
                'facility_mapping_required',
                'Atur koneksi untuk unit kerja kunjungan ini.',
            );
        return { ...scope, facilityId: job.facility_id };
    };
    const clinicalAccess = async (
        context: Context,
        action: 'read' | 'update',
        body?: unknown,
    ) => {
        const local = await access(context, action, body);
        return {
            ...local,
            canManage: local.workspace.permissions.has('core.satusehat.update'),
            workspace: await sources.healthcareWorkspace(
                context,
                local.workspace,
            ),
        };
    };
    const lookup = (type: IdentityType) =>
        route(
            'POST',
            type === 'Patient'
                ? '/patients/{id}/ihs'
                : '/practitioners/{id}/ihs',
        )
            .input(
                record.extend(typedBody<z.input<typeof identityInput>>().shape),
            )
            .handler(async ({ context, input }) => {
                const {
                    db,
                    scope: legal,
                    workspace,
                } = await access(context, 'update', input.body);
                const scope = await facilityScope(
                    context,
                    legal,
                    workspace,
                    input.body,
                );
                const args = parse(identityInput, input.body);
                await sources.authorizeIdentity(
                    context,
                    workspace,
                    type,
                    input.params.id,
                );
                const identity = await sources.readIdentity(
                    db,
                    scope.tenantId,
                    type,
                    input.params.id,
                );
                if (!identity) abort(404, 'Identitas lokal tidak ditemukan.');
                const settings = await configured(db, scope);
                const appKey = key(context);
                const result = await remote(() =>
                    checkIdentity(
                        db,
                        scope,
                        appKey,
                        sandboxClient(
                            scope,
                            appKey,
                            settings,
                            AbortSignal.timeout(15_000),
                        ),
                        type,
                        identity,
                        args,
                    ),
                );
                return ok({ data: result });
            });
    return {
        satusehatPatientIhs: lookup('Patient'),
        satusehatPractitionerIhs: lookup('Practitioner'),
        satusehatSettings: route('GET', '/settings')
            .input(z.object({ query: facilityInput.optional() }))
            .handler(async ({ context }) => {
                const {
                    db,
                    scope: legal,
                    workspace,
                } = await access(context, 'update');
                const scope = await facilityScope(context, legal, workspace);
                const found = await connection(db, scope);
                return ok({
                    data: found
                        ? {
                              environment: 'sandbox' as const,
                              organization_id: found.organization_id,
                              enabled: found.enabled,
                          }
                        : null,
                    legal_entity_id: scope.legalEntityId,
                    facility_id: scope.facilityId ?? null,
                    can_manage: workspace.permissions.has(
                        'core.satusehat.update',
                    ),
                });
            }),
        satusehatSettingsUpdate: route('PUT', '/settings')
            .input(typedBody<z.input<typeof settingsInput>>())
            .handler(async ({ context, input }) => {
                const {
                    db,
                    scope: legal,
                    workspace,
                } = await access(context, 'update', input.body);
                const scope = await facilityScope(
                    context,
                    legal,
                    workspace,
                    input.body,
                );
                const data = parse(settingsInput, input.body);
                const saved = await connection(db, scope);
                if (saved && saved.organization_id !== data.organization_id)
                    coded(
                        409,
                        'organization_locked',
                        'Koneksi ini sudah mempunyai Organization Sandbox.',
                    );
                const appKey = key(context);
                const clientId = data.client_id ?? saved?.client_id;
                if (!clientId)
                    validation({ client_id: 'Isi client ID Sandbox.' });
                const ciphertext = data.client_secret
                    ? sealSecret(scope, appKey, data.client_secret)
                    : saved?.client_id === clientId
                      ? saved.secret_ciphertext
                      : undefined;
                if (!ciphertext)
                    validation({
                        client_secret: 'Isi client secret untuk client ID ini.',
                    });
                if (data.enabled)
                    await remote(() =>
                        verifyOrganization(
                            sandboxClient(
                                scope,
                                appKey,
                                {
                                    organization_id: data.organization_id,
                                    client_id: clientId,
                                    secret_ciphertext: ciphertext,
                                    enabled: true,
                                },
                                AbortSignal.timeout(15_000),
                            ),
                            data.organization_id,
                        ),
                    );
                const updated = await db.execute(
                    `insert into satusehat_connections (tenant_id, legal_entity_id, facility_id, organization_id, client_id, secret_ciphertext, enabled_since)
                     values ($1, $2, $3, $4, $5, $6, case when $7 then $8::timestamptz else null end)
                     on conflict (tenant_id, legal_entity_id, facility_id) do update set client_id = excluded.client_id,
                       secret_ciphertext = excluded.secret_ciphertext,
                       enabled_since = case when $7 then coalesce(satusehat_connections.enabled_since, excluded.enabled_since) else null end
                     where satusehat_connections.organization_id = excluded.organization_id`,
                    [
                        ...facilityArgs(scope),
                        data.organization_id,
                        clientId,
                        ciphertext,
                        data.enabled,
                        nowIso(),
                    ],
                );
                if (!updated)
                    coded(
                        409,
                        'organization_locked',
                        'Koneksi ini sudah mempunyai Organization Sandbox.',
                    );
                return ok({
                    data: {
                        environment: 'sandbox' as const,
                        organization_id: data.organization_id,
                        enabled: data.enabled,
                    },
                });
            }),
        satusehatConnectionTest: route('POST', '/connection/test')
            .input(typedBody<z.input<typeof facilityInput>>())
            .handler(async ({ context, input }) => {
                const {
                    db,
                    scope: legal,
                    workspace,
                } = await access(context, 'update', input.body);
                const scope = await facilityScope(
                    context,
                    legal,
                    workspace,
                    input.body,
                );
                const settings = await configured(db, scope);
                const organization = await remote(() =>
                    verifyOrganization(
                        sandboxClient(
                            scope,
                            key(context),
                            settings,
                            AbortSignal.timeout(15_000),
                        ),
                        settings.organization_id,
                    ),
                );
                return ok({
                    data: { environment: 'sandbox' as const, ...organization },
                });
            }),
        satusehatLocationUpdate: route('PUT', '/locations')
            .input(typedBody<z.input<typeof locationInput>>())
            .handler(async ({ context, input }) => {
                const { db, scope, workspace } = await clinicalAccess(
                    context,
                    'update',
                    input.body,
                );
                const data = parse(locationInput, input.body);
                const locationScope = await facilityScope(
                    context,
                    scope,
                    workspace,
                    input.body,
                );
                const unitId = await sources.authorizeLocation(
                    db,
                    workspace,
                    data.section_id,
                    data.room_id ?? null,
                );
                if (
                    locationScope.facilityId &&
                    locationScope.facilityId !== unitId
                )
                    validation({
                        section_id: 'Pilih poli pada unit kerja fasyankes ini.',
                    });
                const settings = await configured(db, locationScope);
                const location = await remote(() =>
                    verifyLocation(
                        sandboxClient(
                            locationScope,
                            key(context),
                            settings,
                            AbortSignal.timeout(15_000),
                        ),
                        settings.organization_id,
                        data.location_id,
                    ),
                );
                await db.execute(
                    `insert into satusehat_locations (tenant_id, legal_entity_id, facility_id, section_id, room_id, location_id)
                     values ($1, $2, $3, $4, $5, $6)
                     on conflict (tenant_id, legal_entity_id, facility_id, section_id, room_id) do update set location_id = excluded.location_id`,
                    [
                        ...facilityArgs(locationScope),
                        data.section_id,
                        data.room_id ?? null,
                        data.location_id,
                    ],
                );
                return ok({ data: { ...data, ...location } });
            }),
        satusehatDischargeStatusUpdate: route('PUT', '/discharge-statuses/{id}')
            .input(record.extend(typedBody<{ code: string | null }>().shape))
            .handler(async ({ context, input }) => {
                const { db, workspace } = await clinicalAccess(
                    context,
                    'update',
                    input.body,
                );
                const data = parse(
                    z.object({ code: dischargeCodeSchema.nullable() }),
                    input.body,
                );
                await sources.mapDischarge(
                    db,
                    workspace,
                    input.params.id,
                    data.code,
                );
                return ok({ data: { id: input.params.id, code: data.code } });
            }),
        satusehatOutpatientCodeUpdate: route('PUT', '/outpatient-codes')
            .input(typedBody<z.input<typeof outpatientCodeInput>>())
            .handler(async ({ context, input }) => {
                const {
                    db,
                    scope: legal,
                    workspace,
                } = await access(context, 'update', input.body);
                const data = parse(outpatientCodeInput, input.body);
                const scope = await facilityScope(
                    context,
                    legal,
                    workspace,
                    input.body,
                );
                await configured(db, scope);
                await db.execute(
                    `insert into satusehat_diagnosis_codes
                     (tenant_id, legal_entity_id, facility_id, source_kind, source_value, snomed_code, snomed_display)
                     values ($1, $2, $3, $4, $5, $6, $7)
                     on conflict (tenant_id, legal_entity_id, facility_id, source_kind, source_value)
                     do update set snomed_code = excluded.snomed_code, snomed_display = excluded.snomed_display`,
                    [
                        ...facilityArgs(scope),
                        data.source_kind,
                        outpatientCodeKey(data.source_kind, data.source_value),
                        data.snomed_code,
                        data.snomed_display,
                    ],
                );
                return ok({ data });
            }),
        satusehatEncounterList: route('GET', '/encounters')
            .input(typedQuery<z.input<typeof encounterListInput>>())
            .handler(async ({ context }) => {
                const { db, scope, workspace, canManage } =
                    await clinicalAccess(context, 'read');
                const parameters = new URL(context.request.url).searchParams;
                const status = parse(
                    deliveryStatusSchema.optional(),
                    parameters.get('status') ?? undefined,
                );
                const { from, bindings } = scopedEncounters(workspace);
                let filter = '';
                if (status === 'pending')
                    filter = ` and (${jobStateSql}) <> 'sent'`;
                else if (status)
                    filter = ` and (${jobStateSql}) = $${bindings.push(status)}`;
                const batch = await incrementalList(db, {
                    query: `select visit_id as id, ${jobColumns} ${from}${filter}`,
                    bindings,
                    parameters,
                    columns: { updated_at: 'updated_at' },
                    searchColumns: ['registration_number'],
                    prefixColumns: ['registration_number'],
                    numericColumns: [],
                    defaultSort: 'updated_at',
                    defaultDirection: 'desc',
                });
                return ok({
                    data: batch.data.map((row) => jobOutput.parse(row)),
                    next_cursor: batch.next_cursor,
                    environment: 'sandbox' as const,
                    legal_entity_id: scope.legalEntityId,
                    can_manage: canManage,
                });
            }),
        satusehatEncounterSummary: route('GET', '/encounter-summary').handler(
            async ({ context }) => {
                const { db, workspace } = await clinicalAccess(context, 'read');
                const { from, bindings } = scopedEncounters(workspace);
                const rows = await db.rows(
                    z.object({
                        state: z.enum(deliveryStates),
                        count: z.number().int(),
                    }),
                    `select ${jobStateSql} as state, count(*)::int as count ${from} group by 1`,
                    bindings,
                );
                const data = {
                    pending: 0,
                    queued: 0,
                    processing: 0,
                    retry: 0,
                    blocked: 0,
                    uncertain: 0,
                    sent: 0,
                };
                for (const { state, count } of rows) {
                    data[state] = count;
                    if (state !== 'sent') data.pending += count;
                }
                return ok({ data });
            },
        ),
        satusehatEncounterStatus: route('GET', '/encounters/{id}')
            .input(record)
            .handler(async ({ context, input }) => {
                const { db, scope, workspace } = await clinicalAccess(
                    context,
                    'read',
                );
                const data = await readJob(
                    db,
                    scope,
                    workspace,
                    input.params.id,
                );
                const resources = await db.rows(
                    z.object({
                        resource_key: z.string(),
                        remote_id: z.string().nullable(),
                        create_pending: z.boolean(),
                    }),
                    `select resource_key, remote_id, create_pending from satusehat_clinical_resources
                     where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3 order by resource_key`,
                    [...scopeArgs(scope), data.visit_id],
                );
                return ok({ data, resources });
            }),
        satusehatEncounterAllergies: route('GET', '/encounters/{id}/allergies')
            .input(record)
            .handler(async ({ context, input }) => {
                const { db, scope, workspace } = await clinicalAccess(
                    context,
                    'read',
                );
                const job = await readJob(
                    db,
                    scope,
                    workspace,
                    input.params.id,
                );
                const selected = pinnedScope(scope, job);
                const settings = await configured(db, selected);
                const visit = await sources.readVisit(db, scope, job.visit_id);
                if (!visit) abort(404, 'Kunjungan tidak ditemukan.');
                const local = await sources.readIdentity(
                    db,
                    scope.tenantId,
                    'Patient',
                    visit.patient_id,
                );
                if (!local) abort(404, 'Pasien tidak ditemukan.');
                const appKey = key(context);
                const client = remoteClient(selected, appKey, settings);
                const identity = await remote(() =>
                    checkIdentity(
                        db,
                        selected,
                        appKey,
                        client,
                        'Patient',
                        local,
                        { useStored: true },
                    ),
                );
                if (identity.status !== 'verified')
                    return ok({
                        data: { items: [], incomplete: false, ihs: null },
                    });
                const found = await remote(() =>
                    fetchRemoteSatusehatAllergies(client, identity.ihs),
                );
                return ok({
                    data: {
                        items: found.items,
                        incomplete: found.incomplete,
                        ihs: identity.ihs,
                    },
                });
            }),
        satusehatEncounterRetry: route('POST', '/encounters/{id}/retry')
            .input(record.extend(typedBody<Record<string, never>>().shape))
            .handler(async ({ context, input }) => {
                const { db, scope, workspace } = await clinicalAccess(
                    context,
                    'update',
                    input.body,
                );
                const job = await readJob(
                    db,
                    scope,
                    workspace,
                    input.params.id,
                );
                const facility = job.facility_id ?? job.org_unit_id;
                if (!facility)
                    coded(
                        409,
                        'facility_mapping_required',
                        'Petakan unit kerja kunjungan.',
                    );
                if (
                    !(await configured(db, { ...scope, facilityId: facility }))
                        .enabled
                )
                    coded(
                        409,
                        'connection_disabled',
                        'Aktifkan pengiriman Sandbox dahulu.',
                    );
                const changed = await db.execute(
                    `update satusehat_encounters set facility_id = coalesce(facility_id, $4), state = 'queued', run_at = now(), attempts = 0, updated_at = now()
                     where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3 and state in ('retry', 'blocked', 'uncertain')
                       and (lease_until is null or lease_until <= now())`,
                    [...scopeArgs(scope), job.visit_id, facility],
                );
                if (!changed)
                    coded(
                        409,
                        'job_not_retryable',
                        'Job sudah terkirim atau masih dalam antrean.',
                    );
                return {
                    status: 202 as const,
                    headers: {},
                    body: {
                        data: {
                            visit_id: job.visit_id,
                            state: 'queued' as const,
                        },
                    },
                };
            }),
        satusehatEncounterReconcile: route('POST', '/encounters/{id}/reconcile')
            .input(record.extend(typedBody<{ remote_id: string }>().shape))
            .handler(async ({ context, input }) => {
                const { db, scope, workspace } = await clinicalAccess(
                    context,
                    'update',
                    input.body,
                );
                const { remote_id } = parse(
                    z.object({ remote_id: fhirId }),
                    input.body,
                );
                const job = await readJob(
                    db,
                    scope,
                    workspace,
                    input.params.id,
                );
                if (job.state !== 'uncertain' || job.remote_id)
                    coded(
                        409,
                        'not_pending_reconciliation',
                        'Job ini tidak sedang menunggu rekonsiliasi.',
                    );
                const selected = pinnedScope(scope, job);
                const settings = await configured(db, selected);
                const visit = await sources.readVisit(db, scope, job.visit_id);
                if (!visit) abort(404, 'Kunjungan tidak ditemukan.');
                const local = await sources.readIdentity(
                    db,
                    scope.tenantId,
                    'Patient',
                    visit.patient_id,
                );
                if (!local) abort(404, 'Pasien tidak ditemukan.');
                const appKey = key(context);
                const client = remoteClient(selected, appKey, settings);
                const identity = await remote(() =>
                    checkIdentity(
                        db,
                        selected,
                        appKey,
                        client,
                        'Patient',
                        local,
                        {
                            useStored: true,
                        },
                    ),
                );
                if (identity.status !== 'verified')
                    coded(
                        422,
                        'patient_not_verified',
                        'Verifikasi IHS pasien dahulu.',
                    );
                const resource = await remote(() =>
                    client.read('Encounter', remote_id),
                );
                if (
                    !encounterMatches(
                        resource,
                        settings.organization_id,
                        job.registration_number,
                        identity.ihs,
                    )
                )
                    coded(
                        422,
                        'encounter_mismatch',
                        'Encounter Sandbox harus cocok dengan NoReg, organisasi dan pasien.',
                    );
                const updated = await db.execute(
                    `update satusehat_encounters set remote_id = $4, create_pending = false, state = 'queued',
                        attempts = 0, run_at = now(), updated_at = now()
                      where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3 and create_pending
                        and remote_id is null and state = 'uncertain' and (lease_until is null or lease_until <= now())`,
                    [...scopeArgs(scope), job.visit_id, remote_id],
                );
                if (!updated)
                    coded(
                        409,
                        'job_changed',
                        'Status job sudah berubah. Periksa kembali.',
                    );
                return {
                    status: 202 as const,
                    headers: {},
                    body: {
                        data: {
                            visit_id: job.visit_id,
                            remote_id,
                            state: 'queued' as const,
                        },
                    },
                };
            }),
        satusehatEncounterConditionUpdate: route(
            'PUT',
            '/encounters/{id}/condition',
        )
            .input(
                record.extend(
                    typedBody<z.input<typeof diagnosisInput>>().shape,
                ),
            )
            .handler(async ({ context, input }) => {
                const { db, scope, workspace } = await clinicalAccess(
                    context,
                    'update',
                    input.body,
                );
                const data = parse(diagnosisInput, input.body);
                const job = await readJob(
                    db,
                    scope,
                    workspace,
                    input.params.id,
                );
                const encounterId = job.remote_id;
                if (!encounterId)
                    coded(
                        409,
                        'encounter_pending',
                        'Tunggu ID Encounter dari Sandbox.',
                    );
                const visit = await sources.readVisit(db, scope, job.visit_id);
                const diagnosis = visit?.diagnoses.find(
                    (row) => row.id === data.diagnosis_id,
                );
                if (!diagnosis)
                    abort(404, 'Diagnosa kunjungan tidak ditemukan.');
                const selected = pinnedScope(scope, job);
                const settings = await configured(db, selected);
                const client = remoteClient(selected, key(context), settings);
                const encounter = await remote(() =>
                    client.read('Encounter', encounterId),
                );
                const found = await remote(() =>
                    client.read('Condition', data.condition_id),
                );
                const patientIhs = /^Patient\/(.+)$/.exec(
                    encounter.subject?.reference ?? '',
                )?.[1];
                if (
                    !patientIhs ||
                    !matchesCondition(
                        found,
                        encounterId,
                        patientIhs,
                        diagnosis.code,
                    )
                )
                    coded(
                        422,
                        'condition_mismatch',
                        'Condition harus merujuk Encounter, pasien dan ICD-10 yang sama.',
                    );
                await db.transaction(async () => {
                    await db.execute(
                        `insert into satusehat_conditions (tenant_id, legal_entity_id, visit_id, diagnosis_id, condition_id)
                         values ($1, $2, $3, $4, $5)
                         on conflict (tenant_id, legal_entity_id, visit_id, diagnosis_id) do update set condition_id = excluded.condition_id`,
                        [
                            ...scopeArgs(scope),
                            job.visit_id,
                            data.diagnosis_id,
                            data.condition_id,
                        ],
                    );
                    await db.execute(
                        `update satusehat_encounters set revision = revision + 1, state = 'queued', run_at = now(), attempts = 0, updated_at = now()
                         where tenant_id = $1 and legal_entity_id = $2 and visit_id = $3`,
                        [...scopeArgs(scope), job.visit_id],
                    );
                });
                return ok({ data });
            }),
    };
}

function remoteClient(
    scope: Scope,
    appKey: Uint8Array,
    settings: Awaited<ReturnType<typeof configured>>,
) {
    return sandboxClient(scope, appKey, settings, AbortSignal.timeout(15_000));
}
