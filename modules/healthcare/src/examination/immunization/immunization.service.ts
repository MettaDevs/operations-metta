import { z } from 'zod';
import type { Workspace } from '@core/platform/access/index.ts';
import { maskNumber } from '@core/platform/address-book/index.ts';
import {
    isoSql,
    nowSql,
    type Bind,
    type Database,
} from '@core/platform/database/index.ts';
import {
    abort,
    coded,
    lookupId,
    staleMessage,
    validation,
} from '@core/platform/http/index.ts';
import { normalizeVaccineDoseUnit } from '../../clinical/vaccine/vaccine-dose-unit.ts';
import {
    vaccineProgramReasons,
    vaccineRoutesList,
} from '../../clinical/vaccine/vaccine.schema.ts';
import { publishVisitChanged } from '../../registration/visit/visit.events.ts';
import { visitVisibility } from '../../registration/visit/visit.service.ts';
import {
    destinationStatuses,
    recordLockedMessage,
} from '../queue/queue.statuses.ts';
import {
    ageAtDate,
    assessChildGrowth,
    computeKmsPointStatuses,
    kmsReferenceCurves,
    toGrowthSex,
} from './growth-standards.ts';
import {
    batchChoiceSchema,
    breastfeedingChoices,
    immunizationItemSchema,
    immunizationSaveInputSchema,
    immunizationStatuses,
    kmsProfileSchema,
    reportOrigins,
    visitKmsSchema,
    type BatchChoice,
    type KmsProfileInput,
    type VisitKmsInput,
} from './immunization.schema.ts';

type Errors = Record<string, string[]>;

function addError(errors: Errors, field: string, message: string): void {
    (errors[field] ??= []).push(message);
}

function isOneOf<T extends string>(
    list: readonly T[],
    value: string,
): value is T {
    return list.some((item) => item === value);
}

function trimOrNull(
    value: string | null | undefined,
    max: number,
    field: string,
    errors: Errors,
): string | null {
    if (value === null || value === undefined) return null;
    const trimmed = value.trim();
    if (trimmed === '') return null;
    if (trimmed.length > max) {
        addError(errors, field, `Paling panjang ${max} karakter.`);
        return null;
    }
    return trimmed;
}

function normalizeTimestamp(
    raw: string | null | undefined,
    field: string,
    errors: Errors,
): string | null {
    if (raw === null || raw === undefined) return null;
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const parsed = new Date(`${trimmed}T00:00:00Z`);
        if (
            Number.isNaN(parsed.valueOf()) ||
            parsed.toISOString().slice(0, 10) !== trimmed
        ) {
            addError(errors, field, 'Tanggal tidak sah.');
            return null;
        }
        return `${trimmed} 00:00:00`;
    }
    const normalized = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(
        trimmed,
    )
        ? `${trimmed.replace(' ', 'T')}${trimmed.length === 16 ? ':00' : ''}Z`
        : trimmed;
    const parsed = new Date(normalized);
    if (Number.isNaN(parsed.valueOf())) {
        addError(errors, field, 'Waktu tidak sah.');
        return null;
    }
    return parsed.toISOString().slice(0, 19).replace('T', ' ');
}

function normalizeDate(
    raw: string | null | undefined,
    field: string,
    errors: Errors,
): string | null {
    if (raw === null || raw === undefined) return null;
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        addError(errors, field, 'Isi tanggal berformat YYYY-MM-DD.');
        return null;
    }
    const parsed = new Date(`${trimmed}T00:00:00Z`);
    if (
        Number.isNaN(parsed.valueOf()) ||
        parsed.toISOString().slice(0, 10) !== trimmed
    ) {
        addError(errors, field, 'Tanggal tidak sah.');
        return null;
    }
    return trimmed;
}

const destinationRowSchema = z.object({
    id: z.string(),
    status: z.enum(destinationStatuses),
    visit_id: z.string(),
    visit_date: z.string(),
    legal_entity_id: z.string(),
    patient_id: z.string(),
    party_id: z.string(),
    patient_name: z.string(),
    gender: z.string().nullable(),
    birth_date: z.string().nullable(),
    birth_place: z.string().nullable(),
    father_name: z.string().nullable(),
    mother_name: z.string().nullable(),
    address: z.string().nullable(),
    nik: z.string().nullable(),
    nik_sensitivity: z.string().nullable(),
});
type DestinationRow = z.infer<typeof destinationRowSchema>;

const examinationRowSchema = z.object({
    id: z.string(),
    dokter_id: z.string().nullable(),
});

const patientHistoryRowSchema = z.object({
    id: z.string(),
    visit_id: z.string(),
    registration_number: z.string(),
    examination_id: z.string(),
    vaccine_id: z.string().nullable(),
    vaccine_code: z.string().nullable(),
    vaccine_name: z.string(),
    dose_number: z.number().int().nullable(),
    occurrence_at: z.string(),
    lot_number: z.string().nullable(),
    program_reason: z.string().nullable(),
    primary_source: z.boolean(),
    report_origin: z.string().nullable(),
    performer_name: z.string().nullable(),
    has_aefi: z.boolean(),
    aefi_symptoms: z.string().nullable(),
    notes: z.string().nullable(),
});

const growthRawRowSchema = z.object({
    visit_id: z.string(),
    date: z.string(),
    source: z.enum(['examination', 'registration']),
    weight_kg: z.number().nullable(),
    height_cm: z.number().nullable(),
    height_method: z.string().nullable(),
});

const vaccineChoiceRowSchema = z.object({
    id: z.string(),
    category_id: z.string(),
    category_code: z.string(),
    category_name: z.string(),
    code: z.string(),
    name: z.string(),
    age_group: z.string(),
    cvx_group_code: z.string().nullable(),
    cvx_code: z.string().nullable(),
    program_reason: z.string().nullable(),
    default_dose_number: z.number().int(),
    route_code: z.string(),
    default_dose_quantity: z.number(),
    dose_unit: z.string(),
    drug_id: z.string().nullable(),
    drug_code: z.string().nullable(),
    drug_name: z.string().nullable(),
    kfa_code: z.string().nullable(),
});

const drugChoiceRowSchema = z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    kfa_code: z.string().nullable(),
});

const practitionerChoiceRowSchema = z.object({
    id: z.string(),
    name: z.string(),
    profession_code: z.string(),
    profession_name: z.string(),
    active: z.boolean(),
});

const batchWithItemSchema = batchChoiceSchema.extend({
    item_id: z.string(),
});

const vaccineRefSchema = z.object({
    id: z.string(),
    nama: z.string(),
    kode_cvx_group: z.string().nullable(),
    kode_cvx: z.string().nullable(),
    alasan_program: z.string().nullable(),
    nomor_dosis_bawaan: z.number().int(),
    rute_kode: z.string(),
    dosis_bawaan: z.number(),
    satuan_dosis: z.string(),
    default_drug_id: z.string().nullable(),
});

const drugRefSchema = z.object({
    id: z.string(),
    kode_kfa: z.string().nullable(),
});

const batchRefSchema = z.object({
    id: z.string(),
    barang_id: z.string(),
    no_batch: z.string(),
    kedaluwarsa: z.string().nullable(),
});

export class Immunizations {
    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
    ) {}

    private async destination(
        id: string,
        lock: boolean,
    ): Promise<DestinationRow> {
        const bindings: Bind[] = [this.workspace.tenantId, lookupId(id)];
        const bind = (value: Bind) => {
            bindings.push(value);
            return `$${bindings.length}`;
        };
        const found = bindings[1]
            ? await this.db.one(
                  destinationRowSchema,
                  `select d.id, d.status, r.id as visit_id, r.tanggal::text as visit_date,
                          r.legal_entity_id, r.pasien_id as patient_id, k.party_id,
                          p.name as patient_name, p.gender, p.birth_date::text as birth_date,
                          p.birth_place, k.nama_ayah as father_name, k.nama_ibu as mother_name,
                          address.formatted as address,
                          nik.number as nik, nik_type.data_sensitivity as nik_sensitivity
                   from sim_tr_registrasi_tujuan d
                   join sim_tr_registrasi r on r.tenant_id = d.tenant_id and r.id = d.registrasi_id
                   join sim_m_pasien k on k.tenant_id = r.tenant_id and k.id = r.pasien_id
                   join parties p on p.tenant_id = k.tenant_id and p.id = k.party_id
                   left join party_identifications nik
                     on nik.tenant_id = k.tenant_id and nik.party_id = k.party_id
                    and nik.type_code = 'nik' and nik.deleted_at is null
                   left join party_identification_types nik_type
                     on nik_type.code = nik.type_code
                   left join lateral (
                       select pa.formatted
                       from party_locations pl
                       join postal_addresses pa on pa.location_id = pl.location_id
                       join party_location_purposes plp
                         on plp.party_location_id = pl.id and plp.deleted_at is null
                       where pl.tenant_id = k.tenant_id and pl.party_id = k.party_id
                         and pl.deleted_at is null and not pl.is_private
                         and plp.purpose_code in ('identity_card', 'domicile')
                       order by plp.purpose_code = 'domicile' desc
                       limit 1
                   ) address on true
                   where d.tenant_id = $1 and d.id = $2 and d.deleted_at is null and r.deleted_at is null
                     and ${visitVisibility(this.workspace, bind)}
                   ${lock ? 'for update of d' : ''}`,
                  bindings,
              )
            : undefined;
        if (!found) abort(404, 'Not Found');
        return found;
    }

    private async seesFullIdentification(): Promise<boolean> {
        return (
            await this.workspace.holds(this.db, [
                'core.party-identification.read',
            ])
        ).has('core.party-identification.read');
    }

    private async openBatchesByItem(legalEntityId: string) {
        const rows = await this.db.rows(
            batchWithItemSchema,
            `select b.id, b.barang_id as item_id, b.no_batch as batch_number,
                    b.kedaluwarsa::text as expiry_date,
                    case when count(k.id) = 0 then null else sum(k.sisa)::float8 end as stock_quantity
             from gd_m_batch b
             left join gd_tr_kartu_gudang k
               on k.tenant_id = b.tenant_id and k.legal_entity_id = b.legal_entity_id
              and k.batch_id = b.id and k.sisa <> 0
             where b.tenant_id = $1 and b.legal_entity_id = $2
             group by b.id, b.barang_id, b.no_batch, b.kedaluwarsa
             having count(k.id) = 0 or coalesce(sum(k.sisa), 0) > 0
             order by b.kedaluwarsa nulls last, b.no_batch`,
            [this.workspace.tenantId, legalEntityId],
        );
        const byItem = new Map<string, BatchChoice[]>();
        for (const row of rows) {
            const list = byItem.get(row.item_id) ?? [];
            list.push({
                id: row.id,
                batch_number: row.batch_number,
                expiry_date: row.expiry_date,
                stock_quantity: row.stock_quantity,
            });
            byItem.set(row.item_id, list);
        }
        return byItem;
    }

    private async present(destination: DestinationRow) {
        const tenantId = this.workspace.tenantId;
        const [
            fullIdentification,
            examination,
            kmsProfile,
            growthRaw,
            vaccinesRaw,
            drugsRaw,
            batchesByItem,
            practitioners,
        ] = await Promise.all([
            this.seesFullIdentification(),
            this.db.one(
                examinationRowSchema,
                `select id, dokter_id from sim_tr_pemeriksaan
                 where tenant_id = $1 and tujuan_id = $2 and deleted_at is null`,
                [tenantId, destination.id],
            ),
            this.db.one(
                kmsProfileSchema,
                `select id, berat_lahir_kg::float8 as birth_weight_kg,
                        panjang_lahir_cm::float8 as birth_length_cm,
                        anak_ke as child_order, macam_persalinan as delivery_type,
                        penolong_persalinan as birth_attendant, tempat_persalinan as birth_place_type,
                        catatan_0_5_jam as note_0_5_hours, catatan_6_48_jam as note_6_48_hours,
                        catatan_3_7_hari as note_3_7_days, catatan_8_28_hari as note_8_28_days,
                        asi_eksklusif as exclusive_breastfeeding, vit_a_6_bulan as vit_a_6_months,
                        version
                 from sim_m_pasien_kms
                 where tenant_id = $1 and pasien_id = $2 and deleted_at is null`,
                [tenantId, destination.patient_id],
            ),
            this.db.rows(
                growthRawRowSchema,
                `select r.id as visit_id,
                        coalesce(
                            case when f.id is not null and (f.berat_badan is not null or f.tinggi_badan is not null)
                                 then coalesce(f.diukur_pada::date, r.tanggal)::text
                                 else r.tanggal::text end,
                            r.tanggal::text
                        ) as date,
                        case when f.id is not null and (f.berat_badan is not null or f.tinggi_badan is not null)
                             then 'examination' else 'registration' end as source,
                        coalesce(f.berat_badan, r.berat_badan)::float8 as weight_kg,
                        coalesce(f.tinggi_badan, r.tinggi_badan)::float8 as height_cm,
                        f.cara_ukur_tinggi as height_method
                 from sim_tr_registrasi r
                 left join lateral (
                     select d.id
                     from sim_tr_registrasi_tujuan d
                     where d.tenant_id = r.tenant_id and d.registrasi_id = r.id and d.deleted_at is null
                     order by d.id = $3 desc, d.urutan
                     limit 1
                 ) td on true
                 left join sim_tr_pemeriksaan e
                   on e.tenant_id = r.tenant_id and e.tujuan_id = td.id and e.deleted_at is null
                 left join sim_tr_pemeriksaan_fisik f
                   on f.tenant_id = e.tenant_id and f.pemeriksaan_id = e.id and f.deleted_at is null
                 where r.tenant_id = $1 and r.pasien_id = $2
                   and r.deleted_at is null and r.status <> 'batal'
                   and (coalesce(f.berat_badan, r.berat_badan) is not null
                        or coalesce(f.tinggi_badan, r.tinggi_badan) is not null)
                 order by date asc, r.didaftarkan_pada asc, r.id asc`,
                [tenantId, destination.patient_id, destination.id],
            ),
            this.db.rows(
                vaccineChoiceRowSchema,
                `select v.id, v.kategori_id as category_id, k.kode as category_code, k.nama as category_name,
                        v.kode as code, v.nama as name, v.kelompok_usia as age_group,
                        v.kode_cvx_group as cvx_group_code, v.kode_cvx as cvx_code,
                        v.alasan_program as program_reason, v.nomor_dosis_bawaan as default_dose_number,
                        v.rute_kode as route_code, v.dosis_bawaan::float8 as default_dose_quantity,
                        v.satuan_dosis as dose_unit, vo.barang_id as drug_id, b.kode as drug_code,
                        b.nama as drug_name, b.kode_kfa as kfa_code
                 from sim_m_vaksin v
                 join sim_m_kategori_vaksin k on k.tenant_id = v.tenant_id and k.id = v.kategori_id
                 left join sim_m_vaksin_obat vo
                   on vo.tenant_id = v.tenant_id and vo.legal_entity_id = $2
                  and vo.vaksin_id = v.id and vo.deleted_at is null
                 left join gd_m_barang b
                   on b.tenant_id = vo.tenant_id and b.legal_entity_id = vo.legal_entity_id
                  and b.id = vo.barang_id and b.deleted_at is null and not b.diblokir
                 where v.tenant_id = $1 and v.deleted_at is null and v.aktif
                   and k.deleted_at is null and k.aktif
                 order by v.urutan, v.kode`,
                [tenantId, destination.legal_entity_id],
            ),
            this.db.rows(
                drugChoiceRowSchema,
                `select b.id, b.kode as code, b.nama as name, b.kode_kfa as kfa_code
                 from gd_m_barang b
                 where b.tenant_id = $1 and b.legal_entity_id = $2
                   and b.deleted_at is null and not b.diblokir
                 order by b.nama, b.kode`,
                [tenantId, destination.legal_entity_id],
            ),
            this.openBatchesByItem(destination.legal_entity_id),
            this.db.rows(
                practitionerChoiceRowSchema,
                `select n.id, p.name, pr.kode as profession_code, pr.nama as profession_name, n.aktif as active
                 from sim_m_nakes n
                 join parties p on p.tenant_id = n.tenant_id and p.id = n.party_id
                 join sim_m_profesi pr on pr.tenant_id = n.tenant_id and pr.id = n.profesi_id
                 where n.tenant_id = $1 and n.deleted_at is null and n.aktif
                   and (pr.isi_tenaga_medis or pr.isi_perawat or pr.kode in ('dokter', 'dokter_gigi', 'perawat', 'bidan'))
                 order by p.name`,
                [tenantId],
            ),
        ]);

        const [visitKms, items, patientHistory] = await Promise.all([
            examination
                ? this.db.one(
                      visitKmsSchema,
                      `select id, kepandaian as milestone, makanan_anak as child_food,
                              asi_saat_ini as current_breastfeeding, nasihat as advice,
                              catatan as notes, version
                       from sim_tr_pemeriksaan_kms
                       where tenant_id = $1 and pemeriksaan_id = $2 and deleted_at is null`,
                      [tenantId, examination.id],
                  )
                : Promise.resolve(undefined),
            examination
                ? this.db.rows(
                      immunizationItemSchema,
                      `select i.id, i.vaksin_id as vaccine_id, v.kode as vaccine_code,
                              coalesce(i.nama_vaksin, v.nama, '') as vaccine_name,
                              v.kategori_id as category_id, k.nama as category_name,
                              i.barang_id as drug_id, b.kode as drug_code, b.nama as drug_name,
                              i.batch_id, i.status, i.status_reason, i.primary_source, i.report_origin,
                              ${isoSql('i.tanggal_pemberian')} as occurrence_at,
                              i.nomor_dosis as dose_number, i.dosis_jumlah::float8 as dose_quantity,
                              i.dosis_satuan as dose_unit, i.rute_kode as route_code,
                              i.lokasi_suntik as site, coalesce(i.no_batch, bt.no_batch) as lot_number,
                              coalesce(i.tanggal_kedaluwarsa, bt.kedaluwarsa)::text as expiration_date,
                              i.alasan_program as program_reason,
                              coalesce(i.kode_kfa, b.kode_kfa) as kfa_code,
                              i.kode_cvx_group as cvx_group_code, i.kode_cvx as cvx_code,
                              i.pelaksana_nakes_id as performer_id, np.name as performer_name,
                              i.ada_kipi as has_aefi, i.gejala_kipi as aefi_symptoms,
                              ${isoSql('i.tanggal_kipi')} as aefi_at, i.catatan as notes, i.version
                       from sim_tr_imunisasi i
                       left join sim_m_vaksin v on v.tenant_id = i.tenant_id and v.id = i.vaksin_id
                       left join sim_m_kategori_vaksin k on k.tenant_id = v.tenant_id and k.id = v.kategori_id
                       left join gd_m_barang b
                         on b.tenant_id = i.tenant_id and b.legal_entity_id = i.legal_entity_id and b.id = i.barang_id
                       left join gd_m_batch bt
                         on bt.tenant_id = i.tenant_id and bt.legal_entity_id = i.legal_entity_id and bt.id = i.batch_id
                       left join sim_m_nakes n on n.tenant_id = i.tenant_id and n.id = i.pelaksana_nakes_id
                       left join parties np on np.tenant_id = n.tenant_id and np.id = n.party_id
                       where i.tenant_id = $1 and i.pemeriksaan_id = $2 and i.deleted_at is null
                       order by i.tanggal_pemberian asc, i.id asc`,
                      [tenantId, examination.id],
                  )
                : Promise.resolve([]),
            this.db.rows(
                patientHistoryRowSchema,
                `select i.id, e.registrasi_id as visit_id, r.no_reg as registration_number,
                        i.pemeriksaan_id as examination_id, i.vaksin_id as vaccine_id,
                        v.kode as vaccine_code, coalesce(i.nama_vaksin, v.nama, '') as vaccine_name,
                        i.nomor_dosis as dose_number,
                        ${isoSql('i.tanggal_pemberian')} as occurrence_at,
                        coalesce(i.no_batch, bt.no_batch) as lot_number,
                        i.alasan_program as program_reason,
                        i.primary_source, i.report_origin,
                        np.name as performer_name,
                        i.ada_kipi as has_aefi, i.gejala_kipi as aefi_symptoms, i.catatan as notes
                 from sim_tr_imunisasi i
                 join sim_tr_pemeriksaan e on e.tenant_id = i.tenant_id and e.id = i.pemeriksaan_id
                 join sim_tr_registrasi r on r.tenant_id = e.tenant_id and r.id = e.registrasi_id
                 left join sim_m_vaksin v on v.tenant_id = i.tenant_id and v.id = i.vaksin_id
                 left join gd_m_batch bt
                   on bt.tenant_id = i.tenant_id and bt.legal_entity_id = i.legal_entity_id and bt.id = i.batch_id
                 left join sim_m_nakes n on n.tenant_id = i.tenant_id and n.id = i.pelaksana_nakes_id
                 left join parties np on np.tenant_id = n.tenant_id and np.id = n.party_id
                 where i.tenant_id = $1 and i.pasien_id = $2
                   and i.status = 'completed' and i.deleted_at is null and e.deleted_at is null
                   and ($3::uuid is null or i.pemeriksaan_id <> $3::uuid)
                 order by i.tanggal_pemberian desc, i.id desc`,
                [tenantId, destination.patient_id, examination?.id ?? null],
            ),
        ]);

        const age = destination.birth_date
            ? ageAtDate(destination.birth_date, destination.visit_date)
            : { months: 0, remainingDays: 0, totalDecimalMonths: 0 };
        const sex = toGrowthSex(destination.gender);

        type RawGrowthPoint = {
            visit_id: string | null;
            date: string;
            source: 'birth' | 'examination' | 'registration';
            weight_kg: number | null;
            height_cm: number | null;
            height_method: string | null;
        };
        const rawPoints: RawGrowthPoint[] = [];
        if (
            destination.birth_date &&
            kmsProfile &&
            (kmsProfile.birth_weight_kg !== null ||
                kmsProfile.birth_length_cm !== null)
        ) {
            rawPoints.push({
                visit_id: null,
                date: destination.birth_date,
                source: 'birth',
                weight_kg: kmsProfile.birth_weight_kg,
                height_cm: kmsProfile.birth_length_cm,
                height_method: 'Telentang',
            });
        }
        for (const row of growthRaw) {
            rawPoints.push({
                visit_id: row.visit_id,
                date: row.date,
                source: row.source,
                weight_kg: row.weight_kg,
                height_cm: row.height_cm,
                height_method: row.height_method,
            });
        }
        rawPoints.sort((a, b) => {
            if (a.date !== b.date) return a.date < b.date ? -1 : 1;
            if (a.source === 'birth' && b.source !== 'birth') return -1;
            if (b.source === 'birth' && a.source !== 'birth') return 1;
            return 0;
        });

        const evaluatedPoints = rawPoints.map((point) => {
            const pointAge = destination.birth_date
                ? ageAtDate(destination.birth_date, point.date)
                : { months: 0, remainingDays: 0, totalDecimalMonths: 0 };
            const assessment = assessChildGrowth({
                sex,
                ageMonths: pointAge.totalDecimalMonths,
                weightKg: point.weight_kg,
                heightCm: point.height_cm,
                heightMethod: point.height_method,
            });
            return {
                ...point,
                month: pointAge.months,
                remaining_days: pointAge.remainingDays,
                total_decimal_months: pointAge.totalDecimalMonths,
                ...assessment,
            };
        });
        const pointsWithKms = computeKmsPointStatuses(evaluatedPoints);
        const currentPoint =
            [...pointsWithKms]
                .reverse()
                .find((point) => point.visit_id === destination.visit_id) ??
            null;

        const maskedNik =
            destination.nik !== null &&
            destination.nik_sensitivity === 'sensitive' &&
            !fullIdentification
                ? maskNumber(destination.nik)
                : destination.nik;

        return {
            patient: {
                id: destination.patient_id,
                name: destination.patient_name,
                gender: destination.gender,
                birth_date: destination.birth_date,
                birth_place: destination.birth_place,
                father_name: destination.father_name,
                mother_name: destination.mother_name,
                address: destination.address,
                nik: maskedNik,
            },
            age: {
                months: age.months,
                days: age.remainingDays,
                total_decimal_months: age.totalDecimalMonths,
                is_child: age.months < 216,
            },
            kms_profile: kmsProfile ?? null,
            visit_kms: visitKms ?? null,
            items: items.map((item) => ({
                ...item,
                dose_unit: item.dose_unit
                    ? (normalizeVaccineDoseUnit(item.dose_unit) ??
                      item.dose_unit)
                    : null,
            })),
            patient_history: patientHistory,
            growth: {
                current: currentPoint,
                points: pointsWithKms,
                curves:
                    sex !== null && age.months <= 60
                        ? kmsReferenceCurves(sex)
                        : null,
            },
            vaccines: vaccinesRaw.map((vaccine) => ({
                ...vaccine,
                dose_unit: normalizeVaccineDoseUnit(vaccine.dose_unit) ?? 'mL',
                batches:
                    vaccine.drug_id !== null
                        ? (batchesByItem.get(vaccine.drug_id) ?? [])
                        : [],
            })),
            drugs: drugsRaw.map((drug) => ({
                ...drug,
                batches: batchesByItem.get(drug.id) ?? [],
            })),
            practitioners,
        };
    }

    async show(destinationId: string) {
        this.workspace.guard('immunization', 'read');
        const destination = await this.destination(destinationId, false);
        return { data: await this.present(destination) };
    }

    private readKmsProfile(raw: KmsProfileInput, errors: Errors) {
        const birthWeight = raw.birth_weight_kg ?? null;
        if (
            birthWeight !== null &&
            (!Number.isFinite(birthWeight) ||
                birthWeight <= 0 ||
                birthWeight >= 100)
        )
            addError(
                errors,
                'kms_profile.birth_weight_kg',
                'Isi berat lahir yang wajar.',
            );

        const birthLength = raw.birth_length_cm ?? null;
        if (
            birthLength !== null &&
            (!Number.isFinite(birthLength) ||
                birthLength <= 0 ||
                birthLength >= 200)
        )
            addError(
                errors,
                'kms_profile.birth_length_cm',
                'Isi panjang lahir yang wajar.',
            );

        const childOrder = raw.child_order ?? null;
        if (
            childOrder !== null &&
            (!Number.isInteger(childOrder) || childOrder < 1 || childOrder > 99)
        )
            addError(
                errors,
                'kms_profile.child_order',
                'Isi urutan anak minimal 1.',
            );

        return {
            berat_lahir_kg:
                birthWeight !== null
                    ? Math.round(birthWeight * 100) / 100
                    : null,
            panjang_lahir_cm:
                birthLength !== null ? Math.round(birthLength * 10) / 10 : null,
            anak_ke: childOrder,
            macam_persalinan: trimOrNull(
                raw.delivery_type,
                50,
                'kms_profile.delivery_type',
                errors,
            ),
            penolong_persalinan: trimOrNull(
                raw.birth_attendant,
                100,
                'kms_profile.birth_attendant',
                errors,
            ),
            tempat_persalinan: trimOrNull(
                raw.birth_place_type,
                50,
                'kms_profile.birth_place_type',
                errors,
            ),
            catatan_0_5_jam: trimOrNull(
                raw.note_0_5_hours,
                200,
                'kms_profile.note_0_5_hours',
                errors,
            ),
            catatan_6_48_jam: trimOrNull(
                raw.note_6_48_hours,
                200,
                'kms_profile.note_6_48_hours',
                errors,
            ),
            catatan_3_7_hari: trimOrNull(
                raw.note_3_7_days,
                200,
                'kms_profile.note_3_7_days',
                errors,
            ),
            catatan_8_28_hari: trimOrNull(
                raw.note_8_28_days,
                200,
                'kms_profile.note_8_28_days',
                errors,
            ),
            asi_eksklusif: trimOrNull(
                raw.exclusive_breastfeeding,
                20,
                'kms_profile.exclusive_breastfeeding',
                errors,
            ),
            vit_a_6_bulan: raw.vit_a_6_months ?? null,
        };
    }

    private readVisitKms(raw: VisitKmsInput, errors: Errors) {
        const breastfeeding = raw.current_breastfeeding ?? null;
        if (
            breastfeeding !== null &&
            !isOneOf(breastfeedingChoices, breastfeeding)
        )
            addError(
                errors,
                'visit_kms.current_breastfeeding',
                'Pilih status ASI dari daftar.',
            );
        return {
            kepandaian: trimOrNull(
                raw.milestone,
                500,
                'visit_kms.milestone',
                errors,
            ),
            makanan_anak: trimOrNull(
                raw.child_food,
                500,
                'visit_kms.child_food',
                errors,
            ),
            asi_saat_ini: breastfeeding,
            nasihat: trimOrNull(raw.advice, 500, 'visit_kms.advice', errors),
            catatan: trimOrNull(raw.notes, 500, 'visit_kms.notes', errors),
        };
    }

    async save(destinationId: string, body: unknown) {
        this.workspace.guard('immunization', 'manage');
        const parsed = immunizationSaveInputSchema.safeParse(body);
        if (!parsed.success) {
            validation(
                Object.fromEntries(
                    parsed.error.issues.map((issue) => [
                        issue.path.join('.') || 'input',
                        'Isian ini tidak sah.',
                    ]),
                ),
            );
        }
        const input = parsed.data;
        await this.db.transaction(async () => {
            const destination = await this.destination(destinationId, true);
            const locked = recordLockedMessage(destination.status);
            if (locked) validation({ status: locked });

            const tenantId = this.workspace.tenantId;
            const legalEntityId = destination.legal_entity_id;
            const stamp = nowSql();

            const existingExam = await this.db.one(
                examinationRowSchema,
                `select id, dokter_id from sim_tr_pemeriksaan
                 where tenant_id = $1 and tujuan_id = $2 and deleted_at is null
                 for update`,
                [tenantId, destination.id],
            );
            let examinationId = existingExam?.id;
            if (!examinationId) {
                examinationId = Bun.randomUUIDv7();
                await this.db.insert('sim_tr_pemeriksaan', {
                    id: examinationId,
                    tenant_id: tenantId,
                    tujuan_id: destination.id,
                    registrasi_id: destination.visit_id,
                    pasien_id: destination.patient_id,
                    created_at: stamp,
                    updated_at: stamp,
                });
            }

            const errors: Errors = {};
            const kmsProfileValues =
                input.kms_profile !== undefined && input.kms_profile !== null
                    ? this.readKmsProfile(input.kms_profile, errors)
                    : null;
            const visitKmsValues =
                input.visit_kms !== undefined && input.visit_kms !== null
                    ? this.readVisitKms(input.visit_kms, errors)
                    : null;

            const existingItems =
                input.items !== undefined
                    ? await this.db.rows(
                          z.object({ id: z.string() }),
                          `select id from sim_tr_imunisasi
                           where tenant_id = $1 and pemeriksaan_id = $2 and deleted_at is null
                           for update`,
                          [tenantId, examinationId],
                      )
                    : [];
            const existingItemIds = new Set(existingItems.map((row) => row.id));

            type PreparedItem = {
                id: string | null;
                values: {
                    vaksin_id: string | null;
                    barang_id: string | null;
                    batch_id: string | null;
                    nama_vaksin: string;
                    status: 'completed' | 'not-done';
                    status_reason: string | null;
                    primary_source: boolean;
                    report_origin: 'provider' | 'record' | 'recall' | null;
                    tanggal_pemberian: string;
                    nomor_dosis: number | null;
                    dosis_jumlah: number | null;
                    dosis_satuan: string | null;
                    rute_kode: string | null;
                    lokasi_suntik: string | null;
                    no_batch: string | null;
                    tanggal_kedaluwarsa: string | null;
                    alasan_program: string | null;
                    kode_kfa: string | null;
                    kode_cvx_group: string | null;
                    kode_cvx: string | null;
                    pelaksana_nakes_id: string | null;
                    ada_kipi: boolean;
                    gejala_kipi: string | null;
                    tanggal_kipi: string | null;
                    catatan: string | null;
                };
            };
            const preparedItems: PreparedItem[] = [];

            if (input.items !== undefined) {
                const vaccineIds = [
                    ...new Set(
                        input.items
                            .map((item) => item.vaccine_id?.trim() || null)
                            .filter(
                                (id): id is string =>
                                    id !== null && lookupId(id) !== null,
                            ),
                    ),
                ];
                const drugIds = [
                    ...new Set(
                        input.items
                            .map((item) => item.drug_id?.trim() || null)
                            .filter(
                                (id): id is string =>
                                    id !== null && lookupId(id) !== null,
                            ),
                    ),
                ];
                const batchIds = [
                    ...new Set(
                        input.items
                            .map((item) => item.batch_id?.trim() || null)
                            .filter(
                                (id): id is string =>
                                    id !== null && lookupId(id) !== null,
                            ),
                    ),
                ];
                const performerIds = [
                    ...new Set(
                        input.items
                            .map((item) => item.performer_id?.trim() || null)
                            .filter(
                                (id): id is string =>
                                    id !== null && lookupId(id) !== null,
                            ),
                    ),
                ];

                const [vaccines, drugs, batches, performers] =
                    await Promise.all([
                        vaccineIds.length
                            ? this.db.rows(
                                  vaccineRefSchema,
                                  `select v.id, v.nama, v.kode_cvx_group, v.kode_cvx, v.alasan_program,
                                      v.nomor_dosis_bawaan, v.rute_kode, v.dosis_bawaan::float8 as dosis_bawaan,
                                      v.satuan_dosis, vo.barang_id as default_drug_id
                               from sim_m_vaksin v
                               left join sim_m_vaksin_obat vo
                                 on vo.tenant_id = v.tenant_id and vo.legal_entity_id = $2
                                and vo.vaksin_id = v.id and vo.deleted_at is null
                               where v.tenant_id = $1 and v.deleted_at is null and v.id = any($3::uuid[])`,
                                  [
                                      tenantId,
                                      legalEntityId,
                                      `{${vaccineIds.join(',')}}`,
                                  ],
                              )
                            : Promise.resolve([]),
                        drugIds.length
                            ? this.db.rows(
                                  drugRefSchema,
                                  `select id, kode_kfa from gd_m_barang
                               where tenant_id = $1 and legal_entity_id = $2 and deleted_at is null
                                 and id = any($3::uuid[])`,
                                  [
                                      tenantId,
                                      legalEntityId,
                                      `{${drugIds.join(',')}}`,
                                  ],
                              )
                            : Promise.resolve([]),
                        batchIds.length
                            ? this.db.rows(
                                  batchRefSchema,
                                  `select id, barang_id, no_batch, kedaluwarsa::text as kedaluwarsa
                               from gd_m_batch
                               where tenant_id = $1 and legal_entity_id = $2
                                 and id = any($3::uuid[])`,
                                  [
                                      tenantId,
                                      legalEntityId,
                                      `{${batchIds.join(',')}}`,
                                  ],
                              )
                            : Promise.resolve([]),
                        performerIds.length
                            ? this.db.rows(
                                  z.object({ id: z.string() }),
                                  `select id from sim_m_nakes
                               where tenant_id = $1 and deleted_at is null and id = any($2::uuid[])`,
                                  [tenantId, `{${performerIds.join(',')}}`],
                              )
                            : Promise.resolve([]),
                    ]);

                const vaccineMap = new Map(
                    vaccines.map((row) => [row.id, row]),
                );
                const drugMap = new Map(drugs.map((row) => [row.id, row]));
                const batchMap = new Map(batches.map((row) => [row.id, row]));
                const performerSet = new Set(performers.map((row) => row.id));

                const defaultDrugIds = vaccines
                    .map((v) => v.default_drug_id)
                    .filter(
                        (id): id is string => id !== null && !drugMap.has(id),
                    );
                if (defaultDrugIds.length) {
                    const extraDrugs = await this.db.rows(
                        drugRefSchema,
                        `select id, kode_kfa from gd_m_barang
                         where tenant_id = $1 and legal_entity_id = $2 and deleted_at is null
                           and id = any($3::uuid[])`,
                        [
                            tenantId,
                            legalEntityId,
                            `{${defaultDrugIds.join(',')}}`,
                        ],
                    );
                    for (const row of extraDrugs) drugMap.set(row.id, row);
                }

                for (const [index, raw] of input.items.entries()) {
                    const prefix = `items.${index}`;
                    const itemId = raw.id?.trim() || null;
                    if (itemId !== null && !existingItemIds.has(itemId)) {
                        addError(
                            errors,
                            `${prefix}.id`,
                            'Baris imunisasi tidak ditemukan.',
                        );
                    }

                    const rawVaccineId = raw.vaccine_id?.trim() || null;
                    const vaccine = rawVaccineId
                        ? vaccineMap.get(rawVaccineId)
                        : undefined;
                    if (rawVaccineId !== null && !vaccine) {
                        addError(
                            errors,
                            `${prefix}.vaccine_id`,
                            'Pilih vaksin dari daftar.',
                        );
                    }

                    let drugId: string | null = null;
                    if (raw.drug_id !== undefined) {
                        const rawDrug = raw.drug_id?.trim() || null;
                        if (rawDrug !== null) {
                            if (!drugMap.has(rawDrug)) {
                                addError(
                                    errors,
                                    `${prefix}.drug_id`,
                                    'Pilih barang vaksin dari legal entity ini.',
                                );
                            } else {
                                drugId = rawDrug;
                            }
                        }
                    } else if (
                        vaccine?.default_drug_id &&
                        drugMap.has(vaccine.default_drug_id)
                    ) {
                        drugId = vaccine.default_drug_id;
                    }
                    const drug = drugId ? drugMap.get(drugId) : undefined;

                    const rawBatchId = raw.batch_id?.trim() || null;
                    const batch = rawBatchId
                        ? batchMap.get(rawBatchId)
                        : undefined;
                    if (rawBatchId !== null) {
                        if (!batch) {
                            addError(
                                errors,
                                `${prefix}.batch_id`,
                                'Pilih batch dari legal entity ini.',
                            );
                        } else if (
                            drugId !== null &&
                            batch.barang_id !== drugId
                        ) {
                            addError(
                                errors,
                                `${prefix}.batch_id`,
                                'Batch tidak cocok dengan barang yang dipilih.',
                            );
                        } else if (
                            drugId === null &&
                            raw.drug_id === undefined &&
                            drugMap.has(batch.barang_id)
                        ) {
                            drugId = batch.barang_id;
                        }
                    }

                    const rawPerformer = raw.performer_id?.trim() || null;
                    if (
                        rawPerformer !== null &&
                        !performerSet.has(rawPerformer)
                    ) {
                        addError(
                            errors,
                            `${prefix}.performer_id`,
                            'Pilih pelaksana dari daftar nakes.',
                        );
                    }

                    const status = raw.status ?? 'completed';
                    if (!isOneOf(immunizationStatuses, status)) {
                        addError(
                            errors,
                            `${prefix}.status`,
                            'Status imunisasi tidak sah.',
                        );
                    }
                    const primarySource = raw.primary_source ?? true;
                    const reportOrigin = raw.report_origin ?? null;
                    if (
                        reportOrigin !== null &&
                        !isOneOf(reportOrigins, reportOrigin)
                    ) {
                        addError(
                            errors,
                            `${prefix}.report_origin`,
                            'Sumber laporan tidak sah.',
                        );
                    }

                    const statusReason = trimOrNull(
                        raw.status_reason,
                        20,
                        `${prefix}.status_reason`,
                        errors,
                    );
                    const vaccineName =
                        trimOrNull(
                            raw.vaccine_name,
                            150,
                            `${prefix}.vaccine_name`,
                            errors,
                        ) ??
                        vaccine?.nama ??
                        '';
                    if (!vaccineName) {
                        addError(
                            errors,
                            `${prefix}.vaccine_name`,
                            'Isi nama vaksin atau pilih dari daftar.',
                        );
                    }

                    const parsedOccurrence = normalizeTimestamp(
                        raw.occurrence_at,
                        `${prefix}.occurrence_at`,
                        errors,
                    );

                    const doseNumber =
                        raw.dose_number !== undefined
                            ? raw.dose_number
                            : vaccine
                              ? vaccine.nomor_dosis_bawaan
                              : null;
                    if (
                        doseNumber !== null &&
                        (!Number.isInteger(doseNumber) ||
                            doseNumber < 1 ||
                            doseNumber > 32767)
                    ) {
                        addError(
                            errors,
                            `${prefix}.dose_number`,
                            'Isi nomor dosis minimal 1.',
                        );
                    }

                    const doseQuantity =
                        raw.dose_quantity !== undefined
                            ? raw.dose_quantity
                            : vaccine
                              ? vaccine.dosis_bawaan
                              : null;
                    if (
                        doseQuantity !== null &&
                        (!Number.isFinite(doseQuantity) ||
                            doseQuantity <= 0 ||
                            doseQuantity >= 10_000_000)
                    ) {
                        addError(
                            errors,
                            `${prefix}.dose_quantity`,
                            'Isi jumlah dosis lebih dari 0.',
                        );
                    }

                    const rawDoseUnit =
                        trimOrNull(
                            raw.dose_unit,
                            30,
                            `${prefix}.dose_unit`,
                            errors,
                        ) ??
                        (raw.dose_unit === undefined
                            ? (vaccine?.satuan_dosis ?? null)
                            : null);
                    const doseUnit = rawDoseUnit
                        ? normalizeVaccineDoseUnit(rawDoseUnit)
                        : null;
                    if (rawDoseUnit && !doseUnit) {
                        addError(
                            errors,
                            `${prefix}.dose_unit`,
                            'Pilih satuan UCUM dari daftar.',
                        );
                    }

                    const routeCode =
                        trimOrNull(
                            raw.route_code,
                            20,
                            `${prefix}.route_code`,
                            errors,
                        ) ??
                        (raw.route_code === undefined
                            ? (vaccine?.rute_kode ?? null)
                            : null);
                    if (
                        routeCode !== null &&
                        !isOneOf(vaccineRoutesList, routeCode)
                    ) {
                        addError(
                            errors,
                            `${prefix}.route_code`,
                            'Pilih rute pemberian dari daftar.',
                        );
                    }

                    const programReason =
                        trimOrNull(
                            raw.program_reason,
                            30,
                            `${prefix}.program_reason`,
                            errors,
                        ) ??
                        (raw.program_reason === undefined
                            ? (vaccine?.alasan_program ?? null)
                            : null);
                    if (
                        programReason !== null &&
                        !isOneOf(vaccineProgramReasons, programReason)
                    ) {
                        addError(
                            errors,
                            `${prefix}.program_reason`,
                            'Pilih alasan program dari daftar.',
                        );
                    }

                    const kfaCode =
                        trimOrNull(
                            raw.kfa_code,
                            20,
                            `${prefix}.kfa_code`,
                            errors,
                        ) ??
                        drug?.kode_kfa ??
                        null;
                    const cvxGroupCode =
                        trimOrNull(
                            raw.cvx_group_code,
                            20,
                            `${prefix}.cvx_group_code`,
                            errors,
                        ) ??
                        (raw.cvx_group_code === undefined
                            ? (vaccine?.kode_cvx_group ?? null)
                            : null);
                    const cvxCode =
                        trimOrNull(
                            raw.cvx_code,
                            20,
                            `${prefix}.cvx_code`,
                            errors,
                        ) ??
                        (raw.cvx_code === undefined
                            ? (vaccine?.kode_cvx ?? null)
                            : null);

                    const lotNumber =
                        batch?.no_batch ??
                        trimOrNull(
                            raw.lot_number,
                            100,
                            `${prefix}.lot_number`,
                            errors,
                        );
                    const expirationDate =
                        batch?.kedaluwarsa ??
                        normalizeDate(
                            raw.expiration_date,
                            `${prefix}.expiration_date`,
                            errors,
                        );

                    const hasAefi = raw.has_aefi ?? false;
                    const aefiSymptoms = trimOrNull(
                        raw.aefi_symptoms,
                        2000,
                        `${prefix}.aefi_symptoms`,
                        errors,
                    );
                    const aefiAt = normalizeTimestamp(
                        raw.aefi_at,
                        `${prefix}.aefi_at`,
                        errors,
                    );

                    switch (status) {
                        case 'completed':
                            if (primarySource) {
                                if (doseNumber === null) {
                                    addError(
                                        errors,
                                        `${prefix}.dose_number`,
                                        'Isi nomor dosis pemberian.',
                                    );
                                }
                                if (
                                    parsedOccurrence === null &&
                                    !errors[`${prefix}.occurrence_at`]
                                ) {
                                    addError(
                                        errors,
                                        `${prefix}.occurrence_at`,
                                        'Isi waktu pemberian imunisasi.',
                                    );
                                }
                                if (rawPerformer === null) {
                                    addError(
                                        errors,
                                        `${prefix}.performer_id`,
                                        'Pilih tenaga kesehatan pelaksana.',
                                    );
                                }
                                if (!kfaCode && !(cvxGroupCode && cvxCode)) {
                                    addError(
                                        errors,
                                        `${prefix}.vaccine_id`,
                                        'Lengkapi kode KFA atau kode CVX Group dan CVX untuk pelaporan SATUSEHAT.',
                                    );
                                }
                            }
                            break;
                        case 'not-done':
                            if (!statusReason) {
                                addError(
                                    errors,
                                    `${prefix}.status_reason`,
                                    'Isi alasan imunisasi tidak diberikan.',
                                );
                            }
                            if (rawPerformer === null) {
                                addError(
                                    errors,
                                    `${prefix}.performer_id`,
                                    'Pilih tenaga kesehatan pencatat.',
                                );
                            }
                            break;
                        default: {
                            const exhaustive: never = status;
                            throw new Error(
                                `Unknown status ${String(exhaustive)}`,
                            );
                        }
                    }

                    if (hasAefi && !aefiSymptoms) {
                        addError(
                            errors,
                            `${prefix}.aefi_symptoms`,
                            'Isi gejala KIPI yang terjadi.',
                        );
                    }

                    preparedItems.push({
                        id: itemId,
                        values: {
                            vaksin_id: vaccine?.id ?? null,
                            barang_id: drugId,
                            batch_id: batch?.id ?? null,
                            nama_vaksin: vaccineName,
                            status,
                            status_reason: statusReason,
                            primary_source: primarySource,
                            report_origin: reportOrigin,
                            tanggal_pemberian: parsedOccurrence ?? stamp,
                            nomor_dosis: doseNumber,
                            dosis_jumlah:
                                doseQuantity !== null
                                    ? Math.round(doseQuantity * 1000) / 1000
                                    : null,
                            dosis_satuan: doseUnit,
                            rute_kode: routeCode,
                            lokasi_suntik: trimOrNull(
                                raw.site,
                                60,
                                `${prefix}.site`,
                                errors,
                            ),
                            no_batch: lotNumber,
                            tanggal_kedaluwarsa: expirationDate,
                            alasan_program: programReason,
                            kode_kfa: kfaCode,
                            kode_cvx_group: cvxGroupCode,
                            kode_cvx: cvxCode,
                            pelaksana_nakes_id: rawPerformer,
                            ada_kipi: hasAefi,
                            gejala_kipi: hasAefi ? aefiSymptoms : null,
                            tanggal_kipi: hasAefi ? aefiAt : null,
                            catatan: trimOrNull(
                                raw.notes,
                                2000,
                                `${prefix}.notes`,
                                errors,
                            ),
                        },
                    });
                }
            }

            if (Object.keys(errors).length) validation(errors);

            if (kmsProfileValues) {
                const existingKms = await this.db.one(
                    z.object({ id: z.string(), version: z.number().int() }),
                    `select id, version from sim_m_pasien_kms
                     where tenant_id = $1 and pasien_id = $2 and deleted_at is null
                     for update`,
                    [tenantId, destination.patient_id],
                );
                if (existingKms) {
                    const expected = input.kms_profile?.version;
                    if (
                        expected !== undefined &&
                        expected !== null &&
                        expected !== existingKms.version
                    ) {
                        coded(409, 'stale_version', staleMessage);
                    }
                    const cols = Object.entries(kmsProfileValues);
                    await this.db.execute(
                        `update sim_m_pasien_kms
                         set ${cols.map(([c], idx) => `${c} = $${idx + 1}`).join(', ')},
                             updated_at = $${cols.length + 1}
                         where tenant_id = $${cols.length + 2} and id = $${cols.length + 3}`,
                        [
                            ...cols.map(([, v]) => v),
                            stamp,
                            tenantId,
                            existingKms.id,
                        ],
                    );
                } else {
                    await this.db.insert('sim_m_pasien_kms', {
                        id: Bun.randomUUIDv7(),
                        tenant_id: tenantId,
                        pasien_id: destination.patient_id,
                        ...kmsProfileValues,
                        created_at: stamp,
                        updated_at: stamp,
                    });
                }
            }

            if (visitKmsValues) {
                const existingVisitKms = await this.db.one(
                    z.object({ id: z.string(), version: z.number().int() }),
                    `select id, version from sim_tr_pemeriksaan_kms
                     where tenant_id = $1 and pemeriksaan_id = $2 and deleted_at is null
                     for update`,
                    [tenantId, examinationId],
                );
                if (existingVisitKms) {
                    const expected = input.visit_kms?.version;
                    if (
                        expected !== undefined &&
                        expected !== null &&
                        expected !== existingVisitKms.version
                    ) {
                        coded(409, 'stale_version', staleMessage);
                    }
                    const cols = Object.entries(visitKmsValues);
                    await this.db.execute(
                        `update sim_tr_pemeriksaan_kms
                         set ${cols.map(([c], idx) => `${c} = $${idx + 1}`).join(', ')},
                             updated_at = $${cols.length + 1}
                         where tenant_id = $${cols.length + 2} and id = $${cols.length + 3}`,
                        [
                            ...cols.map(([, v]) => v),
                            stamp,
                            tenantId,
                            existingVisitKms.id,
                        ],
                    );
                } else {
                    await this.db.insert('sim_tr_pemeriksaan_kms', {
                        id: Bun.randomUUIDv7(),
                        tenant_id: tenantId,
                        pemeriksaan_id: examinationId,
                        ...visitKmsValues,
                        created_at: stamp,
                        updated_at: stamp,
                    });
                }
            }

            if (input.items !== undefined) {
                const keptIds = preparedItems
                    .map((item) => item.id)
                    .filter((id): id is string => id !== null);
                await this.db.execute(
                    `update sim_tr_imunisasi
                     set deleted_at = $1, updated_at = $1
                     where tenant_id = $2 and pemeriksaan_id = $3 and deleted_at is null
                       and not (id = any($4::uuid[]))`,
                    [stamp, tenantId, examinationId, `{${keptIds.join(',')}}`],
                );
                for (const item of preparedItems) {
                    if (item.id !== null) {
                        const cols = Object.entries(item.values);
                        await this.db.execute(
                            `update sim_tr_imunisasi
                             set ${cols.map(([c], idx) => `${c} = $${idx + 1}`).join(', ')},
                                 updated_at = $${cols.length + 1}
                             where tenant_id = $${cols.length + 2} and id = $${cols.length + 3}`,
                            [
                                ...cols.map(([, v]) => v),
                                stamp,
                                tenantId,
                                item.id,
                            ],
                        );
                    } else {
                        await this.db.insert('sim_tr_imunisasi', {
                            id: Bun.randomUUIDv7(),
                            tenant_id: tenantId,
                            legal_entity_id: legalEntityId,
                            pemeriksaan_id: examinationId,
                            pasien_id: destination.patient_id,
                            ...item.values,
                            created_at: stamp,
                            updated_at: stamp,
                        });
                    }
                }
            }

            await publishVisitChanged(this.db, tenantId, destination.visit_id);
        });

        return {
            data: await this.present(
                await this.destination(destinationId, false),
            ),
        };
    }
}
