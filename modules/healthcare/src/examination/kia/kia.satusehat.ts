import { z } from 'zod';
import type { Scope } from '@core/foundation/satusehat/index.ts';
import { isoSql, type Database } from '@core/platform/database/index.ts';

const satusehatKiaEpisodeSchema = z.object({
    id: z.uuid(),
    pregnancy_number: z.number().int().positive(),
    status: z.enum(['aktif', 'selesai', 'batal']),
    close_reason: z.string().nullable(),
    started_at: z.iso.date(),
    ended_at: z.iso.date().nullable(),
    delivery_date: z.iso.date().nullable(),
    hpht: z.iso.date().nullable(),
    hpl: z.iso.date().nullable(),
    gravida: z.number().int().nullable(),
    partus: z.number().int().nullable(),
    abortus: z.number().int().nullable(),
    pre_pregnancy_weight_kg: z.number().nullable(),
    kspr_score: z.number().int(),
    kspr_category: z.string(),
});

const satusehatKiaAncSchema = z.object({
    id: z.uuid(),
    occurred_at: z.iso.datetime(),
    visit_code: z.enum(['K1', 'K2', 'K3', 'K4', 'K5', 'K6']),
    trimester: z.number().int().nullable(),
    gestational_weeks: z.number().int().nullable(),
    gestational_days: z.number().int().nullable(),
    weight_kg: z.number().nullable(),
    height_cm: z.number().nullable(),
    lila_cm: z.number().nullable(),
    tfu_cm: z.number().nullable(),
    fhr_bpm: z.number().int().nullable(),
    estimated_fetal_weight_g: z.number().int().nullable(),
    presentation: z.string().nullable(),
    systolic: z.number().int().nullable(),
    diastolic: z.number().int().nullable(),
    map: z.number().nullable(),
    fe_given: z.boolean(),
    fe_count: z.number().int().nullable(),
    hemoglobin: z.number().nullable(),
    hbsag: z.string().nullable(),
    hiv: z.string().nullable(),
    syphilis: z.string().nullable(),
    proteinuria: z.string().nullable(),
    preeclampsia_risk: z.string().nullable(),
    usg_done: z.boolean(),
    usg_conclusion: z.string().nullable(),
    counseling_topics: z.array(z.string()),
    counseling_note: z.string().nullable(),
    next_visit_date: z.iso.date().nullable(),
    performer_id: z.uuid().nullable(),
});

const satusehatKiaPncSchema = z.object({
    id: z.uuid(),
    occurred_at: z.iso.datetime(),
    visit_code: z.enum(['KF1', 'KF2', 'KF3', 'KF4']),
    delivery_date: z.iso.date().nullable(),
    day_number: z.number().int().nullable(),
    systolic: z.number().int().nullable(),
    diastolic: z.number().int().nullable(),
    temperature: z.number().nullable(),
    tfu_nifas: z.string().nullable(),
    uterine_contraction: z.string().nullable(),
    lochia_color: z.string().nullable(),
    breastfeeding: z.string().nullable(),
    vitamin_a_given: z.boolean(),
    fe_given: z.boolean(),
    post_partum_kb: z.boolean(),
    kb_method: z.string().nullable(),
    complication_notes: z.array(z.string()),
    performer_id: z.uuid().nullable(),
});

export const kiaSatusehatSourceSchema = z.object({
    episode: satusehatKiaEpisodeSchema.nullable(),
    anc: satusehatKiaAncSchema.nullable(),
    pnc: satusehatKiaPncSchema.nullable(),
});
export type KiaSatusehatSource = z.output<typeof kiaSatusehatSourceSchema>;

export type ReadSatusehatKia = (
    db: Database,
    scope: Scope,
    visitId: string,
) => Promise<KiaSatusehatSource>;

const ancRowWithEpisodeSchema = satusehatKiaAncSchema.extend({
    kia_episode_id: z.uuid(),
});
const pncRowWithEpisodeSchema = satusehatKiaPncSchema.extend({
    kia_episode_id: z.uuid().nullable(),
});

export const readSatusehatKia: ReadSatusehatKia = async (
    db,
    scope,
    visitId,
) => {
    const [ancRow, pncRow] = await Promise.all([
        db.one(
            ancRowWithEpisodeSchema,
            `select a.id, a.kia_episode_id,
                    ${isoSql('a.tanggal_anc')} as occurred_at,
                    a.kunjungan_k as visit_code,
                    a.trimester,
                    a.usia_kehamilan_minggu as gestational_weeks,
                    a.usia_kehamilan_hari as gestational_days,
                    a.berat_badan::float8 as weight_kg,
                    a.tinggi_badan::float8 as height_cm,
                    a.lila::float8 as lila_cm,
                    a.tfu_cm::float8 as tfu_cm,
                    a.djj as fhr_bpm,
                    a.tbj_gram as estimated_fetal_weight_g,
                    a.presentasi_janin as presentation,
                    a.sistole as systolic,
                    a.diastole as diastolic,
                    a.map::float8 as map,
                    a.tablet_fe_diberikan as fe_given,
                    a.tablet_fe_jumlah as fe_count,
                    a.lab_hb::float8 as hemoglobin,
                    a.lab_hbsag as hbsag,
                    a.lab_hiv as hiv,
                    a.lab_sifilis as syphilis,
                    a.lab_proteinuria as proteinuria,
                    a.pe_kesimpulan as preeclampsia_risk,
                    a.usg_dilakukan as usg_done,
                    a.usg_kesimpulan as usg_conclusion,
                    a.tema_konseling as counseling_topics,
                    a.materi_konseling as counseling_note,
                    a.tanggal_kontrol_berikutnya::text as next_visit_date,
                    a.pemeriksa_nakes_id as performer_id
             from sim_tr_registrasi r
             join sim_tr_kia_anc a
               on a.tenant_id = r.tenant_id and a.registrasi_id = r.id and a.deleted_at is null
             where r.tenant_id = $1 and r.legal_entity_id = $2 and r.id = $3
               and r.deleted_at is null
             order by a.tanggal_anc desc, a.id desc
             limit 1`,
            [scope.tenantId, scope.legalEntityId, visitId],
        ),
        db.one(
            pncRowWithEpisodeSchema,
            `select p.id, p.kia_episode_id,
                    ${isoSql('p.tanggal_pnc')} as occurred_at,
                    p.kunjungan_kf as visit_code,
                    p.tanggal_bersalin::text as delivery_date,
                    p.hari_ke as day_number,
                    p.sistole as systolic,
                    p.diastole as diastolic,
                    p.suhu::float8 as temperature,
                    p.tfu_nifas,
                    p.kontraksi_uteri as uterine_contraction,
                    p.warna_lokia as lochia_color,
                    p.payudara_asi as breastfeeding,
                    p.vitamin_a_diberikan as vitamin_a_given,
                    p.tablet_fe_diberikan as fe_given,
                    p.kb_pasca_salin as post_partum_kb,
                    p.metode_kb as kb_method,
                    p.komplikasi_nifas as complication_notes,
                    p.pemeriksa_nakes_id as performer_id
             from sim_tr_registrasi r
             join sim_tr_kia_pnc p
               on p.tenant_id = r.tenant_id and p.registrasi_id = r.id and p.deleted_at is null
             where r.tenant_id = $1 and r.legal_entity_id = $2 and r.id = $3
               and r.deleted_at is null
             order by p.tanggal_pnc desc, p.id desc
             limit 1`,
            [scope.tenantId, scope.legalEntityId, visitId],
        ),
    ]);

    const linkedEpisodeId =
        ancRow?.kia_episode_id ?? pncRow?.kia_episode_id ?? null;

    const episode = linkedEpisodeId
        ? await db.one(
              satusehatKiaEpisodeSchema,
              `select e.id,
                      e.kehamilan_ke as pregnancy_number,
                      e.status,
                      e.alasan_tutup as close_reason,
                      e.tanggal_mulai::text as started_at,
                      e.tanggal_selesai::text as ended_at,
                      e.tanggal_bersalin::text as delivery_date,
                      e.hpht::text as hpht,
                      e.hpl::text as hpl,
                      e.gravida,
                      e.partus,
                      e.abortus,
                      e.berat_sebelum_hamil::float8 as pre_pregnancy_weight_kg,
                      e.kspr_skor as kspr_score,
                      e.kspr_kategori as kspr_category
               from sim_tr_kia_episode e
               where e.tenant_id = $1 and e.legal_entity_id = $2
                 and e.id = $3 and e.deleted_at is null`,
              [scope.tenantId, scope.legalEntityId, linkedEpisodeId],
          )
        : await db.one(
              satusehatKiaEpisodeSchema,
              `select e.id,
                      e.kehamilan_ke as pregnancy_number,
                      e.status,
                      e.alasan_tutup as close_reason,
                      e.tanggal_mulai::text as started_at,
                      e.tanggal_selesai::text as ended_at,
                      e.tanggal_bersalin::text as delivery_date,
                      e.hpht::text as hpht,
                      e.hpl::text as hpl,
                      e.gravida,
                      e.partus,
                      e.abortus,
                      e.berat_sebelum_hamil::float8 as pre_pregnancy_weight_kg,
                      e.kspr_skor as kspr_score,
                      e.kspr_kategori as kspr_category
               from sim_tr_registrasi r
               join sim_tr_kia_episode e
                 on e.tenant_id = r.tenant_id and e.legal_entity_id = r.legal_entity_id
                and e.pasien_id = r.pasien_id and e.deleted_at is null
               where r.tenant_id = $1 and r.legal_entity_id = $2 and r.id = $3
                 and r.deleted_at is null
                 and (e.registrasi_id = r.id or e.status = 'aktif')
               order by (e.registrasi_id = r.id) desc, (e.status = 'aktif') desc, e.kehamilan_ke desc
               limit 1`,
              [scope.tenantId, scope.legalEntityId, visitId],
          );

    const anc = ancRow ? satusehatKiaAncSchema.parse(ancRow) : null;
    const pnc = pncRow ? satusehatKiaPncSchema.parse(pncRow) : null;

    return {
        episode: episode ?? null,
        anc,
        pnc,
    };
};
