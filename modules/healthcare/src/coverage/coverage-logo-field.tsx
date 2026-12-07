import { Avatar, AvatarFallback } from '@operations-metta/ui/avatar';
import { Button } from '@operations-metta/ui/button';
import { FormControl } from '@operations-metta/ui/form-control';
import { Input } from '@operations-metta/ui/input';
import { Trash2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

const acceptedLogoTypes = 'image/png,image/jpeg,image/webp';
const maxLogoBytes = 512 * 1024;

function monogram(label: string): string {
    const [first, second] = label
        .trim()
        .split(/\s+/)
        .filter((word) => word.length > 0);
    if (!first) return '?';
    if (!second) return first.slice(0, 2).toUpperCase();
    return `${first[0] ?? ''}${second[0] ?? ''}`.toUpperCase();
}

export function CoverageLogoMark({
    logoUrl,
    label,
    hasIdentity = false,
    size = 'default',
}: {
    logoUrl: string | null;
    label: string;
    hasIdentity?: boolean;
    size?: 'sm' | 'default';
}): ReactNode {
    if (logoUrl) {
        return (
            <span
                className={
                    size === 'sm'
                        ? 'inline-flex h-6 w-8 shrink-0 items-center justify-center overflow-hidden rounded border border-border/70 bg-white p-0.5'
                        : 'inline-flex h-8 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border/70 bg-white p-0.5'
                }
            >
                <img
                    src={logoUrl}
                    alt={`Logo ${label}`}
                    className="h-full w-full object-contain"
                />
            </span>
        );
    }
    if (!hasIdentity) return null;
    return (
        <Avatar size={size === 'sm' ? 'sm' : 'default'}>
            <AvatarFallback className="text-xs font-semibold">
                {monogram(label)}
            </AvatarFallback>
        </Avatar>
    );
}

export function CoverageLogoField({
    currentUrl,
    draftFile,
    removeLogo,
    label,
    editing,
    error,
    hint,
    onDraftFileChange,
    onRemoveLogoChange,
}: {
    currentUrl: string | null;
    draftFile: File | null;
    removeLogo: boolean;
    label: string;
    editing: boolean;
    error?: string;
    hint: string;
    onDraftFileChange: (file: File | null) => void;
    onRemoveLogoChange: (remove: boolean) => void;
}): ReactNode {
    const inputRef = useRef<HTMLInputElement>(null);
    const inputId = useId();
    const [localError, setLocalError] = useState<string | null>(null);
    const previewUrl = useMemo(
        () => (draftFile ? URL.createObjectURL(draftFile) : null),
        [draftFile],
    );

    useEffect(() => {
        if (!previewUrl) return;
        return () => {
            URL.revokeObjectURL(previewUrl);
        };
    }, [previewUrl]);

    const visibleUrl = previewUrl ?? (removeLogo ? null : currentUrl);

    const pickFile = (file: File | null) => {
        setLocalError(null);
        if (!file) {
            onDraftFileChange(null);
            return;
        }
        if (
            file.type !== 'image/png' &&
            file.type !== 'image/jpeg' &&
            file.type !== 'image/webp'
        ) {
            setLocalError('Format logo harus PNG, JPG, atau WebP.');
            if (inputRef.current) inputRef.current.value = '';
            return;
        }
        if (file.size > maxLogoBytes) {
            setLocalError('Ukuran logo paling besar 512 KB.');
            if (inputRef.current) inputRef.current.value = '';
            return;
        }
        onRemoveLogoChange(false);
        onDraftFileChange(file);
    };

    return (
        <FormControl error={error ?? localError ?? undefined} hint={hint}>
            <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                    <CoverageLogoMark
                        logoUrl={visibleUrl}
                        label={label || 'Penjamin'}
                        hasIdentity
                    />
                    <span className="text-sm text-muted-foreground">
                        {draftFile
                            ? `Siap diunggah saat disimpan: ${draftFile.name}`
                            : removeLogo
                              ? 'Logo akan dihapus saat disimpan.'
                              : currentUrl
                                ? 'Logo aktif'
                                : 'Belum ada logo; inisial dipakai sebagai pengganti.'}
                    </span>
                    {editing && (draftFile || (currentUrl && !removeLogo)) && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                                setLocalError(null);
                                if (inputRef.current)
                                    inputRef.current.value = '';
                                if (draftFile) {
                                    onDraftFileChange(null);
                                    return;
                                }
                                onRemoveLogoChange(true);
                            }}
                        >
                            <Trash2 aria-hidden="true" />
                            {draftFile ? 'Batalkan berkas' : 'Hapus logo'}
                        </Button>
                    )}
                </div>
                {editing && (
                    <Input
                        id={inputId}
                        ref={inputRef}
                        type="file"
                        label="Logo (PNG, JPG, WebP · maks. 512 KB)"
                        accept={acceptedLogoTypes}
                        data-error-field="file"
                        onChange={(event) =>
                            pickFile(event.target.files?.[0] ?? null)
                        }
                    />
                )}
            </div>
        </FormControl>
    );
}
