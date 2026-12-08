import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { placeholderNik } from '../../platform/address-book/index.ts';
import type { Database } from '../../platform/database/index.ts';
import { coded, validation } from '../../platform/http/index.ts';
import {
    fhirId,
    SatusehatFailure,
    type FhirResource,
} from './satusehat.client.ts';
import {
    nikSystem,
    normalized,
    storeVerifiedIdentity,
    type IdentitySource,
} from './satusehat.identity.ts';
import {
    connection,
    facilityArgs,
    sandboxClient,
    scopeArgs,
    type Scope,
} from './satusehat.settings.ts';

const realNik = z
    .string()
    .regex(/^\d{16}$/)
    .refine((value) => value !== placeholderNik && !/^0+$/.test(value));
const sex = z.enum(['male', 'female']);
export const patientSearchInputSchema = z
    .object({
        unit_id: z.uuid().optional(),
        nik: realNik.optional(),
        name: z.string().trim().min(3).max(150).optional(),
        birth_date: z.iso.date().optional(),
        gender: sex.optional(),
    })
    .superRefine((value, issue) => {
        if (value.nik) {
            if (Boolean(value.name) !== Boolean(value.birth_date))
                issue.addIssue({
                    code: 'custom',
                    path: [value.name ? 'birth_date' : 'name'],
                    message:
                        'Untuk mempersempit hasil NIK, isi nama dan tanggal lahir bersama.',
                });
        } else {
            if (!value.name)
                issue.addIssue({
                    code: 'custom',
                    path: ['name'],
                    message: 'Isi nama pasien.',
                });
            if (!value.birth_date)
                issue.addIssue({
                    code: 'custom',
                    path: ['birth_date'],
                    message: 'Isi tanggal lahir.',
                });
            if (!value.gender)
                issue.addIssue({
                    code: 'custom',
                    path: ['gender'],
                    message: 'Pilih jenis kelamin.',
                });
        }
    });

export const patientCandidateTokenSchema = z.string().min(1).max(4000);
const proofSchema = z.object({
    tenant: z.uuid(),
    legal: z.uuid(),
    facility: z.uuid(),
    unit: z.uuid(),
    membership: z.uuid(),
    ihs: fhirId,
    name: z.string().nullable(),
    birth_date: z.iso.date().nullable(),
    gender: sex.nullable(),
    nik_hash: z.string().nullable(),
    expires: z.number().int(),
});
type Proof = z.infer<typeof proofSchema>;
type SearchInput = z.infer<typeof patientSearchInputSchema>;
type PatientScope = Scope & { unitId: string; membershipId: string };

function digest(key: Uint8Array, purpose: string, value: string) {
    return createHmac('sha256', key)
        .update(purpose)
        .update('\\0')
        .update(value)
        .digest('hex');
}

function sign(key: Uint8Array, proof: Proof) {
    const body = Buffer.from(JSON.stringify(proof)).toString('base64url');
    return body + '.' + digest(key, 'satusehat-patient-candidate', body);
}

function invalidProof(): never {
    validation({
        satusehat_candidate:
            'Pilihan pasien SATUSEHAT tidak dapat digunakan. Cari dan pilih pasien kembali.',
    });
}

export function readPatientCandidate(
    key: Uint8Array,
    token: string,
    context: { tenantId: string; legalEntityId: string; membershipId: string },
) {
    if (!patientCandidateTokenSchema.safeParse(token).success) invalidProof();
    const [body, signature, extra] = token.split('.');
    if (
        !body ||
        !signature ||
        extra !== undefined ||
        !/^[a-f0-9]{64}$/.test(signature)
    )
        invalidProof();
    const expected = digest(key, 'satusehat-patient-candidate', body);
    if (
        !timingSafeEqual(
            Buffer.from(expected, 'hex'),
            Buffer.from(signature, 'hex'),
        )
    )
        invalidProof();
    let value: unknown;
    try {
        value = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    } catch {
        return invalidProof();
    }
    const checked = proofSchema.safeParse(value);
    if (!checked.success) invalidProof();
    const candidate = checked.data;
    if (
        candidate.expires < Date.now() ||
        candidate.tenant !== context.tenantId ||
        candidate.legal !== context.legalEntityId ||
        candidate.membership !== context.membershipId
    )
        invalidProof();
    return candidate;
}

export async function patientSearchScope(
    db: Database,
    context: Omit<PatientScope, 'facilityId'>,
) {
    const found = await db.one(
        z.object({ facility_id: z.uuid(), enabled: z.boolean() }),
        `select p.facility_id, p.enabled_since is not null as enabled from satusehat_connections p
         where p.tenant_id = $1 and p.legal_entity_id = $2
           and exists (select 1 from organizations o where o.tenant_id = $1 and o.id = $3
             and o.classification = 'operating_unit' and o.status = 'active')
           and (p.facility_id = $3 or (p.facility_id = p.legal_entity_id and not exists (
             select 1 from satusehat_connections f where f.tenant_id = p.tenant_id
              and f.legal_entity_id = p.legal_entity_id and f.facility_id <> f.legal_entity_id
           )))`,
        [...scopeArgs(context), context.unitId],
    );
    if (!found?.enabled)
        coded(
            409,
            'satusehat_unavailable_for_unit',
            'Koneksi SATUSEHAT belum aktif untuk fasyankes ini. Hubungi Sysadmin.',
        );
    return { ...context, facilityId: found.facility_id };
}

const optionalPlace = z.array(
    z.object({
        city: z.string().optional(),
        district: z.string().optional(),
        state: z.string().optional(),
    }),
);
const optionalMarital = z.object({
    text: z.string().optional(),
    coding: z.array(z.object({ display: z.string().optional() })).optional(),
});
function nameOf(resource: FhirResource) {
    const names = Array.isArray(resource.name) ? resource.name : [];
    for (const name of names) {
        const formatted =
            name.text?.trim() ||
            [...(name.given ?? []), name.family]
                .filter(Boolean)
                .join(' ')
                .trim();
        if (formatted && formatted.length <= 255) return formatted;
    }
    return null;
}

export async function searchSatusehatPatients(
    db: Database,
    scope: PatientScope,
    key: Uint8Array,
    input: SearchInput,
    canReadNik: boolean,
) {
    const settings = await connection(db, scope);
    if (!settings?.enabled)
        coded(
            409,
            'satusehat_unavailable_for_unit',
            'Koneksi SATUSEHAT belum aktif untuk fasyankes ini. Hubungi Sysadmin.',
        );
    const filter: Record<string, string> = {};
    if (input.nik) filter.identifier = nikSystem + '|' + input.nik;
    if (input.name) filter.name = input.name;
    if (input.birth_date) filter.birthdate = input.birth_date;
    if (input.gender) filter.gender = input.gender;
    try {
        const client = sandboxClient(
            scope,
            key,
            settings,
            AbortSignal.timeout(15_000),
        );
        const result = await client.search('Patient', filter);
        const candidates = [];
        const seen = new Set<string>();
        for (const candidate of result.resources) {
            if (seen.has(candidate.id) || candidate.active === false) continue;
            const identity = candidate.identifier?.find(
                (id) => id.system === nikSystem,
            );
            const remoteNik = realNik.safeParse(identity?.value).data ?? null;
            if (input.nik && remoteNik && input.nik !== remoteNik) continue;
            const name = nameOf(candidate);
            const birth =
                z.iso.date().safeParse(candidate.birthDate).data ?? null;
            const gender = sex.safeParse(candidate.gender).data ?? null;
            if (input.birth_date && birth && birth !== input.birth_date)
                continue;
            if (input.gender && gender && gender !== input.gender) continue;
            const nik = remoteNik ?? input.nik ?? null;
            const place = optionalPlace.safeParse(candidate.address).data?.[0];
            const marital = optionalMarital.safeParse(
                candidate.maritalStatus,
            ).data;
            seen.add(candidate.id);
            candidates.push({
                ihs: candidate.id,
                name,
                birth_date: birth,
                gender,
                nik: canReadNik || input.nik === nik ? nik : null,
                nik_hint: nik ? '•••• ' + nik.slice(-4) : null,
                region: place
                    ? [
                          ...new Set(
                              [place.district, place.city, place.state].filter(
                                  Boolean,
                              ),
                          ),
                      ].join(', ') || null
                    : null,
                marital_status:
                    marital?.text ??
                    marital?.coding?.find((item) => item.display)?.display ??
                    null,
                token:
                    nik || (name && birth && gender)
                        ? sign(key, {
                              tenant: scope.tenantId,
                              legal: scope.legalEntityId,
                              facility: scope.facilityId ?? scope.legalEntityId,
                              unit: scope.unitId,
                              membership: scope.membershipId,
                              ihs: candidate.id,
                              name,
                              birth_date: birth,
                              gender,
                              nik_hash: nik
                                  ? digest(key, 'satusehat-candidate-nik', nik)
                                  : null,
                              expires: Date.now() + 15 * 60_000,
                          })
                        : null,
            });
            if (candidates.length >= 20)
                return {
                    data: candidates,
                    incomplete:
                        result.incomplete ||
                        result.resources.length > seen.size,
                };
        }
        return { data: candidates, incomplete: result.incomplete };
    } catch (error) {
        if (!(error instanceof SatusehatFailure)) throw error;
        if (
            error.code === 'credentials_or_scope' ||
            error.code === 'credentials_unreadable'
        )
            coded(
                409,
                'satusehat_unavailable_for_unit',
                'Koneksi SATUSEHAT fasyankes ini tidak dapat dipakai. Hubungi Sysadmin.',
            );
        coded(
            503,
            'satusehat_lookup_unavailable',
            'Pencarian SATUSEHAT belum dapat diproses. Coba lagi.',
        );
    }
}

export async function attachPatientCandidate(
    db: Database,
    scope: PatientScope,
    key: Uint8Array,
    proof: Proof,
    source: IdentitySource,
) {
    if ((scope.facilityId ?? scope.legalEntityId) !== proof.facility)
        invalidProof();
    const nik = realNik.safeParse(source.nik).data;
    const nikMatched =
        nik && proof.nik_hash === digest(key, 'satusehat-candidate-nik', nik);
    const nameMatched =
        proof.name && normalized(source.name) === normalized(proof.name);
    const birthMatched =
        proof.birth_date && source.birth_date === proof.birth_date;
    const genderMatched = proof.gender && source.gender === proof.gender;
    if (
        (proof.nik_hash && !nikMatched) ||
        (proof.name && !nameMatched) ||
        (proof.birth_date && !birthMatched) ||
        (proof.gender && !genderMatched) ||
        (!nikMatched && !(nameMatched && birthMatched && genderMatched))
    )
        validation({
            satusehat_candidate:
                'Identitas pasien lokal berbeda dari kandidat SATUSEHAT. Periksa NIK dan biodata, lalu pilih kembali pasien yang cocok.',
        });

    // Called inside the patient transaction. Lock this IHS within the effective facility before checking duplicates.
    const args = [...facilityArgs(scope), proof.ihs];
    await db.execute('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
        'satusehat-patient:' + args.join(':'),
    ]);
    const duplicate = await db.one(
        z.object({ found: z.boolean() }),
        `select true as found from satusehat_identities where tenant_id = $1 and legal_entity_id = $2
         and facility_id = $3 and resource_type = 'Patient' and ihs = $4 and local_id <> $5 limit 1`,
        [...args, source.id],
    );
    if (duplicate)
        coded(
            409,
            'patient_ihs_already_linked',
            'IHS ini sudah ditautkan ke pasien lokal lain pada fasyankes ini.',
        );
    const result = await storeVerifiedIdentity(
        db,
        scope,
        key,
        'Patient',
        source,
        proof.ihs,
    );
    if (result.status !== 'verified')
        coded(
            409,
            'patient_ihs_conflict',
            'Pasien lokal sudah ditautkan ke IHS yang berbeda.',
        );
    return { ihs: result.ihs };
}
