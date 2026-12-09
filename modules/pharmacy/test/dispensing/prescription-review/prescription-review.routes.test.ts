import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
    api as healthcare,
    createClinic,
} from '../../../../healthcare/test/support/examination-fixture.ts';
import {
    eventContract,
    outboxEnvelopes,
} from '../../../../../test/support/event-contracts.ts';
import { operationsTestApp } from '../../../../../test/support/operations-app.ts';
import {
    createMember,
    entitle,
    grantAllOrganizations,
    recordInstallation,
} from '../../../../../test/support/tenant-fixtures.ts';
import {
    api,
    createPharmacy,
    inventoryApi,
    json,
    pharmacyDuties,
    refused,
    type Pharmacy,
} from '../../support/pharmacy-fixture.ts';

type ReviewView = {
    data: {
        id: string;
        status: 'completed';
        reviewed_at: string;
        reviewer: { id: string; name: string };
        admin_identitas_pasien: 'sesuai' | 'tidak_sesuai';
        admin_identitas_dokter: 'sesuai' | 'tidak_sesuai';
        admin_tanggal_resep: 'sesuai' | 'tidak_sesuai';
        admin_unit_asal: 'sesuai' | 'tidak_sesuai';
        farmasetik_sediaan: 'sesuai' | 'tidak_sesuai';
        farmasetik_dosis_jumlah: 'sesuai' | 'tidak_sesuai';
        farmasetik_stabilitas: 'sesuai' | 'tidak_sesuai';
        farmasetik_aturan_pakai: 'sesuai' | 'tidak_sesuai';
        klinis_tepat_indikasi: 'sesuai' | 'tidak_sesuai';
        klinis_duplikasi: boolean;
        klinis_alergi: boolean;
        klinis_kontraindikasi: boolean;
        klinis_interaksi: boolean;
        notes: string | null;
        version: number;
    } | null;
    permissions: { review: boolean };
};

const safeReviewPayload = {
    admin_identitas_pasien: 'sesuai',
    admin_identitas_dokter: 'sesuai',
    admin_tanggal_resep: 'sesuai',
    admin_unit_asal: 'sesuai',
    farmasetik_sediaan: 'sesuai',
    farmasetik_dosis_jumlah: 'sesuai',
    farmasetik_stabilitas: 'sesuai',
    farmasetik_aturan_pakai: 'sesuai',
    klinis_tepat_indikasi: 'sesuai',
    klinis_duplikasi: false,
    klinis_alergi: false,
    klinis_kontraindikasi: false,
    klinis_interaksi: false,
    notes: null,
} as const;

describe.skipIf(!process.env.DB_HOST)('prescription review', () => {
    if (!process.env.DB_HOST) return;
    const { pool, browser, close } = operationsTestApp();
    afterAll(close);
    let pharmacy: Pharmacy;
    let drug: { id: string; code: string; name: string };
    let farmasi: { id: string; code: string; name: string };

    beforeAll(async () => {
        pharmacy = await createPharmacy(pool, browser, 'Farmasi Uji Kaji', {
            duties: [...pharmacyDuties, 'pharmacy.dispensing.manage'],
        });
        farmasi = await pharmacy.location('FARMASI');
        await json(
            await pharmacy.admin.post(`${api}/service-locations`, {
                operating_unit_id: pharmacy.unitId,
                section_id: null,
                location_id: farmasi.id,
            }),
            201,
        );
        drug = await pharmacy.item('PCT-500');
        const reasons = (
            await json<{ data: { id: string; code: string }[] }>(
                await pharmacy.admin.get(`${inventoryApi}/reason-codes`),
                200,
            )
        ).data;
        const reasonId =
            reasons.find((reason) => reason.code === 'SALDO-AWAL')?.id ?? '';
        const draft = (
            await json<{ data: { id: string; version: number } }>(
                await pharmacy.admin.post(`${inventoryApi}/adjustments`, {
                    direction: 'masuk',
                    location_id: farmasi.id,
                    posting_date: '2026-11-13',
                    reason_id: reasonId,
                    lines: [
                        {
                            item_id: drug.id,
                            unit_id: pharmacy.uom.id,
                            quantity: 50,
                            unit_cost: 500,
                        },
                    ],
                }),
                201,
            )
        ).data;
        await json(
            await pharmacy.admin.post(
                `${inventoryApi}/adjustments/${draft.id}/post`,
                { version: draft.version },
            ),
            200,
        );
    });

    const reviewPath = (prescriptionId: string) =>
        `${api}/prescriptions/${prescriptionId}/review`;
    const dispensingPath = (prescriptionId: string, action = '') =>
        `${api}/prescriptions/${prescriptionId}/dispensing${action}`;

    async function queuedId(sourcePrescriptionId: string): Promise<string> {
        const [queued] = await pharmacy.queued(sourcePrescriptionId);
        expect(queued).toBeDefined();
        return queued!.id;
    }

    test('enforces permissions for read-only, assistant, and pharmacist roles', async () => {
        const issued = await pharmacy.issue([{ item: drug, quantity: '6' }]);
        const id = await queuedId(issued.prescriptionId);

        const viewerMember = await createMember(pool, pharmacy.tenantId, [
            'pharmacy.dispensing.inquire',
        ]);
        await grantAllOrganizations(
            pool,
            pharmacy.tenantId,
            viewerMember.membershipId,
        );
        const viewer = browser();
        await viewer.login(viewerMember.email, viewerMember.password);

        const assistantMember = await createMember(pool, pharmacy.tenantId, [
            'pharmacy.dispensing.prepare',
        ]);
        await grantAllOrganizations(
            pool,
            pharmacy.tenantId,
            assistantMember.membershipId,
        );
        const assistant = browser();
        await assistant.login(assistantMember.email, assistantMember.password);

        const outsiderMember = await createMember(pool, pharmacy.tenantId, [
            'pharmacy.setup.inquire',
        ]);
        await grantAllOrganizations(
            pool,
            pharmacy.tenantId,
            outsiderMember.membershipId,
        );
        const outsider = browser();
        await outsider.login(outsiderMember.email, outsiderMember.password);

        expect((await outsider.get(reviewPath(id))).status).toBe(403);

        const readOnlyView = await json<ReviewView>(
            await viewer.get(reviewPath(id)),
            200,
        );
        expect(readOnlyView.data).toBeNull();
        expect(readOnlyView.permissions.review).toBe(false);
        expect(
            (await viewer.put(reviewPath(id), safeReviewPayload)).status,
        ).toBe(403);

        const assistantView = await json<ReviewView>(
            await assistant.get(reviewPath(id)),
            200,
        );
        expect(assistantView.permissions.review).toBe(true);
        const saved = await json<ReviewView>(
            await assistant.put(reviewPath(id), safeReviewPayload),
            200,
        );
        expect(saved.data?.status).toBe('completed');
        expect(saved.data?.version).toBe(1);
    });

    test('validates required conformity choices, clinical booleans, and notes length', async () => {
        const issued = await pharmacy.issue([{ item: drug, quantity: '4' }]);
        const id = await queuedId(issued.prescriptionId);

        const missingErrors = await refused(
            await pharmacy.admin.put(reviewPath(id), {
                admin_identitas_pasien: 'invalid',
                klinis_duplikasi: 'yes',
                notes: 'x'.repeat(501),
            }),
        );
        expect(missingErrors.admin_identitas_pasien).toBeDefined();
        expect(missingErrors.admin_unit_asal).toBeDefined();
        expect(missingErrors.farmasetik_sediaan).toBeDefined();
        expect(missingErrors.klinis_tepat_indikasi).toBeDefined();
        expect(missingErrors.klinis_duplikasi).toBeDefined();
        expect(missingErrors.klinis_interaksi).toBeDefined();
        expect(missingErrors.notes).toBeDefined();
    });

    test('saves before and after handover, enforces optimistic concurrency, and emits reviewed event', async () => {
        const issued = await pharmacy.issue([{ item: drug, quantity: '4' }]);
        const id = await queuedId(issued.prescriptionId);

        const created = await json<ReviewView>(
            await pharmacy.admin.put(reviewPath(id), safeReviewPayload),
            200,
        );
        expect(created.data).toMatchObject({
            status: 'completed',
            ...safeReviewPayload,
            version: 1,
        });

        const staleCreate = await pharmacy.admin.put(reviewPath(id), {
            ...safeReviewPayload,
            version: null,
        });
        expect(staleCreate.status).toBe(409);

        const prepared = await json<{
            data: { dispensing: { version: number } };
        }>(await pharmacy.admin.post(dispensingPath(id, '/prepare')), 200);
        await json(
            await pharmacy.admin.post(dispensingPath(id, '/hand-over'), {
                received_by_patient: true,
                version: prepared.data.dispensing.version,
            }),
            200,
        );

        const updated = await json<ReviewView>(
            await pharmacy.admin.put(reviewPath(id), {
                ...safeReviewPayload,
                admin_unit_asal: 'tidak_sesuai',
                klinis_interaksi: true,
                notes: 'Perlu konseling interaksi obat.',
                version: created.data!.version,
            }),
            200,
        );
        expect(updated.data).toMatchObject({
            admin_unit_asal: 'tidak_sesuai',
            klinis_interaksi: true,
            notes: 'Perlu konseling interaksi obat.',
            version: 2,
        });

        const staleUpdate = await pharmacy.admin.put(reviewPath(id), {
            ...safeReviewPayload,
            version: 1,
        });
        expect(staleUpdate.status).toBe(409);

        const contract = await eventContract(
            'pharmacy.prescription.reviewed.v1',
        );
        const envelopes = (
            await outboxEnvelopes(
                pool,
                pharmacy.tenantId,
                'pharmacy.prescription.reviewed.v1',
            )
        ).filter((row) => row.data.prescription_id === issued.prescriptionId);
        expect(envelopes).toHaveLength(2);
        for (const envelope of envelopes) contract.parse(envelope);
    });

    test('rejects saving a review on a cancelled prescription', async () => {
        const issued = await pharmacy.issue([{ item: drug, quantity: '4' }]);
        const id = await queuedId(issued.prescriptionId);

        await json(
            await pharmacy.admin.post(`${api}/prescriptions/${id}/cancel`, {
                reason: 'Pasien tidak kembali',
                version: null,
            }),
            200,
        );

        const errors = await refused(
            await pharmacy.admin.put(reviewPath(id), safeReviewPayload),
        );
        expect(errors._form?.[0]).toContain('dibatalkan');
    });

    test('updates healthcare sim_tr_resep practitioner snapshot end-to-end when review is saved', async () => {
        const clinic = await createClinic(
            pool,
            browser,
            'Klinik Uji Kaji Resep',
        );
        await entitle(pool, clinic.tenantId, 'pharmacy');
        await recordInstallation(pool, clinic.tenantId, 'pharmacy');
        const pharmacist = await createMember(pool, clinic.tenantId, [
            ...pharmacyDuties,
            'pharmacy.dispensing.manage',
        ]);
        await grantAllOrganizations(
            pool,
            clinic.tenantId,
            pharmacist.membershipId,
        );
        await pool`update sim_m_nakes set user_id = ${pharmacist.userId}
            where tenant_id = ${clinic.tenantId} and id = ${clinic.doctor}`;
        const session = browser();
        await session.login(pharmacist.email, pharmacist.password);

        const item = (
            await json<{ data: { id: string } }>(
                await clinic.admin.post(`${healthcare}/drugs`, {
                    code: 'AMX-500',
                    name: 'Amoxicillin 500 mg',
                    base_unit_id: clinic.unitTab,
                    dosage_form_id: null,
                    is_prescribable: true,
                }),
                201,
            )
        ).data;
        const metadata = await json<{
            usage_instructions: { id: string }[];
        }>(
            await clinic.admin.get(
                `${healthcare}/examination/medical-record/metadata`,
            ),
            200,
        );
        const { visitId, destinationId } = await clinic.visit();
        await json(await clinic.start(destinationId), 200);
        await json(
            await clinic.save(destinationId, {
                prescriptions: [
                    {
                        id: null,
                        notes: null,
                        lines: [
                            {
                                drug_id: item.id,
                                compound: null,
                                quantity: 6,
                                signa: '3x1',
                                usage_instruction_id:
                                    metadata.usage_instructions[0]?.id,
                                ...clinic.dosage,
                                notes: null,
                            },
                        ],
                    },
                ],
            }),
            200,
        );
        const record = await clinic.show(destinationId);
        await json(
            await clinic.admin.post(
                `${healthcare}/examination/destinations/${destinationId}/prescriptions/send`,
                {
                    version: record.data.version,
                    prescriptions: record.data.prescriptions,
                    doctor_id: clinic.doctor,
                },
            ),
            200,
        );
        const [queued] = await pool<
            { id: string; source_id: string }[]
        >`select id, resep_sumber_id as source_id from far_tr_resep
            where tenant_id = ${clinic.tenantId} and kunjungan_id = ${visitId}`;
        expect(queued).toBeDefined();

        await json<ReviewView>(
            await session.put(reviewPath(queued!.id), safeReviewPayload),
            200,
        );

        const [snapshot] = await pool<
            { reviewed_at: string | null; reviewer_id: string | null }[]
        >`select dikaji_pada::text as reviewed_at, pengkaji_nakes_id as reviewer_id
            from sim_tr_resep
            where tenant_id = ${clinic.tenantId} and id = ${queued!.source_id}`;
        expect(snapshot?.reviewed_at).not.toBeNull();
        expect(snapshot?.reviewer_id).toBe(clinic.doctor);
    }, 30_000);
});
