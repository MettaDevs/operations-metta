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
import { readVisitLabSummaries } from '../../laboratory/order/lab-order.satusehat.ts';
import { PatientSharing } from '../../patient/patient-sharing/patient-sharing.service.ts';
import { publishVisitChanged } from '../../registration/visit/visit.events.ts';
import { visitVisibility } from '../../registration/visit/visit.service.ts';
import {
    destinationStatuses,
    recordLockedMessage,
} from '../queue/queue.statuses.ts';
import {
    computeGestationalAge,
    computeHplNaegele,
    computeKspr,
    computePreeclampsiaScreening,
    computePrePregnancyBmi,
    mapLabSummariesToAnc,
    suggestKunjunganKf,
} from './kia.kspr.ts';
import {
    bukuKiaChoices,
    kiaAncInputSchema,
    kiaAncSchema,
    kiaEpisodeCloseInputSchema,
    kiaEpisodeCloseReasons,
    kiaEpisodeInputSchema,
    kiaEpisodeSchema,
    kiaPncInputSchema,
    kiaPncSchema,
    kiaPractitionerChoiceSchema,
    kiaShowResponseSchema,
    kunjunganKChoices,
    kunjunganKfChoices,
    rhesusChoices,
    statusKekChoices,
    type KunjunganK,
    type KunjunganKfChoice,
    type RhesusChoice,
} from './kia.schema.ts';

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

function checkNumberRange(
    value: number | null | undefined,
    min: number,
    max: number,
    scale: number,
    field: string,
    label: string,
    errors: Errors,
): number | null {
    if (value === null || value === undefined) return null;
    if (!Number.isFinite(value) || value < min || value > max) {
        addError(errors, field, `Isi ${label} antara ${min} dan ${max}.`);
        return null;
    }
    const factor = 10 ** scale;
    return Math.round(value * factor) / factor;
}

function checkIntRange(
    value: number | null | undefined,
    min: number,
    max: number,
    field: string,
    label: string,
    errors: Errors,
): number | null {
    if (value === null || value === undefined) return null;
    if (!Number.isInteger(value) || value < min || value > max) {
        addError(
            errors,
            field,
            `Isi ${label} berupa angka bulat ${min}..${max}.`,
        );
        return null;
    }
    return value;
}

function uniqueStrings(
    items: readonly string[] | undefined,
    maxLen: number,
    field: string,
    errors: Errors,
): string[] {
    if (!items) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const [index, raw] of items.entries()) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        if (trimmed.length > maxLen) {
            addError(
                errors,
                `${field}.${index}`,
                `Paling panjang ${maxLen} karakter.`,
            );
            continue;
        }
        if (!seen.has(trimmed)) {
            seen.add(trimmed);
            out.push(trimmed);
        }
    }
    return out;
}

function parsePatientBloodType(raw: string | null): {
    bloodGroup: string | null;
    rhesus: RhesusChoice | null;
} {
    if (!raw) return { bloodGroup: null, rhesus: null };
    const cleaned = raw.trim().toUpperCase();
    const match = /^(AB|A|B|O)\s*([+-])?$/.exec(cleaned);
    if (!match) return { bloodGroup: null, rhesus: null };
    const bloodGroup = match[1] ?? null;
    const sign = match[2];
    const rhesus: RhesusChoice | null =
        sign === '+' ? 'positif' : sign === '-' ? 'negatif' : null;
    return { bloodGroup, rhesus };
}

function daysBetweenIsoDates(fromIso: string, toIso: string): number | null {
    const fromMs = Date.parse(`${fromIso}T00:00:00Z`);
    const toMs = Date.parse(`${toIso}T00:00:00Z`);
    if (Number.isNaN(fromMs) || Number.isNaN(toMs)) return null;
    return Math.floor((toMs - fromMs) / 86_400_000);
}

function suggestNextKunjunganK(ancCount: number): KunjunganK {
    const idx = Math.min(ancCount, kunjunganKChoices.length - 1);
    return kunjunganKChoices[idx] ?? 'K1';
}

const destinationRowSchema = z.object({
    id: z.string(),
    status: z.enum(destinationStatuses),
    nakes_id: z.string().nullable(),
    visit_id: z.string(),
    registration_number: z.string(),
    visit_date: z.string(),
    legal_entity_id: z.string(),
    operating_unit_id: z.string(),
    reg_height_cm: z.number().nullable(),
    reg_weight_kg: z.number().nullable(),
    patient_id: z.string(),
    patient_nrm: z.string(),
    patient_blood_type: z.string().nullable(),
    patient_name: z.string(),
    gender: z.string().nullable(),
    birth_date: z.string().nullable(),
    birth_place: z.string().nullable(),
    address: z.string().nullable(),
    nik: z.string().nullable(),
    nik_sensitivity: z.string().nullable(),
});
type DestinationRow = z.infer<typeof destinationRowSchema>;

const examinationRowSchema = z.object({
    id: z.string(),
    dokter_id: z.string().nullable(),
    perawat_id: z.string().nullable(),
    keluhan_utama: z.string().nullable(),
});

const physicalRowSchema = z.object({
    tinggi_badan: z.number().nullable(),
    berat_badan: z.number().nullable(),
    sistole: z.number().int().nullable(),
    diastole: z.number().int().nullable(),
    detak_nadi: z.number().int().nullable(),
    nafas: z.number().int().nullable(),
    suhu: z.number().nullable(),
});

const episodeSelectCols = `
    e.id, e.tenant_id, e.legal_entity_id, e.operating_unit_id,
    e.pasien_id, e.registrasi_id, e.pemeriksaan_id,
    e.dokter_id, e.asisten_bidan_id, e.perawat_id,
    e.kehamilan_ke, e.status, e.alasan_tutup,
    e.tanggal_mulai::text as tanggal_mulai,
    e.tanggal_selesai::text as tanggal_selesai,
    e.tanggal_bersalin::text as tanggal_bersalin,
    e.hpht::text as hpht, e.hpl::text as hpl,
    e.buku_kia, e.tgl_terima_buku_kia::text as tgl_terima_buku_kia,
    e.golongan_darah, e.rhesus,
    e.gravida, e.partus, e.abortus, e.anak_hidup,
    e.lahir_mati, e.lahir_kurang_bulan, e.jarak_kehamilan_bulan,
    e.tgl_persalinan_sebelumnya::text as tgl_persalinan_sebelumnya,
    e.cara_persalinan_terakhir, e.penolong_terakhir,
    e.status_tt_terakhir, e.riwayat_kb_terakhir,
    e.berat_sebelum_hamil::float8 as berat_sebelum_hamil,
    e.tinggi_badan::float8 as tinggi_badan,
    e.imt_pra_hamil::float8 as imt_pra_hamil,
    e.kategori_imt,
    e.target_kenaikan_bb_min::float8 as target_kenaikan_bb_min,
    e.target_kenaikan_bb_max::float8 as target_kenaikan_bb_max,
    e.suami_nama, e.suami_nik, e.suami_umur, e.suami_telp, e.suami_pekerjaan,
    e.rencana_penolong, e.rencana_tempat_lahir, e.rencana_pendamping,
    e.rencana_transportasi, e.rencana_pendonor, e.gol_darah_pendonor,
    e.p4k_stiker, e.ikut_kelas_ibu, e.nama_kader, e.posyandu,
    e.disabilitas, e.keterangan_disabilitas,
    e.riwayat_komplikasi, e.riwayat_penyakit_kronis, e.riwayat_penyakit_keluarga,
    e.perilaku_berisiko, e.sanitasi_layak,
    e.kspr_skor, e.kspr_kategori, e.kspr_warna, e.kspr_faktor,
    e.catatan, e.version
`;

const ancSelectCols = `
    a.id, a.kia_episode_id, a.registrasi_id, a.pemeriksaan_id, a.pasien_id,
    a.pemeriksa_nakes_id, np.name as pemeriksa_nakes_name,
    ${isoSql('a.tanggal_anc')} as tanggal_anc,
    a.kunjungan_k, a.trimester, a.usia_kehamilan_minggu, a.usia_kehamilan_hari,
    a.keluhan_utama, a.status_obstetri_ringkas,
    a.berat_badan::float8 as berat_badan,
    a.tinggi_badan::float8 as tinggi_badan,
    a.imt::float8 as imt,
    a.kenaikan_bb::float8 as kenaikan_bb,
    a.lila::float8 as lila,
    a.status_kek,
    a.sistole, a.diastole,
    a.map::float8 as map,
    a.nadi, a.nafas,
    a.suhu::float8 as suhu,
    a.tfu_cm::float8 as tfu_cm,
    a.konjungtiva_anemis, a.edema_tungkai, a.refleks_patella,
    a.jumlah_janin, a.djj, a.presentasi_janin, a.letak_janin, a.tbj_gram, a.janin,
    a.usg_dilakukan, a.usg_tanggal::text as usg_tanggal,
    a.usg_gs_mm::float8 as usg_gs_mm,
    a.usg_crl_mm::float8 as usg_crl_mm,
    a.usg_bpd_mm::float8 as usg_bpd_mm,
    a.usg_hc_mm::float8 as usg_hc_mm,
    a.usg_ac_mm::float8 as usg_ac_mm,
    a.usg_fl_mm::float8 as usg_fl_mm,
    a.usg_sdp_mm::float8 as usg_sdp_mm,
    a.usg_tbj_gram, a.usg_usia_gestasi_minggu,
    a.usg_hpl::text as usg_hpl,
    a.usg_plasenta, a.usg_kesimpulan,
    a.pe_risiko_sedang, a.pe_risiko_tinggi, a.pe_kesimpulan,
    a.tablet_fe_diberikan, a.tablet_fe_jumlah,
    a.status_imunisasi_tt, a.tt_diberikan_hari_ini, a.imunisasi_id,
    a.tema_konseling, a.materi_konseling, a.tatalaksana,
    a.lab_hb::float8 as lab_hb,
    a.lab_anemia, a.lab_golongan_darah, a.lab_rhesus, a.lab_proteinuria,
    a.lab_glukosa_sewaktu::float8 as lab_glukosa_sewaktu,
    a.lab_glukosa_puasa::float8 as lab_glukosa_puasa,
    a.lab_glukosa_2jpp::float8 as lab_glukosa_2jpp,
    a.lab_hiv, a.lab_sifilis, a.lab_hbsag, a.lab_tb, a.lab_malaria,
    a.lab_items,
    a.keadaan_tiba, a.keadaan_pulang,
    a.dirujuk, a.tujuan_rujukan, a.transportasi_rujukan, a.alasan_rujukan,
    a.tanggal_kontrol_berikutnya::text as tanggal_kontrol_berikutnya,
    a.informed_consent, a.catatan_consent, a.version
`;

const pncSelectCols = `
    p.id, p.kia_episode_id, p.registrasi_id, p.pemeriksaan_id, p.pasien_id,
    p.pemeriksa_nakes_id, np.name as pemeriksa_nakes_name,
    ${isoSql('p.tanggal_pnc')} as tanggal_pnc,
    p.tanggal_bersalin::text as tanggal_bersalin,
    p.hari_ke, p.kunjungan_kf,
    p.berat_badan::float8 as berat_badan,
    p.tinggi_badan::float8 as tinggi_badan,
    p.lila::float8 as lila,
    p.sistole, p.diastole, p.nadi, p.nafas,
    p.suhu::float8 as suhu,
    p.keadaan_umum, p.pendarahan_pervaginam, p.tfu_nifas, p.kontraksi_uteri,
    p.warna_lokia, p.bau_lokia, p.kondisi_perineum, p.luka_operasi,
    p.tanda_infeksi, p.payudara_asi, p.produksi_asi, p.bab, p.bak,
    p.komplikasi_nifas, p.vitamin_a_diberikan, p.vitamin_a_dosis,
    p.tablet_fe_diberikan, p.tablet_fe_jumlah,
    p.kb_pasca_salin, p.metode_kb, p.konseling, p.tatalaksana,
    p.keadaan_pulang, p.dirujuk, p.tujuan_rujukan,
    p.tanggal_kontrol_berikutnya::text as tanggal_kontrol_berikutnya,
    p.catatan, p.version
`;

export class KiaService {
    private readonly sharing: PatientSharing;

    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
    ) {
        this.sharing = new PatientSharing(db, workspace.tenantId);
    }

    private async destination(
        id: string,
        lock: boolean,
    ): Promise<DestinationRow> {
        const resolvedId = lookupId(id);
        if (!resolvedId) abort(404, 'Not Found');
        const bindings: Bind[] = [this.workspace.tenantId, resolvedId];
        const bind = (value: Bind) => {
            bindings.push(value);
            return `$${bindings.length}`;
        };
        const visitAllowed = visitVisibility(this.workspace, bind);
        const patientAllowed = await this.sharing.visible(this.workspace, bind);
        const found = await this.db.one(
            destinationRowSchema,
            `select d.id, d.status, d.nakes_id, r.id as visit_id,
                    r.no_reg as registration_number, r.tanggal::text as visit_date,
                    r.legal_entity_id, r.operating_unit_id,
                    r.tinggi_badan::float8 as reg_height_cm,
                    r.berat_badan::float8 as reg_weight_kg,
                    r.pasien_id as patient_id, k.nrm as patient_nrm,
                    k.golongan_darah as patient_blood_type,
                    p.name as patient_name, p.gender,
                    p.birth_date::text as birth_date, p.birth_place,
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
             where d.tenant_id = $1 and d.id = $2
               and d.deleted_at is null and r.deleted_at is null and k.deleted_at is null
               and ${visitAllowed} and ${patientAllowed}
             ${lock ? 'for update of d' : ''}`,
            bindings,
        );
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

    private async ensureExamination(
        destination: DestinationRow,
        stamp: string,
    ): Promise<string> {
        const existing = await this.db.one(
            z.object({ id: z.string() }),
            `select id from sim_tr_pemeriksaan
             where tenant_id = $1 and tujuan_id = $2 and deleted_at is null
             for update`,
            [this.workspace.tenantId, destination.id],
        );
        if (existing) return existing.id;
        const id = Bun.randomUUIDv7();
        await this.db.insert('sim_tr_pemeriksaan', {
            id,
            tenant_id: this.workspace.tenantId,
            tujuan_id: destination.id,
            registrasi_id: destination.visit_id,
            pasien_id: destination.patient_id,
            created_at: stamp,
            updated_at: stamp,
        });
        return id;
    }

    private async validPractitionerIds(
        ids: readonly (string | null)[],
    ): Promise<Set<string>> {
        const clean = [
            ...new Set(
                ids
                    .map((id) => (id ? lookupId(id) : null))
                    .filter((id): id is string => id !== null),
            ),
        ];
        if (!clean.length) return new Set();
        const rows = await this.db.rows(
            z.object({ id: z.string() }),
            `select id from sim_m_nakes
             where tenant_id = $1 and deleted_at is null and id = any($2::uuid[])`,
            [this.workspace.tenantId, `{${clean.join(',')}}`],
        );
        return new Set(rows.map((row) => row.id));
    }

    private async syncRegistrationKspr(
        visitId: string,
        kspr: { score: number; category: string; color: string } | null,
        stamp: string,
    ): Promise<void> {
        await this.db.execute(
            `update sim_tr_registrasi
             set kspr_skor = $1, kspr_status = $2, kspr_warna = $3, updated_at = $4
             where tenant_id = $5 and id = $6 and deleted_at is null`,
            [
                kspr?.score ?? null,
                kspr?.category ?? null,
                kspr?.color ?? null,
                stamp,
                this.workspace.tenantId,
                visitId,
            ],
        );
    }

    private async present(destination: DestinationRow) {
        const tenantId = this.workspace.tenantId;
        const legalEntityId = destination.legal_entity_id;

        const [fullIdentification, examination, episodes, practitioners] =
            await Promise.all([
                this.seesFullIdentification(),
                this.db.one(
                    examinationRowSchema,
                    `select id, dokter_id, perawat_id, keluhan_utama
                 from sim_tr_pemeriksaan
                 where tenant_id = $1 and tujuan_id = $2 and deleted_at is null`,
                    [tenantId, destination.id],
                ),
                this.db.rows(
                    kiaEpisodeSchema,
                    `select ${episodeSelectCols}
                 from sim_tr_kia_episode e
                 where e.tenant_id = $1 and e.legal_entity_id = $2
                   and e.pasien_id = $3 and e.deleted_at is null
                 order by (e.status = 'aktif') desc, e.kehamilan_ke desc, e.id desc`,
                    [tenantId, legalEntityId, destination.patient_id],
                ),
                this.db.rows(
                    kiaPractitionerChoiceSchema,
                    `select n.id, p.name, pr.kode as profession_code, pr.nama as profession_name
                 from sim_m_nakes n
                 join parties p on p.tenant_id = n.tenant_id and p.id = n.party_id
                 join sim_m_profesi pr on pr.tenant_id = n.tenant_id and pr.id = n.profesi_id
                 where n.tenant_id = $1 and n.deleted_at is null and n.aktif
                   and (pr.isi_tenaga_medis or pr.isi_perawat or pr.kode in ('dokter', 'perawat', 'bidan'))
                 order by p.name`,
                    [tenantId],
                ),
            ]);

        const activeEpisode =
            episodes.find((ep) => ep.status === 'aktif') ?? null;

        const [
            physical,
            currentAnc,
            currentPnc,
            ancHistory,
            pncHistory,
            labOrders,
        ] = await Promise.all([
            examination
                ? this.db.one(
                      physicalRowSchema,
                      `select tinggi_badan::float8 as tinggi_badan,
                                  berat_badan::float8 as berat_badan,
                                  sistole, diastole, detak_nadi, nafas,
                                  suhu::float8 as suhu
                           from sim_tr_pemeriksaan_fisik
                           where tenant_id = $1 and pemeriksaan_id = $2 and deleted_at is null`,
                      [tenantId, examination.id],
                  )
                : Promise.resolve(undefined),
            examination
                ? this.db.one(
                      kiaAncSchema,
                      `select ${ancSelectCols}
                           from sim_tr_kia_anc a
                           left join sim_m_nakes n on n.tenant_id = a.tenant_id and n.id = a.pemeriksa_nakes_id
                           left join parties np on np.tenant_id = n.tenant_id and np.id = n.party_id
                           where a.tenant_id = $1 and a.pemeriksaan_id = $2 and a.deleted_at is null`,
                      [tenantId, examination.id],
                  )
                : Promise.resolve(undefined),
            examination
                ? this.db.one(
                      kiaPncSchema,
                      `select ${pncSelectCols}
                           from sim_tr_kia_pnc p
                           left join sim_m_nakes n on n.tenant_id = p.tenant_id and n.id = p.pemeriksa_nakes_id
                           left join parties np on np.tenant_id = n.tenant_id and np.id = n.party_id
                           where p.tenant_id = $1 and p.pemeriksaan_id = $2 and p.deleted_at is null`,
                      [tenantId, examination.id],
                  )
                : Promise.resolve(undefined),
            activeEpisode
                ? this.db.rows(
                      kiaAncSchema,
                      `select ${ancSelectCols}
                           from sim_tr_kia_anc a
                           left join sim_m_nakes n on n.tenant_id = a.tenant_id and n.id = a.pemeriksa_nakes_id
                           left join parties np on np.tenant_id = n.tenant_id and np.id = n.party_id
                           where a.tenant_id = $1 and a.kia_episode_id = $2 and a.deleted_at is null
                           order by a.tanggal_anc desc, a.id desc`,
                      [tenantId, activeEpisode.id],
                  )
                : this.db.rows(
                      kiaAncSchema,
                      `select ${ancSelectCols}
                           from sim_tr_kia_anc a
                           left join sim_m_nakes n on n.tenant_id = a.tenant_id and n.id = a.pemeriksa_nakes_id
                           left join parties np on np.tenant_id = n.tenant_id and np.id = n.party_id
                           where a.tenant_id = $1 and a.legal_entity_id = $2
                             and a.pasien_id = $3 and a.deleted_at is null
                           order by a.tanggal_anc desc, a.id desc`,
                      [tenantId, legalEntityId, destination.patient_id],
                  ),
            this.db.rows(
                kiaPncSchema,
                `select ${pncSelectCols}
                     from sim_tr_kia_pnc p
                     left join sim_m_nakes n on n.tenant_id = p.tenant_id and n.id = p.pemeriksa_nakes_id
                     left join parties np on np.tenant_id = n.tenant_id and np.id = n.party_id
                     where p.tenant_id = $1 and p.legal_entity_id = $2
                       and p.pasien_id = $3 and p.deleted_at is null
                     order by p.tanggal_pnc desc, p.id desc`,
                [tenantId, legalEntityId, destination.patient_id],
            ),
            readVisitLabSummaries(this.db, tenantId, legalEntityId, {
                visitId: destination.visit_id,
                patientId: destination.patient_id,
                sinceDate:
                    activeEpisode?.hpht ?? activeEpisode?.tanggal_mulai ?? null,
            }),
        ]);

        const syncedLab = mapLabSummariesToAnc(labOrders);
        const parsedBlood = parsePatientBloodType(
            destination.patient_blood_type,
        );
        const deliveryEpisode =
            episodes.find((ep) => ep.tanggal_bersalin !== null) ?? null;
        let suggestedKf: KunjunganKfChoice | null = null;
        if (deliveryEpisode?.tanggal_bersalin) {
            const days = daysBetweenIsoDates(
                deliveryEpisode.tanggal_bersalin,
                destination.visit_date,
            );
            if (days !== null && days >= 0) {
                suggestedKf = suggestKunjunganKf(days);
            }
        }

        const maskedNik =
            destination.nik !== null &&
            destination.nik_sensitivity === 'sensitive' &&
            !fullIdentification
                ? maskNumber(destination.nik)
                : destination.nik;

        return kiaShowResponseSchema.parse({
            data: {
                patient: {
                    id: destination.patient_id,
                    nrm: destination.patient_nrm,
                    name: destination.patient_name,
                    gender: destination.gender,
                    birth_date: destination.birth_date,
                    birth_place: destination.birth_place,
                    blood_type: destination.patient_blood_type,
                    nik: maskedNik,
                    address: destination.address,
                },
                visit: {
                    id: destination.visit_id,
                    registration_number: destination.registration_number,
                    date: destination.visit_date,
                    destination_id: destination.id,
                    examination_id: examination?.id ?? null,
                    status: destination.status,
                },
                active_episode: activeEpisode,
                episodes,
                current_anc: currentAnc ?? null,
                anc_history: ancHistory,
                current_pnc: currentPnc ?? null,
                pnc_history: pncHistory,
                prefill: {
                    tinggi_badan:
                        physical?.tinggi_badan ??
                        destination.reg_height_cm ??
                        activeEpisode?.tinggi_badan ??
                        null,
                    berat_badan:
                        physical?.berat_badan ??
                        destination.reg_weight_kg ??
                        null,
                    sistole: physical?.sistole ?? null,
                    diastole: physical?.diastole ?? null,
                    nadi: physical?.detak_nadi ?? null,
                    nafas: physical?.nafas ?? null,
                    suhu: physical?.suhu ?? null,
                    keluhan_utama: examination?.keluhan_utama ?? null,
                    golongan_darah:
                        activeEpisode?.golongan_darah ?? parsedBlood.bloodGroup,
                    rhesus: activeEpisode?.rhesus ?? parsedBlood.rhesus,
                    pemeriksa_nakes_id:
                        examination?.dokter_id ??
                        examination?.perawat_id ??
                        destination.nakes_id ??
                        null,
                    suggested_kunjungan_k: suggestNextKunjunganK(
                        ancHistory.length,
                    ),
                    suggested_kunjungan_kf: suggestedKf,
                },
                lab_orders: labOrders,
                synced_lab: syncedLab,
                practitioners,
            },
        });
    }

    async show(destinationId: string) {
        this.workspace.guard('kia', 'read');
        const destination = await this.destination(destinationId, false);
        return this.present(destination);
    }

    private async prepareEpisodeValues(
        body: unknown,
        visitDate: string,
        defaultKehamilanKe: number,
    ) {
        const parsed = kiaEpisodeInputSchema.safeParse(body);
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
        const raw = parsed.data;
        const errors: Errors = {};

        const nakesIds = [
            raw.dokter_id?.trim() || null,
            raw.asisten_bidan_id?.trim() || null,
            raw.perawat_id?.trim() || null,
        ];
        const validNakes = await this.validPractitionerIds(nakesIds);

        const dokterId = raw.dokter_id?.trim() || null;
        if (dokterId !== null && !validNakes.has(dokterId)) {
            addError(errors, 'dokter_id', 'Pilih dokter dari daftar nakes.');
        }
        const asistenBidanId = raw.asisten_bidan_id?.trim() || null;
        if (asistenBidanId !== null && !validNakes.has(asistenBidanId)) {
            addError(
                errors,
                'asisten_bidan_id',
                'Pilih bidan dari daftar nakes.',
            );
        }
        const perawatId = raw.perawat_id?.trim() || null;
        if (perawatId !== null && !validNakes.has(perawatId)) {
            addError(errors, 'perawat_id', 'Pilih perawat dari daftar nakes.');
        }

        const kehamilanKe =
            checkIntRange(
                raw.kehamilan_ke ?? defaultKehamilanKe,
                1,
                99,
                'kehamilan_ke',
                'kehamilan ke',
                errors,
            ) ?? defaultKehamilanKe;

        const tanggalMulai =
            normalizeDate(raw.tanggal_mulai, 'tanggal_mulai', errors) ??
            visitDate;
        const tanggalBersalin = normalizeDate(
            raw.tanggal_bersalin,
            'tanggal_bersalin',
            errors,
        );
        const hpht = normalizeDate(raw.hpht, 'hpht', errors);
        const explicitHpl = normalizeDate(raw.hpl, 'hpl', errors);
        const hpl =
            explicitHpl ?? (hpht !== null ? computeHplNaegele(hpht) : null);

        const bukuKiaRaw = trimOrNull(raw.buku_kia, 20, 'buku_kia', errors);
        if (bukuKiaRaw !== null && !isOneOf(bukuKiaChoices, bukuKiaRaw)) {
            addError(errors, 'buku_kia', 'Pilih status buku KIA dari daftar.');
        }
        const tglTerimaBukuKia = normalizeDate(
            raw.tgl_terima_buku_kia,
            'tgl_terima_buku_kia',
            errors,
        );

        const golonganDarah = trimOrNull(
            raw.golongan_darah,
            5,
            'golongan_darah',
            errors,
        );
        const rhesusRaw = trimOrNull(raw.rhesus, 10, 'rhesus', errors);
        if (rhesusRaw !== null && !isOneOf(rhesusChoices, rhesusRaw)) {
            addError(errors, 'rhesus', 'Pilih rhesus positif atau negatif.');
        }

        const beratSebelumHamil = checkNumberRange(
            raw.berat_sebelum_hamil,
            10,
            400,
            2,
            'berat_sebelum_hamil',
            'berat badan sebelum hamil',
            errors,
        );
        const tinggiBadan = checkNumberRange(
            raw.tinggi_badan,
            50,
            250,
            2,
            'tinggi_badan',
            'tinggi badan',
            errors,
        );
        const bmiResult =
            beratSebelumHamil !== null && tinggiBadan !== null
                ? computePrePregnancyBmi(beratSebelumHamil, tinggiBadan)
                : null;

        const suamiUmur = checkIntRange(
            raw.suami_umur,
            10,
            150,
            'suami_umur',
            'umur suami',
            errors,
        );
        const perilakuBerisiko = uniqueStrings(
            raw.perilaku_berisiko,
            100,
            'perilaku_berisiko',
            errors,
        );
        const kspr = computeKspr(raw.kspr_faktor ?? []);

        const values = {
            dokter_id: dokterId,
            asisten_bidan_id: asistenBidanId,
            perawat_id: perawatId,
            kehamilan_ke: kehamilanKe,
            tanggal_mulai: tanggalMulai,
            tanggal_bersalin: tanggalBersalin,
            hpht,
            hpl,
            buku_kia: bukuKiaRaw,
            tgl_terima_buku_kia: tglTerimaBukuKia,
            golongan_darah: golonganDarah,
            rhesus: rhesusRaw,
            gravida: checkIntRange(
                raw.gravida,
                0,
                32767,
                'gravida',
                'gravida',
                errors,
            ),
            partus: checkIntRange(
                raw.partus,
                0,
                32767,
                'partus',
                'partus',
                errors,
            ),
            abortus: checkIntRange(
                raw.abortus,
                0,
                32767,
                'abortus',
                'abortus',
                errors,
            ),
            anak_hidup: checkIntRange(
                raw.anak_hidup,
                0,
                32767,
                'anak_hidup',
                'anak hidup',
                errors,
            ),
            lahir_mati: checkIntRange(
                raw.lahir_mati,
                0,
                32767,
                'lahir_mati',
                'lahir mati',
                errors,
            ),
            lahir_kurang_bulan: checkIntRange(
                raw.lahir_kurang_bulan,
                0,
                32767,
                'lahir_kurang_bulan',
                'lahir kurang bulan',
                errors,
            ),
            jarak_kehamilan_bulan: checkIntRange(
                raw.jarak_kehamilan_bulan,
                0,
                32767,
                'jarak_kehamilan_bulan',
                'jarak kehamilan',
                errors,
            ),
            tgl_persalinan_sebelumnya: normalizeDate(
                raw.tgl_persalinan_sebelumnya,
                'tgl_persalinan_sebelumnya',
                errors,
            ),
            cara_persalinan_terakhir: trimOrNull(
                raw.cara_persalinan_terakhir,
                80,
                'cara_persalinan_terakhir',
                errors,
            ),
            penolong_terakhir: trimOrNull(
                raw.penolong_terakhir,
                80,
                'penolong_terakhir',
                errors,
            ),
            status_tt_terakhir: trimOrNull(
                raw.status_tt_terakhir,
                20,
                'status_tt_terakhir',
                errors,
            ),
            riwayat_kb_terakhir: trimOrNull(
                raw.riwayat_kb_terakhir,
                100,
                'riwayat_kb_terakhir',
                errors,
            ),
            berat_sebelum_hamil: beratSebelumHamil,
            tinggi_badan: tinggiBadan,
            imt_pra_hamil: bmiResult?.bmi ?? null,
            kategori_imt: bmiResult?.category ?? null,
            target_kenaikan_bb_min: bmiResult?.targetGainMinKg ?? null,
            target_kenaikan_bb_max: bmiResult?.targetGainMaxKg ?? null,
            suami_nama: trimOrNull(raw.suami_nama, 150, 'suami_nama', errors),
            suami_nik: trimOrNull(raw.suami_nik, 20, 'suami_nik', errors),
            suami_umur: suamiUmur,
            suami_telp: trimOrNull(raw.suami_telp, 40, 'suami_telp', errors),
            suami_pekerjaan: trimOrNull(
                raw.suami_pekerjaan,
                100,
                'suami_pekerjaan',
                errors,
            ),
            rencana_penolong: trimOrNull(
                raw.rencana_penolong,
                80,
                'rencana_penolong',
                errors,
            ),
            rencana_tempat_lahir: trimOrNull(
                raw.rencana_tempat_lahir,
                120,
                'rencana_tempat_lahir',
                errors,
            ),
            rencana_pendamping: trimOrNull(
                raw.rencana_pendamping,
                100,
                'rencana_pendamping',
                errors,
            ),
            rencana_transportasi: trimOrNull(
                raw.rencana_transportasi,
                100,
                'rencana_transportasi',
                errors,
            ),
            rencana_pendonor: trimOrNull(
                raw.rencana_pendonor,
                150,
                'rencana_pendonor',
                errors,
            ),
            gol_darah_pendonor: trimOrNull(
                raw.gol_darah_pendonor,
                10,
                'gol_darah_pendonor',
                errors,
            ),
            p4k_stiker: raw.p4k_stiker ?? false,
            ikut_kelas_ibu: raw.ikut_kelas_ibu ?? false,
            nama_kader: trimOrNull(raw.nama_kader, 120, 'nama_kader', errors),
            posyandu: trimOrNull(raw.posyandu, 120, 'posyandu', errors),
            disabilitas: raw.disabilitas ?? false,
            keterangan_disabilitas: trimOrNull(
                raw.keterangan_disabilitas,
                2000,
                'keterangan_disabilitas',
                errors,
            ),
            riwayat_komplikasi: trimOrNull(
                raw.riwayat_komplikasi,
                2000,
                'riwayat_komplikasi',
                errors,
            ),
            riwayat_penyakit_kronis: trimOrNull(
                raw.riwayat_penyakit_kronis,
                2000,
                'riwayat_penyakit_kronis',
                errors,
            ),
            riwayat_penyakit_keluarga: trimOrNull(
                raw.riwayat_penyakit_keluarga,
                2000,
                'riwayat_penyakit_keluarga',
                errors,
            ),
            perilaku_berisiko: perilakuBerisiko,
            sanitasi_layak: raw.sanitasi_layak ?? {},
            kspr_skor: kspr.score,
            kspr_kategori: kspr.category,
            kspr_warna: kspr.color,
            kspr_faktor: kspr.validCodes,
            catatan: trimOrNull(raw.catatan, 2000, 'catatan', errors),
        };

        if (Object.keys(errors).length) validation(errors);

        return { values, kspr, version: raw.version };
    }

    private async insertEpisodeRow(
        destination: DestinationRow,
        examinationId: string,
        values: Awaited<
            ReturnType<KiaService['prepareEpisodeValues']>
        >['values'],
        stamp: string,
    ): Promise<void> {
        const tenantId = this.workspace.tenantId;
        const id = Bun.randomUUIDv7();
        await this.db.execute(
            `insert into sim_tr_kia_episode (
                id, tenant_id, legal_entity_id, operating_unit_id,
                pasien_id, registrasi_id, pemeriksaan_id,
                dokter_id, asisten_bidan_id, perawat_id,
                kehamilan_ke, status, tanggal_mulai, tanggal_bersalin,
                hpht, hpl, buku_kia, tgl_terima_buku_kia,
                golongan_darah, rhesus,
                gravida, partus, abortus, anak_hidup,
                lahir_mati, lahir_kurang_bulan, jarak_kehamilan_bulan,
                tgl_persalinan_sebelumnya, cara_persalinan_terakhir,
                penolong_terakhir, status_tt_terakhir, riwayat_kb_terakhir,
                berat_sebelum_hamil, tinggi_badan, imt_pra_hamil, kategori_imt,
                target_kenaikan_bb_min, target_kenaikan_bb_max,
                suami_nama, suami_nik, suami_umur, suami_telp, suami_pekerjaan,
                rencana_penolong, rencana_tempat_lahir, rencana_pendamping,
                rencana_transportasi, rencana_pendonor, gol_darah_pendonor,
                p4k_stiker, ikut_kelas_ibu, nama_kader, posyandu,
                disabilitas, keterangan_disabilitas,
                riwayat_komplikasi, riwayat_penyakit_kronis, riwayat_penyakit_keluarga,
                perilaku_berisiko, sanitasi_layak,
                kspr_skor, kspr_kategori, kspr_warna, kspr_faktor,
                catatan, created_at, updated_at
             ) values (
                $1, $2, $3, $4,
                $5, $6, $7,
                $8, $9, $10,
                $11, 'aktif', $12::date, $13::date,
                $14::date, $15::date, $16, $17::date,
                $18, $19,
                $20, $21, $22, $23,
                $24, $25, $26,
                $27::date, $28,
                $29, $30, $31,
                $32, $33, $34, $35,
                $36, $37,
                $38, $39, $40, $41, $42,
                $43, $44, $45,
                $46, $47, $48,
                $49, $50, $51, $52,
                $53, $54,
                $55, $56, $57,
                $58::text::jsonb, $59::text::jsonb,
                $60, $61, $62, $63::text::jsonb,
                $64, $65, $65
             )`,
            [
                id,
                tenantId,
                destination.legal_entity_id,
                destination.operating_unit_id,
                destination.patient_id,
                destination.visit_id,
                examinationId,
                values.dokter_id,
                values.asisten_bidan_id,
                values.perawat_id,
                values.kehamilan_ke,
                values.tanggal_mulai,
                values.tanggal_bersalin,
                values.hpht,
                values.hpl,
                values.buku_kia,
                values.tgl_terima_buku_kia,
                values.golongan_darah,
                values.rhesus,
                values.gravida,
                values.partus,
                values.abortus,
                values.anak_hidup,
                values.lahir_mati,
                values.lahir_kurang_bulan,
                values.jarak_kehamilan_bulan,
                values.tgl_persalinan_sebelumnya,
                values.cara_persalinan_terakhir,
                values.penolong_terakhir,
                values.status_tt_terakhir,
                values.riwayat_kb_terakhir,
                values.berat_sebelum_hamil,
                values.tinggi_badan,
                values.imt_pra_hamil,
                values.kategori_imt,
                values.target_kenaikan_bb_min,
                values.target_kenaikan_bb_max,
                values.suami_nama,
                values.suami_nik,
                values.suami_umur,
                values.suami_telp,
                values.suami_pekerjaan,
                values.rencana_penolong,
                values.rencana_tempat_lahir,
                values.rencana_pendamping,
                values.rencana_transportasi,
                values.rencana_pendonor,
                values.gol_darah_pendonor,
                values.p4k_stiker,
                values.ikut_kelas_ibu,
                values.nama_kader,
                values.posyandu,
                values.disabilitas,
                values.keterangan_disabilitas,
                values.riwayat_komplikasi,
                values.riwayat_penyakit_kronis,
                values.riwayat_penyakit_keluarga,
                JSON.stringify(values.perilaku_berisiko),
                JSON.stringify(values.sanitasi_layak),
                values.kspr_skor,
                values.kspr_kategori,
                values.kspr_warna,
                JSON.stringify(values.kspr_faktor),
                values.catatan,
                stamp,
            ],
        );
    }

    private async updateEpisodeRow(
        episodeId: string,
        values: Awaited<
            ReturnType<KiaService['prepareEpisodeValues']>
        >['values'],
        stamp: string,
    ): Promise<void> {
        await this.db.execute(
            `update sim_tr_kia_episode set
                dokter_id = $1, asisten_bidan_id = $2, perawat_id = $3,
                kehamilan_ke = $4, tanggal_mulai = $5::date, tanggal_bersalin = $6::date,
                hpht = $7::date, hpl = $8::date, buku_kia = $9, tgl_terima_buku_kia = $10::date,
                golongan_darah = $11, rhesus = $12,
                gravida = $13, partus = $14, abortus = $15, anak_hidup = $16,
                lahir_mati = $17, lahir_kurang_bulan = $18, jarak_kehamilan_bulan = $19,
                tgl_persalinan_sebelumnya = $20::date, cara_persalinan_terakhir = $21,
                penolong_terakhir = $22, status_tt_terakhir = $23, riwayat_kb_terakhir = $24,
                berat_sebelum_hamil = $25, tinggi_badan = $26, imt_pra_hamil = $27, kategori_imt = $28,
                target_kenaikan_bb_min = $29, target_kenaikan_bb_max = $30,
                suami_nama = $31, suami_nik = $32, suami_umur = $33, suami_telp = $34, suami_pekerjaan = $35,
                rencana_penolong = $36, rencana_tempat_lahir = $37, rencana_pendamping = $38,
                rencana_transportasi = $39, rencana_pendonor = $40, gol_darah_pendonor = $41,
                p4k_stiker = $42, ikut_kelas_ibu = $43, nama_kader = $44, posyandu = $45,
                disabilitas = $46, keterangan_disabilitas = $47,
                riwayat_komplikasi = $48, riwayat_penyakit_kronis = $49, riwayat_penyakit_keluarga = $50,
                perilaku_berisiko = $51::text::jsonb, sanitasi_layak = $52::text::jsonb,
                kspr_skor = $53, kspr_kategori = $54, kspr_warna = $55, kspr_faktor = $56::text::jsonb,
                catatan = $57, updated_at = $58
             where tenant_id = $59 and id = $60`,
            [
                values.dokter_id,
                values.asisten_bidan_id,
                values.perawat_id,
                values.kehamilan_ke,
                values.tanggal_mulai,
                values.tanggal_bersalin,
                values.hpht,
                values.hpl,
                values.buku_kia,
                values.tgl_terima_buku_kia,
                values.golongan_darah,
                values.rhesus,
                values.gravida,
                values.partus,
                values.abortus,
                values.anak_hidup,
                values.lahir_mati,
                values.lahir_kurang_bulan,
                values.jarak_kehamilan_bulan,
                values.tgl_persalinan_sebelumnya,
                values.cara_persalinan_terakhir,
                values.penolong_terakhir,
                values.status_tt_terakhir,
                values.riwayat_kb_terakhir,
                values.berat_sebelum_hamil,
                values.tinggi_badan,
                values.imt_pra_hamil,
                values.kategori_imt,
                values.target_kenaikan_bb_min,
                values.target_kenaikan_bb_max,
                values.suami_nama,
                values.suami_nik,
                values.suami_umur,
                values.suami_telp,
                values.suami_pekerjaan,
                values.rencana_penolong,
                values.rencana_tempat_lahir,
                values.rencana_pendamping,
                values.rencana_transportasi,
                values.rencana_pendonor,
                values.gol_darah_pendonor,
                values.p4k_stiker,
                values.ikut_kelas_ibu,
                values.nama_kader,
                values.posyandu,
                values.disabilitas,
                values.keterangan_disabilitas,
                values.riwayat_komplikasi,
                values.riwayat_penyakit_kronis,
                values.riwayat_penyakit_keluarga,
                JSON.stringify(values.perilaku_berisiko),
                JSON.stringify(values.sanitasi_layak),
                values.kspr_skor,
                values.kspr_kategori,
                values.kspr_warna,
                JSON.stringify(values.kspr_faktor),
                values.catatan,
                stamp,
                this.workspace.tenantId,
                episodeId,
            ],
        );
    }

    async saveEpisode(destinationId: string, body: unknown) {
        this.workspace.guard('kia', 'manage');
        await this.db.transaction(async () => {
            const destination = await this.destination(destinationId, true);
            const locked = recordLockedMessage(destination.status);
            if (locked) validation({ status: locked });

            const tenantId = this.workspace.tenantId;
            const stamp = nowSql();
            const examinationId = await this.ensureExamination(
                destination,
                stamp,
            );

            const [existingActive, maxRow] = await Promise.all([
                this.db.one(
                    z.object({
                        id: z.string(),
                        kehamilan_ke: z.number().int(),
                        version: z.number().int(),
                    }),
                    `select id, kehamilan_ke, version from sim_tr_kia_episode
                     where tenant_id = $1 and legal_entity_id = $2
                       and pasien_id = $3 and status = 'aktif' and deleted_at is null
                     for update`,
                    [
                        tenantId,
                        destination.legal_entity_id,
                        destination.patient_id,
                    ],
                ),
                this.db.one(
                    z.object({ max_ke: z.number().int() }),
                    `select coalesce(max(kehamilan_ke), 0)::int as max_ke
                     from sim_tr_kia_episode
                     where tenant_id = $1 and legal_entity_id = $2
                       and pasien_id = $3 and deleted_at is null`,
                    [
                        tenantId,
                        destination.legal_entity_id,
                        destination.patient_id,
                    ],
                ),
            ]);

            const defaultKehamilanKe = existingActive
                ? existingActive.kehamilan_ke
                : (maxRow?.max_ke ?? 0) + 1;

            const prepared = await this.prepareEpisodeValues(
                body,
                destination.visit_date,
                defaultKehamilanKe,
            );

            if (existingActive) {
                if (
                    prepared.version !== undefined &&
                    prepared.version !== null &&
                    prepared.version !== existingActive.version
                ) {
                    coded(409, 'stale_version', staleMessage);
                }
                await this.updateEpisodeRow(
                    existingActive.id,
                    prepared.values,
                    stamp,
                );
            } else {
                await this.insertEpisodeRow(
                    destination,
                    examinationId,
                    prepared.values,
                    stamp,
                );
            }

            await this.syncRegistrationKspr(
                destination.visit_id,
                prepared.kspr,
                stamp,
            );
            await publishVisitChanged(this.db, tenantId, destination.visit_id);
        });

        return this.present(await this.destination(destinationId, false));
    }

    async startNewEpisode(destinationId: string, body: unknown) {
        this.workspace.guard('kia', 'manage');
        await this.db.transaction(async () => {
            const destination = await this.destination(destinationId, true);
            const locked = recordLockedMessage(destination.status);
            if (locked) validation({ status: locked });

            const tenantId = this.workspace.tenantId;
            const stamp = nowSql();
            const examinationId = await this.ensureExamination(
                destination,
                stamp,
            );

            const [existingActive, maxRow] = await Promise.all([
                this.db.one(
                    z.object({ id: z.string() }),
                    `select id from sim_tr_kia_episode
                     where tenant_id = $1 and legal_entity_id = $2
                       and pasien_id = $3 and status = 'aktif' and deleted_at is null
                     for update`,
                    [
                        tenantId,
                        destination.legal_entity_id,
                        destination.patient_id,
                    ],
                ),
                this.db.one(
                    z.object({ max_ke: z.number().int() }),
                    `select coalesce(max(kehamilan_ke), 0)::int as max_ke
                     from sim_tr_kia_episode
                     where tenant_id = $1 and legal_entity_id = $2
                       and pasien_id = $3 and deleted_at is null`,
                    [
                        tenantId,
                        destination.legal_entity_id,
                        destination.patient_id,
                    ],
                ),
            ]);

            if (existingActive) {
                validation({
                    status: 'Tutup siklus kehamilan aktif terlebih dahulu sebelum memulai kehamilan baru.',
                });
            }

            const defaultKehamilanKe = (maxRow?.max_ke ?? 0) + 1;
            const prepared = await this.prepareEpisodeValues(
                body,
                destination.visit_date,
                defaultKehamilanKe,
            );

            await this.insertEpisodeRow(
                destination,
                examinationId,
                prepared.values,
                stamp,
            );
            await this.syncRegistrationKspr(
                destination.visit_id,
                prepared.kspr,
                stamp,
            );
            await publishVisitChanged(this.db, tenantId, destination.visit_id);
        });

        return this.present(await this.destination(destinationId, false));
    }

    async closeEpisode(destinationId: string, body: unknown) {
        this.workspace.guard('kia', 'manage');
        const parsed = kiaEpisodeCloseInputSchema.safeParse(body);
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
        const raw = parsed.data;
        const errors: Errors = {};
        const reason = raw.alasan_tutup.trim();
        if (!isOneOf(kiaEpisodeCloseReasons, reason)) {
            addError(
                errors,
                'alasan_tutup',
                'Pilih alasan penutupan siklus kehamilan.',
            );
        }
        const tanggalSelesai = normalizeDate(
            raw.tanggal_selesai,
            'tanggal_selesai',
            errors,
        );
        const tanggalBersalin = normalizeDate(
            raw.tanggal_bersalin,
            'tanggal_bersalin',
            errors,
        );
        const catatan = trimOrNull(raw.catatan, 2000, 'catatan', errors);
        if (Object.keys(errors).length) validation(errors);

        await this.db.transaction(async () => {
            const destination = await this.destination(destinationId, true);
            const locked = recordLockedMessage(destination.status);
            if (locked) validation({ status: locked });

            const tenantId = this.workspace.tenantId;
            const active = await this.db.one(
                z.object({
                    id: z.string(),
                    version: z.number().int(),
                    tanggal_bersalin: z.string().nullable(),
                    catatan: z.string().nullable(),
                }),
                `select id, version, tanggal_bersalin::text as tanggal_bersalin, catatan
                 from sim_tr_kia_episode
                 where tenant_id = $1 and legal_entity_id = $2
                   and pasien_id = $3 and status = 'aktif' and deleted_at is null
                 for update`,
                [tenantId, destination.legal_entity_id, destination.patient_id],
            );
            if (!active) {
                validation({
                    episode: 'Tidak ada siklus kehamilan aktif untuk ditutup.',
                });
            }
            if (
                raw.version !== undefined &&
                raw.version !== null &&
                raw.version !== active.version
            ) {
                coded(409, 'stale_version', staleMessage);
            }

            const stamp = nowSql();
            const nextStatus = reason === 'batal' ? 'batal' : 'selesai';
            const endDate = tanggalSelesai ?? destination.visit_date;
            const deliveryDate = tanggalBersalin ?? active.tanggal_bersalin;
            const mergedNote = catatan ?? active.catatan;

            await this.db.execute(
                `update sim_tr_kia_episode
                 set status = $1, alasan_tutup = $2, tanggal_selesai = $3::date,
                     tanggal_bersalin = $4::date, catatan = $5, updated_at = $6
                 where tenant_id = $7 and id = $8`,
                [
                    nextStatus,
                    reason,
                    endDate,
                    deliveryDate,
                    mergedNote,
                    stamp,
                    tenantId,
                    active.id,
                ],
            );

            if (nextStatus === 'batal') {
                await this.syncRegistrationKspr(
                    destination.visit_id,
                    null,
                    stamp,
                );
            }
            await publishVisitChanged(this.db, tenantId, destination.visit_id);
        });

        return this.present(await this.destination(destinationId, false));
    }

    async saveAnc(destinationId: string, body: unknown) {
        this.workspace.guard('kia', 'manage');
        const parsed = kiaAncInputSchema.safeParse(body);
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
        const raw = parsed.data;

        await this.db.transaction(async () => {
            const destination = await this.destination(destinationId, true);
            const locked = recordLockedMessage(destination.status);
            if (locked) validation({ status: locked });

            const tenantId = this.workspace.tenantId;
            const legalEntityId = destination.legal_entity_id;
            const stamp = nowSql();
            const examinationId = await this.ensureExamination(
                destination,
                stamp,
            );

            const requestedEpisodeId = raw.kia_episode_id?.trim() || null;
            const episode = requestedEpisodeId
                ? lookupId(requestedEpisodeId)
                    ? await this.db.one(
                          kiaEpisodeSchema,
                          `select ${episodeSelectCols}
                           from sim_tr_kia_episode e
                           where e.tenant_id = $1 and e.legal_entity_id = $2
                             and e.pasien_id = $3 and e.id = $4 and e.deleted_at is null
                           for update`,
                          [
                              tenantId,
                              legalEntityId,
                              destination.patient_id,
                              requestedEpisodeId,
                          ],
                      )
                    : undefined
                : await this.db.one(
                      kiaEpisodeSchema,
                      `select ${episodeSelectCols}
                       from sim_tr_kia_episode e
                       where e.tenant_id = $1 and e.legal_entity_id = $2
                         and e.pasien_id = $3 and e.status = 'aktif' and e.deleted_at is null
                       for update`,
                      [tenantId, legalEntityId, destination.patient_id],
                  );

            if (!episode) {
                validation({
                    kia_episode_id:
                        'Catat Data Dasar Ibu Hamil terlebih dahulu sebelum mengisi kunjungan ANC.',
                });
            }

            const existingAnc = await this.db.one(
                z.object({ id: z.string(), version: z.number().int() }),
                `select id, version from sim_tr_kia_anc
                 where tenant_id = $1 and pemeriksaan_id = $2 and deleted_at is null
                 for update`,
                [tenantId, examinationId],
            );
            if (
                existingAnc &&
                raw.version !== undefined &&
                raw.version !== null &&
                raw.version !== existingAnc.version
            ) {
                coded(409, 'stale_version', staleMessage);
            }

            const errors: Errors = {};
            const kunjunganK = raw.kunjungan_k.trim();
            if (!isOneOf(kunjunganKChoices, kunjunganK)) {
                addError(errors, 'kunjungan_k', 'Pilih kunjungan ANC (K1-K6).');
            }

            const tanggalAnc =
                normalizeTimestamp(raw.tanggal_anc, 'tanggal_anc', errors) ??
                `${destination.visit_date} ${stamp.slice(11)}`;
            const ancDateIso = tanggalAnc.slice(0, 10);

            const pemeriksaNakesId = raw.pemeriksa_nakes_id?.trim() || null;
            const validNakes = await this.validPractitionerIds([
                pemeriksaNakesId,
            ]);
            if (
                pemeriksaNakesId !== null &&
                !validNakes.has(pemeriksaNakesId)
            ) {
                addError(
                    errors,
                    'pemeriksa_nakes_id',
                    'Pilih tenaga kesehatan pemeriksa dari daftar.',
                );
            }

            const imunisasiId = raw.imunisasi_id?.trim() || null;
            if (imunisasiId !== null) {
                const validImm = lookupId(imunisasiId)
                    ? await this.db.one(
                          z.object({ id: z.string() }),
                          `select id from sim_tr_imunisasi
                           where tenant_id = $1 and pasien_id = $2 and id = $3 and deleted_at is null`,
                          [tenantId, destination.patient_id, imunisasiId],
                      )
                    : undefined;
                if (!validImm) {
                    addError(
                        errors,
                        'imunisasi_id',
                        'Data imunisasi tidak ditemukan untuk pasien ini.',
                    );
                }
            }

            const ga = episode.hpht
                ? computeGestationalAge(episode.hpht, ancDateIso)
                : null;
            const trimester = checkIntRange(
                raw.trimester ?? ga?.trimester ?? null,
                1,
                3,
                'trimester',
                'trimester',
                errors,
            );
            const usiaKehamilanMinggu = checkIntRange(
                raw.usia_kehamilan_minggu ?? ga?.weeks ?? null,
                0,
                50,
                'usia_kehamilan_minggu',
                'usia kehamilan (minggu)',
                errors,
            );
            const usiaKehamilanHari = checkIntRange(
                raw.usia_kehamilan_hari ?? ga?.days ?? null,
                0,
                6,
                'usia_kehamilan_hari',
                'usia kehamilan (hari)',
                errors,
            );

            const beratBadan = checkNumberRange(
                raw.berat_badan,
                10,
                400,
                2,
                'berat_badan',
                'berat badan',
                errors,
            );
            const tinggiBadan = checkNumberRange(
                raw.tinggi_badan ?? episode.tinggi_badan,
                50,
                250,
                2,
                'tinggi_badan',
                'tinggi badan',
                errors,
            );
            const imt =
                beratBadan !== null && tinggiBadan !== null
                    ? Math.round(
                          (beratBadan / (tinggiBadan / 100) ** 2) * 100,
                      ) / 100
                    : null;
            const kenaikanBb =
                raw.kenaikan_bb !== undefined
                    ? checkNumberRange(
                          raw.kenaikan_bb,
                          -50,
                          100,
                          2,
                          'kenaikan_bb',
                          'kenaikan berat badan',
                          errors,
                      )
                    : beratBadan !== null &&
                        episode.berat_sebelum_hamil !== null
                      ? Math.round(
                            (beratBadan - episode.berat_sebelum_hamil) * 100,
                        ) / 100
                      : null;

            const lila = checkNumberRange(
                raw.lila,
                5,
                100,
                2,
                'lila',
                'LILA',
                errors,
            );
            const statusKekRaw = trimOrNull(
                raw.status_kek,
                20,
                'status_kek',
                errors,
            );
            if (
                statusKekRaw !== null &&
                !isOneOf(statusKekChoices, statusKekRaw)
            ) {
                addError(errors, 'status_kek', 'Pilih status KEK atau Normal.');
            }
            const statusKek =
                statusKekRaw ??
                (lila !== null ? (lila < 23.5 ? 'KEK' : 'Normal') : null);

            const sistole = checkIntRange(
                raw.sistole,
                40,
                350,
                'sistole',
                'sistole',
                errors,
            );
            const diastole = checkIntRange(
                raw.diastole,
                20,
                250,
                'diastole',
                'diastole',
                errors,
            );
            const map =
                raw.map !== undefined
                    ? checkNumberRange(
                          raw.map,
                          20,
                          300,
                          2,
                          'map',
                          'MAP',
                          errors,
                      )
                    : sistole !== null && diastole !== null
                      ? Math.round(((sistole + 2 * diastole) / 3) * 100) / 100
                      : null;

            const nadi = checkIntRange(
                raw.nadi,
                20,
                300,
                'nadi',
                'nadi',
                errors,
            );
            const nafas = checkIntRange(
                raw.nafas,
                5,
                120,
                'nafas',
                'frekuensi nafas',
                errors,
            );
            const suhu = checkNumberRange(
                raw.suhu,
                25,
                45,
                1,
                'suhu',
                'suhu tubuh',
                errors,
            );
            const tfuCm = checkNumberRange(
                raw.tfu_cm,
                0,
                80,
                2,
                'tfu_cm',
                'TFU',
                errors,
            );

            const jumlahJanin =
                checkIntRange(
                    raw.jumlah_janin ?? 1,
                    1,
                    10,
                    'jumlah_janin',
                    'jumlah janin',
                    errors,
                ) ?? 1;
            const djj = checkIntRange(
                raw.djj,
                40,
                300,
                'djj',
                'denyut jantung janin',
                errors,
            );
            const tbjGram = checkIntRange(
                raw.tbj_gram,
                0,
                10000,
                'tbj_gram',
                'TBJ',
                errors,
            );
            const janin = (raw.janin ?? []).slice(0, 10);

            const usgDilakukan = raw.usg_dilakukan ?? false;
            const usgTanggal = normalizeDate(
                raw.usg_tanggal,
                'usg_tanggal',
                errors,
            );
            const usgHpl = normalizeDate(raw.usg_hpl, 'usg_hpl', errors);

            const peModerate = uniqueStrings(
                raw.pe_risiko_sedang,
                120,
                'pe_risiko_sedang',
                errors,
            );
            const peHigh = uniqueStrings(
                raw.pe_risiko_tinggi,
                120,
                'pe_risiko_tinggi',
                errors,
            );
            const peKesimpulan = computePreeclampsiaScreening(
                peModerate,
                peHigh,
            );

            const temaKonseling = uniqueStrings(
                raw.tema_konseling,
                120,
                'tema_konseling',
                errors,
            );

            const labOrders = await readVisitLabSummaries(
                this.db,
                tenantId,
                legalEntityId,
                {
                    visitId: destination.visit_id,
                    patientId: destination.patient_id,
                    sinceDate: episode.hpht ?? episode.tanggal_mulai,
                },
            );
            const syncedLab = mapLabSummariesToAnc(labOrders);

            const labHb =
                checkNumberRange(
                    raw.lab_hb,
                    0,
                    30,
                    2,
                    'lab_hb',
                    'Hb',
                    errors,
                ) ?? syncedLab.lab_hb;
            const labAnemia =
                trimOrNull(raw.lab_anemia, 30, 'lab_anemia', errors) ??
                (labHb !== null
                    ? labHb < 11.0
                        ? 'Anemia'
                        : 'Tidak Anemia'
                    : syncedLab.lab_anemia);
            const labGolonganDarah =
                trimOrNull(
                    raw.lab_golongan_darah,
                    10,
                    'lab_golongan_darah',
                    errors,
                ) ?? syncedLab.lab_golongan_darah;
            const labRhesus =
                trimOrNull(raw.lab_rhesus, 15, 'lab_rhesus', errors) ??
                syncedLab.lab_rhesus;
            const labProteinuria =
                trimOrNull(
                    raw.lab_proteinuria,
                    20,
                    'lab_proteinuria',
                    errors,
                ) ?? syncedLab.lab_proteinuria;
            const labGlukosaSewaktu =
                checkNumberRange(
                    raw.lab_glukosa_sewaktu,
                    0,
                    2000,
                    2,
                    'lab_glukosa_sewaktu',
                    'glukosa sewaktu',
                    errors,
                ) ?? syncedLab.lab_glukosa_sewaktu;
            const labGlukosaPuasa =
                checkNumberRange(
                    raw.lab_glukosa_puasa,
                    0,
                    2000,
                    2,
                    'lab_glukosa_puasa',
                    'glukosa puasa',
                    errors,
                ) ?? syncedLab.lab_glukosa_puasa;
            const labGlukosa2jpp =
                checkNumberRange(
                    raw.lab_glukosa_2jpp,
                    0,
                    2000,
                    2,
                    'lab_glukosa_2jpp',
                    'glukosa 2 jam PP',
                    errors,
                ) ?? syncedLab.lab_glukosa_2jpp;
            const labHiv =
                trimOrNull(raw.lab_hiv, 20, 'lab_hiv', errors) ??
                syncedLab.lab_hiv;
            const labSifilis =
                trimOrNull(raw.lab_sifilis, 20, 'lab_sifilis', errors) ??
                syncedLab.lab_sifilis;
            const labHbsag =
                trimOrNull(raw.lab_hbsag, 20, 'lab_hbsag', errors) ??
                syncedLab.lab_hbsag;
            const labTb =
                trimOrNull(raw.lab_tb, 20, 'lab_tb', errors) ??
                syncedLab.lab_tb;
            const labMalaria =
                trimOrNull(raw.lab_malaria, 20, 'lab_malaria', errors) ??
                syncedLab.lab_malaria;
            const labItems =
                raw.lab_items && raw.lab_items.length > 0
                    ? raw.lab_items
                    : syncedLab.lab_items;

            const tanggalKontrolBerikutnya = normalizeDate(
                raw.tanggal_kontrol_berikutnya,
                'tanggal_kontrol_berikutnya',
                errors,
            );

            const payload = {
                kia_episode_id: episode.id,
                pemeriksa_nakes_id: pemeriksaNakesId,
                tanggal_anc: tanggalAnc,
                kunjungan_k: kunjunganK,
                trimester,
                usia_kehamilan_minggu: usiaKehamilanMinggu,
                usia_kehamilan_hari: usiaKehamilanHari,
                keluhan_utama: trimOrNull(
                    raw.keluhan_utama,
                    2000,
                    'keluhan_utama',
                    errors,
                ),
                status_obstetri_ringkas: trimOrNull(
                    raw.status_obstetri_ringkas,
                    60,
                    'status_obstetri_ringkas',
                    errors,
                ),
                berat_badan: beratBadan,
                tinggi_badan: tinggiBadan,
                imt,
                kenaikan_bb: kenaikanBb,
                lila,
                status_kek: statusKek,
                sistole,
                diastole,
                map,
                nadi,
                nafas,
                suhu,
                tfu_cm: tfuCm,
                konjungtiva_anemis: raw.konjungtiva_anemis ?? false,
                edema_tungkai: raw.edema_tungkai ?? false,
                refleks_patella: trimOrNull(
                    raw.refleks_patella,
                    30,
                    'refleks_patella',
                    errors,
                ),
                jumlah_janin: jumlahJanin,
                djj,
                presentasi_janin: trimOrNull(
                    raw.presentasi_janin,
                    40,
                    'presentasi_janin',
                    errors,
                ),
                letak_janin: trimOrNull(
                    raw.letak_janin,
                    40,
                    'letak_janin',
                    errors,
                ),
                tbj_gram: tbjGram,
                janin,
                usg_dilakukan: usgDilakukan,
                usg_tanggal: usgTanggal,
                usg_gs_mm: checkNumberRange(
                    raw.usg_gs_mm,
                    0,
                    9999,
                    2,
                    'usg_gs_mm',
                    'USG GS',
                    errors,
                ),
                usg_crl_mm: checkNumberRange(
                    raw.usg_crl_mm,
                    0,
                    9999,
                    2,
                    'usg_crl_mm',
                    'USG CRL',
                    errors,
                ),
                usg_bpd_mm: checkNumberRange(
                    raw.usg_bpd_mm,
                    0,
                    9999,
                    2,
                    'usg_bpd_mm',
                    'USG BPD',
                    errors,
                ),
                usg_hc_mm: checkNumberRange(
                    raw.usg_hc_mm,
                    0,
                    9999,
                    2,
                    'usg_hc_mm',
                    'USG HC',
                    errors,
                ),
                usg_ac_mm: checkNumberRange(
                    raw.usg_ac_mm,
                    0,
                    9999,
                    2,
                    'usg_ac_mm',
                    'USG AC',
                    errors,
                ),
                usg_fl_mm: checkNumberRange(
                    raw.usg_fl_mm,
                    0,
                    9999,
                    2,
                    'usg_fl_mm',
                    'USG FL',
                    errors,
                ),
                usg_sdp_mm: checkNumberRange(
                    raw.usg_sdp_mm,
                    0,
                    9999,
                    2,
                    'usg_sdp_mm',
                    'USG SDP',
                    errors,
                ),
                usg_tbj_gram: checkIntRange(
                    raw.usg_tbj_gram,
                    0,
                    10000,
                    'usg_tbj_gram',
                    'USG TBJ',
                    errors,
                ),
                usg_usia_gestasi_minggu: checkIntRange(
                    raw.usg_usia_gestasi_minggu,
                    0,
                    50,
                    'usg_usia_gestasi_minggu',
                    'usia gestasi USG',
                    errors,
                ),
                usg_hpl: usgHpl,
                usg_plasenta: trimOrNull(
                    raw.usg_plasenta,
                    80,
                    'usg_plasenta',
                    errors,
                ),
                usg_kesimpulan: trimOrNull(
                    raw.usg_kesimpulan,
                    2000,
                    'usg_kesimpulan',
                    errors,
                ),
                pe_risiko_sedang: peModerate,
                pe_risiko_tinggi: peHigh,
                pe_kesimpulan: peKesimpulan,
                tablet_fe_diberikan: raw.tablet_fe_diberikan ?? false,
                tablet_fe_jumlah: checkIntRange(
                    raw.tablet_fe_jumlah,
                    0,
                    365,
                    'tablet_fe_jumlah',
                    'jumlah tablet Fe',
                    errors,
                ),
                status_imunisasi_tt: trimOrNull(
                    raw.status_imunisasi_tt,
                    20,
                    'status_imunisasi_tt',
                    errors,
                ),
                tt_diberikan_hari_ini: raw.tt_diberikan_hari_ini ?? false,
                imunisasi_id: imunisasiId,
                tema_konseling: temaKonseling,
                materi_konseling: trimOrNull(
                    raw.materi_konseling,
                    2000,
                    'materi_konseling',
                    errors,
                ),
                tatalaksana: trimOrNull(
                    raw.tatalaksana,
                    2000,
                    'tatalaksana',
                    errors,
                ),
                lab_hb: labHb,
                lab_anemia: labAnemia,
                lab_golongan_darah: labGolonganDarah,
                lab_rhesus: labRhesus,
                lab_proteinuria: labProteinuria,
                lab_glukosa_sewaktu: labGlukosaSewaktu,
                lab_glukosa_puasa: labGlukosaPuasa,
                lab_glukosa_2jpp: labGlukosa2jpp,
                lab_hiv: labHiv,
                lab_sifilis: labSifilis,
                lab_hbsag: labHbsag,
                lab_tb: labTb,
                lab_malaria: labMalaria,
                lab_items: labItems,
                keadaan_tiba: trimOrNull(
                    raw.keadaan_tiba,
                    60,
                    'keadaan_tiba',
                    errors,
                ),
                keadaan_pulang: trimOrNull(
                    raw.keadaan_pulang,
                    60,
                    'keadaan_pulang',
                    errors,
                ),
                dirujuk: raw.dirujuk ?? false,
                tujuan_rujukan: trimOrNull(
                    raw.tujuan_rujukan,
                    150,
                    'tujuan_rujukan',
                    errors,
                ),
                transportasi_rujukan: trimOrNull(
                    raw.transportasi_rujukan,
                    100,
                    'transportasi_rujukan',
                    errors,
                ),
                alasan_rujukan: trimOrNull(
                    raw.alasan_rujukan,
                    2000,
                    'alasan_rujukan',
                    errors,
                ),
                tanggal_kontrol_berikutnya: tanggalKontrolBerikutnya,
                informed_consent: raw.informed_consent ?? false,
                catatan_consent: trimOrNull(
                    raw.catatan_consent,
                    2000,
                    'catatan_consent',
                    errors,
                ),
            };

            if (Object.keys(errors).length) validation(errors);

            if (existingAnc) {
                await this.db.execute(
                    `update sim_tr_kia_anc set
                        kia_episode_id = $1, pemeriksa_nakes_id = $2,
                        tanggal_anc = $3::timestamp, kunjungan_k = $4,
                        trimester = $5, usia_kehamilan_minggu = $6, usia_kehamilan_hari = $7,
                        keluhan_utama = $8, status_obstetri_ringkas = $9,
                        berat_badan = $10, tinggi_badan = $11, imt = $12, kenaikan_bb = $13,
                        lila = $14, status_kek = $15,
                        sistole = $16, diastole = $17, map = $18,
                        nadi = $19, nafas = $20, suhu = $21, tfu_cm = $22,
                        konjungtiva_anemis = $23, edema_tungkai = $24, refleks_patella = $25,
                        jumlah_janin = $26, djj = $27, presentasi_janin = $28,
                        letak_janin = $29, tbj_gram = $30, janin = $31::text::jsonb,
                        usg_dilakukan = $32, usg_tanggal = $33::date,
                        usg_gs_mm = $34, usg_crl_mm = $35, usg_bpd_mm = $36,
                        usg_hc_mm = $37, usg_ac_mm = $38, usg_fl_mm = $39,
                        usg_sdp_mm = $40, usg_tbj_gram = $41, usg_usia_gestasi_minggu = $42,
                        usg_hpl = $43::date, usg_plasenta = $44, usg_kesimpulan = $45,
                        pe_risiko_sedang = $46::text::jsonb, pe_risiko_tinggi = $47::text::jsonb, pe_kesimpulan = $48,
                        tablet_fe_diberikan = $49, tablet_fe_jumlah = $50,
                        status_imunisasi_tt = $51, tt_diberikan_hari_ini = $52, imunisasi_id = $53,
                        tema_konseling = $54::text::jsonb, materi_konseling = $55, tatalaksana = $56,
                        lab_hb = $57, lab_anemia = $58, lab_golongan_darah = $59,
                        lab_rhesus = $60, lab_proteinuria = $61,
                        lab_glukosa_sewaktu = $62, lab_glukosa_puasa = $63, lab_glukosa_2jpp = $64,
                        lab_hiv = $65, lab_sifilis = $66, lab_hbsag = $67, lab_tb = $68, lab_malaria = $69,
                        lab_items = $70::text::jsonb,
                        keadaan_tiba = $71, keadaan_pulang = $72,
                        dirujuk = $73, tujuan_rujukan = $74, transportasi_rujukan = $75, alasan_rujukan = $76,
                        tanggal_kontrol_berikutnya = $77::date,
                        informed_consent = $78, catatan_consent = $79,
                        updated_at = $80
                     where tenant_id = $81 and id = $82`,
                    [
                        payload.kia_episode_id,
                        payload.pemeriksa_nakes_id,
                        payload.tanggal_anc,
                        payload.kunjungan_k,
                        payload.trimester,
                        payload.usia_kehamilan_minggu,
                        payload.usia_kehamilan_hari,
                        payload.keluhan_utama,
                        payload.status_obstetri_ringkas,
                        payload.berat_badan,
                        payload.tinggi_badan,
                        payload.imt,
                        payload.kenaikan_bb,
                        payload.lila,
                        payload.status_kek,
                        payload.sistole,
                        payload.diastole,
                        payload.map,
                        payload.nadi,
                        payload.nafas,
                        payload.suhu,
                        payload.tfu_cm,
                        payload.konjungtiva_anemis,
                        payload.edema_tungkai,
                        payload.refleks_patella,
                        payload.jumlah_janin,
                        payload.djj,
                        payload.presentasi_janin,
                        payload.letak_janin,
                        payload.tbj_gram,
                        JSON.stringify(payload.janin),
                        payload.usg_dilakukan,
                        payload.usg_tanggal,
                        payload.usg_gs_mm,
                        payload.usg_crl_mm,
                        payload.usg_bpd_mm,
                        payload.usg_hc_mm,
                        payload.usg_ac_mm,
                        payload.usg_fl_mm,
                        payload.usg_sdp_mm,
                        payload.usg_tbj_gram,
                        payload.usg_usia_gestasi_minggu,
                        payload.usg_hpl,
                        payload.usg_plasenta,
                        payload.usg_kesimpulan,
                        JSON.stringify(payload.pe_risiko_sedang),
                        JSON.stringify(payload.pe_risiko_tinggi),
                        payload.pe_kesimpulan,
                        payload.tablet_fe_diberikan,
                        payload.tablet_fe_jumlah,
                        payload.status_imunisasi_tt,
                        payload.tt_diberikan_hari_ini,
                        payload.imunisasi_id,
                        JSON.stringify(payload.tema_konseling),
                        payload.materi_konseling,
                        payload.tatalaksana,
                        payload.lab_hb,
                        payload.lab_anemia,
                        payload.lab_golongan_darah,
                        payload.lab_rhesus,
                        payload.lab_proteinuria,
                        payload.lab_glukosa_sewaktu,
                        payload.lab_glukosa_puasa,
                        payload.lab_glukosa_2jpp,
                        payload.lab_hiv,
                        payload.lab_sifilis,
                        payload.lab_hbsag,
                        payload.lab_tb,
                        payload.lab_malaria,
                        JSON.stringify(payload.lab_items),
                        payload.keadaan_tiba,
                        payload.keadaan_pulang,
                        payload.dirujuk,
                        payload.tujuan_rujukan,
                        payload.transportasi_rujukan,
                        payload.alasan_rujukan,
                        payload.tanggal_kontrol_berikutnya,
                        payload.informed_consent,
                        payload.catatan_consent,
                        stamp,
                        tenantId,
                        existingAnc.id,
                    ],
                );
            } else {
                const id = Bun.randomUUIDv7();
                await this.db.execute(
                    `insert into sim_tr_kia_anc (
                        id, tenant_id, legal_entity_id, kia_episode_id,
                        registrasi_id, pemeriksaan_id, pasien_id, pemeriksa_nakes_id,
                        tanggal_anc, kunjungan_k, trimester, usia_kehamilan_minggu, usia_kehamilan_hari,
                        keluhan_utama, status_obstetri_ringkas,
                        berat_badan, tinggi_badan, imt, kenaikan_bb, lila, status_kek,
                        sistole, diastole, map, nadi, nafas, suhu, tfu_cm,
                        konjungtiva_anemis, edema_tungkai, refleks_patella,
                        jumlah_janin, djj, presentasi_janin, letak_janin, tbj_gram, janin,
                        usg_dilakukan, usg_tanggal,
                        usg_gs_mm, usg_crl_mm, usg_bpd_mm, usg_hc_mm, usg_ac_mm, usg_fl_mm, usg_sdp_mm,
                        usg_tbj_gram, usg_usia_gestasi_minggu, usg_hpl, usg_plasenta, usg_kesimpulan,
                        pe_risiko_sedang, pe_risiko_tinggi, pe_kesimpulan,
                        tablet_fe_diberikan, tablet_fe_jumlah,
                        status_imunisasi_tt, tt_diberikan_hari_ini, imunisasi_id,
                        tema_konseling, materi_konseling, tatalaksana,
                        lab_hb, lab_anemia, lab_golongan_darah, lab_rhesus, lab_proteinuria,
                        lab_glukosa_sewaktu, lab_glukosa_puasa, lab_glukosa_2jpp,
                        lab_hiv, lab_sifilis, lab_hbsag, lab_tb, lab_malaria, lab_items,
                        keadaan_tiba, keadaan_pulang,
                        dirujuk, tujuan_rujukan, transportasi_rujukan, alasan_rujukan,
                        tanggal_kontrol_berikutnya, informed_consent, catatan_consent,
                        created_at, updated_at
                     ) values (
                        $1, $2, $3, $4,
                        $5, $6, $7, $8,
                        $9::timestamp, $10, $11, $12, $13,
                        $14, $15,
                        $16, $17, $18, $19, $20, $21,
                        $22, $23, $24, $25, $26, $27, $28,
                        $29, $30, $31,
                        $32, $33, $34, $35, $36, $37::text::jsonb,
                        $38, $39::date,
                        $40, $41, $42, $43, $44, $45, $46,
                        $47, $48, $49::date, $50, $51,
                        $52::text::jsonb, $53::text::jsonb, $54,
                        $55, $56,
                        $57, $58, $59,
                        $60::text::jsonb, $61, $62,
                        $63, $64, $65, $66, $67,
                        $68, $69, $70,
                        $71, $72, $73, $74, $75, $76::text::jsonb,
                        $77, $78,
                        $79, $80, $81, $82,
                        $83::date, $84, $85,
                        $86, $86
                     )`,
                    [
                        id,
                        tenantId,
                        legalEntityId,
                        payload.kia_episode_id,
                        destination.visit_id,
                        examinationId,
                        destination.patient_id,
                        payload.pemeriksa_nakes_id,
                        payload.tanggal_anc,
                        payload.kunjungan_k,
                        payload.trimester,
                        payload.usia_kehamilan_minggu,
                        payload.usia_kehamilan_hari,
                        payload.keluhan_utama,
                        payload.status_obstetri_ringkas,
                        payload.berat_badan,
                        payload.tinggi_badan,
                        payload.imt,
                        payload.kenaikan_bb,
                        payload.lila,
                        payload.status_kek,
                        payload.sistole,
                        payload.diastole,
                        payload.map,
                        payload.nadi,
                        payload.nafas,
                        payload.suhu,
                        payload.tfu_cm,
                        payload.konjungtiva_anemis,
                        payload.edema_tungkai,
                        payload.refleks_patella,
                        payload.jumlah_janin,
                        payload.djj,
                        payload.presentasi_janin,
                        payload.letak_janin,
                        payload.tbj_gram,
                        JSON.stringify(payload.janin),
                        payload.usg_dilakukan,
                        payload.usg_tanggal,
                        payload.usg_gs_mm,
                        payload.usg_crl_mm,
                        payload.usg_bpd_mm,
                        payload.usg_hc_mm,
                        payload.usg_ac_mm,
                        payload.usg_fl_mm,
                        payload.usg_sdp_mm,
                        payload.usg_tbj_gram,
                        payload.usg_usia_gestasi_minggu,
                        payload.usg_hpl,
                        payload.usg_plasenta,
                        payload.usg_kesimpulan,
                        JSON.stringify(payload.pe_risiko_sedang),
                        JSON.stringify(payload.pe_risiko_tinggi),
                        payload.pe_kesimpulan,
                        payload.tablet_fe_diberikan,
                        payload.tablet_fe_jumlah,
                        payload.status_imunisasi_tt,
                        payload.tt_diberikan_hari_ini,
                        payload.imunisasi_id,
                        JSON.stringify(payload.tema_konseling),
                        payload.materi_konseling,
                        payload.tatalaksana,
                        payload.lab_hb,
                        payload.lab_anemia,
                        payload.lab_golongan_darah,
                        payload.lab_rhesus,
                        payload.lab_proteinuria,
                        payload.lab_glukosa_sewaktu,
                        payload.lab_glukosa_puasa,
                        payload.lab_glukosa_2jpp,
                        payload.lab_hiv,
                        payload.lab_sifilis,
                        payload.lab_hbsag,
                        payload.lab_tb,
                        payload.lab_malaria,
                        JSON.stringify(payload.lab_items),
                        payload.keadaan_tiba,
                        payload.keadaan_pulang,
                        payload.dirujuk,
                        payload.tujuan_rujukan,
                        payload.transportasi_rujukan,
                        payload.alasan_rujukan,
                        payload.tanggal_kontrol_berikutnya,
                        payload.informed_consent,
                        payload.catatan_consent,
                        stamp,
                    ],
                );
            }

            await this.syncRegistrationKspr(
                destination.visit_id,
                {
                    score: episode.kspr_skor,
                    category: episode.kspr_kategori,
                    color: episode.kspr_warna,
                },
                stamp,
            );
            await publishVisitChanged(this.db, tenantId, destination.visit_id);
        });

        return this.present(await this.destination(destinationId, false));
    }

    async savePnc(destinationId: string, body: unknown) {
        this.workspace.guard('kia', 'manage');
        const parsed = kiaPncInputSchema.safeParse(body);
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
        const raw = parsed.data;

        await this.db.transaction(async () => {
            const destination = await this.destination(destinationId, true);
            const locked = recordLockedMessage(destination.status);
            if (locked) validation({ status: locked });

            const tenantId = this.workspace.tenantId;
            const legalEntityId = destination.legal_entity_id;
            const stamp = nowSql();
            const examinationId = await this.ensureExamination(
                destination,
                stamp,
            );

            const existingPnc = await this.db.one(
                z.object({ id: z.string(), version: z.number().int() }),
                `select id, version from sim_tr_kia_pnc
                 where tenant_id = $1 and pemeriksaan_id = $2 and deleted_at is null
                 for update`,
                [tenantId, examinationId],
            );
            if (
                existingPnc &&
                raw.version !== undefined &&
                raw.version !== null &&
                raw.version !== existingPnc.version
            ) {
                coded(409, 'stale_version', staleMessage);
            }

            const requestedEpisodeId = raw.kia_episode_id?.trim() || null;
            const linkedEpisode = requestedEpisodeId
                ? lookupId(requestedEpisodeId)
                    ? await this.db.one(
                          z.object({
                              id: z.string(),
                              tanggal_bersalin: z.string().nullable(),
                          }),
                          `select id, tanggal_bersalin::text as tanggal_bersalin
                           from sim_tr_kia_episode
                           where tenant_id = $1 and legal_entity_id = $2
                             and pasien_id = $3 and id = $4 and deleted_at is null`,
                          [
                              tenantId,
                              legalEntityId,
                              destination.patient_id,
                              requestedEpisodeId,
                          ],
                      )
                    : undefined
                : await this.db.one(
                      z.object({
                          id: z.string(),
                          tanggal_bersalin: z.string().nullable(),
                      }),
                      `select id, tanggal_bersalin::text as tanggal_bersalin
                       from sim_tr_kia_episode
                       where tenant_id = $1 and legal_entity_id = $2
                         and pasien_id = $3 and deleted_at is null and status <> 'batal'
                       order by (tanggal_bersalin is not null) desc, kehamilan_ke desc, id desc
                       limit 1`,
                      [tenantId, legalEntityId, destination.patient_id],
                  );

            const errors: Errors = {};
            if (requestedEpisodeId !== null && !linkedEpisode) {
                addError(
                    errors,
                    'kia_episode_id',
                    'Siklus kehamilan tidak ditemukan untuk pasien ini.',
                );
            }

            const pemeriksaNakesId = raw.pemeriksa_nakes_id?.trim() || null;
            const validNakes = await this.validPractitionerIds([
                pemeriksaNakesId,
            ]);
            if (
                pemeriksaNakesId !== null &&
                !validNakes.has(pemeriksaNakesId)
            ) {
                addError(
                    errors,
                    'pemeriksa_nakes_id',
                    'Pilih tenaga kesehatan pemeriksa dari daftar.',
                );
            }

            const tanggalPnc =
                normalizeTimestamp(raw.tanggal_pnc, 'tanggal_pnc', errors) ??
                `${destination.visit_date} ${stamp.slice(11)}`;
            const pncDateIso = tanggalPnc.slice(0, 10);

            const tanggalBersalin =
                normalizeDate(
                    raw.tanggal_bersalin,
                    'tanggal_bersalin',
                    errors,
                ) ??
                linkedEpisode?.tanggal_bersalin ??
                null;

            let hariKe = checkIntRange(
                raw.hari_ke,
                0,
                365,
                'hari_ke',
                'hari nifas',
                errors,
            );
            if (
                raw.hari_ke === undefined &&
                hariKe === null &&
                tanggalBersalin !== null
            ) {
                const diff = daysBetweenIsoDates(tanggalBersalin, pncDateIso);
                if (diff !== null && diff >= 0) {
                    hariKe = diff;
                }
            }

            const rawKf = raw.kunjungan_kf?.trim() || null;
            let kunjunganKf: KunjunganKfChoice | null = null;
            if (rawKf !== null) {
                if (!isOneOf(kunjunganKfChoices, rawKf)) {
                    addError(
                        errors,
                        'kunjungan_kf',
                        'Pilih kunjungan nifas (KF1-KF4).',
                    );
                } else {
                    kunjunganKf = rawKf;
                }
            } else if (hariKe !== null) {
                kunjunganKf = suggestKunjunganKf(hariKe);
            } else {
                addError(
                    errors,
                    'kunjungan_kf',
                    'Pilih kunjungan nifas (KF1-KF4) atau isi tanggal bersalin / hari ke.',
                );
            }

            const komplikasiNifas = uniqueStrings(
                raw.komplikasi_nifas,
                120,
                'komplikasi_nifas',
                errors,
            );
            const konseling = uniqueStrings(
                raw.konseling,
                120,
                'konseling',
                errors,
            );

            const payload = {
                kia_episode_id: linkedEpisode?.id ?? null,
                pemeriksa_nakes_id: pemeriksaNakesId,
                tanggal_pnc: tanggalPnc,
                tanggal_bersalin: tanggalBersalin,
                hari_ke: hariKe,
                kunjungan_kf: kunjunganKf ?? 'KF1',
                berat_badan: checkNumberRange(
                    raw.berat_badan,
                    10,
                    400,
                    2,
                    'berat_badan',
                    'berat badan',
                    errors,
                ),
                tinggi_badan: checkNumberRange(
                    raw.tinggi_badan,
                    50,
                    250,
                    2,
                    'tinggi_badan',
                    'tinggi badan',
                    errors,
                ),
                lila: checkNumberRange(
                    raw.lila,
                    5,
                    100,
                    2,
                    'lila',
                    'LILA',
                    errors,
                ),
                sistole: checkIntRange(
                    raw.sistole,
                    40,
                    350,
                    'sistole',
                    'sistole',
                    errors,
                ),
                diastole: checkIntRange(
                    raw.diastole,
                    20,
                    250,
                    'diastole',
                    'diastole',
                    errors,
                ),
                nadi: checkIntRange(raw.nadi, 20, 300, 'nadi', 'nadi', errors),
                nafas: checkIntRange(
                    raw.nafas,
                    5,
                    120,
                    'nafas',
                    'frekuensi nafas',
                    errors,
                ),
                suhu: checkNumberRange(
                    raw.suhu,
                    25,
                    45,
                    1,
                    'suhu',
                    'suhu tubuh',
                    errors,
                ),
                keadaan_umum: trimOrNull(
                    raw.keadaan_umum,
                    60,
                    'keadaan_umum',
                    errors,
                ),
                pendarahan_pervaginam: trimOrNull(
                    raw.pendarahan_pervaginam,
                    60,
                    'pendarahan_pervaginam',
                    errors,
                ),
                tfu_nifas: trimOrNull(raw.tfu_nifas, 60, 'tfu_nifas', errors),
                kontraksi_uteri: trimOrNull(
                    raw.kontraksi_uteri,
                    60,
                    'kontraksi_uteri',
                    errors,
                ),
                warna_lokia: trimOrNull(
                    raw.warna_lokia,
                    40,
                    'warna_lokia',
                    errors,
                ),
                bau_lokia: trimOrNull(raw.bau_lokia, 40, 'bau_lokia', errors),
                kondisi_perineum: trimOrNull(
                    raw.kondisi_perineum,
                    80,
                    'kondisi_perineum',
                    errors,
                ),
                luka_operasi: trimOrNull(
                    raw.luka_operasi,
                    80,
                    'luka_operasi',
                    errors,
                ),
                tanda_infeksi: raw.tanda_infeksi ?? false,
                payudara_asi: trimOrNull(
                    raw.payudara_asi,
                    60,
                    'payudara_asi',
                    errors,
                ),
                produksi_asi: trimOrNull(
                    raw.produksi_asi,
                    40,
                    'produksi_asi',
                    errors,
                ),
                bab: trimOrNull(raw.bab, 40, 'bab', errors),
                bak: trimOrNull(raw.bak, 40, 'bak', errors),
                komplikasi_nifas: komplikasiNifas,
                vitamin_a_diberikan: raw.vitamin_a_diberikan ?? false,
                vitamin_a_dosis: checkIntRange(
                    raw.vitamin_a_dosis,
                    0,
                    32767,
                    'vitamin_a_dosis',
                    'dosis vitamin A',
                    errors,
                ),
                tablet_fe_diberikan: raw.tablet_fe_diberikan ?? false,
                tablet_fe_jumlah: checkIntRange(
                    raw.tablet_fe_jumlah,
                    0,
                    365,
                    'tablet_fe_jumlah',
                    'jumlah tablet Fe',
                    errors,
                ),
                kb_pasca_salin: raw.kb_pasca_salin ?? false,
                metode_kb: trimOrNull(raw.metode_kb, 80, 'metode_kb', errors),
                konseling,
                tatalaksana: trimOrNull(
                    raw.tatalaksana,
                    2000,
                    'tatalaksana',
                    errors,
                ),
                keadaan_pulang: trimOrNull(
                    raw.keadaan_pulang,
                    60,
                    'keadaan_pulang',
                    errors,
                ),
                dirujuk: raw.dirujuk ?? false,
                tujuan_rujukan: trimOrNull(
                    raw.tujuan_rujukan,
                    150,
                    'tujuan_rujukan',
                    errors,
                ),
                tanggal_kontrol_berikutnya: normalizeDate(
                    raw.tanggal_kontrol_berikutnya,
                    'tanggal_kontrol_berikutnya',
                    errors,
                ),
                catatan: trimOrNull(raw.catatan, 2000, 'catatan', errors),
            };

            if (Object.keys(errors).length) validation(errors);

            if (existingPnc) {
                await this.db.execute(
                    `update sim_tr_kia_pnc set
                        kia_episode_id = $1, pemeriksa_nakes_id = $2,
                        tanggal_pnc = $3::timestamp, tanggal_bersalin = $4::date,
                        hari_ke = $5, kunjungan_kf = $6,
                        berat_badan = $7, tinggi_badan = $8, lila = $9,
                        sistole = $10, diastole = $11, nadi = $12, nafas = $13, suhu = $14,
                        keadaan_umum = $15, pendarahan_pervaginam = $16, tfu_nifas = $17,
                        kontraksi_uteri = $18, warna_lokia = $19, bau_lokia = $20,
                        kondisi_perineum = $21, luka_operasi = $22, tanda_infeksi = $23,
                        payudara_asi = $24, produksi_asi = $25, bab = $26, bak = $27,
                        komplikasi_nifas = $28::text::jsonb,
                        vitamin_a_diberikan = $29, vitamin_a_dosis = $30,
                        tablet_fe_diberikan = $31, tablet_fe_jumlah = $32,
                        kb_pasca_salin = $33, metode_kb = $34,
                        konseling = $35::text::jsonb, tatalaksana = $36,
                        keadaan_pulang = $37, dirujuk = $38, tujuan_rujukan = $39,
                        tanggal_kontrol_berikutnya = $40::date, catatan = $41,
                        updated_at = $42
                     where tenant_id = $43 and id = $44`,
                    [
                        payload.kia_episode_id,
                        payload.pemeriksa_nakes_id,
                        payload.tanggal_pnc,
                        payload.tanggal_bersalin,
                        payload.hari_ke,
                        payload.kunjungan_kf,
                        payload.berat_badan,
                        payload.tinggi_badan,
                        payload.lila,
                        payload.sistole,
                        payload.diastole,
                        payload.nadi,
                        payload.nafas,
                        payload.suhu,
                        payload.keadaan_umum,
                        payload.pendarahan_pervaginam,
                        payload.tfu_nifas,
                        payload.kontraksi_uteri,
                        payload.warna_lokia,
                        payload.bau_lokia,
                        payload.kondisi_perineum,
                        payload.luka_operasi,
                        payload.tanda_infeksi,
                        payload.payudara_asi,
                        payload.produksi_asi,
                        payload.bab,
                        payload.bak,
                        JSON.stringify(payload.komplikasi_nifas),
                        payload.vitamin_a_diberikan,
                        payload.vitamin_a_dosis,
                        payload.tablet_fe_diberikan,
                        payload.tablet_fe_jumlah,
                        payload.kb_pasca_salin,
                        payload.metode_kb,
                        JSON.stringify(payload.konseling),
                        payload.tatalaksana,
                        payload.keadaan_pulang,
                        payload.dirujuk,
                        payload.tujuan_rujukan,
                        payload.tanggal_kontrol_berikutnya,
                        payload.catatan,
                        stamp,
                        tenantId,
                        existingPnc.id,
                    ],
                );
            } else {
                const id = Bun.randomUUIDv7();
                await this.db.execute(
                    `insert into sim_tr_kia_pnc (
                        id, tenant_id, legal_entity_id, kia_episode_id,
                        registrasi_id, pemeriksaan_id, pasien_id, pemeriksa_nakes_id,
                        tanggal_pnc, tanggal_bersalin, hari_ke, kunjungan_kf,
                        berat_badan, tinggi_badan, lila,
                        sistole, diastole, nadi, nafas, suhu,
                        keadaan_umum, pendarahan_pervaginam, tfu_nifas,
                        kontraksi_uteri, warna_lokia, bau_lokia,
                        kondisi_perineum, luka_operasi, tanda_infeksi,
                        payudara_asi, produksi_asi, bab, bak,
                        komplikasi_nifas,
                        vitamin_a_diberikan, vitamin_a_dosis,
                        tablet_fe_diberikan, tablet_fe_jumlah,
                        kb_pasca_salin, metode_kb, konseling, tatalaksana,
                        keadaan_pulang, dirujuk, tujuan_rujukan,
                        tanggal_kontrol_berikutnya, catatan,
                        created_at, updated_at
                     ) values (
                        $1, $2, $3, $4,
                        $5, $6, $7, $8,
                        $9::timestamp, $10::date, $11, $12,
                        $13, $14, $15,
                        $16, $17, $18, $19, $20,
                        $21, $22, $23,
                        $24, $25, $26,
                        $27, $28, $29,
                        $30, $31, $32, $33,
                        $34::text::jsonb,
                        $35, $36,
                        $37, $38,
                        $39, $40, $41::text::jsonb, $42,
                        $43, $44, $45,
                        $46::date, $47,
                        $48, $48
                     )`,
                    [
                        id,
                        tenantId,
                        legalEntityId,
                        payload.kia_episode_id,
                        destination.visit_id,
                        examinationId,
                        destination.patient_id,
                        payload.pemeriksa_nakes_id,
                        payload.tanggal_pnc,
                        payload.tanggal_bersalin,
                        payload.hari_ke,
                        payload.kunjungan_kf,
                        payload.berat_badan,
                        payload.tinggi_badan,
                        payload.lila,
                        payload.sistole,
                        payload.diastole,
                        payload.nadi,
                        payload.nafas,
                        payload.suhu,
                        payload.keadaan_umum,
                        payload.pendarahan_pervaginam,
                        payload.tfu_nifas,
                        payload.kontraksi_uteri,
                        payload.warna_lokia,
                        payload.bau_lokia,
                        payload.kondisi_perineum,
                        payload.luka_operasi,
                        payload.tanda_infeksi,
                        payload.payudara_asi,
                        payload.produksi_asi,
                        payload.bab,
                        payload.bak,
                        JSON.stringify(payload.komplikasi_nifas),
                        payload.vitamin_a_diberikan,
                        payload.vitamin_a_dosis,
                        payload.tablet_fe_diberikan,
                        payload.tablet_fe_jumlah,
                        payload.kb_pasca_salin,
                        payload.metode_kb,
                        JSON.stringify(payload.konseling),
                        payload.tatalaksana,
                        payload.keadaan_pulang,
                        payload.dirujuk,
                        payload.tujuan_rujukan,
                        payload.tanggal_kontrol_berikutnya,
                        payload.catatan,
                        stamp,
                    ],
                );
            }

            await publishVisitChanged(this.db, tenantId, destination.visit_id);
        });

        return this.present(await this.destination(destinationId, false));
    }
}
