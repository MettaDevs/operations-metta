import { Button } from '@operations-metta/ui/button';
import { Card, CardContent } from '@operations-metta/ui/card';
import {
    CollapsibleSection,
    CollapsibleSectionGroup,
} from '@operations-metta/ui/collapsible-section';
import { DataTable, DataTableText } from '@operations-metta/ui/data-table';
import type {
    DataTableColumn,
    DataTableRowAction,
} from '@operations-metta/ui/data-table';
import { displayDate } from '@operations-metta/ui/date-picker';
import {
    Dialog,
    DialogAction,
    DialogBody,
    DialogCancel,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@operations-metta/ui/dialog';
import { FormControl } from '@operations-metta/ui/form-control';
import { useI18n, useT } from '@operations-metta/ui/i18n';
import type { FormatRegion } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import { Select } from '@operations-metta/ui/select';
import { useConfirmation } from '@operations-metta/ui/use-confirmation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { toast } from 'sonner';
import {
    api,
    ApiError,
    download,
    errorText,
    fetchFile,
    orpc,
} from '@core/platform/shell/index.ts';
import {
    maxPatientDocumentBytes,
    patientDocumentCategories,
    patientDocumentMimeTypes,
    type PatientDocumentRow,
} from './patient-document.schema.ts';

const CUSTOM_CATEGORY_VALUE = '__custom__';
const ALLOWED_ACCEPT =
    '.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp';
const ALLOWED_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.webp'];

function formatUploadedAt(value: string, formatRegion: FormatRegion): string {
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

function isAllowedDocumentFile(file: File): boolean {
    if (patientDocumentMimeTypes.some((allowed) => allowed === file.type)) {
        return true;
    }
    const lowerName = file.name.toLowerCase();
    return ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
}

export function PatientDocumentsCard({
    patientId,
    registrationId,
    canManage,
    defaultOpen = false,
}: {
    patientId: string;
    registrationId: string | null;
    canManage: boolean;
    defaultOpen?: boolean;
}): ReactNode {
    const t = useT();
    const { formatRegion } = useI18n();
    const queryClient = useQueryClient();
    const { confirm, confirmation } = useConfirmation();

    const [page, setPage] = useState(1);
    const [uploadOpen, setUploadOpen] = useState(false);
    const [deletingId, setDeletingId] = useState<string | null>(null);

    const [categoryChoice, setCategoryChoice] = useState<string | null>(null);
    const [customCategory, setCustomCategory] = useState('');
    const [documentName, setDocumentName] = useState('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [formError, setFormError] = useState<string | null>(null);
    const [uploading, setUploading] = useState(false);

    const dialogContentRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const listQuery = useQuery(
        orpc.healthcarePatientDocumentList.queryOptions({
            input: {
                params: { patientId },
                query: { page, per_page: 10 },
            },
            select: (response) => response.body,
        }),
    );

    const rows = listQuery.data?.data ?? [];
    const total = listQuery.data?.total ?? 0;
    const totalPages = Math.max(1, listQuery.data?.total_pages ?? 1);

    const resetUploadForm = () => {
        setCategoryChoice(null);
        setCustomCategory('');
        setDocumentName('');
        setSelectedFile(null);
        setErrors({});
        setFormError(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const handleUploadOpenChange = (nextOpen: boolean) => {
        if (uploading) return;
        setUploadOpen(nextOpen);
        if (!nextOpen) {
            resetUploadForm();
        }
    };

    const handlePickFile = (file: File | null) => {
        setErrors((prev) => {
            const next = { ...prev };
            delete next.file;
            return next;
        });
        if (!file) {
            setSelectedFile(null);
            return;
        }
        if (file.size <= 0) {
            setSelectedFile(null);
            if (fileInputRef.current) fileInputRef.current.value = '';
            setErrors((prev) => ({
                ...prev,
                file: [t('Berkas dokumen tidak boleh kosong.')],
            }));
            return;
        }
        if (file.size > maxPatientDocumentBytes) {
            setSelectedFile(null);
            if (fileInputRef.current) fileInputRef.current.value = '';
            setErrors((prev) => ({
                ...prev,
                file: [t('Ukuran dokumen paling besar 5 MB.')],
            }));
            return;
        }
        if (!isAllowedDocumentFile(file)) {
            setSelectedFile(null);
            if (fileInputRef.current) fileInputRef.current.value = '';
            setErrors((prev) => ({
                ...prev,
                file: [t('Format dokumen harus PDF, PNG, JPG, atau WebP.')],
            }));
            return;
        }
        setSelectedFile(file);
    };

    const handleUploadSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const resolvedCategory =
            categoryChoice === CUSTOM_CATEGORY_VALUE
                ? customCategory.trim()
                : (categoryChoice ?? '').trim();
        const trimmedName = documentName.trim();
        const nextErrors: Record<string, string[]> = {};

        if (!resolvedCategory) {
            nextErrors.category = [t('Pilih atau isi kategori dokumen.')];
        } else if (resolvedCategory.length > 100) {
            nextErrors.category = [
                t('Kategori dokumen paling panjang 100 karakter.'),
            ];
        }

        if (!trimmedName) {
            nextErrors.document_name = [t('Isi nama dokumen.')];
        } else if (trimmedName.length > 200) {
            nextErrors.document_name = [
                t('Nama dokumen paling panjang 200 karakter.'),
            ];
        }

        if (!selectedFile) {
            nextErrors.file = [t('Pilih berkas PDF, PNG, JPG, atau WebP.')];
        } else if (selectedFile.size <= 0) {
            nextErrors.file = [t('Berkas dokumen tidak boleh kosong.')];
        } else if (selectedFile.size > maxPatientDocumentBytes) {
            nextErrors.file = [t('Ukuran dokumen paling besar 5 MB.')];
        } else if (!isAllowedDocumentFile(selectedFile)) {
            nextErrors.file = [
                t('Format dokumen harus PDF, PNG, JPG, atau WebP.'),
            ];
        }

        if (Object.keys(nextErrors).length > 0 || !selectedFile) {
            setErrors(nextErrors);
            setFormError(null);
            return;
        }

        setUploading(true);
        setErrors({});
        setFormError(null);
        try {
            await api.healthcarePatientDocumentUpload({
                params: { patientId },
                body: {
                    file: selectedFile,
                    category: resolvedCategory,
                    document_name: trimmedName,
                    ...(registrationId
                        ? { registration_id: registrationId }
                        : {}),
                },
            });
            toast.success(t('Dokumen pasien berhasil diunggah.'));
            setUploadOpen(false);
            resetUploadForm();
            await queryClient.invalidateQueries({
                queryKey: orpc.healthcarePatientDocumentList.key(),
            });
        } catch (caught) {
            if (
                caught instanceof ApiError &&
                Object.keys(caught.errors).length > 0
            ) {
                setErrors(caught.errors);
                setFormError(null);
            } else {
                setFormError(
                    errorText(
                        caught,
                        t('Dokumen pasien belum dapat diunggah.'),
                        t,
                    ),
                );
            }
        } finally {
            setUploading(false);
        }
    };

    const handleDelete = async (row: PatientDocumentRow) => {
        if (!canManage) return;
        const confirmed = await confirm({
            title: t('Hapus dokumen pasien'),
            description: t(
                'Apakah Anda yakin ingin menghapus dokumen "{name}"?',
                { name: row.document_name },
            ),
            confirmLabel: t('Hapus'),
            destructive: true,
        });
        if (!confirmed) return;

        setDeletingId(row.id);
        try {
            await api.healthcarePatientDocumentDelete({
                params: { patientId, id: row.id },
                body: { version: row.version },
            });
            toast.success(t('Dokumen pasien berhasil dihapus.'));
            if (rows.length <= 1 && page > 1) {
                setPage((current) => Math.max(1, current - 1));
            }
            await queryClient.invalidateQueries({
                queryKey: orpc.healthcarePatientDocumentList.key(),
            });
        } catch (caught) {
            toast.error(
                errorText(caught, t('Dokumen pasien belum dapat dihapus.'), t),
            );
        } finally {
            setDeletingId(null);
        }
    };

    const handleDownload = async (row: PatientDocumentRow) => {
        try {
            const file = await fetchFile(row.download_url);
            download(file);
        } catch (caught) {
            toast.error(
                errorText(caught, t('Dokumen pasien belum dapat diunduh.'), t),
            );
        }
    };

    const getRowActions = (): DataTableRowAction[] => [
        {
            id: 'view',
            label: t('Lihat'),
            icon: <Eye aria-hidden="true" />,
        },
        {
            id: 'download',
            label: t('Unduh'),
            icon: <Download aria-hidden="true" />,
        },
        ...(canManage
            ? [
                  {
                      id: 'delete',
                      label: t('Hapus'),
                      icon: <Trash2 aria-hidden="true" />,
                      destructive: true,
                      separatorBefore: true,
                  },
              ]
            : []),
    ];

    const handleRowAction = (actionId: string, row: PatientDocumentRow) => {
        switch (actionId) {
            case 'view':
                window.open(row.view_url, '_blank', 'noopener,noreferrer');
                break;
            case 'download':
                void handleDownload(row);
                break;
            case 'delete':
                if (deletingId !== row.id) void handleDelete(row);
                break;
            default:
                break;
        }
    };

    const columns: DataTableColumn<PatientDocumentRow>[] = [
        {
            id: 'uploaded_at',
            header: t('Tanggal Upload'),
            width: 112,
            minWidth: 92,
            cell: (row) => (
                <DataTableText>
                    {formatUploadedAt(row.uploaded_at, formatRegion)}
                </DataTableText>
            ),
        },
        {
            id: 'category',
            header: t('Kategori'),
            width: 84,
            minWidth: 70,
            cell: (row) => <DataTableText>{row.category}</DataTableText>,
        },
        {
            id: 'document_name',
            header: t('Nama Dokumen'),
            width: 110,
            minWidth: 85,
            cell: (row) => <DataTableText>{row.document_name}</DataTableText>,
        },
        {
            id: 'file_name',
            header: t('Nama File'),
            width: 100,
            minWidth: 80,
            cell: (row) => <DataTableText>{row.file_name}</DataTableText>,
        },
    ];

    const categoryItems = [
        ...patientDocumentCategories.map((category) => ({
            value: category,
            label: category,
        })),
        {
            value: CUSTOM_CATEGORY_VALUE,
            label: t('Kategori lainnya (ketik sendiri)'),
        },
    ];

    return (
        <Card className="overflow-hidden pb-0">
            {confirmation}
            <CardContent className="px-0 pt-2">
                <CollapsibleSectionGroup
                    defaultValue={defaultOpen ? ['patient-documents'] : []}
                >
                    <CollapsibleSection
                        value="patient-documents"
                        title={t('Dokumen Pasien')}
                        summary={
                            listQuery.isPending
                                ? t('Memuat…')
                                : t('{count} dokumen', { count: total })
                        }
                    >
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs text-muted-foreground">
                                    {t(
                                        'Menampilkan dokumen pasien dari urutan paling lama ke paling baru. Klik lihat untuk membuka file di tab baru.',
                                    )}
                                </p>
                                {canManage && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        onClick={() => setUploadOpen(true)}
                                    >
                                        <Plus aria-hidden="true" />
                                        {t('Tambah Dokumen')}
                                    </Button>
                                )}
                            </div>
                            {listQuery.isPending ? (
                                <p
                                    role="status"
                                    className="text-sm text-muted-foreground"
                                >
                                    {t('Memuat dokumen pasien…')}
                                </p>
                            ) : listQuery.isError ? (
                                <div className="space-y-2">
                                    <p
                                        role="alert"
                                        className="text-sm text-destructive"
                                    >
                                        {errorText(
                                            listQuery.error,
                                            t(
                                                'Dokumen pasien belum dapat dimuat.',
                                            ),
                                            t,
                                        )}
                                    </p>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        onClick={() => void listQuery.refetch()}
                                    >
                                        {t('Coba lagi')}
                                    </Button>
                                </div>
                            ) : (
                                <div className="-mx-3 -mb-3">
                                    <div className="border-t">
                                        <DataTable
                                            flush
                                            columns={columns}
                                            data={rows}
                                            getRowKey={(row) => row.id}
                                            getRowLabel={(row) =>
                                                row.document_name
                                            }
                                            getRowActions={getRowActions}
                                            onRowAction={handleRowAction}
                                            actionsPlacement="inline"
                                            scrollMode="inline"
                                            showRowNumbers={false}
                                            showColumnMenu={false}
                                            emptyMessage={t(
                                                'Belum ada dokumen pasien.',
                                            )}
                                        />
                                    </div>
                                    {totalPages > 1 && (
                                        <div className="flex items-center justify-between gap-2 border-t px-3 py-2">
                                            <Button
                                                type="button"
                                                size="xs"
                                                variant="outline"
                                                disabled={
                                                    page <= 1 ||
                                                    listQuery.isFetching
                                                }
                                                onClick={() =>
                                                    setPage((current) =>
                                                        Math.max(
                                                            1,
                                                            current - 1,
                                                        ),
                                                    )
                                                }
                                            >
                                                {t('Sebelumnya')}
                                            </Button>
                                            <span className="text-xs text-muted-foreground tabular-nums">
                                                {t('{page} / {totalPages}', {
                                                    page,
                                                    totalPages,
                                                })}
                                            </span>
                                            <Button
                                                type="button"
                                                size="xs"
                                                variant="outline"
                                                disabled={
                                                    page >= totalPages ||
                                                    listQuery.isFetching
                                                }
                                                onClick={() =>
                                                    setPage((current) =>
                                                        Math.min(
                                                            totalPages,
                                                            current + 1,
                                                        ),
                                                    )
                                                }
                                            >
                                                {t('Berikutnya')}
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </CollapsibleSection>
                </CollapsibleSectionGroup>
            </CardContent>

            <Dialog open={uploadOpen} onOpenChange={handleUploadOpenChange}>
                <DialogContent
                    size="compact"
                    ref={dialogContentRef}
                    onEscapeKeyDown={(event) => {
                        if (
                            dialogContentRef.current?.querySelector(
                                '[role="combobox"][aria-expanded="true"]',
                            )
                        ) {
                            event.preventDefault();
                        }
                    }}
                >
                    <form
                        noValidate
                        className="contents"
                        onSubmit={(event) => void handleUploadSubmit(event)}
                    >
                        <DialogHeader>
                            <DialogTitle>
                                {t('Tambah Dokumen Pasien')}
                            </DialogTitle>
                            <DialogDescription>
                                {t(
                                    'Unggah berkas pendukung pasien dalam format PDF, PNG, JPG, atau WebP maksimal 5 MB.',
                                )}
                            </DialogDescription>
                        </DialogHeader>
                        <DialogBody className="space-y-4">
                            {formError && (
                                <p
                                    role="alert"
                                    className="text-sm text-destructive"
                                >
                                    {formError}
                                </p>
                            )}
                            <FormControl
                                error={
                                    categoryChoice !== CUSTOM_CATEGORY_VALUE
                                        ? errors.category?.join(' ')
                                        : undefined
                                }
                            >
                                <Select
                                    label={t('Kategori')}
                                    required
                                    items={categoryItems}
                                    value={categoryChoice}
                                    onValueChange={(nextValue) => {
                                        setCategoryChoice(nextValue);
                                        setErrors((prev) => {
                                            const next = { ...prev };
                                            delete next.category;
                                            return next;
                                        });
                                    }}
                                    portalContainer={dialogContentRef}
                                    searchPlaceholder={t('Cari kategori…')}
                                    emptyMessage={t(
                                        'Kategori tidak ditemukan.',
                                    )}
                                />
                            </FormControl>
                            {categoryChoice === CUSTOM_CATEGORY_VALUE && (
                                <FormControl error={errors.category?.join(' ')}>
                                    <Input
                                        label={t('Kategori Khusus')}
                                        required
                                        maxLength={100}
                                        value={customCategory}
                                        onChange={(event) =>
                                            setCustomCategory(
                                                event.target.value,
                                            )
                                        }
                                    />
                                </FormControl>
                            )}
                            <FormControl
                                error={errors.document_name?.join(' ')}
                            >
                                <Input
                                    label={t('Nama Dokumen')}
                                    required
                                    maxLength={200}
                                    value={documentName}
                                    onChange={(event) =>
                                        setDocumentName(event.target.value)
                                    }
                                />
                            </FormControl>
                            <FormControl
                                error={errors.file?.join(' ')}
                                hint={t(
                                    'PDF, PNG, JPG, atau WebP maksimal 5 MB',
                                )}
                            >
                                <Input
                                    ref={fileInputRef}
                                    type="file"
                                    label={t('Berkas Dokumen')}
                                    required
                                    accept={ALLOWED_ACCEPT}
                                    data-error-field="file"
                                    onChange={(event) =>
                                        handlePickFile(
                                            event.target.files?.[0] ?? null,
                                        )
                                    }
                                />
                            </FormControl>
                        </DialogBody>
                        <DialogFooter>
                            <DialogAction type="submit" disabled={uploading}>
                                {uploading ? t('Mengunggah…') : t('Simpan')}
                            </DialogAction>
                            <DialogCancel disabled={uploading} />
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </Card>
    );
}
