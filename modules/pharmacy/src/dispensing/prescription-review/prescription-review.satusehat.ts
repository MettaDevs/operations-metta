import { z } from 'zod';
import type { Scope } from '@core/foundation/satusehat/index.ts';
import type { Database } from '@core/platform/database/index.ts';
import { moduleId } from '../../module.ts';
import { reviewConformitySchema } from './prescription-review.schema.ts';

const satusehatReviewSchema = z.object({
    id: z.uuid(),
    prescriptionId: z.uuid(),
    authoredAt: z.string(),
    adminIdentitasPasien: reviewConformitySchema,
    adminIdentitasDokter: reviewConformitySchema,
    adminTanggalResep: reviewConformitySchema,
    adminUnitAsal: reviewConformitySchema,
    farmasetikSediaan: reviewConformitySchema,
    farmasetikDosisJumlah: reviewConformitySchema,
    farmasetikStabilitas: reviewConformitySchema,
    farmasetikAturanPakai: reviewConformitySchema,
    klinisTepatIndikasi: reviewConformitySchema,
    klinisDuplikasi: z.boolean(),
    klinisAlergi: z.boolean(),
    klinisKontraindikasi: z.boolean(),
    klinisInteraksi: z.boolean(),
});

export async function readSatusehatPrescriptionReviews(
    db: Database,
    scope: Scope,
    visitId: string,
) {
    const installation = await db.one(
        z.object({ installed: z.boolean() }),
        `select true as installed from core_module_installations
         where tenant_id = $1 and module_id = $2 and status = 'installed'`,
        [scope.tenantId, moduleId],
    );
    if (!installation) return [];

    return db.rows(
        satusehatReviewSchema,
        `select p.id, r.resep_sumber_id as "prescriptionId",
                to_char(p.dikaji_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "authoredAt",
                p.admin_identitas_pasien as "adminIdentitasPasien",
                p.admin_identitas_dokter as "adminIdentitasDokter",
                p.admin_tanggal_resep as "adminTanggalResep",
                p.admin_unit_asal as "adminUnitAsal",
                p.farmasetik_sediaan as "farmasetikSediaan",
                p.farmasetik_dosis_jumlah as "farmasetikDosisJumlah",
                p.farmasetik_stabilitas as "farmasetikStabilitas",
                p.farmasetik_aturan_pakai as "farmasetikAturanPakai",
                p.klinis_tepat_indikasi as "klinisTepatIndikasi",
                p.klinis_duplikasi as "klinisDuplikasi",
                p.klinis_alergi as "klinisAlergi",
                p.klinis_kontraindikasi as "klinisKontraindikasi",
                p.klinis_interaksi as "klinisInteraksi"
         from far_tr_resep r
         join far_tr_pengkajian_resep p on p.tenant_id = r.tenant_id
           and p.legal_entity_id = r.legal_entity_id and p.resep_id = r.id
         where r.tenant_id = $1 and r.legal_entity_id = $2 and r.kunjungan_id = $3
           and r.dibatalkan_pada is null
           and r.deleted_at is null and p.deleted_at is null
         order by p.dikaji_pada, p.id`,
        [scope.tenantId, scope.legalEntityId, visitId],
    );
}
