import { describe, expect, test } from 'bun:test';
import type { Database } from '@core/platform/database/index.ts';
import type { McpToolContext } from '@core/platform/mcp/index.ts';
import { healthcareMcpTools } from '../../src/mcp/healthcare.mcp.ts';

function toolByName(name: string) {
    const tool = healthcareMcpTools.find((t) => t.name === name);
    if (!tool) throw new Error(`Missing MCP tool: ${name}`);
    return tool;
}

function makeContext(rowsResult: unknown[]): McpToolContext {
    const db = {
        async rows() {
            return rowsResult;
        },
    } as unknown as Database;
    return {
        db,
        referenceDb: db,
        tenantId: '01900000-0000-7000-8000-000000000001',
        userId: '01900000-0000-7000-8000-000000000002',
        permissions: new Set([
            'healthcare.examination.read',
            'healthcare.patient.read',
        ]),
    };
}

describe('healthcareMcpTools canonical record URLs', () => {
    test('healthcare_patient_search appends opaque patient_url', async () => {
        const pasienId = '01900000-0000-7000-8000-000000000010';
        const result = (await toolByName('healthcare_patient_search').execute(
            makeContext([
                {
                    pasien_id: pasienId,
                    nrm: 'K1.11.27.57',
                    nama_lengkap: 'Pasien Gigi Contoh',
                    tanggal_lahir: '1995-05-01',
                },
            ]),
            { query: 'Pasien Gigi' },
        )) as { patients: Array<Record<string, unknown>> };

        expect(result.patients).toHaveLength(1);
        expect(result.patients[0]?.patient_url).toBe(
            `/healthcare/patient/patients?patient=${pasienId}`,
        );
    });

    test('healthcare_patient_clinical_summary includes patient, visit, and examination URLs', async () => {
        const pasienId = '01900000-0000-7000-8000-000000000010';
        const registrasiId = '01900000-0000-7000-8000-000000000020';
        const tujuanId = '01900000-0000-7000-8000-000000000030';
        const result = (await toolByName(
            'healthcare_patient_clinical_summary',
        ).execute(
            makeContext([
                {
                    registrasi_id: registrasiId,
                    tujuan_id: tujuanId,
                    no_reg: 'KCD-02-REG-00000004',
                    tanggal_periksa: '2026-11-26',
                    nrm: 'K1.11.27.57',
                    pasien_nama: 'Pasien Gigi Contoh',
                    keluhan_utama: 'Sakit gigi',
                    keluhan_tambahan: null,
                },
            ]),
            { pasien_id: pasienId },
        )) as { examinations: Array<Record<string, unknown>> };

        expect(result.examinations[0]?.patient_url).toBe(
            `/healthcare/patient/patients?patient=${pasienId}`,
        );
        expect(result.examinations[0]?.visit_url).toBe(
            `/healthcare/registration/visits/${registrasiId}`,
        );
        expect(result.examinations[0]?.examination_url).toBe(
            `/healthcare/examination/queue/${tujuanId}`,
        );
    });

    test('healthcare_service_patient_report includes opaque URLs and handles null tujuan_id', async () => {
        const pasienId = '01900000-0000-7000-8000-000000000011';
        const registrasiId = '01900000-0000-7000-8000-000000000021';
        const tujuanId = '01900000-0000-7000-8000-000000000031';
        const result = (await toolByName(
            'healthcare_service_patient_report',
        ).execute(
            makeContext([
                {
                    registrasi_id: registrasiId,
                    pasien_id: pasienId,
                    tujuan_id: tujuanId,
                    no_reg: 'KCD-02-REG-00000004',
                    tanggal: '2026-11-26',
                    nrm: 'K1.11.27.57',
                    pasien_nama: 'Pasien Gigi Contoh',
                    jenis_kelamin: 'P',
                    umur_tahun: 30,
                    poli: 'Poli Gigi',
                    dokter: 'drg. Contoh Dua',
                    tipe_pasien: 'Umum',
                    jenis_kunjungan: 'lama',
                    status_periksa: 'diperiksa',
                    keluhan_utama: 'Gigi ngilu',
                    diagnosa_icd10: 'K02.1',
                    tindakan: null,
                    obat_resep: null,
                },
                {
                    registrasi_id: registrasiId,
                    pasien_id: pasienId,
                    tujuan_id: null,
                    no_reg: 'KCD-02-REG-00000003',
                    tanggal: '2026-11-25',
                    nrm: 'K1.11.27.57',
                    pasien_nama: 'Pasien Gigi Contoh',
                    jenis_kelamin: 'P',
                    umur_tahun: 30,
                    poli: 'Poli Gigi',
                    dokter: 'drg. Contoh Dua',
                    tipe_pasien: 'Umum',
                    jenis_kunjungan: 'baru',
                    status_periksa: 'selesai',
                    keluhan_utama: null,
                    diagnosa_icd10: null,
                    tindakan: null,
                    obat_resep: null,
                },
            ]),
            { date_from: '2026-11-01', section_nama: 'Poli Gigi' },
        )) as { patients: Array<Record<string, unknown>> };

        expect(result.patients[0]?.patient_url).toBe(
            `/healthcare/patient/patients?patient=${pasienId}`,
        );
        expect(result.patients[0]?.visit_url).toBe(
            `/healthcare/registration/visits/${registrasiId}`,
        );
        expect(result.patients[0]?.examination_url).toBe(
            `/healthcare/examination/queue/${tujuanId}`,
        );
        expect(result.patients[1]?.examination_url).toBeNull();
    });
});

describe('healthcareMcpTools diagnosis ICD-10 and Lainnya suggestions', () => {
    test('suggest_diagnosis_icd10 grounds codes against reference and tenant DBs and drops unknown codes', async () => {
        const refDb = {
            async rows() {
                return [
                    {
                        kode: 'K02.9',
                        nama: 'Dental caries, unspecified',
                        non_spesialis: true,
                    },
                    {
                        kode: 'K04.0',
                        nama: 'Pulpitis',
                        non_spesialis: true,
                    },
                ];
            },
        } as unknown as Database;
        const tenantDb = {
            async rows() {
                return [
                    {
                        id: '01900000-0000-7000-8000-000000000099',
                        kode: 'K04.0',
                        nama: 'Pulpitis',
                    },
                ];
            },
        } as unknown as Database;
        const ctx: McpToolContext = {
            db: tenantDb,
            referenceDb: refDb,
            tenantId: '01900000-0000-7000-8000-000000000001',
            userId: '01900000-0000-7000-8000-000000000002',
            permissions: new Set(['healthcare.examination.read']),
        };

        const result = (await toolByName('suggest_diagnosis_icd10').execute(
            ctx,
            {
                suggestions: [
                    { code: 'k02.9', reason: 'Karies gigi' },
                    { code: 'K04.0', reason: 'Nyeri berdenyut pulpa' },
                    { code: 'Z99.999', reason: 'Kode fiktif' },
                ],
            },
        )) as {
            _ui_action: string;
            count: number;
            suggestions: Array<Record<string, unknown>>;
        };

        expect(result._ui_action).toBe('suggest_diagnosis_icd10');
        expect(result.count).toBe(2);
        expect(result.suggestions[0]).toEqual({
            code: 'K02.9',
            name: 'Dental caries, unspecified',
            tenant_icd10_id: null,
            non_spesialis: true,
            reason: 'Karies gigi',
        });
        expect(result.suggestions[1]).toEqual({
            code: 'K04.0',
            name: 'Pulpitis',
            tenant_icd10_id: '01900000-0000-7000-8000-000000000099',
            non_spesialis: true,
            reason: 'Nyeri berdenyut pulpa',
        });
    });

    test('suggest_medical_record_fields returns all grounded Lainnya fields requested', async () => {
        const result = (await toolByName(
            'suggest_medical_record_fields',
        ).execute(makeContext([]), {
            plan: 'Pemeriksaan intraoral dan vitalitas gigi; pertimbangkan penambalan atau rujuk bila abses.',
            education:
                'Sikat gigi teratur, kurangi makanan manis/keras, kontrol bila nyeri memberat atau bengkak.',
            nursing_care_description:
                'D.0077 Nyeri Akut berhubungan dengan agen pencedera fisiologis.',
            nursing_actions:
                'Kaji skala nyeri PQRST; observasi tanda vital; kolaborasi dokter gigi.',
            observation:
                'Pasien mengeluh nyeri gigi kanan bawah saat mengunyah.',
            biopsychosocial: 'Perlu edukasi kebersihan rongga mulut harian.',
        })) as {
            _ui_action: string;
            filled_count: number;
            fields: Record<string, string>;
        };

        expect(result._ui_action).toBe('fill_medical_record_fields');
        expect(result.filled_count).toBe(6);
        expect(result.fields.plan).toContain('vitalitas gigi');
        expect(result.fields.education).toContain('makanan manis');
    });
});
