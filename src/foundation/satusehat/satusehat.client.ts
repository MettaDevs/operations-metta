import { z } from 'zod';

const host = 'https://api-satusehat-stg.dto.kemkes.go.id';
export const fhirId = z
    .string()
    .regex(/^[A-Za-z0-9.-]{1,64}$/)
    .refine((id) => id !== '.' && id !== '..');
const tokenSchema = z.object({
    access_token: z.string().min(1),
    expires_in: z.coerce.number().int().positive(),
});
const reference = z.object({ reference: z.string() });
const coding = z.object({
    system: z.string().optional(),
    code: z.string().optional(),
});
const resource = z.looseObject({
    resourceType: z.string(),
    id: fhirId,
    active: z.boolean().optional(),
    status: z.string().optional(),
    managingOrganization: reference.optional(),
    subject: reference.optional(),
    patient: reference.optional(),
    serviceProvider: reference.optional(),
    encounter: reference.optional(),
    context: reference.optional(),
    code: z.object({ coding: z.array(coding).optional() }).optional(),
    identifier: z
        .union([
            z.array(
                z.object({
                    system: z.string().optional(),
                    value: z.string().optional(),
                }),
            ),
            z.object({
                system: z.string().optional(),
                value: z.string().optional(),
            }),
        ])
        .transform((id) => (Array.isArray(id) ? id : [id]))
        .optional(),
    name: z
        .union([
            z.string(),
            z.array(
                z.object({
                    text: z.string().optional(),
                    family: z.string().optional(),
                    given: z.array(z.string()).optional(),
                }),
            ),
        ])
        .optional(),
    birthDate: z.string().optional(),
    gender: z.string().optional(),
    questionnaire: z.string().optional(),
    item: z
        .array(
            z.looseObject({
                linkId: z.string().optional(),
                answer: z
                    .array(
                        z.looseObject({
                            valueReference: reference.optional(),
                        }),
                    )
                    .optional(),
            }),
        )
        .optional(),
});
const bundle = z.object({
    resourceType: z.literal('Bundle'),
    type: z.literal('searchset'),
    total: z.number().int().nonnegative().optional(),
    link: z.array(z.object({ relation: z.string() })).optional(),
    entry: z
        .array(
            z.object({
                resource: z.unknown(),
                search: z.object({ mode: z.string() }).optional(),
            }),
        )
        .optional(),
});
const outcome = z.object({
    resourceType: z.literal('OperationOutcome'),
    issue: z.array(
        z.object({
            code: z.string().optional(),
            expression: z.array(z.string()).optional(),
            location: z.array(z.string()).optional(),
            diagnostics: z.string().optional(),
            details: z.object({ text: z.string().optional() }).optional(),
        }),
    ),
});
export type FhirResource = z.infer<typeof resource>;
export type IdentityType = 'Patient' | 'Practitioner';
export type ClinicalResourceType =
    | 'AllergyIntolerance'
    | 'CarePlan'
    | 'ClinicalImpression'
    | 'Condition'
    | 'EpisodeOfCare'
    | 'Immunization'
    | 'Observation'
    | 'Composition'
    | 'Procedure'
    | 'MedicationRequest'
    | 'MedicationDispense'
    | 'QuestionnaireResponse'
    | 'ServiceRequest'
    | 'Specimen'
    | 'DiagnosticReport';

export class SatusehatFailure extends Error {
    resourceKey?: string;
    constructor(
        readonly code: string,
        readonly field?: string,
        readonly status?: number,
        readonly rule?: string,
        readonly retrySeconds?: number,
        readonly uncertain = false,
    ) {
        super(code);
    }
}

export class SatusehatClient {
    private token?: { value: string; expiresAt: number };

    constructor(
        private readonly clientId: string,
        private readonly secret: string,
        private readonly send: typeof fetch = fetch,
        private readonly deadline = AbortSignal.timeout(45_000),
    ) {}

    private async request(url: URL, init: RequestInit, creating = false) {
        try {
            const response = await this.send(url, {
                ...init,
                redirect: 'error',
                signal: AbortSignal.any([
                    this.deadline,
                    AbortSignal.timeout(8_000),
                ]),
            });
            const body: unknown = await response.json().catch(() => undefined);
            return { response, body };
        } catch {
            throw new SatusehatFailure(
                'service_unavailable',
                undefined,
                undefined,
                undefined,
                undefined,
                creating,
            );
        }
    }

    private async accessToken() {
        if (this.token && this.token.expiresAt > Date.now())
            return this.token.value;
        const url = new URL(
            '/oauth2/v1/accesstoken?grant_type=client_credentials',
            host,
        );
        const { response, body } = await this.request(url, {
            method: 'POST',
            body: new URLSearchParams({
                client_id: this.clientId,
                client_secret: this.secret,
            }),
        });
        if (!response.ok) throw this.rejection(response, body, false, true);
        const parsed = tokenSchema.safeParse(body);
        if (!parsed.success)
            throw new SatusehatFailure('invalid_token_response');
        this.token = {
            value: parsed.data.access_token,
            expiresAt: Date.now() + (parsed.data.expires_in - 30) * 1000,
        };
        return this.token.value;
    }

    private rejection(
        response: Response,
        body: unknown,
        creating: boolean,
        token = false,
    ) {
        const { status } = response;
        const parsed = outcome.safeParse(body);
        const issue = parsed.success ? parsed.data.issue[0] : undefined;
        const expression = issue?.expression?.[0] ?? issue?.location?.[0];
        // Simpan path FHIR dan nomor aturan saja. Pesan remote dapat mengandung NIK atau isi rekam medis.
        const field =
            expression &&
            /^(Encounter|Patient|Practitioner|Location|Organization|AllergyIntolerance|CarePlan|ClinicalImpression|Condition|EpisodeOfCare|Immunization|Observation|Composition|Procedure|Medication|MedicationRequest|MedicationDispense|QuestionnaireResponse|ServiceRequest|Specimen|DiagnosticReport)(?:\.[A-Za-z][A-Za-z0-9]*(?:\[\d{1,3}\])?){1,12}$/.test(
                expression,
            )
                ? expression
                : undefined;
        const rule = /\brule\s*(?:number|no\.?|#)?\s*[:=-]?\s*(\d{5})\b/i.exec(
            [issue?.details?.text, issue?.diagnostics].join(' '),
        )?.[1];
        const after = response.headers.get('Retry-After');
        const seconds =
            after === null
                ? undefined
                : /^\d+$/.test(after)
                  ? Number(after)
                  : Math.ceil((Date.parse(after) - Date.now()) / 1000);
        const uncertain =
            creating &&
            (status >= 500 ||
                status === 408 ||
                status === 409 ||
                issue?.code === 'duplicate');
        const validationCode =
            issue?.code === 'required'
                ? 'remote_validation_required'
                : issue?.code === 'value' || issue?.code === 'code-invalid'
                  ? 'remote_validation_value'
                  : 'remote_validation';
        const code =
            status === 429
                ? 'rate_limited'
                : status >= 500 || status === 408
                  ? 'service_unavailable'
                  : token || status === 401 || status === 403
                    ? 'credentials_or_scope'
                    : uncertain || status === 409
                      ? 'remote_conflict'
                      : status === 404
                        ? 'remote_not_found'
                        : validationCode;
        return new SatusehatFailure(
            code,
            field,
            status,
            rule,
            seconds && Number.isFinite(seconds)
                ? Math.max(0, seconds)
                : undefined,
            uncertain,
        );
    }

    private async fhir(
        path: string,
        method: 'GET' | 'POST' | 'PUT' | 'PATCH',
        query?: Record<string, string>,
        payload?: object | unknown[],
    ) {
        const url = new URL('/fhir-r4/v1/' + path, host);
        if (query) url.search = new URLSearchParams(query).toString();
        const call = async () =>
            this.request(
                url,
                {
                    method,
                    headers: {
                        Authorization: 'Bearer ' + (await this.accessToken()),
                        Accept: 'application/json',
                        ...(payload
                            ? {
                                  'Content-Type':
                                      method === 'PATCH'
                                          ? 'application/json-patch+json'
                                          : 'application/json',
                              }
                            : {}),
                    },
                    ...(payload ? { body: JSON.stringify(payload) } : {}),
                },
                method === 'POST',
            );
        let result = await call();
        if (result.response.status === 401) {
            this.token = undefined;
            result = await call();
        }
        if (!result.response.ok)
            throw this.rejection(
                result.response,
                result.body,
                method === 'POST',
            );
        return result.body;
    }

    async search(
        type: IdentityType | 'Encounter' | ClinicalResourceType,
        query: Record<string, string>,
    ) {
        const data = bundle.safeParse(await this.fhir(type, 'GET', query));
        if (!data.success) throw new SatusehatFailure('invalid_fhir_response');
        const entries = (data.data.entry ?? []).filter(
            (entry) => !entry.search?.mode || entry.search.mode === 'match',
        );
        const resources = entries.map((entry) =>
            this.parseResource(type, entry.resource, false),
        );
        return {
            resources,
            incomplete:
                Boolean(
                    data.data.link?.some((link) => link.relation === 'next'),
                ) || (data.data.total ?? 0) > resources.length,
        };
    }

    async read(
        type:
            | IdentityType
            | 'Organization'
            | 'Location'
            | 'Medication'
            | ClinicalResourceType
            | 'Encounter',
        id: string,
    ) {
        const found = this.parseResource(
            type,
            await this.fhir(type + '/' + fhirId.parse(id), 'GET'),
            false,
        );
        if (found.id !== id)
            throw new SatusehatFailure('invalid_fhir_response');
        return found;
    }

    async writeEncounter(payload: object, id?: string) {
        try {
            return await this.write('Encounter', payload, id);
        } catch (error) {
            if (error instanceof SatusehatFailure)
                error.resourceKey = 'Encounter';
            throw error;
        }
    }

    async write(
        type: ClinicalResourceType | 'Encounter' | 'Medication',
        payload: object,
        id?: string,
    ) {
        const result = this.parseResource(
            type,
            await this.fhir(
                id ? type + '/' + fhirId.parse(id) : type,
                id ? 'PUT' : 'POST',
                undefined,
                payload,
            ),
            !id,
        );
        if (id && result.id !== id)
            throw new SatusehatFailure('invalid_fhir_response');
        return result;
    }

    async patch(
        type: ClinicalResourceType | 'Encounter',
        id: string,
        operations: {
            op: 'add' | 'replace' | 'remove';
            path: string;
            value?: unknown;
        }[],
    ) {
        const result = this.parseResource(
            type,
            await this.fhir(
                type + '/' + fhirId.parse(id),
                'PATCH',
                undefined,
                operations,
            ),
            false,
        );
        if (result.id !== id)
            throw new SatusehatFailure('invalid_fhir_response');
        return result;
    }

    private parseResource(
        type: string,
        data: unknown,
        creating: boolean,
    ): FhirResource {
        const parsed = resource.safeParse(data);
        if (!parsed.success || parsed.data.resourceType !== type)
            throw new SatusehatFailure(
                'invalid_fhir_response',
                undefined,
                undefined,
                undefined,
                undefined,
                creating,
            );
        return parsed.data;
    }
}
