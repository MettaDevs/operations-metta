import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { placeholderNik } from '../../platform/address-book/index.ts';
import type { Database } from '../../platform/database/index.ts';
import {
    type FhirResource,
    type IdentityType,
    type SatusehatClient,
} from './satusehat.client.ts';
import { facilityArgs, type Scope } from './satusehat.settings.ts';

export const identitySourceSchema = z.object({
    id: z.uuid(),
    nik: z.string().nullable(),
    name: z.string(),
    birth_date: z.string().nullable(),
    gender: z.string().nullable().optional(),
});
export type IdentitySource = z.infer<typeof identitySourceSchema>;
export const nikSystem = 'https://fhir.kemkes.go.id/id/nik';
export const normalized = (value: string) =>
    value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();

function hasMatchingDemographics(found: FhirResource, local: IdentitySource) {
    const names = Array.isArray(found.name) ? found.name : [];
    return Boolean(
        local.birth_date &&
        found.birthDate === local.birth_date &&
        names.some((name) =>
            [
                name.text,
                [name.given?.join(' '), name.family].filter(Boolean).join(' '),
            ].some(
                (value) =>
                    value && normalized(value) === normalized(local.name),
            ),
        ),
    );
}

function matchesNik(found: FhirResource, nik: string) {
    return (
        found.identifier?.some(
            (identifier) =>
                identifier.system === nikSystem && identifier.value === nik,
        ) === true
    );
}

export async function checkIdentity(
    db: Database,
    scope: Scope,
    key: Uint8Array,
    client: SatusehatClient,
    type: IdentityType,
    source: IdentitySource,
    options: {
        ihs?: string;
        confirm_fixture?: boolean;
        useStored?: boolean;
    } = {},
) {
    const params = [...facilityArgs(scope), type, source.id];
    const sourceHash = identityHash(scope, key, type, source);
    const verified = await db.one(
        z.object({ ihs: z.string(), source_hash: z.string() }),
        `select ihs, source_hash from satusehat_identities where tenant_id = $1 and legal_entity_id = $2
         and facility_id = $3 and resource_type = $4 and local_id = $5`,
        params,
    );
    if (options.useStored && verified?.source_hash === sourceHash) {
        if (
            type === 'Patient' &&
            (await linkedToAnotherPatient(db, scope, verified.ihs, source.id))
        )
            return { status: 'needs_verification' as const };
        return { status: 'verified' as const, ihs: verified.ihs };
    }
    const nik = source.nik;
    const validNik =
        nik &&
        /^\d{16}$/.test(nik) &&
        nik !== placeholderNik &&
        nik !== '0000000000000000';
    let selected: FhirResource | undefined;
    const known =
        options.ihs ??
        (verified?.source_hash === sourceHash ? verified.ihs : undefined);
    if (known) {
        selected = await client.read(type, known);
        if (
            !options.confirm_fixture &&
            verified?.source_hash !== sourceHash &&
            !(
                validNik &&
                (matchesNik(selected, nik) ||
                    (!selected.identifier?.some(
                        (id) => id.system === nikSystem,
                    ) &&
                        hasMatchingDemographics(selected, source)))
            )
        )
            return { status: 'needs_verification' as const };
    } else {
        if (!validNik) return { status: 'invalid_identity' as const };
        // Patient dummy dapat berulang pada NIK yang sama. Filter gabungan mengikuti MPI bila demografi tersedia.
        const demographics =
            type === 'Patient' && source.birth_date && source.name.trim()
                ? { name: source.name, birthdate: source.birth_date }
                : undefined;
        const result = await client.search(type, {
            identifier: nikSystem + '|' + nik,
            ...demographics,
        });
        if (!result.resources.length && !result.incomplete)
            return { status: 'not_found' as const };
        const [candidate, other] = result.resources;
        if (result.incomplete || !candidate || other)
            return { status: 'needs_verification' as const };
        const exact = matchesNik(candidate, nik);
        const contradicts =
            candidate.identifier?.some((id) => id.system === nikSystem) &&
            !exact;
        // Lookup nakes di Sandbox pernah mengembalikan kandidat yang keliru. Jangan tautkan dari filter NIK saja.
        if (
            contradicts ||
            (type === 'Practitioner'
                ? !exact || !hasMatchingDemographics(candidate, source)
                : !exact && !demographics)
        )
            return { status: 'needs_verification' as const };
        selected = await client.read(type, candidate.id);
    }
    if (selected.active === false)
        return { status: 'needs_verification' as const };
    return storeVerifiedIdentity(db, scope, key, type, source, selected.id);
}

function identityHash(
    scope: Scope,
    key: Uint8Array,
    type: IdentityType,
    source: IdentitySource,
) {
    const params = [...facilityArgs(scope), type, source.id];
    const hashParams =
        scope.facilityId && scope.facilityId !== scope.legalEntityId
            ? params
            : [scope.tenantId, scope.legalEntityId, type, source.id];
    return createHmac('sha256', key)
        .update(
            JSON.stringify([
                hashParams,
                source.nik,
                source.name,
                source.birth_date,
            ]),
        )
        .digest('hex');
}

export async function storeVerifiedIdentity(
    db: Database,
    scope: Scope,
    key: Uint8Array,
    type: IdentityType,
    source: IdentitySource,
    ihs: string,
) {
    if (type === 'Practitioner')
        return upsertVerifiedIdentity(db, scope, key, type, source, ihs);
    const save = async () => {
        await db.execute(
            'select pg_advisory_xact_lock(hashtextextended($1, 0))',
            ['satusehat-patient:' + [...facilityArgs(scope), ihs].join(':')],
        );
        if (await linkedToAnotherPatient(db, scope, ihs, source.id))
            return {
                status: 'needs_verification' as const,
                reason: 'already_linked' as const,
            };
        return upsertVerifiedIdentity(db, scope, key, type, source, ihs);
    };
    return db.inTransaction ? save() : db.transaction(save);
}

async function linkedToAnotherPatient(
    db: Database,
    scope: Scope,
    ihs: string,
    localId: string,
) {
    return db.one(
        z.object({ found: z.boolean() }),
        `select true as found from satusehat_identities
         where tenant_id = $1 and legal_entity_id = $2 and facility_id = $3
           and resource_type = 'Patient' and ihs = $4 and local_id <> $5 limit 1`,
        [...facilityArgs(scope), ihs, localId],
    );
}

async function upsertVerifiedIdentity(
    db: Database,
    scope: Scope,
    key: Uint8Array,
    type: IdentityType,
    source: IdentitySource,
    ihs: string,
) {
    // Worker, sysadmin, dan petugas pendaftaran tidak boleh mengganti IHS yang sudah ditautkan.
    const binding = await db.one(
        z.object({ ihs: z.string() }),
        `insert into satusehat_identities (tenant_id, legal_entity_id, facility_id, resource_type, local_id, source_hash, ihs)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (tenant_id, legal_entity_id, facility_id, resource_type, local_id) do update
         set source_hash = excluded.source_hash, ihs = excluded.ihs, verified_at = now()
         where satusehat_identities.ihs = excluded.ihs
         returning ihs`,
        [
            ...facilityArgs(scope),
            type,
            source.id,
            identityHash(scope, key, type, source),
            ihs,
        ],
    );
    return binding
        ? { status: 'verified' as const, ihs: binding.ihs }
        : { status: 'needs_verification' as const };
}
