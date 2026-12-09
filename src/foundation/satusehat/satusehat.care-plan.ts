import { z } from 'zod';
import { sharedAiRuntimePool } from '../../platform/ai-runtime/index.ts';
import type { Database } from '../../platform/database/index.ts';
import { SatusehatFailure } from './satusehat.client.ts';
import {
    deliver,
    type ClinicalContext,
    type SummaryReference,
} from './satusehat.outpatient.ts';
import type { Scope } from './satusehat.settings.ts';

const snomed = 'http://snomed.info/sct';

export const carePlanSourceSchema = z.object({
    examination_id: z.uuid(),
    plan: z.string().nullable(),
    nursing_actions: z.string().nullable(),
    nursing_care_description: z.string().nullable(),
    doctor_id: z.uuid().nullable(),
    nurse_id: z.uuid().nullable(),
    created_at: z.iso.datetime(),
});

export type ReadSatusehatCarePlans = (
    db: Database,
    scope: Scope,
    visitId: string,
) => Promise<z.output<typeof carePlanSourceSchema>[]>;

export type CarePlanSanitizeKind = 'plan' | 'nursing';

export type CarePlanSanitizeResult = {
    skip: boolean;
    description: string;
};

export type CarePlanSanitizer = (input: {
    tenantId: string;
    kind: CarePlanSanitizeKind;
    text: string;
}) => Promise<CarePlanSanitizeResult | null>;

const chatReplySchema = z.object({
    ok: z.boolean(),
    final_text: z.string().optional(),
});

const sanitizeJsonSchema = z.object({
    skip: z.boolean(),
    description: z.string(),
});

const CARE_PLAN_SYSTEM_PROMPT = [
    'Anda adalah penyaring dan perapi teks rencana rawat / instruksi keperawatan RME Indonesia untuk resource FHIR CarePlan SATUSEHAT.',
    'Tugas:',
    '1. Jika teks HANYA berupa tanda hubung, kosong makna, penyangkalan ("-", "tidak ada", "tdk ada", "nihil", "none"), atau sekadar ulang status registrasi ("rawat jalan", "rj", "kontrol") tanpa rencana klinis apa pun, balas {"skip":true,"description":""}.',
    '2. Jika teks berisi rencana klinis atau instruksi perawatan nyata, rapikan ejaan/singkatan klinis secara ringkas dan jelas dalam bahasa Indonesia tanpa mengubah makna dan DILARANG mengarang fakta, obat, dosis, atau diagnosis baru yang tidak ada di input. Balas {"skip":false,"description":"<teks rapi>"}.',
    'Keluarkan HANYA objek JSON valid tanpa teks tambahan.',
].join('\n');

function extractJsonObject(raw: string): unknown {
    const trimmed = raw
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '');
    try {
        return JSON.parse(trimmed);
    } catch {
        const start = trimmed.indexOf('{');
        const end = trimmed.lastIndexOf('}');
        if (start >= 0 && end > start) {
            try {
                return JSON.parse(trimmed.slice(start, end + 1));
            } catch {
                return null;
            }
        }
        return null;
    }
}

export async function sanitizeCarePlanWithAi(input: {
    tenantId: string;
    kind: CarePlanSanitizeKind;
    text: string;
}): Promise<CarePlanSanitizeResult | null> {
    const pool = sharedAiRuntimePool();
    if (!pool.configured) return null;

    const maxAttempts = Math.min(2, pool.allNodes().length);
    const tried = new Set<string>();

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const node = pool.acquire();
        if (!node || tried.has(node.id)) {
            if (node) pool.release(node, true);
            break;
        }
        tried.add(node.id);
        try {
            const response = await fetch(`${node.baseUrl}/v1/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(10_000),
                body: JSON.stringify({
                    message: `jenis: ${input.kind}\nteks: ${JSON.stringify(input.text)}`,
                    system_prompt: CARE_PLAN_SYSTEM_PROMPT,
                    mcp_endpoints: [],
                    auth: {
                        authorization: 'Bearer satusehat-worker',
                        tenant_id: input.tenantId,
                    },
                    max_steps: 1,
                    minimal_mode: true,
                    reasoning_effort: 'none',
                }),
            });
            pool.release(node, response.status < 500);
            if (!response.ok) {
                if (response.status >= 500) continue;
                return null;
            }
            const raw: unknown = await response.json().catch(() => null);
            const chat = chatReplySchema.safeParse(raw);
            if (!chat.success || !chat.data.ok || !chat.data.final_text)
                return null;
            const parsed = sanitizeJsonSchema.safeParse(
                extractJsonObject(chat.data.final_text),
            );
            if (!parsed.success) return null;
            return {
                skip: parsed.data.skip,
                description: parsed.data.description.trim(),
            };
        } catch {
            pool.release(node, false);
        }
    }
    return null;
}

function combinedNursingText(
    nursingCareDescription: string | null,
    nursingActions: string | null,
): string {
    const desc = nursingCareDescription?.trim() ?? '';
    const act = nursingActions?.trim() ?? '';
    if (desc && act) return desc === act ? desc : `${desc}\n${act}`;
    return act || desc;
}

async function resolveText(
    sanitize: CarePlanSanitizer,
    tenantId: string,
    kind: CarePlanSanitizeKind,
    rawText: string,
): Promise<string | null> {
    const cleaned = await sanitize({ tenantId, kind, text: rawText }).catch(
        () => null,
    );
    if (!cleaned) return rawText;
    if (cleaned.skip) return null;
    return cleaned.description || rawText;
}

export async function publishSatusehatCarePlans(
    context: ClinicalContext,
    read: ReadSatusehatCarePlans,
    sanitize: CarePlanSanitizer = sanitizeCarePlanWithAi,
): Promise<SummaryReference[]> {
    if (context.visit.status !== 'selesai') return [];

    const rows = await read(context.db, context.scope, context.visit.id);
    if (!rows.length) return [];

    const subject = { reference: 'Patient/' + context.patientIhs };
    const encounter = { reference: 'Encounter/' + context.encounterId };
    const category = [
        {
            coding: [
                {
                    system: snomed,
                    code: '736271009',
                    display: 'Outpatient care plan',
                },
            ],
        },
    ];
    const references: SummaryReference[] = [];

    for (const row of rows) {
        const candidates = [
            {
                kind: 'plan' as const,
                prefix: 'care-plan-plan-',
                rawText: row.plan?.trim() ?? '',
                authorId: row.doctor_id ?? row.nurse_id,
                status: 'active',
                intent: 'plan',
                title: 'Rencana Rawat Pasien',
            },
            {
                kind: 'nursing' as const,
                prefix: 'care-plan-nursing-',
                rawText: combinedNursingText(
                    row.nursing_care_description,
                    row.nursing_actions,
                ),
                authorId: row.nurse_id ?? row.doctor_id,
                status: 'completed',
                intent: 'order',
                title: 'Instruksi Medik dan Keperawatan',
            },
        ];

        for (const item of candidates) {
            if (!item.rawText) continue;
            const key = item.prefix + row.examination_id;
            const description = await resolveText(
                sanitize,
                context.scope.tenantId,
                item.kind,
                item.rawText,
            );
            if (!description) continue;
            if (!item.authorId) {
                const error = new SatusehatFailure(
                    'care_plan_author_required',
                    'CarePlan.author',
                );
                error.resourceKey = key;
                throw error;
            }
            const id = await deliver(context, key, {
                resourceType: 'CarePlan',
                status: item.status,
                intent: item.intent,
                category,
                title: item.title,
                description,
                subject,
                encounter,
                created: row.created_at,
                author: {
                    reference:
                        'Practitioner/' +
                        (await context.practitioner(item.authorId)),
                },
            });
            references.push({
                section: 'carePlan',
                reference: 'CarePlan/' + id,
            });
        }
    }

    return references;
}
