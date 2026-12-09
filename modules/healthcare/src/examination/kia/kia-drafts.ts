import {
    d10,
    numStr,
    optVal,
    parseDraftToSchema,
    pStr,
    str,
    type KiaShowData,
} from './kia-helpers.ts';
import {
    kiaEpisodeInputSchema,
    type KiaEpisode,
    type KiaEpisodeCloseReason,
} from './kia.schema.ts';

export type EpisodeDraft = Record<
    | 'kehamilan_ke'
    | 'tanggal_mulai'
    | 'tanggal_bersalin'
    | 'hpht'
    | 'hpl'
    | 'buku_kia'
    | 'tgl_terima_buku_kia'
    | 'golongan_darah'
    | 'rhesus'
    | 'gravida'
    | 'partus'
    | 'abortus'
    | 'anak_hidup'
    | 'lahir_mati'
    | 'lahir_kurang_bulan'
    | 'jarak_kehamilan_bulan'
    | 'tgl_persalinan_sebelumnya'
    | 'cara_persalinan_terakhir'
    | 'penolong_terakhir'
    | 'status_tt_terakhir'
    | 'riwayat_kb_terakhir'
    | 'berat_sebelum_hamil'
    | 'tinggi_badan'
    | 'suami_nama'
    | 'suami_nik'
    | 'suami_umur'
    | 'suami_telp'
    | 'suami_pekerjaan'
    | 'rencana_penolong'
    | 'rencana_tempat_lahir'
    | 'rencana_pendamping'
    | 'rencana_transportasi'
    | 'rencana_pendonor'
    | 'gol_darah_pendonor'
    | 'nama_kader'
    | 'posyandu'
    | 'keterangan_disabilitas'
    | 'riwayat_komplikasi'
    | 'riwayat_penyakit_kronis'
    | 'riwayat_penyakit_keluarga'
    | 'catatan',
    string
> & {
    dokter_id: string | null;
    asisten_bidan_id: string | null;
    perawat_id: string | null;
    p4k_stiker: boolean;
    ikut_kelas_ibu: boolean;
    disabilitas: boolean;
    perilaku_berisiko: string[];
    kspr_faktor: string[];
    version: number | null;
};

export type CloseEpisodeDraft = {
    alasan_tutup: KiaEpisodeCloseReason;
    tanggal_selesai: string;
    tanggal_bersalin: string;
    catatan: string;
};

export const buildCloseDraft = (
    data: KiaShowData,
    ep: KiaEpisode | null,
): CloseEpisodeDraft => ({
    alasan_tutup: 'melahirkan',
    tanggal_selesai: d10(data.visit.date),
    tanggal_bersalin: d10(ep?.tanggal_bersalin),
    catatan: '',
});

export function buildEpisodeDraft(
    data: KiaShowData,
    episode: KiaEpisode | null,
    defaultPractitionerId: string | null,
    nextKehamilanKe?: number,
): EpisodeDraft {
    const e = episode;
    const last = data.episodes[0] ?? null;
    const src = e ?? last;
    return {
        kehamilan_ke: e
            ? String(e.kehamilan_ke)
            : String(nextKehamilanKe ?? (last ? last.kehamilan_ke + 1 : 1)),
        tanggal_mulai: e ? d10(e.tanggal_mulai) : d10(data.visit.date),
        tanggal_bersalin: d10(e?.tanggal_bersalin),
        hpht: d10(e?.hpht),
        hpl: d10(e?.hpl),
        dokter_id: e
            ? e.dokter_id
            : (data.prefill.pemeriksa_nakes_id ?? defaultPractitionerId),
        asisten_bidan_id: e?.asisten_bidan_id ?? null,
        perawat_id: e?.perawat_id ?? null,
        buku_kia: e ? optVal(e.buku_kia) : 'punya',
        tgl_terima_buku_kia: d10(e?.tgl_terima_buku_kia),
        golongan_darah: optVal(
            e ? e.golongan_darah : data.prefill.golongan_darah,
        ),
        rhesus: optVal(e ? e.rhesus : data.prefill.rhesus),
        gravida: numStr(e?.gravida),
        partus: numStr(e?.partus),
        abortus: numStr(e?.abortus),
        anak_hidup: numStr(e?.anak_hidup),
        lahir_mati: numStr(e?.lahir_mati),
        lahir_kurang_bulan: numStr(e?.lahir_kurang_bulan),
        jarak_kehamilan_bulan: numStr(e?.jarak_kehamilan_bulan),
        tgl_persalinan_sebelumnya: d10(e?.tgl_persalinan_sebelumnya),
        cara_persalinan_terakhir: str(e?.cara_persalinan_terakhir),
        penolong_terakhir: str(e?.penolong_terakhir),
        status_tt_terakhir: optVal(e?.status_tt_terakhir),
        riwayat_kb_terakhir: str(e?.riwayat_kb_terakhir),
        berat_sebelum_hamil: numStr(e?.berat_sebelum_hamil),
        tinggi_badan: numStr(e ? e.tinggi_badan : data.prefill.tinggi_badan),
        suami_nama: str(src?.suami_nama),
        suami_nik: str(src?.suami_nik),
        suami_umur: numStr(src?.suami_umur),
        suami_telp: str(src?.suami_telp),
        suami_pekerjaan: str(src?.suami_pekerjaan),
        rencana_penolong: str(e?.rencana_penolong),
        rencana_tempat_lahir: str(e?.rencana_tempat_lahir),
        rencana_pendamping: str(e?.rencana_pendamping),
        rencana_transportasi: str(e?.rencana_transportasi),
        rencana_pendonor: str(e?.rencana_pendonor),
        gol_darah_pendonor: optVal(e?.gol_darah_pendonor),
        p4k_stiker: e?.p4k_stiker ?? false,
        ikut_kelas_ibu: e?.ikut_kelas_ibu ?? false,
        nama_kader: str(src?.nama_kader),
        posyandu: str(src?.posyandu),
        disabilitas: src?.disabilitas ?? false,
        keterangan_disabilitas: str(src?.keterangan_disabilitas),
        perilaku_berisiko: e ? [...e.perilaku_berisiko] : [],
        riwayat_komplikasi: str(src?.riwayat_komplikasi),
        riwayat_penyakit_kronis: str(src?.riwayat_penyakit_kronis),
        riwayat_penyakit_keluarga: str(src?.riwayat_penyakit_keluarga),
        kspr_faktor: e ? [...e.kspr_faktor] : [],
        catatan: str(e?.catatan),
        version: e?.version ?? null,
    };
}

const epSpec = {
    int: [
        'kehamilan_ke',
        'gravida',
        'partus',
        'abortus',
        'anak_hidup',
        'lahir_mati',
        'lahir_kurang_bulan',
        'jarak_kehamilan_bulan',
        'suami_umur',
    ],
    num: ['berat_sebelum_hamil', 'tinggi_badan'],
    str: [
        'tanggal_mulai',
        'tanggal_bersalin',
        'hpht',
        'hpl',
        'buku_kia',
        'tgl_terima_buku_kia',
        'golongan_darah',
        'rhesus',
        'tgl_persalinan_sebelumnya',
        'cara_persalinan_terakhir',
        'penolong_terakhir',
        'status_tt_terakhir',
        'riwayat_kb_terakhir',
        'suami_nama',
        'suami_nik',
        'suami_telp',
        'suami_pekerjaan',
        'rencana_penolong',
        'rencana_tempat_lahir',
        'rencana_pendamping',
        'rencana_transportasi',
        'rencana_pendonor',
        'gol_darah_pendonor',
        'nama_kader',
        'posyandu',
        'riwayat_komplikasi',
        'riwayat_penyakit_kronis',
        'riwayat_penyakit_keluarga',
        'catatan',
    ],
};

export const buildEpisodePayload = (d: EpisodeDraft) =>
    parseDraftToSchema(
        d,
        epSpec,
        {
            keterangan_disabilitas: d.disabilitas
                ? pStr(d.keterangan_disabilitas)
                : null,
        },
        kiaEpisodeInputSchema,
    );
