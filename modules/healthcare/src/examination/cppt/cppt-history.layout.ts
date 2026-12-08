import {
    cell,
    letterheadBlocks,
    paragraph,
    signatureBlocks,
    wordDocument,
    type BuiltinLayout,
    type Row,
} from '@core/platform/reporting/index.ts';

const row = (
    cells: ReturnType<typeof cell>[],
    options: Omit<Row, 'cells'> = {},
): Row => ({ cells, ...options });

function cpptHistoryA4(): Uint8Array {
    return wordDocument({
        paper: { widthMm: 210, heightMm: 297 },
        marginMm: 12,
        font: 'Arial',
        fontSize: 9,
        body: [
            ...letterheadBlocks({ name: 13, detail: 9 }),
            paragraph(
                'RIWAYAT CATATAN PERKEMBANGAN PASIEN TERINTEGRASI (CPPT)',
                {
                    align: 'center',
                    bold: true,
                    size: 12,
                    spaceAfter: 8,
                },
            ),
            {
                kind: 'table',
                widths: [20, 30, 20, 30],
                borders: 'grid',
                rows: [
                    row([
                        cell('Nama Pasien', { bold: true }),
                        cell('{patient_name}'),
                        cell('No. RM', { bold: true }),
                        cell('{medical_record_number}'),
                    ]),
                    row([
                        cell('Tanggal Lahir', { bold: true }),
                        cell('{birth_date}'),
                        cell('Jenis Kelamin', { bold: true }),
                        cell('{gender}'),
                    ]),
                ],
            },
            paragraph('', { spaceAfter: 6 }),
            {
                kind: 'table',
                widths: [22, 18, 60],
                borders: 'grid',
                rows: [
                    row(
                        [
                            cell('Waktu & Unit', { bold: true }),
                            cell('PPA & Dokter', { bold: true }),
                            cell('Catatan SOAP', { bold: true }),
                        ],
                        { header: true },
                    ),
                    row(
                        [
                            cell([
                                paragraph('{#entries}{recorded_at}', {
                                    bold: true,
                                }),
                                paragraph('{unit_name}'),
                                paragraph('Sumber: {source}'),
                                paragraph('Reg: {registration_number}'),
                                paragraph('Bukti: {examination_number}'),
                            ]),
                            cell([
                                paragraph('Dokter: {doctor_name}'),
                                paragraph('PPA: {ppa_name}'),
                            ]),
                            cell([
                                paragraph('S: {subjective_text}'),
                                paragraph('O: {objective_text}'),
                                paragraph('A: {assessment_text}'),
                                paragraph('P: {plan_text}{/entries}'),
                            ]),
                        ],
                        { cantSplit: true },
                    ),
                ],
            },
            paragraph('', { spaceAfter: 10 }),
            ...signatureBlocks([], {
                dated: 'Dicetak {printed.at} oleh {printed.by}',
                signers: 'Mengetahui,',
            }),
        ],
    });
}

export const cpptHistoryLayouts: [BuiltinLayout, ...BuiltinLayout[]] = [
    {
        format: 'docx',
        key: 'cppt-history-a4',
        name: 'Riwayat CPPT A4',
        language: 'id',
        document: cpptHistoryA4,
    },
];
