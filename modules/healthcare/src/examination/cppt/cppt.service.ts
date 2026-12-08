import { z } from 'zod';
import type { Workspace } from '@core/platform/access/index.ts';
import {
    isoSql,
    type Bind,
    type Database,
} from '@core/platform/database/index.ts';
import {
    abort,
    incrementalList,
    lookupId,
    validation,
} from '@core/platform/http/index.ts';
import { PatientSharing } from '../../patient/patient-sharing/patient-sharing.service.ts';
import { visitVisibility } from '../../registration/visit/visit.service.ts';
import { panels } from '../medical-record/medical-record.fields.ts';
import {
    baseQuantityText,
    quantityOf,
    quantityText,
} from '../medical-record/prescription.units.ts';
import {
    cpptPopupEntrySchema,
    cpptPopupResponseSchema,
    cpptSchema,
    visitHistoryRowSchema,
    type Cppt,
    type CpptPopupEntry,
    type CpptPopupResponse,
} from './cppt.schema.ts';

const nakesName = (alias: string, column: string) =>
    `(select pt.name from sim_m_nakes n join parties pt on pt.tenant_id = n.tenant_id and pt.id = n.party_id
      where n.tenant_id = d.tenant_id and n.id = ${alias}.${column})`;

// Nama pilihan setiap isian Pemeriksaan dasar gigi, dari katalog isian panel itu.
const dentalSelect = Object.entries(panels.dental.fields)
    .map(([field, spec]) =>
        spec.kind === 'option'
            ? `(select o.nama from sim_m_pemeriksaan_pilihan o
                where o.tenant_id = g.tenant_id and o.kelompok = '${spec.group}' and o.kode = g.${spec.column}
                  and o.deleted_at is null limit 1) as ${field}`
            : `g.${spec.column} as ${field}`,
    )
    .join(', ');

const writtenPrescriptionSchema = z.object({
    number: z.string().nullable(),
    status: z.enum(['draf', 'dikirim']),
    handed_over: z.boolean(),
    lines: z.array(
        z.object({
            compound: z.number().nullable(),
            drug_name: z.string().nullable(),
            substitute_name: z.string().nullable(),
            quantity: z.string().nullable(),
            unit_code: z.string().nullable(),
            conversion: z.string().nullable(),
            base_unit_code: z.string().nullable(),
            dispensed: z.string().nullable(),
            returned: z.string().nullable(),
            requested_quantity: z.number().nullable(),
            signa: z.string().nullable(),
            usage_instruction: z.string().nullable(),
            notes: z.string().nullable(),
        }),
    ),
});
type WrittenPrescription = z.infer<typeof writtenPrescriptionSchema>;
type PlanLine = Cppt['plan']['prescriptions'][number]['lines'][number];

function planLines({
    handed_over: handedOver,
    lines,
}: WrittenPrescription): PlanLine[] {
    const shown = lines.flatMap(
        ({
            quantity,
            unit_code: unitCode,
            conversion,
            base_unit_code: baseUnitCode,
            dispensed,
            returned,
            ...line
        }): PlanLine[] => {
            if (line.drug_name === null || !unitCode || !conversion)
                return [{ ...line, quantity: null }];
            if (!handedOver)
                return [
                    {
                        ...line,
                        quantity: quantityText(
                            quantityOf(quantity ?? '0'),
                            unitCode,
                        ),
                    },
                ];
            const kept =
                quantityOf(dispensed ?? '0') - quantityOf(returned ?? '0');
            return kept > 0n
                ? [
                      {
                          ...line,
                          quantity: baseQuantityText(
                              kept,
                              {
                                  code: unitCode,
                                  quantityPerUnit: quantityOf(conversion),
                              },
                              baseUnitCode ?? '',
                          ),
                      },
                  ]
                : [];
        },
    );
    return handedOver
        ? shown.filter(
              (line) =>
                  line.drug_name !== null ||
                  shown.some(
                      (other) =>
                          other.drug_name !== null &&
                          other.compound === line.compound,
                  ),
          )
        : shown;
}

const popupRowSchema = z.object({
    id: z.string(),
    destination_id: z.string().nullable(),
    examination_id: z.string().nullable(),
    source: z.string(),
    source_kind: z.enum(['simpus', 'external']),
    unit_name: z.string(),
    registration_number: z.string(),
    examination_number: z.string().nullable(),
    date_time: z.string(),
    ppa_name: z.string().nullable(),
    doctor_name: z.string().nullable(),
    chief_complaint: z.string().nullable(),
    additional_complaint: z.string().nullable(),
    history_none: z.boolean().nullable(),
    present_history: z.string().nullable(),
    past_history: z.string().nullable(),
    family_history: z.string().nullable(),
    consciousness: z.string().nullable(),
    systolic: z.number().nullable(),
    diastolic: z.number().nullable(),
    height: z.number().nullable(),
    weight: z.number().nullable(),
    waist_circumference: z.number().nullable(),
    pulse_rate: z.number().nullable(),
    respiratory_rate: z.number().nullable(),
    oxygen_saturation: z.number().nullable(),
    temperature: z.number().nullable(),
    pain_scale: z.number().nullable(),
    assessment_text: z.string().nullable(),
    drug_therapy: z.string().nullable(),
    non_drug_therapy: z.string().nullable(),
});

const batchDiagnosisSchema = cpptSchema.shape.assessment.element.extend({
    examination_id: z.string(),
});

const batchProcedureSchema =
    cpptSchema.shape.plan.shape.procedures.element.extend({
        examination_id: z.string(),
    });

const batchPrescriptionSchema = writtenPrescriptionSchema.extend({
    examination_id: z.string(),
});

const reportPatientSchema = z.object({
    patient_id: z.string(),
    patient_name: z.string(),
    medical_record_number: z.string(),
    birth_date: z.string().nullable(),
    gender: z.string().nullable(),
    legal_entity_id: z.string(),
    operating_unit_id: z.string(),
});

function parsePopupPagination(parameters: URLSearchParams) {
    const errors: Record<string, string> = {};
    const parseIntParam = (
        raw: string | null,
        fallback: number,
        field: string,
        message: string,
    ): number => {
        if (raw === null) return fallback;
        const trimmed = raw.trim();
        if (trimmed === '') return fallback;
        if (!/^\d+$/.test(trimmed)) {
            errors[field] = message;
            return fallback;
        }
        const parsed = Number(trimmed);
        if (!Number.isSafeInteger(parsed)) {
            errors[field] = message;
            return fallback;
        }
        return parsed;
    };
    const rawPage = parseIntParam(
        parameters.get('page'),
        1,
        'page',
        'Halaman harus berupa bilangan bulat minimal 1.',
    );
    const rawPerPage = parseIntParam(
        parameters.get('per_page'),
        15,
        'per_page',
        'Jumlah baris per halaman harus berupa bilangan bulat minimal 1.',
    );
    if (Object.keys(errors).length) validation(errors);
    const page = Math.max(1, rawPage);
    const perPage = Math.min(50, Math.max(1, rawPerPage));
    return {
        page,
        perPage,
        offset: (page - 1) * perPage,
        q: (parameters.get('q') ?? '').trim().slice(0, 200),
    };
}

function ilikePattern(keyword: string): string {
    return `%${keyword.replaceAll(/[\\_%]/g, (ch) => `\\${ch}`)}%`;
}

// CPPT pemeriksaan rawat jalan: S/O/A/P satu pemeriksaan disusun dari rekam medisnya, dan Riwayat kunjungan pasien.
// Yang terlihat sama dengan Riwayat diagnosa: kunjungan di legal entity dan unit kerja pengguna.
export class Cppts {
    private readonly sharing: PatientSharing;

    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
    ) {
        this.sharing = new PatientSharing(db, workspace.tenantId);
    }

    private get tenantId() {
        return this.workspace.tenantId;
    }

    private async destination(id: string) {
        const bindings: Bind[] = [this.tenantId, lookupId(id)];
        const bind = (value: Bind) => {
            bindings.push(value);
            return `$${bindings.length}`;
        };
        const found = bindings[1]
            ? await this.db.one(
                  z.object({ id: z.string(), patient_id: z.string() }),
                  `select d.id, r.pasien_id as patient_id
                   from sim_tr_registrasi_tujuan d
                   join sim_tr_registrasi r on r.tenant_id = d.tenant_id and r.id = d.registrasi_id
                   where d.tenant_id = $1 and d.id = $2 and d.deleted_at is null and r.deleted_at is null
                     and ${visitVisibility(this.workspace, bind)}`,
                  bindings,
              )
            : undefined;
        if (!found) abort(404, 'Not Found');
        return found;
    }

    async show(destinationId: string): Promise<{ data: Cppt }> {
        this.workspace.guard('examination', 'read');
        const { id } = await this.destination(destinationId);
        const tenantId = this.tenantId;
        const row = await this.db.one(
            z.object({
                record_id: z.string().nullable(),
                date: z.string(),
                section_name: z.string(),
                registration_number: z.string(),
                examination_number: z.string(),
                status: z.string(),
                doctor_name: z.string().nullable(),
                nurse_name: z.string().nullable(),
                chief_complaint: z.string().nullable(),
                additional_complaint: z.string().nullable(),
                history_none: z.boolean().nullable(),
                present_history: z.string().nullable(),
                past_history: z.string().nullable(),
                family_history: z.string().nullable(),
                consciousness: z.string().nullable(),
                systolic: z.number().nullable(),
                diastolic: z.number().nullable(),
                height: z.number().nullable(),
                weight: z.number().nullable(),
                waist_circumference: z.number().nullable(),
                pulse_rate: z.number().nullable(),
                respiratory_rate: z.number().nullable(),
                oxygen_saturation: z.number().nullable(),
                temperature: z.number().nullable(),
                pain_scale: z.number().nullable(),
                unsteady_gait: z.boolean().nullable(),
                uses_support: z.boolean().nullable(),
                drug_therapy: z.string().nullable(),
                non_drug_therapy: z.string().nullable(),
            }),
            `select p.id as record_id, r.tanggal::text as date, s.nama as section_name,
                    r.no_reg as registration_number, d.no_bukti as examination_number, d.status,
                    ${nakesName('p', 'dokter_id')} as doctor_name, ${nakesName('p', 'perawat_id')} as nurse_name,
                    p.keluhan_utama as chief_complaint, p.keluhan_tambahan as additional_complaint,
                    rp.tidak_ada as history_none, rp.riwayat_sekarang as present_history,
                    rp.riwayat_dahulu as past_history, rp.riwayat_keluarga as family_history,
                    kz.nama as consciousness, f.sistole as systolic, f.diastole as diastolic,
                    f.tinggi_badan::float8 as height, f.berat_badan::float8 as weight,
                    f.lingkar_perut::float8 as waist_circumference, f.detak_nadi as pulse_rate,
                    f.nafas as respiratory_rate, f.saturasi as oxygen_saturation, f.suhu::float8 as temperature,
                    ny.skala as pain_scale, rj.cara_berjalan as unsteady_gait, rj.penopang as uses_support,
                    l.terapi_obat as drug_therapy, l.terapi_non_obat as non_drug_therapy
             from sim_tr_registrasi_tujuan d
             join sim_tr_registrasi r on r.tenant_id = d.tenant_id and r.id = d.registrasi_id
             join sim_m_section s on s.tenant_id = d.tenant_id and s.id = d.section_id
             left join sim_tr_pemeriksaan p on p.tenant_id = d.tenant_id and p.tujuan_id = d.id and p.deleted_at is null
             left join sim_tr_pemeriksaan_riwayat_penyakit rp
                  on rp.tenant_id = p.tenant_id and rp.pemeriksaan_id = p.id and rp.deleted_at is null
             left join sim_tr_pemeriksaan_fisik f
                  on f.tenant_id = p.tenant_id and f.pemeriksaan_id = p.id and f.deleted_at is null
             left join sim_m_pemeriksaan_pilihan kz
                  on kz.tenant_id = f.tenant_id and kz.kelompok = 'kesadaran' and kz.kode = f.kesadaran
                     and kz.deleted_at is null
             left join sim_tr_pemeriksaan_nyeri ny
                  on ny.tenant_id = p.tenant_id and ny.pemeriksaan_id = p.id and ny.deleted_at is null
             left join sim_tr_pemeriksaan_risiko_jatuh rj
                  on rj.tenant_id = p.tenant_id and rj.pemeriksaan_id = p.id and rj.deleted_at is null
             left join sim_tr_pemeriksaan_lainnya l
                  on l.tenant_id = p.tenant_id and l.pemeriksaan_id = p.id and l.deleted_at is null
             where d.tenant_id = $1 and d.id = $2`,
            [tenantId, id],
        );
        if (!row) abort(404, 'Not Found');
        const recordId = row.record_id;
        const dental = recordId
            ? await this.db.one(
                  z.record(z.string(), z.string().nullable()),
                  `select ${dentalSelect} from sim_tr_pemeriksaan_gigi_dasar g
                   where g.tenant_id = $1 and g.pemeriksaan_id = $2 and g.deleted_at is null`,
                  [tenantId, recordId],
              )
            : undefined;
        const assessment = recordId
            ? await this.db.rows(
                  cpptSchema.shape.assessment.element,
                  `select i.kode as icd10_code, i.nama as icd10_name, j.nama as type_name, k.nama as case_name
                   from sim_tr_pemeriksaan_diagnosa dg
                   join sim_m_icd10 i on i.tenant_id = dg.tenant_id and i.id = dg.icd10_id
                   join sim_m_diagnosa_jenis j on j.tenant_id = dg.tenant_id and j.id = dg.jenis_id
                   join sim_m_diagnosa_kasus k on k.tenant_id = dg.tenant_id and k.id = dg.kasus_id
                   where dg.tenant_id = $1 and dg.pemeriksaan_id = $2 and dg.deleted_at is null
                   order by dg.urutan`,
                  [tenantId, recordId],
              )
            : [];
        const procedures = recordId
            ? await this.db.rows(
                  cpptSchema.shape.plan.shape.procedures.element,
                  `select t.nama as name, pt.jumlah as quantity
                   from sim_tr_pemeriksaan_tindakan pt
                   join sim_m_tindakan t on t.tenant_id = pt.tenant_id and t.id = pt.tindakan_id
                   where pt.tenant_id = $1 and pt.pemeriksaan_id = $2 and pt.deleted_at is null
                   order by pt.urutan`,
                  [tenantId, recordId],
              )
            : [];
        const prescriptions = recordId
            ? await this.db.rows(
                  writtenPrescriptionSchema,
                  `select rs.nomor as number, rs.status, rs.diserahkan_pada is not null as handed_over,
                          coalesce((select json_agg(json_build_object(
                                        'compound', rd.racikan_ke, 'drug_name', ob.nama,
                                        'substitute_name', rd.nama_obat_diserahkan,
                                        'quantity', rd.jumlah::text, 'unit_code', so.kode,
                                        'conversion', rd.konversi::text, 'base_unit_code', bu.kode,
                                        'dispensed', rd.jumlah_diserahkan::text, 'returned', rd.jumlah_diretur::text,
                                        'requested_quantity', rd.jumlah_permintaan::float8, 'signa', rd.signa,
                                        'usage_instruction', ap.nama, 'notes', rd.keterangan) order by rd.urutan)
                                    from sim_tr_resep_detail rd
                                    left join gd_m_barang ob on ob.tenant_id = rd.tenant_id and ob.id = rd.obat_id
                                    left join gd_m_satuan so on so.tenant_id = rd.tenant_id and so.id = rd.satuan_id
                                    left join gd_m_satuan bu on bu.tenant_id = ob.tenant_id and bu.id = ob.satuan_dasar_id
                                    left join sim_m_aturan_pakai ap
                                         on ap.tenant_id = rd.tenant_id and ap.id = rd.aturan_pakai_id
                                    where rd.tenant_id = rs.tenant_id and rd.resep_id = rs.id
                                      and rd.deleted_at is null), '[]'::json) as lines
                   from sim_tr_resep rs
                   where rs.tenant_id = $1 and rs.pemeriksaan_id = $2 and rs.deleted_at is null
                     and rs.status <> 'dibatalkan'
                   order by rs.created_at, rs.id`,
                  [tenantId, recordId],
              )
            : [];
        return {
            data: cpptSchema.parse({
                destination_id: id,
                date: row.date,
                section_name: row.section_name,
                registration_number: row.registration_number,
                examination_number: row.examination_number,
                status: row.status,
                doctor_name: row.doctor_name,
                nurse_name: row.nurse_name,
                subjective: {
                    chief_complaint: row.chief_complaint,
                    additional_complaint: row.additional_complaint,
                    history_none: row.history_none,
                    present_history: row.present_history,
                    past_history: row.past_history,
                    family_history: row.family_history,
                },
                objective: {
                    consciousness: row.consciousness,
                    systolic: row.systolic,
                    diastolic: row.diastolic,
                    height: row.height,
                    weight: row.weight,
                    waist_circumference: row.waist_circumference,
                    pulse_rate: row.pulse_rate,
                    respiratory_rate: row.respiratory_rate,
                    oxygen_saturation: row.oxygen_saturation,
                    temperature: row.temperature,
                    pain_scale: row.pain_scale,
                    unsteady_gait: row.unsteady_gait,
                    uses_support: row.uses_support,
                    dental: dental ?? null,
                },
                assessment,
                plan: {
                    drug_therapy: row.drug_therapy,
                    non_drug_therapy: row.non_drug_therapy,
                    procedures,
                    prescriptions: prescriptions.map((prescription) => ({
                        number: prescription.number,
                        status: prescription.status,
                        handed_over: prescription.handed_over,
                        lines: planLines(prescription),
                    })),
                },
            }),
        };
    }

    // Riwayat kunjungan: pemeriksaan lain pasien ini yang sudah dimulai, terbaru dulu, dimuat bertahap. CPPT-nya dibuka
    // per baris.
    async history(destinationId: string, parameters: URLSearchParams) {
        this.workspace.guard('examination', 'read');
        const destination = await this.destination(destinationId);
        const listParams = new URLSearchParams(parameters);
        if (!listParams.has('per_page')) listParams.set('per_page', '4');
        const bindings: Bind[] = [
            this.tenantId,
            destination.patient_id,
            destination.id,
        ];
        const bind = (value: Bind) => {
            bindings.push(value);
            return `$${bindings.length}`;
        };
        const batch = await incrementalList(this.db, {
            query: `select * from (
                        select d.id, r.tanggal::text as date, s.nama as section_name,
                               d.no_bukti as examination_number, ${nakesName('p', 'dokter_id')} as doctor_name,
                               (select string_agg(i.kode, ', ' order by dg.urutan)
                                from sim_tr_pemeriksaan_diagnosa dg
                                join sim_m_icd10 i on i.tenant_id = dg.tenant_id and i.id = dg.icd10_id
                                where dg.tenant_id = p.tenant_id and dg.pemeriksaan_id = p.id
                                  and dg.deleted_at is null) as diagnoses
                        from sim_tr_pemeriksaan p
                        join sim_tr_registrasi_tujuan d on d.tenant_id = p.tenant_id and d.id = p.tujuan_id
                        join sim_tr_registrasi r on r.tenant_id = d.tenant_id and r.id = d.registrasi_id
                        join sim_m_section s on s.tenant_id = d.tenant_id and s.id = d.section_id
                        where p.tenant_id = $1 and p.pasien_id = $2 and p.tujuan_id <> $3
                          and p.deleted_at is null and d.deleted_at is null and r.deleted_at is null
                          and ${visitVisibility(this.workspace, bind)}) history
                    where true`,
            bindings,
            parameters: listParams,
            columns: { date: 'date', examination_number: 'examination_number' },
            searchColumns: ['section_name', 'examination_number', 'diagnoses'],
            numericColumns: [],
            defaultSort: 'date',
            defaultDirection: 'desc',
        });
        return {
            data: batch.data.map((row) => visitHistoryRowSchema.parse(row)),
            next_cursor: batch.next_cursor,
        };
    }

    private async hydratePopupEntries(
        rows: z.output<typeof popupRowSchema>[],
    ): Promise<CpptPopupEntry[]> {
        const examIds = rows.flatMap((row) =>
            row.examination_id ? [row.examination_id] : [],
        );
        const diagnosesByExam = new Map<string, Cppt['assessment']>();
        const proceduresByExam = new Map<string, Cppt['plan']['procedures']>();
        const prescriptionsByExam = new Map<
            string,
            Cppt['plan']['prescriptions']
        >();

        if (examIds.length > 0) {
            const examIdArray = `{${examIds.join(',')}}`;
            const [diagnoses, procedures, prescriptions] = await Promise.all([
                this.db.rows(
                    batchDiagnosisSchema,
                    `select dg.pemeriksaan_id as examination_id, i.kode as icd10_code,
                            i.nama as icd10_name, j.nama as type_name, k.nama as case_name
                     from sim_tr_pemeriksaan_diagnosa dg
                     join sim_m_icd10 i on i.tenant_id = dg.tenant_id and i.id = dg.icd10_id
                     join sim_m_diagnosa_jenis j on j.tenant_id = dg.tenant_id and j.id = dg.jenis_id
                     join sim_m_diagnosa_kasus k on k.tenant_id = dg.tenant_id and k.id = dg.kasus_id
                     where dg.tenant_id = $1 and dg.pemeriksaan_id = any($2::uuid[])
                       and dg.deleted_at is null
                     order by dg.urutan, dg.id`,
                    [this.tenantId, examIdArray],
                ),
                this.db.rows(
                    batchProcedureSchema,
                    `select pt.pemeriksaan_id as examination_id, t.nama as name, pt.jumlah as quantity
                     from sim_tr_pemeriksaan_tindakan pt
                     join sim_m_tindakan t on t.tenant_id = pt.tenant_id and t.id = pt.tindakan_id
                     where pt.tenant_id = $1 and pt.pemeriksaan_id = any($2::uuid[])
                       and pt.deleted_at is null
                     order by pt.urutan, pt.id`,
                    [this.tenantId, examIdArray],
                ),
                this.db.rows(
                    batchPrescriptionSchema,
                    `select rs.pemeriksaan_id as examination_id, rs.nomor as number, rs.status,
                            rs.diserahkan_pada is not null as handed_over,
                            coalesce((select json_agg(json_build_object(
                                          'compound', rd.racikan_ke, 'drug_name', ob.nama,
                                          'substitute_name', rd.nama_obat_diserahkan,
                                          'quantity', rd.jumlah::text, 'unit_code', so.kode,
                                          'conversion', rd.konversi::text, 'base_unit_code', bu.kode,
                                          'dispensed', rd.jumlah_diserahkan::text, 'returned', rd.jumlah_diretur::text,
                                          'requested_quantity', rd.jumlah_permintaan::float8, 'signa', rd.signa,
                                          'usage_instruction', ap.nama, 'notes', rd.keterangan) order by rd.urutan)
                                      from sim_tr_resep_detail rd
                                      left join gd_m_barang ob on ob.tenant_id = rd.tenant_id and ob.id = rd.obat_id
                                      left join gd_m_satuan so on so.tenant_id = rd.tenant_id and so.id = rd.satuan_id
                                      left join gd_m_satuan bu on bu.tenant_id = ob.tenant_id and bu.id = ob.satuan_dasar_id
                                      left join sim_m_aturan_pakai ap
                                           on ap.tenant_id = rd.tenant_id and ap.id = rd.aturan_pakai_id
                                      where rd.tenant_id = rs.tenant_id and rd.resep_id = rs.id
                                        and rd.deleted_at is null), '[]'::json) as lines
                     from sim_tr_resep rs
                     where rs.tenant_id = $1 and rs.pemeriksaan_id = any($2::uuid[])
                       and rs.deleted_at is null and rs.status <> 'dibatalkan'
                     order by rs.created_at, rs.id`,
                    [this.tenantId, examIdArray],
                ),
            ]);

            for (const item of diagnoses) {
                const list = diagnosesByExam.get(item.examination_id) ?? [];
                list.push({
                    icd10_code: item.icd10_code,
                    icd10_name: item.icd10_name,
                    type_name: item.type_name,
                    case_name: item.case_name,
                });
                diagnosesByExam.set(item.examination_id, list);
            }
            for (const item of procedures) {
                const list = proceduresByExam.get(item.examination_id) ?? [];
                list.push({ name: item.name, quantity: item.quantity });
                proceduresByExam.set(item.examination_id, list);
            }
            for (const item of prescriptions) {
                const list = prescriptionsByExam.get(item.examination_id) ?? [];
                list.push({
                    number: item.number,
                    status: item.status,
                    handed_over: item.handed_over,
                    lines: planLines(item),
                });
                prescriptionsByExam.set(item.examination_id, list);
            }
        }

        return rows.map((row) =>
            cpptPopupEntrySchema.parse({
                id: row.id,
                destination_id: row.destination_id,
                examination_id: row.examination_id,
                source: row.source,
                source_kind: row.source_kind,
                unit_name: row.unit_name,
                registration_number: row.registration_number,
                examination_number: row.examination_number,
                date_time: row.date_time,
                ppa_name: row.ppa_name,
                doctor_name: row.doctor_name,
                subjective: {
                    chief_complaint: row.chief_complaint,
                    additional_complaint: row.additional_complaint,
                    history_none: row.history_none,
                    present_history: row.history_none
                        ? null
                        : row.present_history,
                    past_history: row.history_none ? null : row.past_history,
                    family_history: row.history_none
                        ? null
                        : row.family_history,
                },
                objective: {
                    consciousness: row.consciousness,
                    systolic: row.systolic,
                    diastolic: row.diastolic,
                    height: row.height,
                    weight: row.weight,
                    waist_circumference: row.waist_circumference,
                    pulse_rate: row.pulse_rate,
                    respiratory_rate: row.respiratory_rate,
                    oxygen_saturation: row.oxygen_saturation,
                    temperature: row.temperature,
                    pain_scale: row.pain_scale,
                },
                assessment: {
                    text: row.assessment_text,
                    diagnoses: row.examination_id
                        ? (diagnosesByExam.get(row.examination_id) ?? [])
                        : [],
                },
                plan: {
                    drug_therapy: row.drug_therapy,
                    non_drug_therapy: row.non_drug_therapy,
                    procedures: row.examination_id
                        ? (proceduresByExam.get(row.examination_id) ?? [])
                        : [],
                    prescriptions: row.examination_id
                        ? (prescriptionsByExam.get(row.examination_id) ?? [])
                        : [],
                },
            }),
        );
    }

    private async buildCombinedEntriesQuery(
        patientId: string,
        q: string,
    ): Promise<{ cte: string; bindings: Bind[]; filterSql: string }> {
        const bindings: Bind[] = [this.tenantId, patientId];
        const bind = (value: Bind) => {
            bindings.push(value);
            return `$${bindings.length}`;
        };
        const nativeVisible = visitVisibility(this.workspace, bind);
        const externalVisible = await this.sharing.visible(
            this.workspace,
            bind,
        );
        const cte = `
            with combined as (
                select d.id,
                       d.id as destination_id,
                       p.id as examination_id,
                       coalesce(p.sumber, 'SIMPUS') as source,
                       'simpus'::text as source_kind,
                       s.nama as unit_name,
                       r.no_reg as registration_number,
                       d.no_bukti as examination_number,
                       coalesce(d.mulai_periksa_pada, r.didaftarkan_pada) as sort_time,
                       ${isoSql('coalesce(d.mulai_periksa_pada, r.didaftarkan_pada)')} as date_time,
                       ${nakesName('p', 'perawat_id')} as ppa_name,
                       ${nakesName('p', 'dokter_id')} as doctor_name,
                       p.keluhan_utama as chief_complaint,
                       p.keluhan_tambahan as additional_complaint,
                       rp.tidak_ada as history_none,
                       rp.riwayat_sekarang as present_history,
                       rp.riwayat_dahulu as past_history,
                       rp.riwayat_keluarga as family_history,
                       kz.nama as consciousness,
                       f.sistole::int as systolic,
                       f.diastole::int as diastolic,
                       f.tinggi_badan::float8 as height,
                       f.berat_badan::float8 as weight,
                       f.lingkar_perut::float8 as waist_circumference,
                       f.detak_nadi::int as pulse_rate,
                       f.nafas::int as respiratory_rate,
                       f.saturasi::int as oxygen_saturation,
                       f.suhu::float8 as temperature,
                       ny.skala::int as pain_scale,
                       (select string_agg(i.kode || ' - ' || i.nama, '; ' order by dg.urutan, dg.id)
                        from sim_tr_pemeriksaan_diagnosa dg
                        join sim_m_icd10 i on i.tenant_id = dg.tenant_id and i.id = dg.icd10_id
                        where dg.tenant_id = p.tenant_id and dg.pemeriksaan_id = p.id
                          and dg.deleted_at is null) as assessment_text,
                       l.terapi_obat as drug_therapy,
                       l.terapi_non_obat as non_drug_therapy
                from sim_tr_pemeriksaan p
                join sim_tr_registrasi_tujuan d on d.tenant_id = p.tenant_id and d.id = p.tujuan_id
                join sim_tr_registrasi r on r.tenant_id = d.tenant_id and r.id = d.registrasi_id
                join sim_m_section s on s.tenant_id = d.tenant_id and s.id = d.section_id
                left join sim_tr_pemeriksaan_riwayat_penyakit rp
                     on rp.tenant_id = p.tenant_id and rp.pemeriksaan_id = p.id and rp.deleted_at is null
                left join sim_tr_pemeriksaan_fisik f
                     on f.tenant_id = p.tenant_id and f.pemeriksaan_id = p.id and f.deleted_at is null
                left join sim_m_pemeriksaan_pilihan kz
                     on kz.tenant_id = f.tenant_id and kz.kelompok = 'kesadaran' and kz.kode = f.kesadaran
                        and kz.deleted_at is null
                left join sim_tr_pemeriksaan_nyeri ny
                     on ny.tenant_id = p.tenant_id and ny.pemeriksaan_id = p.id and ny.deleted_at is null
                left join sim_tr_pemeriksaan_lainnya l
                     on l.tenant_id = p.tenant_id and l.pemeriksaan_id = p.id and l.deleted_at is null
                where p.tenant_id = $1 and p.pasien_id = $2
                  and p.deleted_at is null and d.deleted_at is null and r.deleted_at is null
                  and d.status <> 'batal' and r.status <> 'batal'
                  and ${nativeVisible}
                union all
                select e.id,
                       null::uuid as destination_id,
                       null::uuid as examination_id,
                       e.sumber as source,
                       'external'::text as source_kind,
                       e.unit_nama as unit_name,
                       e.no_registrasi as registration_number,
                       null::text as examination_number,
                       e.tanggal_waktu as sort_time,
                       ${isoSql('e.tanggal_waktu')} as date_time,
                       e.ppa_nama as ppa_name,
                       e.dokter_nama as doctor_name,
                       e.keluhan_utama as chief_complaint,
                       e.keluhan_tambahan as additional_complaint,
                       null::boolean as history_none,
                       e.riwayat_sekarang as present_history,
                       e.riwayat_dahulu as past_history,
                       e.riwayat_keluarga as family_history,
                       e.kesadaran as consciousness,
                       e.sistole::int as systolic,
                       e.diastole::int as diastolic,
                       e.tinggi_badan::float8 as height,
                       e.berat_badan::float8 as weight,
                       e.lingkar_perut::float8 as waist_circumference,
                       e.detak_nadi::int as pulse_rate,
                       e.nafas::int as respiratory_rate,
                       e.oksigenasi::int as oxygen_saturation,
                       e.suhu::float8 as temperature,
                       e.skala_nyeri::int as pain_scale,
                       e.asesmen as assessment_text,
                       e.terapi_obat as drug_therapy,
                       e.terapi_non_obat as non_drug_therapy
                from sim_tr_cppt_riwayat_eksternal e
                join sim_m_pasien k on k.tenant_id = e.tenant_id and k.id = e.pasien_id
                where e.tenant_id = $1 and e.pasien_id = $2
                  and e.deleted_at is null and k.deleted_at is null
                  and ${externalVisible}
            )`;
        let filterSql = '';
        if (q !== '') {
            const pattern = bind(ilikePattern(q));
            filterSql = `where (
                source ilike ${pattern}
                or unit_name ilike ${pattern}
                or registration_number ilike ${pattern}
                or coalesce(examination_number, '') ilike ${pattern}
                or coalesce(ppa_name, '') ilike ${pattern}
                or coalesce(doctor_name, '') ilike ${pattern}
                or coalesce(chief_complaint, '') ilike ${pattern}
                or coalesce(additional_complaint, '') ilike ${pattern}
                or coalesce(present_history, '') ilike ${pattern}
                or coalesce(past_history, '') ilike ${pattern}
                or coalesce(family_history, '') ilike ${pattern}
                or coalesce(assessment_text, '') ilike ${pattern}
                or coalesce(drug_therapy, '') ilike ${pattern}
                or coalesce(non_drug_therapy, '') ilike ${pattern}
            )`;
        }
        return { cte, bindings, filterSql };
    }

    async entries(
        destinationId: string,
        parameters: URLSearchParams,
    ): Promise<CpptPopupResponse> {
        this.workspace.guard('examination', 'read');
        const destination = await this.destination(destinationId);
        const { page, perPage, offset, q } = parsePopupPagination(parameters);
        const { cte, bindings, filterSql } =
            await this.buildCombinedEntriesQuery(destination.patient_id, q);

        const countRow = await this.db.one(
            z.object({ total: z.number().int() }),
            `${cte} select count(*)::int as total from combined ${filterSql}`,
            bindings,
        );
        const total = countRow?.total ?? 0;
        const totalPages = Math.max(1, Math.ceil(total / perPage));

        const listBindings = [...bindings, perPage, offset];
        const rows = await this.db.rows(
            popupRowSchema,
            `${cte}
             select id, destination_id, examination_id, source, source_kind, unit_name,
                    registration_number, examination_number, date_time, ppa_name, doctor_name,
                    chief_complaint, additional_complaint, history_none, present_history,
                    past_history, family_history, consciousness, systolic, diastolic,
                    height, weight, waist_circumference, pulse_rate, respiratory_rate,
                    oxygen_saturation, temperature, pain_scale, assessment_text,
                    drug_therapy, non_drug_therapy
             from combined
             ${filterSql}
             order by sort_time desc, id desc
             limit $${bindings.length + 1} offset $${bindings.length + 2}`,
            listBindings,
        );

        return cpptPopupResponseSchema.parse({
            data: await this.hydratePopupEntries(rows),
            total,
            page,
            per_page: perPage,
            total_pages: totalPages,
        });
    }

    async reportEntry(recordId: string) {
        this.workspace.guard('examination', 'read');
        const id = lookupId(recordId);
        if (!id) return null;

        const nativeBindings: Bind[] = [this.tenantId, id];
        const nativeBind = (value: Bind) => {
            nativeBindings.push(value);
            return `$${nativeBindings.length}`;
        };
        const nativeMeta = await this.db.one(
            z.object({
                id: z.string(),
                legal_entity_id: z.string(),
                operating_unit_id: z.string(),
                patient_name: z.string(),
                medical_record_number: z.string(),
                birth_date: z.string().nullable(),
                gender: z.string().nullable(),
                age_years: z.number().int().nullable(),
                source: z.string(),
                date_time: z.string(),
            }),
            `select d.id, r.legal_entity_id, r.operating_unit_id,
                    pt.name as patient_name, k.nrm as medical_record_number,
                    pt.birth_date::text as birth_date, coalesce(gv.name, pt.gender) as gender,
                    r.umur_tahun as age_years,
                    coalesce(p.sumber, 'SIMPUS') as source,
                    ${isoSql('coalesce(d.mulai_periksa_pada, r.didaftarkan_pada)')} as date_time
             from sim_tr_registrasi_tujuan d
             join sim_tr_registrasi r on r.tenant_id = d.tenant_id and r.id = d.registrasi_id
             join sim_m_pasien k on k.tenant_id = r.tenant_id and k.id = r.pasien_id
             join parties pt on pt.tenant_id = k.tenant_id and pt.id = k.party_id
             left join party_reference_values gv on gv.category = 'gender' and gv.code = pt.gender
             left join sim_tr_pemeriksaan p on p.tenant_id = d.tenant_id and p.tujuan_id = d.id and p.deleted_at is null
             where d.tenant_id = $1 and d.id = $2
               and d.deleted_at is null and r.deleted_at is null and k.deleted_at is null
               and ${visitVisibility(this.workspace, nativeBind)}`,
            nativeBindings,
        );
        if (nativeMeta) {
            const { data: cppt } = await this.show(nativeMeta.id);
            return {
                legalEntityId: nativeMeta.legal_entity_id,
                operatingUnitId: nativeMeta.operating_unit_id,
                patient: {
                    patient_name: nativeMeta.patient_name,
                    medical_record_number: nativeMeta.medical_record_number,
                    birth_date: nativeMeta.birth_date,
                    gender: nativeMeta.gender,
                    age_years: nativeMeta.age_years,
                },
                entry: {
                    id: nativeMeta.id,
                    source: nativeMeta.source,
                    source_kind: 'simpus' as const,
                    unit_name: cppt.section_name,
                    registration_number: cppt.registration_number,
                    examination_number: cppt.examination_number,
                    date_time: nativeMeta.date_time,
                    ppa_name: cppt.nurse_name,
                    doctor_name: cppt.doctor_name,
                    subjective: cppt.subjective,
                    objective: cppt.objective,
                    assessment: {
                        text:
                            cppt.assessment
                                .map(
                                    (item) =>
                                        `${item.icd10_code} - ${item.icd10_name}`,
                                )
                                .join('; ') || null,
                        diagnoses: cppt.assessment,
                    },
                    plan: cppt.plan,
                },
            };
        }

        const externalBindings: Bind[] = [this.tenantId, id];
        const externalBind = (value: Bind) => {
            externalBindings.push(value);
            return `$${externalBindings.length}`;
        };
        const externalRow = await this.db.one(
            popupRowSchema.extend({
                legal_entity_id: z.string(),
                operating_unit_id: z.string(),
                patient_name: z.string(),
                medical_record_number: z.string(),
                birth_date: z.string().nullable(),
                gender: z.string().nullable(),
            }),
            `select e.id, null::uuid as destination_id, null::uuid as examination_id,
                    e.sumber as source, 'external'::text as source_kind,
                    e.unit_nama as unit_name, e.no_registrasi as registration_number,
                    null::text as examination_number,
                    ${isoSql('e.tanggal_waktu')} as date_time,
                    e.ppa_nama as ppa_name, e.dokter_nama as doctor_name,
                    e.keluhan_utama as chief_complaint, e.keluhan_tambahan as additional_complaint,
                    null::boolean as history_none,
                    e.riwayat_sekarang as present_history, e.riwayat_dahulu as past_history,
                    e.riwayat_keluarga as family_history, e.kesadaran as consciousness,
                    e.sistole::int as systolic, e.diastole::int as diastolic,
                    e.tinggi_badan::float8 as height, e.berat_badan::float8 as weight,
                    e.lingkar_perut::float8 as waist_circumference, e.detak_nadi::int as pulse_rate,
                    e.nafas::int as respiratory_rate, e.oksigenasi::int as oxygen_saturation,
                    e.suhu::float8 as temperature, e.skala_nyeri::int as pain_scale,
                    e.asesmen as assessment_text, e.terapi_obat as drug_therapy,
                    e.terapi_non_obat as non_drug_therapy,
                    k.legal_entity_id, k.org_unit_id as operating_unit_id,
                    pt.name as patient_name, k.nrm as medical_record_number,
                    pt.birth_date::text as birth_date, coalesce(gv.name, pt.gender) as gender
             from sim_tr_cppt_riwayat_eksternal e
             join sim_m_pasien k on k.tenant_id = e.tenant_id and k.id = e.pasien_id
             join parties pt on pt.tenant_id = k.tenant_id and pt.id = k.party_id
             left join party_reference_values gv on gv.category = 'gender' and gv.code = pt.gender
             where e.tenant_id = $1 and e.id = $2
               and e.deleted_at is null and k.deleted_at is null
               and ${await this.sharing.visible(this.workspace, externalBind)}`,
            externalBindings,
        );
        if (!externalRow) return null;
        const [hydrated] = await this.hydratePopupEntries([externalRow]);
        if (!hydrated) return null;
        return {
            legalEntityId: externalRow.legal_entity_id,
            operatingUnitId: externalRow.operating_unit_id,
            patient: {
                patient_name: externalRow.patient_name,
                medical_record_number: externalRow.medical_record_number,
                birth_date: externalRow.birth_date,
                gender: externalRow.gender,
                age_years: null,
            },
            entry: hydrated,
        };
    }

    async reportHistory(recordId: string, parameters: URLSearchParams) {
        this.workspace.guard('examination', 'read');
        const id = lookupId(recordId);
        if (!id) return null;

        const destBindings: Bind[] = [this.tenantId, id];
        const destBind = (value: Bind) => {
            destBindings.push(value);
            return `$${destBindings.length}`;
        };
        let patientMeta = await this.db.one(
            reportPatientSchema,
            `select r.pasien_id as patient_id, pt.name as patient_name, k.nrm as medical_record_number,
                    pt.birth_date::text as birth_date, coalesce(gv.name, pt.gender) as gender,
                    r.legal_entity_id, r.operating_unit_id
             from sim_tr_registrasi_tujuan d
             join sim_tr_registrasi r on r.tenant_id = d.tenant_id and r.id = d.registrasi_id
             join sim_m_pasien k on k.tenant_id = r.tenant_id and k.id = r.pasien_id
             join parties pt on pt.tenant_id = k.tenant_id and pt.id = k.party_id
             left join party_reference_values gv on gv.category = 'gender' and gv.code = pt.gender
             where d.tenant_id = $1 and d.id = $2
               and d.deleted_at is null and r.deleted_at is null and k.deleted_at is null
               and ${visitVisibility(this.workspace, destBind)}`,
            destBindings,
        );
        if (!patientMeta) {
            const patientBindings: Bind[] = [this.tenantId, id];
            const patientBind = (value: Bind) => {
                patientBindings.push(value);
                return `$${patientBindings.length}`;
            };
            patientMeta = await this.db.one(
                reportPatientSchema,
                `select k.id as patient_id, pt.name as patient_name, k.nrm as medical_record_number,
                        pt.birth_date::text as birth_date, coalesce(gv.name, pt.gender) as gender,
                        k.legal_entity_id, k.org_unit_id as operating_unit_id
                 from sim_m_pasien k
                 join parties pt on pt.tenant_id = k.tenant_id and pt.id = k.party_id
                 left join party_reference_values gv on gv.category = 'gender' and gv.code = pt.gender
                 where k.tenant_id = $1 and k.id = $2 and k.deleted_at is null
                   and ${await this.sharing.visible(this.workspace, patientBind)}`,
                patientBindings,
            );
        }
        if (!patientMeta) return null;

        const q = (parameters.get('q') ?? '').trim().slice(0, 200);
        const { cte, bindings, filterSql } =
            await this.buildCombinedEntriesQuery(patientMeta.patient_id, q);
        const rows = await this.db.rows(
            popupRowSchema,
            `${cte}
             select id, destination_id, examination_id, source, source_kind, unit_name,
                    registration_number, examination_number, date_time, ppa_name, doctor_name,
                    chief_complaint, additional_complaint, history_none, present_history,
                    past_history, family_history, consciousness, systolic, diastolic,
                    height, weight, waist_circumference, pulse_rate, respiratory_rate,
                    oxygen_saturation, temperature, pain_scale, assessment_text,
                    drug_therapy, non_drug_therapy
             from combined
             ${filterSql}
             order by sort_time desc, id desc
             limit 1000`,
            bindings,
        );
        return {
            legalEntityId: patientMeta.legal_entity_id,
            operatingUnitId: patientMeta.operating_unit_id,
            patient: {
                patient_name: patientMeta.patient_name,
                medical_record_number: patientMeta.medical_record_number,
                birth_date: patientMeta.birth_date,
                gender: patientMeta.gender,
            },
            entries: await this.hydratePopupEntries(rows),
        };
    }
}
