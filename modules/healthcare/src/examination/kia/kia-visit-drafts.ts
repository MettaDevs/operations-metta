import {
    d10,
    daysBetweenIsoDates,
    isoToLocalDateTime,
    localDateTimeToIso,
    normalizeSyncedRhesus,
    nowLocalDateTime,
    numStr,
    optVal,
    parseDraftToSchema,
    pInt,
    pNum,
    pStr,
    str,
    type KiaShowData,
} from './kia-helpers.ts';
import { computeGestationalAge, suggestKunjunganKf } from './kia.kspr.ts';
import {
    kiaAncInputSchema,
    kiaPncInputSchema,
    type KiaAncLabItem,
    type KunjunganK,
    type KunjunganKfChoice,
} from './kia.schema.ts';

export type AncDraft = Record<
    | 'tanggal_anc'
    | 'keluhan_utama'
    | 'status_obstetri_ringkas'
    | 'berat_badan'
    | 'tinggi_badan'
    | 'lila'
    | 'sistole'
    | 'diastole'
    | 'nadi'
    | 'nafas'
    | 'suhu'
    | 'tfu_cm'
    | 'refleks_patella'
    | 'jumlah_janin'
    | 'djj'
    | 'presentasi_janin'
    | 'letak_janin'
    | 'tbj_gram'
    | 'lab_hb'
    | 'lab_golongan_darah'
    | 'lab_rhesus'
    | 'lab_proteinuria'
    | 'lab_glukosa_sewaktu'
    | 'lab_glukosa_puasa'
    | 'lab_glukosa_2jpp'
    | 'lab_hiv'
    | 'lab_sifilis'
    | 'lab_hbsag'
    | 'lab_tb'
    | 'lab_malaria'
    | 'usg_tanggal'
    | 'usg_gs_mm'
    | 'usg_crl_mm'
    | 'usg_bpd_mm'
    | 'usg_hc_mm'
    | 'usg_ac_mm'
    | 'usg_fl_mm'
    | 'usg_sdp_mm'
    | 'usg_tbj_gram'
    | 'usg_usia_gestasi_minggu'
    | 'usg_hpl'
    | 'usg_plasenta'
    | 'usg_kesimpulan'
    | 'tablet_fe_jumlah'
    | 'status_imunisasi_tt'
    | 'materi_konseling'
    | 'tatalaksana'
    | 'keadaan_tiba'
    | 'keadaan_pulang'
    | 'tujuan_rujukan'
    | 'transportasi_rujukan'
    | 'alasan_rujukan'
    | 'tanggal_kontrol_berikutnya'
    | 'catatan_consent',
    string
> & {
    kunjungan_k: KunjunganK;
    pemeriksa_nakes_id: string | null;
    konjungtiva_anemis: boolean;
    edema_tungkai: boolean;
    lab_items: KiaAncLabItem[];
    usg_dilakukan: boolean;
    pe_risiko_sedang: string[];
    pe_risiko_tinggi: string[];
    tablet_fe_diberikan: boolean;
    tt_diberikan_hari_ini: boolean;
    tema_konseling: string[];
    dirujuk: boolean;
    informed_consent: boolean;
    version: number | null;
};

export type PncDraft = Record<
    | 'tanggal_pnc'
    | 'tanggal_bersalin'
    | 'hari_ke'
    | 'berat_badan'
    | 'tinggi_badan'
    | 'lila'
    | 'sistole'
    | 'diastole'
    | 'nadi'
    | 'nafas'
    | 'suhu'
    | 'keadaan_umum'
    | 'pendarahan_pervaginam'
    | 'tfu_nifas'
    | 'kontraksi_uteri'
    | 'warna_lokia'
    | 'bau_lokia'
    | 'kondisi_perineum'
    | 'luka_operasi'
    | 'payudara_asi'
    | 'produksi_asi'
    | 'bab'
    | 'bak'
    | 'vitamin_a_dosis'
    | 'tablet_fe_jumlah'
    | 'metode_kb'
    | 'tatalaksana'
    | 'keadaan_pulang'
    | 'tujuan_rujukan'
    | 'tanggal_kontrol_berikutnya'
    | 'catatan',
    string
> & {
    kia_episode_id: string | null;
    kunjungan_kf: KunjunganKfChoice;
    pemeriksa_nakes_id: string | null;
    tanda_infeksi: boolean;
    komplikasi_nifas: string[];
    vitamin_a_diberikan: boolean;
    tablet_fe_diberikan: boolean;
    kb_pasca_salin: boolean;
    konseling: string[];
    dirujuk: boolean;
    version: number | null;
};

export function buildAncDraft(
    data: KiaShowData,
    defaultPractitionerId: string | null,
): AncDraft {
    const a = data.current_anc;
    const s = data.synced_lab;
    const pre = data.prefill;
    return {
        kunjungan_k: a ? a.kunjungan_k : pre.suggested_kunjungan_k,
        tanggal_anc: a
            ? isoToLocalDateTime(a.tanggal_anc)
            : `${d10(data.visit.date)}T${nowLocalDateTime().slice(11)}`,
        pemeriksa_nakes_id: a
            ? a.pemeriksa_nakes_id
            : (pre.pemeriksa_nakes_id ?? defaultPractitionerId),
        keluhan_utama: str(a ? a.keluhan_utama : pre.keluhan_utama),
        status_obstetri_ringkas: str(a?.status_obstetri_ringkas),
        berat_badan: numStr(a ? a.berat_badan : pre.berat_badan),
        tinggi_badan: numStr(
            a
                ? a.tinggi_badan
                : (pre.tinggi_badan ?? data.active_episode?.tinggi_badan),
        ),
        lila: numStr(a?.lila),
        sistole: numStr(a ? a.sistole : pre.sistole),
        diastole: numStr(a ? a.diastole : pre.diastole),
        nadi: numStr(a ? a.nadi : pre.nadi),
        nafas: numStr(a ? a.nafas : pre.nafas),
        suhu: numStr(a ? a.suhu : pre.suhu),
        tfu_cm: numStr(a?.tfu_cm),
        konjungtiva_anemis: a?.konjungtiva_anemis ?? false,
        edema_tungkai: a?.edema_tungkai ?? false,
        refleks_patella: optVal(a?.refleks_patella),
        jumlah_janin: a ? String(a.jumlah_janin) : '1',
        djj: numStr(a?.djj),
        presentasi_janin: optVal(a?.presentasi_janin),
        letak_janin: str(a?.letak_janin),
        tbj_gram: numStr(a?.tbj_gram),
        lab_hb: numStr(a ? a.lab_hb : s.lab_hb),
        lab_golongan_darah: optVal(
            a
                ? a.lab_golongan_darah
                : (s.lab_golongan_darah?.toUpperCase() ?? pre.golongan_darah),
        ),
        lab_rhesus: optVal(
            a
                ? a.lab_rhesus
                : (normalizeSyncedRhesus(s.lab_rhesus) ?? pre.rhesus),
        ),
        lab_proteinuria: optVal(a ? a.lab_proteinuria : s.lab_proteinuria),
        lab_glukosa_sewaktu: numStr(
            a ? a.lab_glukosa_sewaktu : s.lab_glukosa_sewaktu,
        ),
        lab_glukosa_puasa: numStr(
            a ? a.lab_glukosa_puasa : s.lab_glukosa_puasa,
        ),
        lab_glukosa_2jpp: numStr(a ? a.lab_glukosa_2jpp : s.lab_glukosa_2jpp),
        lab_hiv: optVal(a ? a.lab_hiv : s.lab_hiv),
        lab_sifilis: optVal(a ? a.lab_sifilis : s.lab_sifilis),
        lab_hbsag: optVal(a ? a.lab_hbsag : s.lab_hbsag),
        lab_tb: optVal(a ? a.lab_tb : s.lab_tb),
        lab_malaria: optVal(a ? a.lab_malaria : s.lab_malaria),
        lab_items: [...(a ? a.lab_items : s.lab_items)],
        usg_dilakukan: a?.usg_dilakukan ?? false,
        usg_tanggal: a ? d10(a.usg_tanggal) : d10(data.visit.date),
        usg_gs_mm: numStr(a?.usg_gs_mm),
        usg_crl_mm: numStr(a?.usg_crl_mm),
        usg_bpd_mm: numStr(a?.usg_bpd_mm),
        usg_hc_mm: numStr(a?.usg_hc_mm),
        usg_ac_mm: numStr(a?.usg_ac_mm),
        usg_fl_mm: numStr(a?.usg_fl_mm),
        usg_sdp_mm: numStr(a?.usg_sdp_mm),
        usg_tbj_gram: numStr(a?.usg_tbj_gram),
        usg_usia_gestasi_minggu: numStr(a?.usg_usia_gestasi_minggu),
        usg_hpl: d10(a?.usg_hpl),
        usg_plasenta: str(a?.usg_plasenta),
        usg_kesimpulan: str(a?.usg_kesimpulan),
        pe_risiko_sedang: a ? [...a.pe_risiko_sedang] : [],
        pe_risiko_tinggi: a ? [...a.pe_risiko_tinggi] : [],
        tablet_fe_diberikan: a?.tablet_fe_diberikan ?? false,
        tablet_fe_jumlah: numStr(a?.tablet_fe_jumlah),
        status_imunisasi_tt: optVal(
            a ? a.status_imunisasi_tt : data.active_episode?.status_tt_terakhir,
        ),
        tt_diberikan_hari_ini: a?.tt_diberikan_hari_ini ?? false,
        tema_konseling: a ? [...a.tema_konseling] : [],
        materi_konseling: str(a?.materi_konseling),
        tatalaksana: str(a?.tatalaksana),
        keadaan_tiba: str(a?.keadaan_tiba),
        keadaan_pulang: str(a?.keadaan_pulang),
        dirujuk: a?.dirujuk ?? false,
        tujuan_rujukan: str(a?.tujuan_rujukan),
        transportasi_rujukan: str(a?.transportasi_rujukan),
        alasan_rujukan: str(a?.alasan_rujukan),
        tanggal_kontrol_berikutnya: d10(a?.tanggal_kontrol_berikutnya),
        informed_consent: a?.informed_consent ?? false,
        catatan_consent: str(a?.catatan_consent),
        version: a?.version ?? null,
    };
}

export function applySyncedLabToAncDraft(
    prev: AncDraft,
    s: KiaShowData['synced_lab'],
): AncDraft {
    const next: AncDraft = { ...prev, lab_items: [...s.lab_items] };
    const blood = s.lab_golongan_darah?.trim().toUpperCase();
    const rhesus = normalizeSyncedRhesus(s.lab_rhesus);
    if (blood) next.lab_golongan_darah = blood;
    if (rhesus) next.lab_rhesus = rhesus;
    for (const k of [
        'lab_hb',
        'lab_glukosa_sewaktu',
        'lab_glukosa_puasa',
        'lab_glukosa_2jpp',
    ] as const) {
        if (s[k] !== null) next[k] = String(s[k]);
    }
    for (const k of [
        'lab_proteinuria',
        'lab_hiv',
        'lab_sifilis',
        'lab_hbsag',
        'lab_tb',
        'lab_malaria',
    ] as const) {
        const val = s[k];
        if (val) next[k] = val;
    }
    return next;
}

const ancSpec = {
    str: [
        'keluhan_utama',
        'status_obstetri_ringkas',
        'refleks_patella',
        'presentasi_janin',
        'letak_janin',
        'lab_golongan_darah',
        'lab_rhesus',
        'lab_proteinuria',
        'lab_hiv',
        'lab_sifilis',
        'lab_hbsag',
        'lab_tb',
        'lab_malaria',
        'status_imunisasi_tt',
        'materi_konseling',
        'tatalaksana',
        'keadaan_tiba',
        'keadaan_pulang',
        'tanggal_kontrol_berikutnya',
        'catatan_consent',
    ],
    num: [
        'berat_badan',
        'tinggi_badan',
        'lila',
        'suhu',
        'tfu_cm',
        'lab_hb',
        'lab_glukosa_sewaktu',
        'lab_glukosa_puasa',
        'lab_glukosa_2jpp',
    ],
    int: ['sistole', 'diastole', 'nadi', 'nafas', 'djj', 'tbj_gram'],
};

export function buildAncPayload(
    d: AncDraft,
    data: KiaShowData,
    activeHpht: string,
    visitDateIso: string,
) {
    const ga = activeHpht
        ? computeGestationalAge(
              activeHpht,
              d.tanggal_anc.slice(0, 10) || visitDateIso,
          )
        : null;
    const u = d.usg_dilakukan;
    return parseDraftToSchema(
        d,
        ancSpec,
        {
            kia_episode_id: data.active_episode?.id ?? null,
            tanggal_anc: localDateTimeToIso(d.tanggal_anc),
            trimester: ga?.trimester ?? null,
            usia_kehamilan_minggu: ga?.weeks ?? null,
            usia_kehamilan_hari: ga?.days ?? null,
            jumlah_janin: pInt(d.jumlah_janin) ?? 1,
            usg_tanggal: u ? pStr(d.usg_tanggal) : null,
            usg_gs_mm: u ? pNum(d.usg_gs_mm) : null,
            usg_crl_mm: u ? pNum(d.usg_crl_mm) : null,
            usg_bpd_mm: u ? pNum(d.usg_bpd_mm) : null,
            usg_hc_mm: u ? pNum(d.usg_hc_mm) : null,
            usg_ac_mm: u ? pNum(d.usg_ac_mm) : null,
            usg_fl_mm: u ? pNum(d.usg_fl_mm) : null,
            usg_sdp_mm: u ? pNum(d.usg_sdp_mm) : null,
            usg_tbj_gram: u ? pInt(d.usg_tbj_gram) : null,
            usg_usia_gestasi_minggu: u ? pInt(d.usg_usia_gestasi_minggu) : null,
            usg_hpl: u ? pStr(d.usg_hpl) : null,
            usg_plasenta: u ? pStr(d.usg_plasenta) : null,
            usg_kesimpulan: u ? pStr(d.usg_kesimpulan) : null,
            tablet_fe_jumlah: d.tablet_fe_diberikan
                ? pInt(d.tablet_fe_jumlah)
                : null,
            tujuan_rujukan: d.dirujuk ? pStr(d.tujuan_rujukan) : null,
            transportasi_rujukan: d.dirujuk
                ? pStr(d.transportasi_rujukan)
                : null,
            alasan_rujukan: d.dirujuk ? pStr(d.alasan_rujukan) : null,
        },
        kiaAncInputSchema,
    );
}

export function buildPncDraft(
    data: KiaShowData,
    defaultPractitionerId: string | null,
): PncDraft {
    const p = data.current_pnc;
    const pre = data.prefill;
    const deliveryEp =
        data.episodes.find((ep) => ep.tanggal_bersalin !== null) ??
        data.active_episode ??
        data.episodes[0] ??
        null;
    const deliveryDate = d10(deliveryEp?.tanggal_bersalin);
    const visitDate = d10(data.visit.date);
    const days = deliveryDate
        ? daysBetweenIsoDates(deliveryDate, visitDate)
        : null;

    return {
        kia_episode_id: p ? p.kia_episode_id : (deliveryEp?.id ?? null),
        tanggal_pnc: p
            ? isoToLocalDateTime(p.tanggal_pnc)
            : `${visitDate}T${nowLocalDateTime().slice(11)}`,
        tanggal_bersalin: p ? d10(p.tanggal_bersalin) : deliveryDate,
        hari_ke: p
            ? numStr(p.hari_ke)
            : days !== null && days >= 0
              ? String(days)
              : '',
        kunjungan_kf: p
            ? p.kunjungan_kf
            : (pre.suggested_kunjungan_kf ??
              (days !== null && days >= 0 ? suggestKunjunganKf(days) : 'KF1')),
        pemeriksa_nakes_id: p
            ? p.pemeriksa_nakes_id
            : (pre.pemeriksa_nakes_id ?? defaultPractitionerId),
        berat_badan: numStr(p ? p.berat_badan : pre.berat_badan),
        tinggi_badan: numStr(p ? p.tinggi_badan : pre.tinggi_badan),
        lila: numStr(p?.lila),
        sistole: numStr(p ? p.sistole : pre.sistole),
        diastole: numStr(p ? p.diastole : pre.diastole),
        nadi: numStr(p ? p.nadi : pre.nadi),
        nafas: numStr(p ? p.nafas : pre.nafas),
        suhu: numStr(p ? p.suhu : pre.suhu),
        keadaan_umum: str(p?.keadaan_umum),
        pendarahan_pervaginam: str(p?.pendarahan_pervaginam),
        tfu_nifas: str(p?.tfu_nifas),
        kontraksi_uteri: str(p?.kontraksi_uteri),
        warna_lokia: str(p?.warna_lokia),
        bau_lokia: str(p?.bau_lokia),
        kondisi_perineum: str(p?.kondisi_perineum),
        luka_operasi: str(p?.luka_operasi),
        tanda_infeksi: p?.tanda_infeksi ?? false,
        payudara_asi: str(p?.payudara_asi),
        produksi_asi: str(p?.produksi_asi),
        bab: str(p?.bab),
        bak: str(p?.bak),
        komplikasi_nifas: p ? [...p.komplikasi_nifas] : [],
        vitamin_a_diberikan: p?.vitamin_a_diberikan ?? false,
        vitamin_a_dosis: p ? numStr(p.vitamin_a_dosis) : '200000',
        tablet_fe_diberikan: p?.tablet_fe_diberikan ?? false,
        tablet_fe_jumlah: numStr(p?.tablet_fe_jumlah),
        kb_pasca_salin: p?.kb_pasca_salin ?? false,
        metode_kb: optVal(p?.metode_kb),
        konseling: p ? [...p.konseling] : [],
        tatalaksana: str(p?.tatalaksana),
        keadaan_pulang: str(p?.keadaan_pulang),
        dirujuk: p?.dirujuk ?? false,
        tujuan_rujukan: str(p?.tujuan_rujukan),
        tanggal_kontrol_berikutnya: d10(p?.tanggal_kontrol_berikutnya),
        catatan: str(p?.catatan),
        version: p?.version ?? null,
    };
}

const pncSpec = {
    str: [
        'tanggal_bersalin',
        'keadaan_umum',
        'pendarahan_pervaginam',
        'tfu_nifas',
        'kontraksi_uteri',
        'warna_lokia',
        'bau_lokia',
        'kondisi_perineum',
        'luka_operasi',
        'payudara_asi',
        'produksi_asi',
        'bab',
        'bak',
        'tatalaksana',
        'keadaan_pulang',
        'tanggal_kontrol_berikutnya',
        'catatan',
    ],
    num: ['berat_badan', 'tinggi_badan', 'lila', 'suhu'],
    int: ['sistole', 'diastole', 'nadi', 'nafas'],
};

export function buildPncPayload(d: PncDraft, visitDateIso: string) {
    const autoDays = d.tanggal_bersalin
        ? daysBetweenIsoDates(
              d.tanggal_bersalin,
              d.tanggal_pnc.slice(0, 10) || visitDateIso,
          )
        : null;
    return parseDraftToSchema(
        d,
        pncSpec,
        {
            tanggal_pnc: localDateTimeToIso(d.tanggal_pnc),
            hari_ke:
                pInt(d.hari_ke) ??
                (autoDays !== null && autoDays >= 0 ? autoDays : null),
            vitamin_a_dosis: d.vitamin_a_diberikan
                ? pInt(d.vitamin_a_dosis)
                : null,
            tablet_fe_jumlah: d.tablet_fe_diberikan
                ? pInt(d.tablet_fe_jumlah)
                : null,
            metode_kb: d.kb_pasca_salin ? pStr(d.metode_kb) : null,
            tujuan_rujukan: d.dirujuk ? pStr(d.tujuan_rujukan) : null,
        },
        kiaPncInputSchema,
    );
}
