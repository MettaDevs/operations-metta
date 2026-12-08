import { z } from 'zod';
import type { Workspace } from '@core/platform/access/index.ts';
import {
    maskNumber,
    PartyAddresses,
} from '@core/platform/address-book/index.ts';
import {
    isoSql,
    nowSql,
    type Bind,
    type Database,
} from '@core/platform/database/index.ts';
import {
    abort,
    isRecord,
    lookupId,
    validation,
} from '@core/platform/http/index.ts';
import { PatientSharing } from '../../patient/patient-sharing/patient-sharing.service.ts';
import { visitVisibility } from '../../registration/visit/visit.service.ts';
import { practitionerOfUser } from '../medical-record/medical-record.orders.ts';
import {
    destinationStatuses,
    recordLockedMessage,
    refusedMessage,
} from '../queue/queue.statuses.ts';
import {
    ckgSummarySchema,
    createObservationInputSchema,
    ilpClusterOptionSchema,
    ilpLifeCycleOptionSchema,
    ilpSummarySchema,
    patientHistoryAllergySchema,
    patientHistoryResponseSchema,
    patientHistoryVisitRowSchema,
    patientProfileSchema,
    pregnancyRiskSchema,
    screeningHistoryRowSchema,
    screeningsResponseSchema,
    sidebarObservationSchema,
    sidebarOverviewSchema,
    specialDiseaseRowSchema,
    specialDiseasesResponseSchema,
    updateCkgInputSchema,
    updateIlpInputSchema,
    visualScreeningSignSchema,
    visualScreeningSummarySchema,
    type CkgSummary,
    type IlpSummary,
    type PatientHistoryResponse,
    type ScreeningsResponse,
    type SidebarObservation,
    type SidebarOverview,
    type SpecialDiseaseRow,
    type SpecialDiseasesResponse,
} from './sidebar.schema.ts';
import {
    classifySpecialDisease,
    specialDiseaseSeverityRank,
} from './special-diseases.catalog.ts';

const destinationRowSchema = z.object({
    id: z.string(),
    status: z.enum(destinationStatuses),
    visit_id: z.string(),
    patient_id: z.string(),
    party_id: z.string(),
    section_name: z.string(),
    room_name: z.string().nullable(),
    patient_type_name: z.string(),
    practitioner_name: z.string().nullable(),
    registered_at: z.string(),
    started_at: z.string().nullable(),
    patient_name: z.string(),
    nrm: z.string(),
    old_number: z.string().nullable(),
    document_number: z.string().nullable(),
    blood_type_code: z.string().nullable(),
    father_name: z.string().nullable(),
    mother_name: z.string().nullable(),
    birth_place: z.string().nullable(),
    birth_date: z.string().nullable(),
    age_years: z.number().int().nullable(),
    age_months: z.number().int().nullable(),
    age_days: z.number().int().nullable(),
    marital_status_code: z.string().nullable(),
    religion_code: z.string().nullable(),
    education_code: z.string().nullable(),
    occupation_name: z.string().nullable(),
    gender_code: z.string().nullable(),
    family_status_code: z.string().nullable(),
    nationality_name: z.string().nullable(),
    kspr_skor: z.number().int().nullable(),
    kspr_status: z.string().nullable(),
    kspr_warna: z.string().nullable(),
    cluster_id: z.string().nullable(),
    cluster_code: z.string().nullable(),
    cluster_name: z.string().nullable(),
    life_cycle_id: z.string().nullable(),
    life_cycle_name: z.string().nullable(),
    screening_category_id: z.string().nullable(),
    screening_category_name: z.string().nullable(),
    screening_category_color: z.string().nullable(),
    ckg_marked: z.boolean(),
    ckg_marked_at: z.string().nullable(),
});
type DestinationRow = z.infer<typeof destinationRowSchema>;

const initialExamSummarySchema = z.object({
    id: z.string(),
    recorded_at: z.string().nullable(),
    doctor_name: z.string().nullable(),
    nurse_name: z.string().nullable(),
    chief_complaint: z.string().nullable(),
    additional_complaint: z.string().nullable(),
    present_history: z.string().nullable(),
    consciousness: z.string().nullable(),
    systolic: z.number().int().nullable(),
    diastolic: z.number().int().nullable(),
    pulse_rate: z.number().int().nullable(),
    respiratory_rate: z.number().int().nullable(),
    temperature: z.number().nullable(),
    oxygen_saturation: z.number().int().nullable(),
    pain_scale: z.number().int().nullable(),
    diagnoses: z.string().nullable(),
    drug_therapy: z.string().nullable(),
    non_drug_therapy: z.string().nullable(),
});

const referenceValueSchema = z.object({
    category: z.string(),
    code: z.string(),
    name: z.string(),
});

const identificationSchema = z.object({
    type_code: z.string(),
    number: z.string(),
    data_sensitivity: z.string(),
});

const diagnosisCandidateSchema = z.object({
    code: z.string(),
    name: z.string(),
    date: z.string(),
    section_name: z.string(),
    examination_id: z.string(),
    destination_id: z.string(),
});

function parsePagination(
    searchParams: URLSearchParams,
    defaultPerPage: number,
    maxPerPage: number,
) {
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
        searchParams.get('page'),
        1,
        'page',
        'Halaman harus berupa bilangan bulat minimal 1.',
    );
    const rawPerPage = parseIntParam(
        searchParams.get('per_page'),
        defaultPerPage,
        'per_page',
        'Jumlah baris per halaman harus berupa bilangan bulat minimal 1.',
    );
    if (Object.keys(errors).length) validation(errors);

    const page = Math.max(1, rawPage);
    const perPage = Math.min(maxPerPage, Math.max(1, rawPerPage));
    return {
        page,
        perPage,
        offset: (page - 1) * perPage,
    };
}

function optionalText(value: unknown, max?: number): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (trimmed === '') return null;
    return max !== undefined ? trimmed.slice(0, max) : trimmed;
}

function formatInitialSubjective(
    exam: z.infer<typeof initialExamSummarySchema> | undefined,
): string | null {
    if (!exam) return null;
    const parts = [
        exam.chief_complaint,
        exam.additional_complaint,
        exam.present_history,
    ].filter((part): part is string => Boolean(part && part.trim() !== ''));
    return parts.length ? parts.join(' · ') : null;
}

function formatInitialObjective(
    exam: z.infer<typeof initialExamSummarySchema> | undefined,
): string | null {
    if (!exam) return null;
    const parts: string[] = [];
    if (exam.consciousness) parts.push(exam.consciousness);
    if (exam.systolic !== null || exam.diastolic !== null) {
        parts.push(
            `TD ${exam.systolic ?? '-'} / ${exam.diastolic ?? '-'} mmHg`,
        );
    }
    if (exam.pulse_rate !== null) parts.push(`Nadi ${exam.pulse_rate} x/mnt`);
    if (exam.respiratory_rate !== null)
        parts.push(`Napas ${exam.respiratory_rate} x/mnt`);
    if (exam.temperature !== null) parts.push(`Suhu ${exam.temperature} °C`);
    if (exam.oxygen_saturation !== null)
        parts.push(`SpO2 ${exam.oxygen_saturation}%`);
    if (exam.pain_scale !== null) parts.push(`Nyeri ${exam.pain_scale}`);
    return parts.length ? parts.join(' · ') : null;
}

function formatInitialPlan(
    exam: z.infer<typeof initialExamSummarySchema> | undefined,
): string | null {
    if (!exam) return null;
    const parts = [exam.drug_therapy, exam.non_drug_therapy].filter(
        (part): part is string => Boolean(part && part.trim() !== ''),
    );
    return parts.length ? parts.join(' · ') : null;
}

export class ExaminationSidebar {
    private readonly sharing: PatientSharing;

    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
    ) {
        this.sharing = new PatientSharing(db, workspace.tenantId);
    }

    private get tenantId(): string {
        return this.workspace.tenantId;
    }

    private async seesFullIdentification(): Promise<boolean> {
        return (
            await this.workspace.holds(this.db, [
                'core.party-identification.read',
            ])
        ).has('core.party-identification.read');
    }

    private async destination(
        id: string,
        lock = false,
    ): Promise<DestinationRow> {
        const resolvedId = lookupId(id);
        if (!resolvedId) abort(404, 'Not Found');
        const bindings: Bind[] = [this.tenantId, resolvedId];
        const bind = (value: Bind) => {
            bindings.push(value);
            return `$${bindings.length}`;
        };
        const visitAllowed = visitVisibility(this.workspace, bind);
        const patientAllowed = await this.sharing.visible(this.workspace, bind);
        const found = await this.db.one(
            destinationRowSchema,
            `select d.id, d.status, r.id as visit_id, r.pasien_id as patient_id, k.party_id,
                    s.nama as section_name, ru.nama as room_name, t.nama as patient_type_name,
                    np.name as practitioner_name,
                    ${isoSql('r.didaftarkan_pada')} as registered_at,
                    ${isoSql('d.mulai_periksa_pada')} as started_at,
                    p.name as patient_name, k.nrm, k.nrm_lama as old_number,
                    k.no_dokumen_rm as document_number, k.golongan_darah as blood_type_code,
                    k.nama_ayah as father_name, k.nama_ibu as mother_name,
                    p.birth_place, p.birth_date::text as birth_date,
                    r.umur_tahun as age_years, r.umur_bulan as age_months, r.umur_hari as age_days,
                    p.marital_status as marital_status_code, p.religion as religion_code,
                    p.education as education_code, oc.name as occupation_name,
                    p.gender as gender_code, k.status_keluarga as family_status_code,
                    cr.name as nationality_name,
                    r.kspr_skor, r.kspr_status, r.kspr_warna,
                    r.klaster_id as cluster_id, kl.kode as cluster_code, kl.nama as cluster_name,
                    r.siklus_hidup_id as life_cycle_id, sh.nama as life_cycle_name,
                    r.kategori_skrining_id as screening_category_id,
                    sk.nama as screening_category_name, sk.warna as screening_category_color,
                    r.ckg_ditandai as ckg_marked,
                    ${isoSql('r.ckg_ditandai_pada')} as ckg_marked_at
             from sim_tr_registrasi_tujuan d
             join sim_tr_registrasi r on r.tenant_id = d.tenant_id and r.id = d.registrasi_id
             join sim_m_pasien k on k.tenant_id = r.tenant_id and k.id = r.pasien_id
             join parties p on p.tenant_id = k.tenant_id and p.id = k.party_id
             join sim_m_section s on s.tenant_id = d.tenant_id and s.id = d.section_id
             join sim_m_tipe_pasien t on t.tenant_id = r.tenant_id and t.id = r.tipe_pasien_id
             left join sim_m_ruangan ru on ru.tenant_id = d.tenant_id and ru.id = d.ruangan_id
             left join sim_m_nakes n on n.tenant_id = d.tenant_id and n.id = d.nakes_id
             left join parties np on np.tenant_id = n.tenant_id and np.id = n.party_id
             left join occupations oc on oc.id = p.occupation_id
             left join country_regions cr on cr.code = p.nationality_country_code
             left join sim_m_klaster kl on kl.tenant_id = r.tenant_id and kl.id = r.klaster_id
             left join sim_m_siklus_hidup sh on sh.tenant_id = r.tenant_id and sh.id = r.siklus_hidup_id
             left join sim_m_skrining_kategori sk on sk.tenant_id = r.tenant_id and sk.id = r.kategori_skrining_id
             where d.tenant_id = $1 and d.id = $2
               and d.deleted_at is null and r.deleted_at is null and k.deleted_at is null
               and ${visitAllowed} and ${patientAllowed}
             ${lock ? 'for update of d' : ''}`,
            bindings,
        );
        if (!found) abort(404, 'Not Found');
        return found;
    }

    private async ilpForVisit(destination: {
        cluster_id: string | null;
        cluster_code: string | null;
        cluster_name: string | null;
        life_cycle_id: string | null;
        life_cycle_name: string | null;
    }): Promise<IlpSummary> {
        const clusters = await this.db.rows(
            ilpClusterOptionSchema,
            `select id, kode as code, nama as name
             from sim_m_klaster
             where tenant_id = $1 and aktif and deleted_at is null
             order by urutan, kode, nama`,
            [this.tenantId],
        );
        const lifeCycles = await this.db.rows(
            ilpLifeCycleOptionSchema,
            `select id, klaster_id as cluster_id, kode as code, nama as name
             from sim_m_siklus_hidup
             where tenant_id = $1 and aktif and deleted_at is null
             order by urutan, prioritas, kode, nama`,
            [this.tenantId],
        );
        return ilpSummarySchema.parse({
            cluster_id: destination.cluster_id,
            cluster_code: destination.cluster_code,
            cluster_name: destination.cluster_name,
            life_cycle_id: destination.life_cycle_id,
            life_cycle_name: destination.life_cycle_name,
            screening_done_count: 0,
            screening_total_count: 0,
            clusters,
            life_cycles: lifeCycles,
        });
    }

    async overview(destinationId: string): Promise<{ data: SidebarOverview }> {
        this.workspace.guard('examination', 'read');
        const destination = await this.destination(destinationId);

        const [
            referenceRows,
            identifications,
            fullIdentification,
            locations,
            contacts,
            ilp,
            screeningSigns,
            initialExam,
        ] = await Promise.all([
            this.db.rows(
                referenceValueSchema,
                `select category, code, name
                 from party_reference_values
                 where category in ('marital_status', 'religion', 'education', 'blood_type', 'family_status', 'gender')`,
            ),
            this.db.rows(
                identificationSchema,
                `select i.type_code, i.number, t.data_sensitivity
                 from party_identifications i
                 join party_identification_types t on t.code = i.type_code
                 where i.tenant_id = $1 and i.party_id = $2 and i.deleted_at is null`,
                [this.tenantId, destination.party_id],
            ),
            this.seesFullIdentification(),
            new PartyAddresses(this.db, this.workspace).locations(
                destination.party_id,
            ),
            new PartyAddresses(this.db, this.workspace).contacts(
                destination.party_id,
            ),
            this.ilpForVisit(destination),
            this.db.rows(
                visualScreeningSignSchema,
                `select d.id, d.nama as name, d.kategori_id as category_id,
                        c.nama as category_name, c.warna as category_color
                 from sim_tr_registrasi_skrining rs
                 join sim_m_skrining_tanda d on d.tenant_id = rs.tenant_id and d.id = rs.tanda_id
                 join sim_m_skrining_kategori c on c.tenant_id = d.tenant_id and c.id = d.kategori_id
                 where rs.tenant_id = $1 and rs.registrasi_id = $2 and rs.deleted_at is null
                 order by c.tingkat, d.urutan, d.nama`,
                [this.tenantId, destination.visit_id],
            ),
            this.db.one(
                initialExamSummarySchema,
                `select p.id, ${isoSql('p.created_at')} as recorded_at,
                        dp.name as doctor_name, np.name as nurse_name,
                        p.keluhan_utama as chief_complaint, p.keluhan_tambahan as additional_complaint,
                        case when rp.tidak_ada then null else rp.riwayat_sekarang end as present_history,
                        kz.nama as consciousness, f.sistole as systolic, f.diastole as diastolic,
                        f.detak_nadi as pulse_rate, f.nafas as respiratory_rate,
                        f.suhu::float8 as temperature, f.saturasi as oxygen_saturation,
                        ny.skala as pain_scale,
                        (select string_agg(i.kode || ' - ' || i.nama, '; ' order by dg.urutan, dg.id)
                         from sim_tr_pemeriksaan_diagnosa dg
                         join sim_m_icd10 i on i.tenant_id = dg.tenant_id and i.id = dg.icd10_id
                         where dg.tenant_id = p.tenant_id and dg.pemeriksaan_id = p.id and dg.deleted_at is null) as diagnoses,
                        l.terapi_obat as drug_therapy, l.terapi_non_obat as non_drug_therapy
                 from sim_tr_pemeriksaan p
                 left join sim_m_nakes dn on dn.tenant_id = p.tenant_id and dn.id = p.dokter_id
                 left join parties dp on dp.tenant_id = dn.tenant_id and dp.id = dn.party_id
                 left join sim_m_nakes nn on nn.tenant_id = p.tenant_id and nn.id = p.perawat_id
                 left join parties np on np.tenant_id = nn.tenant_id and np.id = nn.party_id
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
                 where p.tenant_id = $1 and p.tujuan_id = $2 and p.deleted_at is null`,
                [this.tenantId, destination.id],
            ),
        ]);

        const refMap = new Map(
            referenceRows.map((row) => [
                `${row.category}:${row.code}`,
                row.name,
            ]),
        );
        const refLabel = (category: string, code: string | null) =>
            code ? (refMap.get(`${category}:${code}`) ?? code) : null;

        const identification = (type: string) => {
            const row = identifications.find((item) => item.type_code === type);
            if (!row) return { number: null, masked: false };
            const masked =
                row.data_sensitivity === 'sensitive' && !fullIdentification;
            return {
                number: masked ? maskNumber(row.number) : row.number,
                masked,
            };
        };
        const nik = identification('nik');
        const familyCard = identification('family_card');

        const chosenAddress =
            locations.find((item) => item.purposes.includes('domicile')) ??
            locations.find((item) => item.purposes.includes('identity_card')) ??
            locations[0] ??
            null;
        const contactValue = (type: string) =>
            contacts.find((item) => item.type === type && item.is_primary)
                ?.value ??
            contacts.find((item) => item.type === type)?.value ??
            null;

        const followUps = initialExam
            ? await this.db.rows(
                  sidebarObservationSchema,
                  `select o.id, 'observation' as kind, o.judul as title,
                          ${isoSql('o.dicatat_pada')} as recorded_at,
                          coalesce(np.name, u.name) as practitioner_name,
                          o.subjektif as subjective, o.objektif as objective,
                          o.asesmen as assessment, o.perencanaan as plan,
                          o.aktif as active
                   from sim_tr_pemeriksaan_observasi o
                   left join sim_m_nakes n on n.tenant_id = o.tenant_id and n.id = o.dibuat_oleh_nakes_id
                   left join parties np on np.tenant_id = n.tenant_id and np.id = n.party_id
                   left join users u on u.id = o.created_by_user_id
                   where o.tenant_id = $1 and o.pemeriksaan_id = $2 and o.deleted_at is null
                   order by o.dicatat_pada desc, o.id desc`,
                  [this.tenantId, initialExam.id],
              )
            : [];

        const initialItem: SidebarObservation = sidebarObservationSchema.parse({
            id: initialExam?.id ?? destination.id,
            kind: 'initial',
            title: 'Pemeriksaan Awal',
            recorded_at:
                initialExam?.recorded_at ??
                destination.started_at ??
                destination.registered_at,
            practitioner_name:
                initialExam?.doctor_name ??
                initialExam?.nurse_name ??
                destination.practitioner_name,
            subjective: formatInitialSubjective(initialExam),
            objective: formatInitialObjective(initialExam),
            assessment: initialExam?.diagnoses ?? null,
            plan: formatInitialPlan(initialExam),
            active: true,
        });

        return {
            data: sidebarOverviewSchema.parse({
                patient_profile: patientProfileSchema.parse({
                    patient_id: destination.patient_id,
                    registration_id: destination.visit_id,
                    patient_type_name: destination.patient_type_name,
                    section_name: destination.section_name,
                    room_name: destination.room_name,
                    patient_name: destination.patient_name,
                    nrm: destination.nrm,
                    old_number: destination.old_number,
                    document_number: destination.document_number,
                    blood_type: refLabel(
                        'blood_type',
                        destination.blood_type_code,
                    ),
                    email: contactValue('email'),
                    nik: nik.number,
                    nik_masked: nik.masked,
                    family_card_number: familyCard.number,
                    family_card_masked: familyCard.masked,
                    father_name: destination.father_name,
                    mother_name: destination.mother_name,
                    birth_place: destination.birth_place,
                    birth_date: destination.birth_date,
                    age_years: destination.age_years,
                    age_months: destination.age_months,
                    age_days: destination.age_days,
                    marital_status: refLabel(
                        'marital_status',
                        destination.marital_status_code,
                    ),
                    religion: refLabel('religion', destination.religion_code),
                    education: refLabel(
                        'education',
                        destination.education_code,
                    ),
                    occupation_name: destination.occupation_name,
                    phone: contactValue('phone'),
                    gender: refLabel('gender', destination.gender_code),
                    family_status: refLabel(
                        'family_status',
                        destination.family_status_code,
                    ),
                    nationality_name: destination.nationality_name,
                    address: chosenAddress?.formatted ?? null,
                    province_name: chosenAddress?.province ?? null,
                    regency_name: chosenAddress?.city ?? null,
                    district_name: chosenAddress?.district ?? null,
                    village_name: chosenAddress?.village ?? null,
                }),
                pregnancy_risk: pregnancyRiskSchema.parse({
                    score: destination.kspr_skor,
                    status: destination.kspr_status,
                    color: destination.kspr_warna,
                    active:
                        destination.kspr_skor !== null ||
                        destination.kspr_status !== null,
                }),
                ilp,
                visual_screening: visualScreeningSummarySchema.parse({
                    category_id: destination.screening_category_id,
                    category_name: destination.screening_category_name,
                    category_color: destination.screening_category_color,
                    signs: screeningSigns,
                }),
                ckg: ckgSummarySchema.parse({
                    marked: destination.ckg_marked,
                    marked_at: destination.ckg_marked_at,
                }),
                observations: [initialItem, ...followUps],
            }),
        };
    }

    async patientHistory(
        destinationId: string,
        searchParams: URLSearchParams,
    ): Promise<PatientHistoryResponse> {
        this.workspace.guard('examination', 'read');
        const destination = await this.destination(destinationId);
        const { page, perPage, offset } = parsePagination(searchParams, 4, 20);

        const countBindings: Bind[] = [this.tenantId, destination.patient_id];
        const countBind = (value: Bind) => {
            countBindings.push(value);
            return `$${countBindings.length}`;
        };
        const countVisible = visitVisibility(this.workspace, countBind);

        const countRow = await this.db.one(
            z.object({ total: z.number().int() }),
            `select count(*)::int as total
             from sim_tr_registrasi r
             where r.tenant_id = $1 and r.pasien_id = $2
               and r.deleted_at is null and r.status <> 'batal'
               and ${countVisible}`,
            countBindings,
        );
        const total = countRow?.total ?? 0;
        const totalPages = Math.max(1, Math.ceil(total / perPage));

        const listBindings: Bind[] = [this.tenantId, destination.patient_id];
        const listBind = (value: Bind) => {
            listBindings.push(value);
            return `$${listBindings.length}`;
        };
        const listVisible = visitVisibility(this.workspace, listBind);
        const limitParam = listBind(perPage);
        const offsetParam = listBind(offset);

        const visits = await this.db.rows(
            patientHistoryVisitRowSchema,
            `select r.id as visit_id,
                    d.id as destination_id,
                    r.no_reg as registration_number,
                    p.id as examination_id,
                    r.tanggal::text as date,
                    s.nama as section_name,
                    case when rp.tidak_ada then null else rp.riwayat_sekarang end as patient_history,
                    case when rp.tidak_ada then null else rp.riwayat_dahulu end as past_history,
                    case when rp.tidak_ada then null else rp.riwayat_keluarga end as family_history
             from sim_tr_registrasi r
             join lateral (
                 select d.id, d.section_id, p.id as pemeriksaan_id
                 from sim_tr_registrasi_tujuan d
                 left join sim_tr_pemeriksaan p
                      on p.tenant_id = d.tenant_id and p.tujuan_id = d.id and p.deleted_at is null
                 where d.tenant_id = r.tenant_id and d.registrasi_id = r.id
                   and d.deleted_at is null and d.status <> 'batal'
                 order by (p.id is not null) desc, d.urutan asc, d.created_at asc
                 limit 1
             ) d on true
             join sim_m_section s on s.tenant_id = r.tenant_id and s.id = d.section_id
             left join sim_tr_pemeriksaan p
                  on p.tenant_id = r.tenant_id and p.id = d.pemeriksaan_id
             left join sim_tr_pemeriksaan_riwayat_penyakit rp
                  on rp.tenant_id = p.tenant_id and rp.pemeriksaan_id = p.id and rp.deleted_at is null
             where r.tenant_id = $1 and r.pasien_id = $2
               and r.deleted_at is null and r.status <> 'batal'
               and ${listVisible}
             order by r.tanggal desc, r.didaftarkan_pada desc, r.id desc
             limit ${limitParam} offset ${offsetParam}`,
            listBindings,
        );

        const allergies = await this.db.rows(
            patientHistoryAllergySchema,
            `select a.id, a.kategori as category,
                    coalesce(
                        case when a.kategori = 'obat'
                             then coalesce(b.nama, m.nama, a.nama)
                             else coalesce(m.nama, a.nama)
                        end,
                        ''
                    ) as name,
                    a.reaksi as reaction,
                    a.status,
                    a.dicatat_pada::date::text as date
             from sim_m_pasien_alergi a
             left join sim_m_alergi m on m.tenant_id = a.tenant_id and m.id = a.alergi_id
             left join gd_m_barang b on b.tenant_id = a.tenant_id and b.id = a.obat_id
             where a.tenant_id = $1 and a.pasien_id = $2 and a.deleted_at is null
             order by a.dicatat_pada desc, a.id desc`,
            [this.tenantId, destination.patient_id],
        );

        return patientHistoryResponseSchema.parse({
            visits: {
                data: visits,
                total,
                page,
                per_page: perPage,
                total_pages: totalPages,
            },
            allergies,
        });
    }

    async specialDiseases(
        destinationId: string,
        searchParams: URLSearchParams,
    ): Promise<SpecialDiseasesResponse> {
        this.workspace.guard('examination', 'read');
        const destination = await this.destination(destinationId);
        const { page, perPage, offset } = parsePagination(searchParams, 5, 20);

        const diagBindings: Bind[] = [this.tenantId, destination.patient_id];
        const diagBind = (value: Bind) => {
            diagBindings.push(value);
            return `$${diagBindings.length}`;
        };
        const diagVisible = visitVisibility(this.workspace, diagBind);

        const chronicBindings: Bind[] = [this.tenantId, destination.patient_id];
        const chronicBind = (value: Bind) => {
            chronicBindings.push(value);
            return `$${chronicBindings.length}`;
        };
        const chronicVisible = visitVisibility(this.workspace, chronicBind);

        const [diagnoses, chronics] = await Promise.all([
            this.db.rows(
                diagnosisCandidateSchema,
                `select i.kode as code, i.nama as name, r.tanggal::text as date,
                        s.nama as section_name, p.id as examination_id, d.id as destination_id
                 from sim_tr_pemeriksaan_diagnosa dg
                 join sim_m_icd10 i on i.tenant_id = dg.tenant_id and i.id = dg.icd10_id
                 join sim_tr_pemeriksaan p on p.tenant_id = dg.tenant_id and p.id = dg.pemeriksaan_id
                 join sim_tr_registrasi_tujuan d on d.tenant_id = p.tenant_id and d.id = p.tujuan_id
                 join sim_tr_registrasi r on r.tenant_id = d.tenant_id and r.id = d.registrasi_id
                 join sim_m_section s on s.tenant_id = d.tenant_id and s.id = d.section_id
                 where dg.tenant_id = $1 and p.pasien_id = $2
                   and dg.deleted_at is null and p.deleted_at is null
                   and d.deleted_at is null and r.deleted_at is null
                   and d.status <> 'batal' and r.status <> 'batal'
                   and ${diagVisible}
                 order by r.tanggal desc, r.didaftarkan_pada desc, dg.urutan asc`,
                diagBindings,
            ),
            this.db.rows(
                diagnosisCandidateSchema,
                `select m.kode as code, m.nama as name, r.tanggal::text as date,
                        s.nama as section_name, p.id as examination_id, d.id as destination_id
                 from sim_tr_pemeriksaan_penyakit_kronis pk
                 join sim_m_penyakit_kronis m on m.tenant_id = pk.tenant_id and m.id = pk.penyakit_kronis_id
                 join sim_tr_pemeriksaan p on p.tenant_id = pk.tenant_id and p.id = pk.pemeriksaan_id
                 join sim_tr_registrasi_tujuan d on d.tenant_id = p.tenant_id and d.id = p.tujuan_id
                 join sim_tr_registrasi r on r.tenant_id = d.tenant_id and r.id = d.registrasi_id
                 join sim_m_section s on s.tenant_id = d.tenant_id and s.id = d.section_id
                 where pk.tenant_id = $1 and p.pasien_id = $2
                   and pk.deleted_at is null and p.deleted_at is null
                   and d.deleted_at is null and r.deleted_at is null
                   and d.status <> 'batal' and r.status <> 'batal'
                   and ${chronicVisible}
                 order by r.tanggal desc, r.didaftarkan_pada desc, m.urutan asc`,
                chronicBindings,
            ),
        ]);

        const deduplicated = new Map<string, SpecialDiseaseRow>();
        const consider = (key: string, candidate: SpecialDiseaseRow) => {
            const existing = deduplicated.get(key);
            if (!existing) {
                deduplicated.set(key, candidate);
                return;
            }
            const existingRank = specialDiseaseSeverityRank(existing.severity);
            const nextRank = specialDiseaseSeverityRank(candidate.severity);
            if (
                nextRank > existingRank ||
                (nextRank === existingRank && candidate.date > existing.date)
            ) {
                deduplicated.set(key, candidate);
            }
        };

        for (const row of diagnoses) {
            const classified = classifySpecialDisease(
                row.code,
                row.name,
                false,
            );
            if (!classified) continue;
            const normalizedCode = row.code.trim().toUpperCase();
            consider(`icd10:${normalizedCode}`, {
                code: row.code,
                name: classified.label,
                group: classified.group,
                severity: classified.severity,
                color: classified.color,
                source: 'diagnosis',
                date: row.date,
                section_name: row.section_name,
                examination_id: row.examination_id,
                destination_id: row.destination_id,
            });
        }

        for (const row of chronics) {
            const classified = classifySpecialDisease(null, row.name, true);
            if (!classified) continue;
            const normalizedCode = row.code.trim().toUpperCase();
            consider(`chronic:${normalizedCode}`, {
                code: row.code,
                name: classified.label,
                group: classified.group,
                severity: classified.severity,
                color: classified.color,
                source: 'chronic_disease',
                date: row.date,
                section_name: row.section_name,
                examination_id: row.examination_id,
                destination_id: row.destination_id,
            });
        }

        const sorted = [...deduplicated.values()].sort((left, right) => {
            const rankDiff =
                specialDiseaseSeverityRank(right.severity) -
                specialDiseaseSeverityRank(left.severity);
            if (rankDiff !== 0) return rankDiff;
            if (right.date !== left.date)
                return right.date.localeCompare(left.date);
            return left.name.localeCompare(right.name);
        });

        const total = sorted.length;
        const totalPages = Math.max(1, Math.ceil(total / perPage));
        const pageItems = sorted
            .slice(offset, offset + perPage)
            .map((row) => specialDiseaseRowSchema.parse(row));

        return specialDiseasesResponseSchema.parse({
            data: pageItems,
            total,
            page,
            per_page: perPage,
            total_pages: totalPages,
        });
    }

    async screenings(
        destinationId: string,
        searchParams: URLSearchParams,
    ): Promise<ScreeningsResponse> {
        this.workspace.guard('examination', 'read');
        const destination = await this.destination(destinationId);
        const { page, perPage, offset } = parsePagination(searchParams, 5, 20);

        const countBindings: Bind[] = [this.tenantId, destination.patient_id];
        const countBind = (value: Bind) => {
            countBindings.push(value);
            return `$${countBindings.length}`;
        };
        const countVisible = visitVisibility(this.workspace, countBind);

        const countRow = await this.db.one(
            z.object({ total: z.number().int() }),
            `select count(*)::int as total
             from sim_tr_registrasi r
             where r.tenant_id = $1 and r.pasien_id = $2
               and r.deleted_at is null and r.status <> 'batal'
               and ${countVisible}`,
            countBindings,
        );
        const total = countRow?.total ?? 0;
        const totalPages = Math.max(1, Math.ceil(total / perPage));

        const listBindings: Bind[] = [this.tenantId, destination.patient_id];
        const listBind = (value: Bind) => {
            listBindings.push(value);
            return `$${listBindings.length}`;
        };
        const listVisible = visitVisibility(this.workspace, listBind);
        const limitParam = listBind(perPage);
        const offsetParam = listBind(offset);

        const rows = await this.db.rows(
            screeningHistoryRowSchema,
            `select r.id as visit_id, r.no_reg as registration_number,
                    r.tanggal::text as date,
                    coalesce(first_dest.section_name, '') as section_name,
                    r.kategori_skrining_id as category_id,
                    sk.nama as category_name,
                    sk.warna as category_color,
                    coalesce((
                        select json_agg(json_build_object(
                            'id', d.id,
                            'name', d.nama,
                            'category_id', d.kategori_id,
                            'category_name', c.nama,
                            'category_color', c.warna
                        ) order by c.tingkat, d.urutan, d.nama)
                        from sim_tr_registrasi_skrining rs
                        join sim_m_skrining_tanda d on d.tenant_id = rs.tenant_id and d.id = rs.tanda_id
                        join sim_m_skrining_kategori c on c.tenant_id = d.tenant_id and c.id = d.kategori_id
                        where rs.tenant_id = r.tenant_id and rs.registrasi_id = r.id and rs.deleted_at is null
                    ), '[]'::json) as signs
             from sim_tr_registrasi r
             left join lateral (
                 select s.nama as section_name
                 from sim_tr_registrasi_tujuan d
                 join sim_m_section s on s.tenant_id = d.tenant_id and s.id = d.section_id
                 where d.tenant_id = r.tenant_id and d.registrasi_id = r.id and d.deleted_at is null
                 order by d.urutan asc, d.created_at asc
                 limit 1
             ) first_dest on true
             left join sim_m_skrining_kategori sk
                  on sk.tenant_id = r.tenant_id and sk.id = r.kategori_skrining_id
             where r.tenant_id = $1 and r.pasien_id = $2
               and r.deleted_at is null and r.status <> 'batal'
               and ${listVisible}
             order by r.tanggal desc, r.didaftarkan_pada desc, r.id desc
             limit ${limitParam} offset ${offsetParam}`,
            listBindings,
        );

        return screeningsResponseSchema.parse({
            data: rows,
            total,
            page,
            per_page: perPage,
            total_pages: totalPages,
        });
    }

    async updateIlp(
        destinationId: string,
        body: unknown,
    ): Promise<{ data: IlpSummary }> {
        this.workspace.guard('examination', 'manage');
        const parsed = updateIlpInputSchema.safeParse(body);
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
        const clusterId = lookupId(parsed.data.cluster_id);
        const lifeCycleId = lookupId(parsed.data.life_cycle_id);

        return this.db.transaction(async () => {
            const destination = await this.destination(destinationId, true);
            if (destination.status === 'batal') {
                validation({ status: refusedMessage('batal') });
            }
            const errors: Record<string, string> = {};
            const cluster = clusterId
                ? await this.db.one(
                      ilpClusterOptionSchema,
                      `select id, kode as code, nama as name
                       from sim_m_klaster
                       where tenant_id = $1 and id = $2 and aktif and deleted_at is null`,
                      [this.tenantId, clusterId],
                  )
                : undefined;
            if (!cluster) {
                errors.cluster_id = 'Pilih klaster ILP yang aktif dari daftar.';
            }
            const lifeCycle = lifeCycleId
                ? await this.db.one(
                      ilpLifeCycleOptionSchema,
                      `select id, klaster_id as cluster_id, kode as code, nama as name
                       from sim_m_siklus_hidup
                       where tenant_id = $1 and id = $2 and aktif and deleted_at is null`,
                      [this.tenantId, lifeCycleId],
                  )
                : undefined;
            if (!lifeCycle) {
                errors.life_cycle_id =
                    'Pilih siklus hidup yang aktif dari daftar.';
            }
            if (Object.keys(errors).length || !cluster || !lifeCycle) {
                validation(errors);
            }

            await this.db.execute(
                `update sim_tr_registrasi
                 set klaster_id = $1, siklus_hidup_id = $2, updated_at = $3
                 where tenant_id = $4 and id = $5 and deleted_at is null`,
                [
                    cluster.id,
                    lifeCycle.id,
                    nowSql(),
                    this.tenantId,
                    destination.visit_id,
                ],
            );

            return {
                data: await this.ilpForVisit({
                    cluster_id: cluster.id,
                    cluster_code: cluster.code,
                    cluster_name: cluster.name,
                    life_cycle_id: lifeCycle.id,
                    life_cycle_name: lifeCycle.name,
                }),
            };
        });
    }

    async updateCkg(
        destinationId: string,
        body: unknown,
    ): Promise<{ data: CkgSummary }> {
        this.workspace.guard('examination', 'manage');
        const parsed = updateCkgInputSchema.safeParse(body);
        if (!parsed.success) {
            validation({
                marked: 'Isian penanda CKG harus berupa nilai benar atau salah.',
            });
        }
        const marked = parsed.data.marked;

        return this.db.transaction(async () => {
            const destination = await this.destination(destinationId, true);
            if (destination.status === 'batal') {
                validation({ status: refusedMessage('batal') });
            }
            const stamp = nowSql();
            await this.db.execute(
                `update sim_tr_registrasi
                 set ckg_ditandai = $1,
                     ckg_ditandai_pada = $2,
                     ckg_ditandai_oleh_user_id = $3,
                     updated_at = $4
                 where tenant_id = $5 and id = $6 and deleted_at is null`,
                [
                    marked,
                    marked ? stamp : null,
                    marked ? this.workspace.userId : null,
                    stamp,
                    this.tenantId,
                    destination.visit_id,
                ],
            );
            const updated = await this.db.one(
                ckgSummarySchema,
                `select ckg_ditandai as marked, ${isoSql('ckg_ditandai_pada')} as marked_at
                 from sim_tr_registrasi
                 where tenant_id = $1 and id = $2`,
                [this.tenantId, destination.visit_id],
            );
            return {
                data: ckgSummarySchema.parse(
                    updated ?? { marked, marked_at: null },
                ),
            };
        });
    }

    async createObservation(
        destinationId: string,
        body: unknown,
    ): Promise<{ data: SidebarObservation }> {
        this.workspace.guard('examination', 'manage');
        const record = isRecord(body) ? body : {};
        const rawTitle = Reflect.get(record, 'title');
        const errors: Record<string, string> = {};
        let title = '';
        if (typeof rawTitle !== 'string' || rawTitle.trim() === '') {
            errors.title = 'Judul observasi wajib diisi.';
        } else {
            title = rawTitle.trim();
            if (title.length > 150) {
                errors.title = 'Judul observasi maksimal 150 karakter.';
            }
        }
        const parsed = createObservationInputSchema.safeParse({
            title,
            subjective: Reflect.get(record, 'subjective'),
            objective: Reflect.get(record, 'objective'),
            assessment: Reflect.get(record, 'assessment'),
            plan: Reflect.get(record, 'plan'),
        });
        if (!parsed.success && !errors.title) {
            for (const issue of parsed.error.issues) {
                errors[issue.path.join('.') || 'input'] =
                    'Isian ini tidak sah.';
            }
        }
        if (Object.keys(errors).length) validation(errors);

        const subjective = optionalText(Reflect.get(record, 'subjective'));
        const objective = optionalText(Reflect.get(record, 'objective'));
        const assessment = optionalText(Reflect.get(record, 'assessment'));
        const plan = optionalText(Reflect.get(record, 'plan'));

        return this.db.transaction(async () => {
            const destination = await this.destination(destinationId, true);
            const locked = recordLockedMessage(destination.status);
            if (locked) validation({ status: locked });

            const stamp = nowSql();
            let exam = await this.db.one(
                z.object({ id: z.string() }),
                `select id from sim_tr_pemeriksaan
                 where tenant_id = $1 and tujuan_id = $2 and deleted_at is null
                 for update`,
                [this.tenantId, destination.id],
            );
            if (!exam) {
                const examId = Bun.randomUUIDv7();
                await this.db.insert('sim_tr_pemeriksaan', {
                    id: examId,
                    tenant_id: this.tenantId,
                    tujuan_id: destination.id,
                    registrasi_id: destination.visit_id,
                    pasien_id: destination.patient_id,
                    panel_versions: '{}',
                    created_at: stamp,
                    updated_at: stamp,
                });
                exam = { id: examId };
            }

            const practitionerId = await practitionerOfUser(
                this.db,
                this.tenantId,
                this.workspace.userId,
            );
            const observationId = Bun.randomUUIDv7();
            await this.db.insert('sim_tr_pemeriksaan_observasi', {
                id: observationId,
                tenant_id: this.tenantId,
                pemeriksaan_id: exam.id,
                judul: title,
                dicatat_pada: stamp,
                subjektif: subjective,
                objektif: objective,
                asesmen: assessment,
                perencanaan: plan,
                dibuat_oleh_nakes_id: practitionerId,
                aktif: true,
                created_at: stamp,
                updated_at: stamp,
            });

            const created = await this.db.one(
                sidebarObservationSchema,
                `select o.id, 'observation' as kind, o.judul as title,
                        ${isoSql('o.dicatat_pada')} as recorded_at,
                        coalesce(np.name, u.name) as practitioner_name,
                        o.subjektif as subjective, o.objektif as objective,
                        o.asesmen as assessment, o.perencanaan as plan,
                        o.aktif as active
                 from sim_tr_pemeriksaan_observasi o
                 left join sim_m_nakes n on n.tenant_id = o.tenant_id and n.id = o.dibuat_oleh_nakes_id
                 left join parties np on np.tenant_id = n.tenant_id and np.id = n.party_id
                 left join users u on u.id = o.created_by_user_id
                 where o.tenant_id = $1 and o.id = $2`,
                [this.tenantId, observationId],
            );
            if (!created) abort(404, 'Not Found');
            return { data: created };
        });
    }
}
