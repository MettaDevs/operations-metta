import {
    cell,
    letterheadBlocks,
    paragraph,
    signatureBlocks,
    wordDocument,
    type BuiltinLayout,
    type Paragraph,
    type Row,
} from '@core/platform/reporting/index.ts';

const row = (...cells: ReturnType<typeof cell>[]): Row => ({ cells });

function conditionalCellLines(tag: string, text: string): Paragraph[] {
    return [paragraph(`{#${tag}}`), paragraph(text), paragraph(`{/${tag}}`)];
}

function cpptEntryA4(): Uint8Array {
    return wordDocument({
        paper: { widthMm: 210, heightMm: 297 },
        marginMm: 15,
        font: 'Arial',
        fontSize: 10,
        body: [
            ...letterheadBlocks({ name: 13, detail: 9 }),
            paragraph('CATATAN PERKEMBANGAN PASIEN TERINTEGRASI (CPPT)', {
                align: 'center',
                bold: true,
                size: 12,
                spaceAfter: 8,
            }),
            {
                kind: 'table',
                widths: [25, 25, 25, 25],
                borders: 'grid',
                rows: [
                    row(
                        cell('Nama Pasien', { bold: true }),
                        cell('{patient_name}'),
                        cell('No. RM', { bold: true }),
                        cell('{medical_record_number}'),
                    ),
                    row(
                        cell('Tanggal Lahir', { bold: true }),
                        cell('{birth_date}'),
                        cell('Jenis Kelamin', { bold: true }),
                        cell('{gender}'),
                    ),
                    row(
                        cell('Unit / Poli', { bold: true }),
                        cell('{unit_name}'),
                        cell('Sumber', { bold: true }),
                        cell('{source}'),
                    ),
                    row(
                        cell('No. Registrasi', { bold: true }),
                        cell('{registration_number}'),
                        cell('No. Pemeriksaan', { bold: true }),
                        cell('{examination_number}'),
                    ),
                    row(
                        cell('Waktu', { bold: true }),
                        cell('{recorded_at}'),
                        cell('Dokter / PPA', { bold: true }),
                        cell('{doctor_name} / {ppa_name}'),
                    ),
                ],
            },
            paragraph('', { spaceAfter: 6 }),
            {
                kind: 'table',
                widths: [18, 82],
                borders: 'grid',
                rows: [
                    row(
                        cell('Subjektif (S)', { bold: true }),
                        cell([
                            paragraph('Keluhan utama: {chief_complaint}'),
                            ...conditionalCellLines(
                                'additional_complaint',
                                'Keluhan tambahan: {additional_complaint}',
                            ),
                            ...conditionalCellLines(
                                'present_history',
                                'Riwayat sekarang: {present_history}',
                            ),
                            ...conditionalCellLines(
                                'past_history',
                                'Riwayat dahulu: {past_history}',
                            ),
                            ...conditionalCellLines(
                                'family_history',
                                'Riwayat keluarga: {family_history}',
                            ),
                        ]),
                    ),
                    row(
                        cell('Objektif (O)', { bold: true }),
                        cell('{objective_summary}'),
                    ),
                    row(
                        cell('Asesmen (A)', { bold: true }),
                        cell([
                            ...conditionalCellLines(
                                'assessment_summary',
                                '{assessment_summary}',
                            ),
                            ...conditionalCellLines(
                                'diagnoses',
                                '- [{icd10_code}] {icd10_name} ({type_name}, {case_name})',
                            ),
                        ]),
                    ),
                    row(
                        cell('Perencanaan (P)', { bold: true }),
                        cell([
                            ...conditionalCellLines(
                                'drug_therapy',
                                'Terapi obat: {drug_therapy}',
                            ),
                            ...conditionalCellLines(
                                'non_drug_therapy',
                                'Terapi non-obat: {non_drug_therapy}',
                            ),
                            ...conditionalCellLines(
                                'procedures',
                                'Tindakan: {procedure_name} ({quantity}x)',
                            ),
                            ...conditionalCellLines(
                                'prescription_lines',
                                'Resep: {drug_label} ({quantity}, {signa}, {usage_instruction})',
                            ),
                        ]),
                    ),
                ],
            },
            paragraph('', { spaceAfter: 10 }),
            ...signatureBlocks(
                [
                    { caption: 'Dokter Pemeriksa', name: '{doctor_name}' },
                    { caption: 'Perawat / PPA', name: '{ppa_name}' },
                ],
                {
                    dated: 'Dicetak {printed.at} oleh {printed.by}',
                    signers: 'Mengetahui,',
                },
            ),
        ],
    });
}

export const cpptEntryLayouts: [BuiltinLayout, ...BuiltinLayout[]] = [
    {
        format: 'docx',
        key: 'cppt-entry-a4',
        name: 'CPPT Pemeriksaan A4',
        language: 'id',
        document: cpptEntryA4,
    },
];
