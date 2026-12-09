import { z } from 'zod';
import type { Database } from '../../platform/database/index.ts';
import { SatusehatFailure, type SatusehatClient } from './satusehat.client.ts';
import { deliver, type ClinicalContext } from './satusehat.outpatient.ts';
import type { Scope } from './satusehat.settings.ts';

const kfa = 'http://sys-ids.kemkes.go.id/kfa';
const clinical =
    'http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical';
const status = {
    aktif: { code: 'active', display: 'Active' },
    tidak_aktif: { code: 'inactive', display: 'Inactive' },
    sembuh: { code: 'resolved', display: 'Resolved' },
};

export const satusehatAllergySchema = z.object({
    id: z.uuid(),
    status: z.enum(['aktif', 'tidak_aktif', 'sembuh']),
    drug_name: z.string().nullable(),
    kfa_code: z.string().nullable(),
    recorded_at: z.iso.datetime(),
    recorder_id: z.uuid().nullable(),
    reaction: z.string().nullable(),
    reaction_code: z.string().nullable(),
    reaction_display: z.string().nullable(),
});
type RecordedAllergy = z.output<typeof satusehatAllergySchema>;
export type ReadSatusehatAllergies = (
    db: Database,
    scope: Scope,
    visitId: string,
) => Promise<RecordedAllergy[]>;

export const remoteSatusehatAllergySchema = z.object({
    id: z.string(),
    status: z.string().nullable(),
    code: z.string().nullable(),
    system: z.string().nullable(),
    encounter_reference: z.string().nullable(),
});
export type RemoteSatusehatAllergy = z.infer<
    typeof remoteSatusehatAllergySchema
>;

export async function fetchRemoteSatusehatAllergies(
    client: SatusehatClient,
    patientIhs: string,
): Promise<{ items: RemoteSatusehatAllergy[]; incomplete: boolean }> {
    const result = await client.search('AllergyIntolerance', {
        patient: patientIhs,
    });
    return {
        items: result.resources.map((item) => {
            const firstCoding = item.code?.coding?.[0];
            return {
                id: item.id,
                status: item.status ?? null,
                code: firstCoding?.code ?? null,
                system: firstCoding?.system ?? null,
                encounter_reference: item.encounter?.reference ?? null,
            };
        }),
        incomplete: result.incomplete,
    };
}

function mappingRequired(allergy: RecordedAllergy, field: string) {
    const error = new SatusehatFailure('allergy_mapping_required', field);
    error.resourceKey = 'allergy-' + allergy.id;
    return error;
}

export async function publishSatusehatAllergies(
    context: ClinicalContext,
    read: ReadSatusehatAllergies,
): Promise<string[]> {
    const {
        db,
        scope,
        visit,
        encounterId,
        patientIhs,
        organizationId,
        practitioner,
    } = context;
    const ids: string[] = [];
    let blocked: SatusehatFailure | undefined;
    for (const allergy of await read(db, scope, visit.id)) {
        const {
            kfa_code,
            drug_name,
            recorder_id,
            reaction,
            reaction_code,
            reaction_display,
        } = allergy;
        if (
            !kfa_code ||
            !/^9[123]\d{6}$/.test(kfa_code) ||
            !drug_name?.trim()
        ) {
            blocked ??= mappingRequired(allergy, 'AllergyIntolerance.code');
            continue;
        }
        if (!recorder_id) {
            blocked ??= mappingRequired(allergy, 'AllergyIntolerance.recorder');
            continue;
        }
        const codedReaction =
            reaction?.trim() &&
            reaction_code &&
            /^\d{6,18}$/.test(reaction_code) &&
            reaction_display?.trim();
        ids.push(
            await deliver(
                context,
                'allergy-' + allergy.id,
                {
                    resourceType: 'AllergyIntolerance',
                    clinicalStatus: {
                        coding: [
                            { system: clinical, ...status[allergy.status] },
                        ],
                    },
                    category: ['medication'],
                    code: {
                        coding: [
                            { system: kfa, code: kfa_code, display: drug_name },
                        ],
                    },
                    patient: { reference: 'Patient/' + patientIhs },
                    encounter: { reference: 'Encounter/' + encounterId },
                    recorder: {
                        reference:
                            'Practitioner/' + (await practitioner(recorder_id)),
                    },
                    recordedDate: allergy.recorded_at,
                    ...(codedReaction
                        ? {
                              reaction: [
                                  {
                                      manifestation: [
                                          { text: reaction_display },
                                      ],
                                      description: reaction,
                                  },
                              ],
                          }
                        : reaction?.trim()
                          ? { note: [{ text: reaction }] }
                          : {}),
                },
                [
                    {
                        system: `http://sys-ids.kemkes.go.id/allergy/${organizationId}`,
                        value: allergy.id,
                    },
                ],
            ),
        );
    }
    if (blocked) throw blocked;
    return ids;
}
