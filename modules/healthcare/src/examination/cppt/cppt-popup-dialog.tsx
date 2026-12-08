import { Badge } from '@operations-metta/ui/badge';
import { Button } from '@operations-metta/ui/button';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import type { DataTableColumn } from '@operations-metta/ui/data-table';
import { displayDate } from '@operations-metta/ui/date-picker';
import {
    Dialog,
    DialogBody,
    DialogCancel,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogToolbar,
} from '@operations-metta/ui/dialog';
import { useI18n, useT } from '@operations-metta/ui/i18n';
import type { FormatRegion } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import { Select } from '@operations-metta/ui/select';
import { useQuery } from '@tanstack/react-query';
import { LoaderCircle, Printer, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import {
    errorText,
    openOrDownload,
    orpc,
    PrintAction,
} from '@core/platform/shell/index.ts';
import type { CpptPopupEntry } from './cppt.schema.ts';

function formatEntryDateTime(
    value: string,
    formatRegion: FormatRegion,
): string {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        return displayDate(value);
    }
    return parsed.toLocaleString(formatRegion, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function LabelValueList({
    items,
    emptyText,
}: {
    items: readonly [string, string | null | undefined][];
    emptyText: string;
}): ReactNode {
    const filled = items.filter(
        ([, val]) => val !== null && val !== undefined && val.trim() !== '',
    );
    if (filled.length === 0) {
        return <span className="text-muted-foreground">{emptyText}</span>;
    }
    return (
        <dl className="space-y-1 text-xs break-words whitespace-normal">
            {filled.map(([label, val]) => (
                <div key={label} className="leading-relaxed">
                    <dt className="inline font-medium text-muted-foreground">
                        {label}
                        {': '}
                    </dt>
                    <dd className="inline whitespace-pre-line text-foreground">
                        {val}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

function formatNumberUnit(value: number | null, unit: string): string | null {
    return value === null ? null : `${value} ${unit}`;
}

export function CpptPopupDialog({
    destinationId,
    open,
    onOpenChange,
}: {
    destinationId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();
    const contentRef = useRef<HTMLDivElement>(null);

    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(15);
    const [searchInput, setSearchInput] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [printingId, setPrintingId] = useState<string | null>(null);

    useEffect(() => {
        const timer = setTimeout(() => {
            const trimmed = searchInput.trim();
            setDebouncedSearch((previous) => {
                if (previous !== trimmed) {
                    setPage(1);
                }
                return trimmed;
            });
        }, 300);
        return () => clearTimeout(timer);
    }, [searchInput]);

    const popupQuery = useQuery({
        ...orpc.healthcareCpptPopup.queryOptions({
            input: {
                params: { id: destinationId },
                query: {
                    page,
                    per_page: perPage,
                    ...(debouncedSearch ? { q: debouncedSearch } : {}),
                },
            },
            select: (response) => response.body,
        }),
        enabled: open,
    });

    const rows = popupQuery.data?.data ?? [];
    const totalPages = Math.max(1, popupQuery.data?.total_pages ?? 1);
    const total = popupQuery.data?.total ?? 0;

    const handlePrintEntry = async (row: CpptPopupEntry) => {
        setPrintingId(row.id);
        try {
            await openOrDownload(
                '/api/v1/reports/' +
                    encodeURIComponent('healthcare.cppt-entry') +
                    '/records/' +
                    encodeURIComponent(row.id) +
                    '?destination_id=' +
                    encodeURIComponent(destinationId) +
                    '&source_kind=' +
                    encodeURIComponent(row.source_kind),
            );
        } catch (caught) {
            toast.error(
                errorText(caught, t('Dokumen CPPT belum dapat dicetak.'), t),
            );
        } finally {
            setPrintingId(null);
        }
    };

    const pageSizeItems = ['15', '25', '50'].map((count) => ({
        value: count,
        label: t('{count} per halaman', { count }),
    }));

    const columns: DataTableColumn<CpptPopupEntry>[] = [
        {
            id: 'print',
            header: '#',
            width: 56,
            align: 'center',
            content: 'control',
            cell: (row) => (
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={printingId === row.id}
                    aria-label={t('Print CPPT')}
                    title={t('Print CPPT')}
                    onClick={() => void handlePrintEntry(row)}
                >
                    {printingId === row.id ? (
                        <LoaderCircle
                            aria-hidden="true"
                            className="animate-spin"
                        />
                    ) : (
                        <Printer aria-hidden="true" />
                    )}
                </Button>
            ),
        },
        {
            id: 'unit_date',
            header: t('Unit & Tanggal'),
            width: 210,
            content: 'control',
            cell: (row) => (
                <div className="space-y-1 text-xs break-words whitespace-normal">
                    <div className="font-medium text-foreground">
                        {row.unit_name}
                    </div>
                    <div className="text-muted-foreground tabular-nums">
                        {row.registration_number}
                    </div>
                    <div className="text-muted-foreground">
                        {formatEntryDateTime(row.date_time, formatRegion)}
                    </div>
                    <div>
                        <Badge
                            variant={
                                row.source_kind === 'simpus'
                                    ? 'default'
                                    : 'outline'
                            }
                        >
                            {row.source}
                        </Badge>
                    </div>
                </div>
            ),
        },
        {
            id: 'ppa',
            header: t('Profesional Pemberi Asuhan (PPA)'),
            width: 170,
            content: 'control',
            cell: (row) => (
                <div className="text-xs break-words whitespace-normal">
                    <DataTableText multiline>
                        {row.ppa_name ?? '-'}
                    </DataTableText>
                </div>
            ),
        },
        {
            id: 'subjective',
            header: t('Subjektif'),
            width: 250,
            content: 'control',
            cell: (row) => {
                const { subjective } = row;
                const items: [string, string | null][] = [
                    [t('Keluhan Utama'), subjective.chief_complaint],
                    [t('Keluhan Tambahan'), subjective.additional_complaint],
                    ...(subjective.history_none
                        ? []
                        : ([
                              [
                                  t('Riwayat Penyakit Pasien'),
                                  subjective.present_history,
                              ],
                              [
                                  t('Riwayat Penyakit Dahulu'),
                                  subjective.past_history,
                              ],
                              [
                                  t('Riwayat Penyakit Keluarga'),
                                  subjective.family_history,
                              ],
                          ] satisfies [string, string | null][])),
                ];
                return <LabelValueList items={items} emptyText="-" />;
            },
        },
        {
            id: 'objective',
            header: t('Objektif'),
            width: 230,
            content: 'control',
            cell: (row) => {
                const { objective } = row;
                const items: [string, string | null][] = [
                    [t('Kesadaran'), objective.consciousness],
                    [
                        t('Sistole'),
                        formatNumberUnit(objective.systolic, 'mmHg'),
                    ],
                    [
                        t('Diastole'),
                        formatNumberUnit(objective.diastolic, 'mmHg'),
                    ],
                    [
                        t('Tinggi Badan'),
                        formatNumberUnit(objective.height, 'cm'),
                    ],
                    [
                        t('Berat Badan'),
                        formatNumberUnit(objective.weight, 'kg'),
                    ],
                    [
                        t('Lingkar Perut'),
                        formatNumberUnit(objective.waist_circumference, 'cm'),
                    ],
                    [
                        t('Detak Nadi'),
                        formatNumberUnit(objective.pulse_rate, t('x/menit')),
                    ],
                    [
                        t('Nafas'),
                        formatNumberUnit(
                            objective.respiratory_rate,
                            t('x/menit'),
                        ),
                    ],
                    [
                        t('Oksigenasi'),
                        formatNumberUnit(objective.oxygen_saturation, '%'),
                    ],
                    [t('Suhu'), formatNumberUnit(objective.temperature, 'C')],
                    [
                        t('Skala Nyeri'),
                        objective.pain_scale === null
                            ? null
                            : `${objective.pain_scale} /10`,
                    ],
                ];
                return <LabelValueList items={items} emptyText="-" />;
            },
        },
        {
            id: 'assessment',
            header: t('Asesmen'),
            width: 220,
            content: 'control',
            cell: (row) => {
                const { assessment } = row;
                if (assessment.diagnoses.length > 0) {
                    return (
                        <ul className="space-y-1 text-xs break-words whitespace-normal">
                            {assessment.diagnoses.map((diagnosis, idx) => (
                                <li key={`${diagnosis.icd10_code}-${idx}`}>
                                    <span className="font-medium">
                                        ({diagnosis.icd10_code}){' '}
                                        {diagnosis.icd10_name}
                                    </span>{' '}
                                    <span className="text-muted-foreground">
                                        {diagnosis.type_name} ·{' '}
                                        {diagnosis.case_name}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    );
                }
                return (
                    <div className="text-xs break-words whitespace-normal">
                        <DataTableText multiline>
                            {assessment.text ?? '-'}
                        </DataTableText>
                    </div>
                );
            },
        },
        {
            id: 'plan',
            header: t('Perencanaan'),
            width: 250,
            content: 'control',
            cell: (row) => {
                const { plan } = row;
                const procedureText =
                    plan.procedures.length > 0
                        ? plan.procedures
                              .map((item) => `${item.name} (${item.quantity})`)
                              .join(', ')
                        : null;
                const prescriptionItems = plan.prescriptions.flatMap(
                    (prescription) =>
                        prescription.lines
                            .filter((line) => line.drug_name !== null)
                            .map((line) => {
                                const name = line.substitute_name
                                    ? `${line.drug_name ?? ''} (${t('diganti {name}', { name: line.substitute_name })})`
                                    : (line.drug_name ?? '');
                                return [name, line.quantity, line.signa]
                                    .filter(Boolean)
                                    .join(' · ');
                            }),
                );
                const prescriptionText =
                    prescriptionItems.length > 0
                        ? prescriptionItems.join('\n')
                        : null;
                const items: [string, string | null][] = [
                    [t('Terapi Obat'), plan.drug_therapy],
                    [t('Terapi Non Obat'), plan.non_drug_therapy],
                    [t('Tindakan'), procedureText],
                    [t('Resep'), prescriptionText],
                ];
                return <LabelValueList items={items} emptyText="-" />;
            },
        },
        {
            id: 'doctor',
            header: t('Dokter'),
            width: 170,
            content: 'control',
            cell: (row) => (
                <div className="text-xs break-words whitespace-normal">
                    <DataTableText multiline>
                        {row.doctor_name ?? '-'}
                    </DataTableText>
                </div>
            ),
        },
    ];

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                size="full"
                ref={contentRef}
                onEscapeKeyDown={(event) => {
                    if (
                        contentRef.current?.querySelector(
                            '[role="combobox"][aria-expanded="true"]',
                        )
                    ) {
                        event.preventDefault();
                    }
                }}
            >
                <DialogHeader>
                    <DialogTitle>
                        {t(
                            'Riwayat Catatan Perkembangan Pasien Terintegrasi (CPPT)',
                        )}
                    </DialogTitle>
                </DialogHeader>
                <DialogToolbar className="justify-between gap-2 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <PrintAction
                            report="healthcare.cppt-history"
                            recordId={destinationId}
                            parameters={
                                debouncedSearch ? { q: debouncedSearch } : {}
                            }
                            label={t('Print Semua')}
                        />
                        <div className="w-40">
                            <Select
                                items={pageSizeItems}
                                value={String(perPage)}
                                onValueChange={(value) => {
                                    if (!value) return;
                                    setPerPage(Number(value));
                                    setPage(1);
                                }}
                                portalContainer={contentRef}
                                ariaLabel={t('Jumlah baris per halaman')}
                                searchPlaceholder={t('Cari…')}
                            />
                        </div>
                    </div>
                    <div className="relative w-full sm:w-64">
                        <Search
                            aria-hidden="true"
                            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                            type="search"
                            value={searchInput}
                            onChange={(event) =>
                                setSearchInput(event.target.value)
                            }
                            placeholder={t('Cari CPPT...')}
                            aria-label={t('Cari CPPT')}
                            className="pl-8"
                        />
                    </div>
                </DialogToolbar>
                <DialogBody>
                    {popupQuery.isPending ? (
                        <p
                            role="status"
                            className="text-sm text-muted-foreground"
                        >
                            {t('Memuat riwayat CPPT…')}
                        </p>
                    ) : popupQuery.isError ? (
                        <div className="space-y-2">
                            <p
                                role="alert"
                                className="text-sm text-destructive"
                            >
                                {errorText(
                                    popupQuery.error,
                                    t('Riwayat CPPT belum dapat dimuat.'),
                                    t,
                                )}
                            </p>
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => void popupQuery.refetch()}
                            >
                                {t('Coba lagi')}
                            </Button>
                        </div>
                    ) : (
                        <DataTable
                            columns={columns}
                            data={rows}
                            getRowKey={(row) => `${row.source_kind}-${row.id}`}
                            scrollMode="inline"
                            showRowNumbers={false}
                            emptyMessage={t('Belum ada riwayat CPPT.')}
                        />
                    )}
                </DialogBody>
                <DialogFooter className="justify-between">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span className="tabular-nums">
                            {t('Halaman {page} dari {totalPages}', {
                                page,
                                totalPages,
                            })}
                        </span>
                        <span className="tabular-nums">
                            {t('({total} entri)', { total })}
                        </span>
                    </div>
                    <div className="flex items-center gap-2">
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={page <= 1 || popupQuery.isFetching}
                            onClick={() =>
                                setPage((current) => Math.max(1, current - 1))
                            }
                        >
                            {t('Sebelumnya')}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={
                                page >= totalPages || popupQuery.isFetching
                            }
                            onClick={() =>
                                setPage((current) =>
                                    Math.min(totalPages, current + 1),
                                )
                            }
                        >
                            {t('Berikutnya')}
                        </Button>
                        <DialogCancel>{t('Tutup')}</DialogCancel>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
