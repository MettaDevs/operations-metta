import { z } from 'zod';
import { fhirId, SatusehatFailure } from './satusehat.client.ts';

export const visitSourceSchema = z.object({
    id: z.uuid(),
    number: z.string(),
    unit_id: z.uuid().nullable(),
    patient_id: z.uuid(),
    status: z.enum(['terdaftar', 'diperiksa', 'selesai', 'batal']),
    registered_at: z.string(),
    finished_at: z.string().nullable(),
    cancelled_at: z.string().nullable(),
    destinations: z.array(
        z.object({
            section_id: z.uuid(),
            room_id: z.uuid().nullable(),
            status: z.string(),
            started_at: z.string().nullable(),
            ended_at: z.string().nullable(),
            cancelled_at: z.string().nullable(),
            scheduled_id: z.uuid().nullable(),
            doctor_id: z.uuid().nullable(),
            nurse_id: z.uuid().nullable(),
            discharge_present: z.boolean(),
            discharge_internal: z.boolean(),
            discharge_code: z.string().nullable(),
        }),
    ),
    diagnoses: z.array(
        z.object({
            id: z.uuid(),
            code: z.string(),
            name: z.string(),
            kind: z.string(),
        }),
    ),
    examinations: z.array(
        z.object({
            id: z.uuid(),
            chief_complaint: z.string().nullable(),
            additional_complaint: z.string().nullable(),
            chief_code: z
                .object({
                    code: z.string().regex(/^\d{6,18}$/),
                    display: z.string().min(1),
                })
                .nullish(),
            additional_code: z
                .object({
                    code: z.string().regex(/^\d{6,18}$/),
                    display: z.string().min(1),
                })
                .nullish(),
            illness_duration: z
                .object({
                    years: z.number().int().nonnegative().nullable(),
                    months: z.number().int().nonnegative().nullable(),
                    days: z.number().int().nonnegative().nullable(),
                })
                .optional(),
            doctor_id: z.uuid().nullable(),
            vital: z
                .object({
                    measured_at: z.string(),
                    performer_id: z.uuid().nullable(),
                    consciousness: z.string().nullable(),
                    systolic: z.number().nullable(),
                    diastolic: z.number().nullable(),
                    height: z.number().nullable(),
                    weight: z.number().nullable(),
                    waist: z.number().nullable(),
                    pulse: z.number().nullable(),
                    respiratory: z.number().nullable(),
                    oxygen: z.number().nullable(),
                    temperature: z.number().nullable(),
                })
                .nullable(),
        }),
    ),
});
export type VisitSource = z.infer<typeof visitSourceSchema>;
export type Destination = VisitSource['destinations'][number];
const statusCodes = {
    terdaftar: 'arrived',
    diperiksa: 'in-progress',
    selesai: 'finished',
    batal: 'cancelled',
} as const;
const utc = z.iso.datetime({ offset: true });
const baseTerminology = 'http://terminology.hl7.org/CodeSystem/';
const hl7DispositionCodes = new Set([
    'home',
    'alt-home',
    'other-hcf',
    'hosp',
    'long',
    'aadvice',
    'exp',
    'psy',
    'rehab',
    'snf',
    'oth',
]);
const kemkesDispositionCodes = new Set(['exp-lt48h', 'exp-gt48h']);
export const dischargeCodeSchema = z
    .string()
    .refine(
        (code) =>
            hl7DispositionCodes.has(code) || kemkesDispositionCodes.has(code),
    );
export const encounterIdentifier = (organizationId: string) =>
    `http://sys-ids.kemkes.go.id/encounter/${organizationId}`;

function reject(code: string, field: string, rule?: string): never {
    throw new SatusehatFailure(code, field, undefined, rule);
}

function period(
    start: string,
    end?: string | null,
    field = 'Encounter.period',
) {
    const valid = (value: string) =>
        utc.safeParse(value).success &&
        Date.parse(value) >= Date.UTC(2014, 5, 3) &&
        Date.parse(value) <= Date.now() + 60_000;
    if (
        !valid(start) ||
        (end && (!valid(end) || Date.parse(end) < Date.parse(start)))
    )
        reject('invalid_period', field, '10121');
    return { start, ...(end ? { end } : {}) };
}

function reference(type: string, id: string, field: string) {
    if (!fhirId.safeParse(id).success) reject('invalid_reference', field);
    return { reference: `${type}/${id}` };
}

export function encounterPayload(input: {
    visit: VisitSource;
    organizationId: string;
    patientIhs: string;
    participants: { ihs: string; role: 'ATND' | 'PART' }[];
    locations: { id: string; destination: Destination }[];
    conditionIds: string[];
    complaintIds?: string[];
    episodeOfCareIds?: string[];
    remoteId?: string;
}) {
    const {
        visit,
        organizationId,
        patientIhs,
        participants,
        locations,
        conditionIds,
        episodeOfCareIds,
        remoteId,
    } = input;
    const status = remoteId ? statusCodes[visit.status] : 'arrived';
    if (!visit.number.trim())
        reject('missing_identifier', 'Encounter.identifier', '10117');
    if (!participants.length)
        reject('practitioner_required', 'Encounter.participant', '10119');
    if (!locations.length)
        reject('location_required', 'Encounter.location', '10120');
    const starts = visit.destinations
        .flatMap((row) => (row.started_at ? [row.started_at] : []))
        .sort();
    const ends = visit.destinations
        .flatMap((row) => (row.ended_at ? [row.ended_at] : []))
        .sort();
    const started = status === 'arrived' ? undefined : starts[0];
    const end =
        status === 'finished'
            ? visit.finished_at
            : status === 'cancelled'
              ? visit.cancelled_at
              : null;
    if ((status === 'in-progress' || status === 'finished') && !started)
        reject('missing_exam_start', 'Encounter.statusHistory', '10122');
    if ((status === 'finished' || status === 'cancelled') && !end)
        reject('missing_period_end', 'Encounter.period.end', '10173');
    if (started && end && Date.parse(started) > Date.parse(end))
        reject('invalid_period', 'Encounter.statusHistory', '10122');
    const history = [
        {
            status: 'arrived',
            period: period(
                visit.registered_at,
                started ?? end,
                'Encounter.statusHistory.period',
            ),
        },
        ...(started
            ? [
                  {
                      status: 'in-progress',
                      period: period(
                          started,
                          status === 'finished' ? (ends.at(-1) ?? end) : null,
                          'Encounter.statusHistory.period',
                      ),
                  },
              ]
            : []),
        ...(status === 'cancelled' && end
            ? [{ status, period: period(end) }]
            : []),
    ];
    const finalDestination =
        status === 'finished'
            ? [...visit.destinations]
                  .filter((row) => row.ended_at && !row.discharge_internal)
                  .sort((a, b) =>
                      (a.ended_at ?? '').localeCompare(b.ended_at ?? ''),
                  )
                  .at(-1)
            : undefined;
    const discharge = finalDestination?.discharge_code;
    if (
        finalDestination?.discharge_present &&
        !dischargeCodeSchema.safeParse(discharge).success
    )
        reject(
            'discharge_mapping_required',
            'Encounter.hospitalization.dischargeDisposition',
            '10318',
        );
    if (status === 'finished' && conditionIds.length !== visit.diagnoses.length)
        reject('condition_mapping_required', 'Encounter.diagnosis');
    return {
        resourceType: 'Encounter',
        ...(remoteId ? { id: remoteId } : {}),
        identifier: [
            {
                system: encounterIdentifier(organizationId),
                value: visit.number,
            },
        ],
        status,
        statusHistory: history,
        class: { system: baseTerminology + 'v3-ActCode', code: 'AMB' },
        subject: reference('Patient', patientIhs, 'Encounter.subject'),
        ...(episodeOfCareIds?.length
            ? {
                  episodeOfCare: episodeOfCareIds.map((id) =>
                      reference('EpisodeOfCare', id, 'Encounter.episodeOfCare'),
                  ),
              }
            : {}),
        participant: participants.map(({ ihs, role }) => ({
            type: [
                {
                    coding: [
                        {
                            system: baseTerminology + 'v3-ParticipationType',
                            code: role,
                        },
                    ],
                },
            ],
            individual: reference(
                'Practitioner',
                ihs,
                'Encounter.participant.individual',
            ),
        })),
        period: period(visit.registered_at, end),
        ...(status === 'finished' && end
            ? {
                  length: {
                      value:
                          Math.round(
                              (Date.parse(end) -
                                  Date.parse(visit.registered_at)) /
                                  600,
                          ) / 100,
                      unit: 'min',
                      system: 'http://unitsofmeasure.org',
                      code: 'min',
                  },
              }
            : {}),
        location: locations.map(({ id, destination }) => {
            const location = reference(
                'Location',
                id,
                'Encounter.location.location',
            );
            if (status === 'arrived') return { location };
            if (destination.started_at)
                return {
                    location,
                    status:
                        destination.ended_at || destination.cancelled_at
                            ? 'completed'
                            : 'active',
                    period: period(
                        destination.started_at,
                        destination.ended_at ?? destination.cancelled_at,
                        'Encounter.location.period',
                    ),
                };
            return {
                location,
                status: destination.cancelled_at ? 'completed' : 'planned',
            };
        }),
        serviceProvider: reference(
            'Organization',
            organizationId,
            'Encounter.serviceProvider',
        ),
        ...(status === 'finished' &&
        (conditionIds.length || input.complaintIds?.length)
            ? {
                  diagnosis: [
                      ...conditionIds.map((id, index) => ({
                          condition: reference(
                              'Condition',
                              id,
                              'Encounter.diagnosis.condition',
                          ),
                          rank: index + 1,
                          use: {
                              coding: [
                                  {
                                      system:
                                          baseTerminology + 'diagnosis-role',
                                      code: 'DD',
                                  },
                              ],
                          },
                      })),
                      ...(input.complaintIds ?? []).map((id) => ({
                          condition: reference(
                              'Condition',
                              id,
                              'Encounter.diagnosis.condition',
                          ),
                          use: {
                              coding: [
                                  {
                                      system:
                                          baseTerminology + 'diagnosis-role',
                                      code: 'CC',
                                  },
                              ],
                          },
                      })),
                  ],
              }
            : {}),
        ...(discharge
            ? {
                  hospitalization: {
                      dischargeDisposition: {
                          coding: [
                              {
                                  system:
                                      (kemkesDispositionCodes.has(discharge)
                                          ? 'http://terminology.kemkes.go.id/CodeSystem/'
                                          : baseTerminology) +
                                      'discharge-disposition',
                                  code: discharge,
                              },
                          ],
                      },
                  },
              }
            : {}),
    };
}
