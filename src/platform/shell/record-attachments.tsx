import {
    Attachment,
    AttachmentAction,
    AttachmentActions,
    AttachmentContent,
    AttachmentDescription,
    AttachmentMedia,
    AttachmentTitle,
    AttachmentTrigger,
} from '@operations-metta/ui/attachment';
import { Button } from '@operations-metta/ui/button';
import { useI18n } from '@operations-metta/ui/i18n';
import { useConfirmation } from '@operations-metta/ui/use-confirmation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
    Archive,
    Download,
    FileImage,
    FileSpreadsheet,
    FileText,
    Paperclip,
} from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api, errorText, orpc, type ApiBody } from './api.ts';
import { download, fetchFile, openOrDownload } from './print-action.tsx';

type Row = ApiBody<'attachmentList'>['data'][number];

function iconOf(fileName: string): ReactNode {
    const extension = fileName.split('.').pop()?.toLowerCase();
    if (extension === 'png' || extension === 'jpg' || extension === 'jpeg')
        return <FileImage aria-hidden="true" />;
    if (extension === 'xlsx') return <FileSpreadsheet aria-hidden="true" />;
    return <FileText aria-hidden="true" />;
}

// Tab Lampiran di FactBox kartu record, padanan FactBox Attachments BC. Batas ukuran dan jenis berkas dibaca dari
// server. Hak melampirkan dan mengarsipkan mengikuti hak mengubah record-nya, juga dijawab server. Record yang belum
// disimpan belum bisa diberi lampiran.
export function RecordAttachments({
    recordType,
    recordId,
}: {
    recordType: string;
    recordId: string | null;
}): ReactNode {
    const { t } = useI18n();
    if (!recordId)
        return (
            <p className="px-1 text-sm text-muted-foreground">
                {t('Simpan dulu record ini untuk melampirkan berkas.')}
            </p>
        );
    return (
        <SavedRecordAttachments recordType={recordType} recordId={recordId} />
    );
}

function SavedRecordAttachments({
    recordType,
    recordId,
}: {
    recordType: string;
    recordId: string;
}): ReactNode {
    const { t, formatRegion } = useI18n();
    const params = { recordType, recordId };
    const queryClient = useQueryClient();
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const { confirm, confirmation } = useConfirmation();
    const list = useQuery(
        orpc.attachmentList.queryOptions({ input: { params, query: {} } }),
    );
    const refresh = () =>
        queryClient.invalidateQueries({
            queryKey: orpc.attachmentList.key({ input: { params } }),
        });
    const fileUrl = (row: Row, save: boolean) =>
        `/api/v1/records/${encodeURIComponent(recordType)}/${encodeURIComponent(recordId)}/attachments/${row.id}/file${save ? '?download=1' : ''}`;

    if (list.isPending)
        return (
            <p className="px-1 text-sm text-muted-foreground">
                {t('Memuat lampiran…')}
            </p>
        );
    if (list.isError)
        return (
            <p className="px-1 text-sm text-destructive">
                {errorText(list.error, t('Lampiran belum bisa dimuat.'), t)}
            </p>
        );
    const { data: rows, can_change: canChange, limits } = list.data.body;
    const accept = limits.extensions
        .map((extension) => `.${extension}`)
        .join(',');
    const size = (bytes: number) => {
        const megabytes = bytes >= 1024 * 1024;
        const value = new Intl.NumberFormat(formatRegion, {
            maximumFractionDigits: 1,
        }).format(megabytes ? bytes / 1024 / 1024 : bytes / 1024);
        return `${value} ${megabytes ? 'MB' : 'KB'}`;
    };
    const uploadedAt = (value: string | null) =>
        value
            ? new Date(value).toLocaleString(formatRegion, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
              })
            : '';

    const upload = async (files: FileList | null) => {
        const chosen = [...(files ?? [])];
        if (!chosen.length) return;
        const tooLarge = chosen.find(
            (file) => file.size > limits.max_kb * 1024,
        );
        if (tooLarge) {
            toast.error(
                t('{name} lebih besar dari {size} MB.', {
                    name: tooLarge.name,
                    size: limits.max_kb / 1024,
                }),
            );
            return;
        }
        setBusy(true);
        try {
            for (const file of chosen)
                await api.attachmentUpload({ params, body: { file } });
            toast.success(t('Lampiran ditambahkan.'));
        } catch (caught) {
            toast.error(errorText(caught, t('Lampiran belum ditambahkan.'), t));
        } finally {
            setBusy(false);
            if (input.current) input.current.value = '';
            await refresh();
        }
    };

    const archive = async (row: Row) => {
        const confirmed = await confirm({
            title: t('Arsipkan lampiran'),
            description: t(
                'Lampiran "{name}" tidak tampil lagi di record ini.',
                { name: row.file_name },
            ),
            confirmLabel: t('Arsipkan'),
            destructive: true,
        });
        if (!confirmed) return;
        try {
            await api.attachmentArchive({
                params: { ...params, id: row.id },
                body: { version: row.version },
            });
            toast.success(t('Lampiran diarsipkan.'));
        } catch (caught) {
            toast.error(errorText(caught, t('Lampiran belum diarsipkan.'), t));
        }
        await refresh();
    };

    const open = async (row: Row) => {
        try {
            await openOrDownload(fileUrl(row, false));
        } catch (caught) {
            toast.error(errorText(caught, t('Lampiran belum bisa dibuka.'), t));
        }
    };

    const save = async (row: Row) => {
        try {
            download(await fetchFile(fileUrl(row, true)));
        } catch (caught) {
            toast.error(
                errorText(caught, t('Lampiran belum bisa diunduh.'), t),
            );
        }
    };

    return (
        <div className="flex flex-col gap-3">
            {canChange && (
                <div className="flex flex-col gap-1">
                    <input
                        ref={input}
                        type="file"
                        multiple
                        accept={accept}
                        className="hidden"
                        aria-label={t('Pilih berkas lampiran')}
                        onChange={(event) => void upload(event.target.files)}
                    />
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="self-start"
                        disabled={busy}
                        onClick={() => input.current?.click()}
                    >
                        <Paperclip aria-hidden="true" />
                        {busy ? t('Mengunggah…') : t('Lampirkan berkas')}
                    </Button>
                    <p className="text-xs text-muted-foreground">
                        {t('{types}, paling besar {size} MB per berkas.', {
                            types: limits.extensions
                                .map((extension) => extension.toUpperCase())
                                .join(', '),
                            size: limits.max_kb / 1024,
                        })}
                    </p>
                </div>
            )}
            {rows.length === 0 ? (
                <p className="px-1 text-sm text-muted-foreground">
                    {t('Belum ada lampiran.')}
                </p>
            ) : (
                <div className="flex flex-col gap-2">
                    {rows.map((row) => (
                        <Attachment key={row.id} className="w-full" size="sm">
                            <AttachmentMedia>
                                {iconOf(row.file_name)}
                            </AttachmentMedia>
                            <AttachmentContent>
                                <AttachmentTitle title={row.file_name}>
                                    {row.file_name}
                                </AttachmentTitle>
                                <AttachmentDescription>
                                    {[
                                        size(row.size_bytes),
                                        uploadedAt(row.created_at),
                                        row.created_by_name,
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </AttachmentDescription>
                            </AttachmentContent>
                            <AttachmentTrigger
                                aria-label={t('Buka {name}', {
                                    name: row.file_name,
                                })}
                                onClick={() => void open(row)}
                            />
                            <AttachmentActions>
                                <AttachmentAction
                                    type="button"
                                    aria-label={t('Unduh {name}', {
                                        name: row.file_name,
                                    })}
                                    onClick={() => void save(row)}
                                >
                                    <Download aria-hidden="true" />
                                </AttachmentAction>
                                {canChange && (
                                    <AttachmentAction
                                        type="button"
                                        aria-label={t('Arsipkan {name}', {
                                            name: row.file_name,
                                        })}
                                        onClick={() => void archive(row)}
                                    >
                                        <Archive aria-hidden="true" />
                                    </AttachmentAction>
                                )}
                            </AttachmentActions>
                        </Attachment>
                    ))}
                </div>
            )}
            {confirmation}
        </div>
    );
}
