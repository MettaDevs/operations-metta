import { z } from 'zod';
import {
    activeLegalEntity,
    allowedLocationsSql,
} from '@core/foundation/inventory/index.ts';
import type { Workspace } from '@core/platform/access/index.ts';
import {
    isoSql,
    nowSql,
    type Bind,
    type Database,
} from '@core/platform/database/index.ts';
import { publishEvent } from '@core/platform/events/index.ts';
import {
    abort,
    coded,
    isRecord,
    lookupId,
    staleMessage,
    validation,
} from '@core/platform/http/index.ts';
import { moduleId } from '../../module.ts';
import {
    Prescriptions,
    servingLocationSql,
} from '../prescription/prescription.service.ts';
import {
    clinicalBooleanFields,
    conformityFields,
    prescriptionReviewSchema,
    reviewConformities,
    type PrescriptionReview,
    type PrescriptionReviewInput,
} from './prescription-review.schema.ts';

export const prescriptionReviewed =
    `${moduleId}.prescription.reviewed.v1` as const;

const cancelledMessage = 'Resep ini sudah dibatalkan.';
const conformityMessage = 'Pilih Sesuai atau Tidak Sesuai.';
const booleanMessage = 'Pilih Ya atau Tidak.';
const notesMessage = 'Catatan paling banyak 500 karakter.';
const versionMessage = 'Muat ulang resep ini, lalu ulangi perubahanmu.';

const lockedPrescriptionSchema = z.object({
    id: z.string(),
    operating_unit_id: z.string(),
    resep_sumber_id: z.string(),
    nomor_resep: z.string(),
    kunjungan_id: z.string().nullable(),
    no_reg: z.string(),
    cancelled: z.boolean(),
});

const existingReviewSchema = z.object({
    id: z.string(),
    version: z.number(),
});

const reviewerSchema = z.object({
    id: z.string(),
    name: z.string(),
});

function parseReviewInput(body: unknown): PrescriptionReviewInput {
    if (!isRecord(body))
        validation({
            _form: 'Isi semua butir pengkajian resep terlebih dahulu.',
        });
    const errors: Record<string, string> = {};
    for (const field of conformityFields) {
        const value = body[field];
        if (
            typeof value !== 'string' ||
            !reviewConformities.some((item) => item === value)
        )
            errors[field] = conformityMessage;
    }
    for (const field of clinicalBooleanFields) {
        if (typeof body[field] !== 'boolean') errors[field] = booleanMessage;
    }
    let notes: string | null = null;
    if (body.notes !== undefined && body.notes !== null) {
        if (typeof body.notes !== 'string') errors.notes = notesMessage;
        else {
            const trimmed = body.notes.trim();
            if (trimmed.length > 500) errors.notes = notesMessage;
            else notes = trimmed || null;
        }
    }
    let version: number | null = null;
    if (body.version !== undefined && body.version !== null) {
        if (
            typeof body.version !== 'number' ||
            !Number.isInteger(body.version) ||
            body.version < 1
        )
            errors.version = versionMessage;
        else version = body.version;
    }
    if (Object.keys(errors).length) validation(errors);

    const conformityValue = (
        field: (typeof conformityFields)[number],
    ): 'sesuai' | 'tidak_sesuai' => {
        const value = body[field];
        if (value !== 'sesuai' && value !== 'tidak_sesuai')
            throw new Error(`Invalid conformity value for ${field}`);
        return value;
    };
    const booleanValue = (field: (typeof clinicalBooleanFields)[number]) =>
        body[field] === true;

    return {
        admin_identitas_pasien: conformityValue('admin_identitas_pasien'),
        admin_identitas_dokter: conformityValue('admin_identitas_dokter'),
        admin_tanggal_resep: conformityValue('admin_tanggal_resep'),
        admin_unit_asal: conformityValue('admin_unit_asal'),
        farmasetik_sediaan: conformityValue('farmasetik_sediaan'),
        farmasetik_dosis_jumlah: conformityValue('farmasetik_dosis_jumlah'),
        farmasetik_stabilitas: conformityValue('farmasetik_stabilitas'),
        farmasetik_aturan_pakai: conformityValue('farmasetik_aturan_pakai'),
        klinis_tepat_indikasi: conformityValue('klinis_tepat_indikasi'),
        klinis_duplikasi: booleanValue('klinis_duplikasi'),
        klinis_alergi: booleanValue('klinis_alergi'),
        klinis_kontraindikasi: booleanValue('klinis_kontraindikasi'),
        klinis_interaksi: booleanValue('klinis_interaksi'),
        notes,
        version,
    };
}

export class PrescriptionReviews {
    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
    ) {}

    private get scope() {
        return {
            tenantId: this.workspace.tenantId,
            legalEntityId: activeLegalEntity(this.workspace),
        };
    }

    private permissions() {
        return {
            review: this.workspace.permissions.has(
                `${moduleId}.prescription.review`,
            ),
        };
    }

    private async readReview(
        prescriptionId: string,
    ): Promise<PrescriptionReview | null> {
        const row = await this.db.one(
            prescriptionReviewSchema,
            `select p.id, p.status, ${isoSql('p.dikaji_pada')} as reviewed_at,
                    json_build_object('id', u.id, 'name', u.name) as reviewer,
                    p.admin_identitas_pasien, p.admin_identitas_dokter,
                    p.admin_tanggal_resep, p.admin_unit_asal,
                    p.farmasetik_sediaan, p.farmasetik_dosis_jumlah,
                    p.farmasetik_stabilitas, p.farmasetik_aturan_pakai,
                    p.klinis_tepat_indikasi, p.klinis_duplikasi,
                    p.klinis_alergi, p.klinis_kontraindikasi, p.klinis_interaksi,
                    p.catatan as notes, p.version
             from far_tr_pengkajian_resep p
             join users u on u.id = p.pengkaji_user_id
             where p.tenant_id = $1 and p.legal_entity_id = $2
               and p.resep_id = $3 and p.deleted_at is null`,
            [this.scope.tenantId, this.scope.legalEntityId, prescriptionId],
        );
        return row ?? null;
    }

    async show(prescriptionId: string) {
        this.workspace.guard('prescription', 'read');
        const id = lookupId(prescriptionId);
        if (!id) abort(404, 'Not Found');
        await new Prescriptions(this.db, this.workspace).show(id);
        return {
            data: await this.readReview(id),
            permissions: this.permissions(),
        };
    }

    async save(prescriptionId: string, body: unknown) {
        this.workspace.guard('prescription', 'review');
        const id = lookupId(prescriptionId);
        if (!id) abort(404, 'Not Found');
        const input = parseReviewInput(body);
        await this.db.transaction(async () => {
            const bindings: Bind[] = [
                this.scope.tenantId,
                this.scope.legalEntityId,
                id,
            ];
            const effectiveLocation = `coalesce(
                (select b.lokasi_id from bill_farmasi b
                 where b.tenant_id = r.tenant_id and b.resep_id = r.id
                   and b.deleted_at is null and b.status <> 'dibatalkan'
                 limit 1),
                ${servingLocationSql('r')})`;
            const allowed = allowedLocationsSql(this.workspace, bindings, [
                effectiveLocation,
            ]);
            const locked = await this.db.one(
                lockedPrescriptionSchema,
                `select r.id, r.operating_unit_id, r.resep_sumber_id, r.nomor_resep,
                        r.kunjungan_id, r.no_reg, r.dibatalkan_pada is not null as cancelled
                 from far_tr_resep r
                 where r.tenant_id = $1 and r.legal_entity_id = $2 and r.id = $3
                   and r.deleted_at is null and ${allowed}
                 for update of r`,
                bindings,
            );
            if (!locked) abort(404, 'Not Found');
            if (locked.cancelled) validation({ _form: cancelledMessage });

            const existing = await this.db.one(
                existingReviewSchema,
                `select id, version from far_tr_pengkajian_resep
                 where tenant_id = $1 and legal_entity_id = $2 and resep_id = $3
                   and deleted_at is null
                 for update`,
                [this.scope.tenantId, this.scope.legalEntityId, locked.id],
            );
            if ((existing?.version ?? null) !== (input.version ?? null))
                coded(409, 'stale_version', staleMessage);

            const stamp = nowSql();
            const reviewId = existing?.id ?? Bun.randomUUIDv7();
            if (existing) {
                await this.db.execute(
                    `update far_tr_pengkajian_resep
                     set pengkaji_user_id = $1, dikaji_pada = $2,
                         admin_identitas_pasien = $3, admin_identitas_dokter = $4,
                         admin_tanggal_resep = $5, admin_unit_asal = $6,
                         farmasetik_sediaan = $7, farmasetik_dosis_jumlah = $8,
                         farmasetik_stabilitas = $9, farmasetik_aturan_pakai = $10,
                         klinis_tepat_indikasi = $11, klinis_duplikasi = $12,
                         klinis_alergi = $13, klinis_kontraindikasi = $14,
                         klinis_interaksi = $15, catatan = $16
                     where tenant_id = $17 and legal_entity_id = $18 and id = $19`,
                    [
                        this.workspace.userId,
                        stamp,
                        input.admin_identitas_pasien,
                        input.admin_identitas_dokter,
                        input.admin_tanggal_resep,
                        input.admin_unit_asal,
                        input.farmasetik_sediaan,
                        input.farmasetik_dosis_jumlah,
                        input.farmasetik_stabilitas,
                        input.farmasetik_aturan_pakai,
                        input.klinis_tepat_indikasi,
                        input.klinis_duplikasi,
                        input.klinis_alergi,
                        input.klinis_kontraindikasi,
                        input.klinis_interaksi,
                        input.notes ?? null,
                        this.scope.tenantId,
                        this.scope.legalEntityId,
                        reviewId,
                    ],
                );
            } else {
                await this.db.execute(
                    `insert into far_tr_pengkajian_resep (
                         id, tenant_id, legal_entity_id, operating_unit_id, resep_id,
                         pengkaji_user_id, dikaji_pada, status,
                         admin_identitas_pasien, admin_identitas_dokter,
                         admin_tanggal_resep, admin_unit_asal,
                         farmasetik_sediaan, farmasetik_dosis_jumlah,
                         farmasetik_stabilitas, farmasetik_aturan_pakai,
                         klinis_tepat_indikasi, klinis_duplikasi,
                         klinis_alergi, klinis_kontraindikasi, klinis_interaksi,
                         catatan
                     ) values (
                         $1, $2, $3, $4, $5,
                         $6, $7, 'completed',
                         $8, $9, $10, $11,
                         $12, $13, $14, $15,
                         $16, $17, $18, $19, $20,
                         $21
                     )`,
                    [
                        reviewId,
                        this.scope.tenantId,
                        this.scope.legalEntityId,
                        locked.operating_unit_id,
                        locked.id,
                        this.workspace.userId,
                        stamp,
                        input.admin_identitas_pasien,
                        input.admin_identitas_dokter,
                        input.admin_tanggal_resep,
                        input.admin_unit_asal,
                        input.farmasetik_sediaan,
                        input.farmasetik_dosis_jumlah,
                        input.farmasetik_stabilitas,
                        input.farmasetik_aturan_pakai,
                        input.klinis_tepat_indikasi,
                        input.klinis_duplikasi,
                        input.klinis_alergi,
                        input.klinis_kontraindikasi,
                        input.klinis_interaksi,
                        input.notes ?? null,
                    ],
                );
            }

            const reviewer = await this.db.one(
                reviewerSchema,
                'select id, name from users where id = $1',
                [this.workspace.userId],
            );
            if (!reviewer)
                throw new Error(`User ${this.workspace.userId} was not found.`);

            await publishEvent(this.db, {
                type: prescriptionReviewed,
                tenantId: this.scope.tenantId,
                legalEntityId: this.scope.legalEntityId,
                orgUnitId: locked.operating_unit_id,
                data: {
                    review_id: reviewId,
                    prescription_id: locked.resep_sumber_id,
                    prescription_number: locked.nomor_resep,
                    visit_id: locked.kunjungan_id,
                    registration_number: locked.no_reg,
                    reviewed_at: `${stamp.replace(' ', 'T')}Z`,
                    reviewer,
                },
            });
        });

        const saved = await this.readReview(id);
        if (!saved) throw new Error(`Review for prescription ${id} missing.`);
        return {
            data: saved,
            permissions: this.permissions(),
        };
    }
}
