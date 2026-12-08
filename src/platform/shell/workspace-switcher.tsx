import { ActionButton } from '@operations-metta/ui/action-button';
import { Button } from '@operations-metta/ui/button';
import {
    Field,
    FieldDescription,
    FieldError,
    FieldLabel,
} from '@operations-metta/ui/field';
import { FormGrid } from '@operations-metta/ui/form-control';
import { useT } from '@operations-metta/ui/i18n';
import { Select } from '@operations-metta/ui/select';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from '@operations-metta/ui/sheet';
import { Building2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { api, ApiError, errorText } from './api.ts';
import type { ShellData } from './api.ts';
import { FormErrorHeader } from './form-error-header.tsx';

// Pemilih tempat kerja, dipindah dari workspace-switcher CoreERP: ruang kerja (tenant), legal entity, dan unit kerja
// aktif. Server memeriksa pilihan terhadap yang terjangkau (PUT /api/v1/workspace-context) dan menyimpannya di sesi.
export function WorkspaceSwitcher({
    membership,
    workspace,
}: {
    membership: NonNullable<ShellData['auth']['membership']>;
    workspace: ShellData['workspace'];
}) {
    const t = useT();
    const contentRef = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [membershipId, setMembershipId] = useState(membership.id);
    const [legalEntityId, setLegalEntityId] = useState(
        workspace.active_legal_entity?.id ?? null,
    );
    const [orgUnitId, setOrgUnitId] = useState(
        workspace.active_org_unit?.id ?? null,
    );
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>(
        {},
    );

    const changingWorkspace = membershipId !== membership.id;
    const changed =
        changingWorkspace ||
        legalEntityId !== (workspace.active_legal_entity?.id ?? null) ||
        orgUnitId !== (workspace.active_org_unit?.id ?? null);
    const contextLabel = [
        membership.tenant_name,
        workspace.active_legal_entity?.name,
        workspace.active_org_unit?.name,
    ]
        .filter(Boolean)
        .join(' · ');

    const changeOpen = (nextOpen: boolean) => {
        if (saving) return;
        if (nextOpen) {
            setMembershipId(membership.id);
            setLegalEntityId(workspace.active_legal_entity?.id ?? null);
            setOrgUnitId(workspace.active_org_unit?.id ?? null);
            setError(null);
            setFieldErrors({});
        }
        setOpen(nextOpen);
    };

    const apply = async () => {
        setSaving(true);
        setError(null);
        setFieldErrors({});
        try {
            await api.workspace({
                body: {
                    membership_id: membershipId,
                    legal_entity_id: changingWorkspace ? null : legalEntityId,
                    org_unit_id: changingWorkspace ? null : orgUnitId,
                },
            });
            // Muat ulang penuh agar daftar dan isian tidak menyimpan konteks sebelumnya.
            window.location.reload();
        } catch (caught) {
            if (caught instanceof ApiError && caught.status < 500)
                setFieldErrors(caught.errors);
            setError(
                errorText(
                    caught,
                    t('Tempat kerja belum berubah. Coba lagi.'),
                    t,
                ),
            );
            setSaving(false);
        }
    };

    return (
        <Sheet open={open} onOpenChange={changeOpen}>
            <SheetTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('Pilih tempat kerja: {context}', {
                        context: contextLabel,
                    })}
                    title={contextLabel}
                >
                    <Building2 aria-hidden="true" />
                </Button>
            </SheetTrigger>
            <SheetContent
                ref={contentRef}
                side="right"
                className="w-full gap-0 p-0 sm:max-w-lg"
                showCloseButton={!saving}
            >
                <SheetHeader className="border-b px-6 py-5 pr-12">
                    <SheetTitle>{t('Tempat kerja')}</SheetTitle>
                    <SheetDescription>
                        {t(
                            'Daftar transaksi mengikuti legal entity aktif. Unit kerja menjadi pilihan awal transaksi baru. Hak akses Anda tetap berlaku.',
                        )}
                    </SheetDescription>
                </SheetHeader>
                {(error || Object.keys(fieldErrors).length > 0) && (
                    <FormErrorHeader
                        className="px-6 pt-4"
                        scopeRef={contentRef}
                        message={error}
                        errors={fieldErrors}
                        operation={t('Tempat kerja belum berubah')}
                    />
                )}
                <form
                    noValidate
                    className="flex min-h-0 flex-1 flex-col"
                    onSubmit={(event) => {
                        event.preventDefault();
                        void apply();
                    }}
                >
                    <div className="flex-1 overflow-y-auto px-6 py-6">
                        <fieldset disabled={saving}>
                            <FormGrid columns={1}>
                                <Field
                                    data-error-field="membership_id"
                                    data-invalid={!!fieldErrors.membership_id}
                                >
                                    {workspace.memberships.length > 1 ? (
                                        <Select
                                            label={t('Ruang kerja')}
                                            value={membershipId}
                                            onValueChange={(value) =>
                                                value && setMembershipId(value)
                                            }
                                            items={workspace.memberships.map(
                                                (item) => ({
                                                    value: item.id,
                                                    label: item.tenant_name,
                                                }),
                                            )}
                                            searchPlaceholder={t(
                                                'Cari ruang kerja…',
                                            )}
                                            emptyMessage={t(
                                                'Ruang kerja tidak ditemukan.',
                                            )}
                                            portalContainer={contentRef}
                                        />
                                    ) : (
                                        <>
                                            <FieldLabel>
                                                {t('Ruang kerja')}
                                            </FieldLabel>
                                            <p className="text-sm">
                                                {membership.tenant_name}
                                            </p>
                                        </>
                                    )}
                                    <FieldError>
                                        {fieldErrors.membership_id?.join(' ')}
                                    </FieldError>
                                </Field>
                                {changingWorkspace ? (
                                    <FieldDescription>
                                        {t(
                                            'Terapkan untuk membuka ruang kerja ini. Setelah itu, pilih legal entity dan unit yang tersedia di dalamnya.',
                                        )}
                                    </FieldDescription>
                                ) : (
                                    <>
                                        <Field
                                            data-error-field="legal_entity_id"
                                            data-invalid={
                                                !!fieldErrors.legal_entity_id
                                            }
                                        >
                                            {workspace.legal_entities.length >
                                            1 ? (
                                                <Select
                                                    label={t('Legal entity')}
                                                    value={legalEntityId}
                                                    onValueChange={(value) =>
                                                        value &&
                                                        setLegalEntityId(value)
                                                    }
                                                    items={workspace.legal_entities.map(
                                                        (item) => ({
                                                            value: item.id,
                                                            label: item.name,
                                                        }),
                                                    )}
                                                    searchPlaceholder={t(
                                                        'Cari legal entity…',
                                                    )}
                                                    emptyMessage={t(
                                                        'Legal entity tidak ditemukan.',
                                                    )}
                                                    portalContainer={contentRef}
                                                />
                                            ) : (
                                                <>
                                                    <FieldLabel>
                                                        {t('Legal entity')}
                                                    </FieldLabel>
                                                    <p className="text-sm">
                                                        {workspace
                                                            .active_legal_entity
                                                            ?.name ??
                                                            t(
                                                                'Belum ada legal entity yang tersedia.',
                                                            )}
                                                    </p>
                                                </>
                                            )}
                                            <FieldError>
                                                {fieldErrors.legal_entity_id?.join(
                                                    ' ',
                                                )}
                                            </FieldError>
                                        </Field>
                                        <Field
                                            data-error-field="org_unit_id"
                                            data-invalid={
                                                !!fieldErrors.org_unit_id
                                            }
                                        >
                                            {workspace.org_units.length > 1 ? (
                                                <Select
                                                    label={t('Unit kerja')}
                                                    value={orgUnitId}
                                                    onValueChange={(value) =>
                                                        value &&
                                                        setOrgUnitId(value)
                                                    }
                                                    items={workspace.org_units.map(
                                                        (item) => ({
                                                            value: item.id,
                                                            label: item.name,
                                                        }),
                                                    )}
                                                    searchPlaceholder={t(
                                                        'Cari unit kerja…',
                                                    )}
                                                    emptyMessage={t(
                                                        'Unit kerja tidak ditemukan.',
                                                    )}
                                                    portalContainer={contentRef}
                                                />
                                            ) : (
                                                <>
                                                    <FieldLabel>
                                                        {t('Unit kerja')}
                                                    </FieldLabel>
                                                    <p className="text-sm">
                                                        {workspace
                                                            .active_org_unit
                                                            ?.name ??
                                                            t(
                                                                'Belum ada unit kerja yang tersedia.',
                                                            )}
                                                    </p>
                                                </>
                                            )}
                                            <FieldError>
                                                {fieldErrors.org_unit_id?.join(
                                                    ' ',
                                                )}
                                            </FieldError>
                                        </Field>
                                    </>
                                )}
                                <FieldDescription>
                                    {t(
                                        'Halaman akan dimuat ulang saat diterapkan. Selesaikan isian yang belum disimpan sebelum berpindah.',
                                    )}
                                </FieldDescription>
                            </FormGrid>
                        </fieldset>
                    </div>
                    <SheetFooter className="border-t sm:flex-row sm:justify-end">
                        <ActionButton
                            action="cancel"
                            type="button"
                            disabled={saving}
                            onClick={() => changeOpen(false)}
                        />
                        <Button
                            type="submit"
                            disabled={saving || !changed || !membershipId}
                        >
                            {saving ? t('Menerapkan…') : t('Terapkan')}
                        </Button>
                    </SheetFooter>
                </form>
            </SheetContent>
        </Sheet>
    );
}
