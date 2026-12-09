import { ActionButton } from '@operations-metta/ui/action-button';
import { Button } from '@operations-metta/ui/button';
import {
    CollapsibleSection,
    CollapsibleSectionGroup,
} from '@operations-metta/ui/collapsible-section';
import { Field, FieldLabel } from '@operations-metta/ui/field';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Select } from '@operations-metta/ui/select';
import { Switch } from '@operations-metta/ui/switch';
import { useSuspenseQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { z } from 'zod';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
    api,
    ApiError,
    definePage,
    errorText,
    FormErrorHeader,
    orpc,
    useUnsavedChangesGuard,
    type ApiBody,
} from '../../platform/shell/index.ts';

type Settings = ApiBody<'satusehatSettings'>;
const route = getRouteApi('/_app/satusehat/settings');
const searchSchema = z.object({
    facility: z.union([z.uuid(), z.literal('legal')]).optional(),
});

function ConnectionForm({
    settings,
    onSaved,
    facilitySelector,
}: {
    settings: Settings;
    facilitySelector: ReactNode;
    onSaved: () => Promise<void>;
}): ReactNode {
    const t = useT();
    const saved = settings.data;
    const [organization, setOrganization] = useState(
        saved?.organization_id ?? '',
    );
    const [clientId, setClientId] = useState('');
    const [secret, setSecret] = useState('');
    const [enabled, setEnabled] = useState(saved?.enabled ?? false);
    const [busy, setBusy] = useState<'save' | 'test' | null>(null);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [message, setMessage] = useState<string | null>(null);
    const [result, setResult] = useState<string | null>(null);
    const dirty =
        organization !== (saved?.organization_id ?? '') ||
        enabled !== (saved?.enabled ?? false) ||
        clientId !== '' ||
        secret !== '';

    function clearFeedback() {
        setErrors({});
        setMessage(null);
        setResult(null);
    }

    function reset() {
        setOrganization(saved?.organization_id ?? '');
        setClientId('');
        setSecret('');
        setEnabled(saved?.enabled ?? false);
        clearFeedback();
    }

    const leaveGuard = useUnsavedChangesGuard(dirty, reset);

    async function save() {
        if (busy || !dirty || !settings.can_manage) return;
        clearFeedback();
        setBusy('save');
        try {
            await api.satusehatSettingsUpdate({
                body: {
                    organization_id: organization.trim(),
                    ...(settings.facility_id
                        ? { facility_id: settings.facility_id }
                        : {}),
                    ...(clientId.trim() ? { client_id: clientId.trim() } : {}),
                    ...(secret ? { client_secret: secret } : {}),
                    enabled,
                },
            });
            setOrganization(organization.trim());
            setClientId('');
            setSecret('');
            toast.success(t('Pengaturan koneksi disimpan.'));
            await onSaved();
        } catch (error) {
            if (error instanceof ApiError && Object.keys(error.errors).length)
                setErrors(error.errors);
            else
                setMessage(
                    errorText(
                        error,
                        t('Pengaturan koneksi gagal disimpan.'),
                        t,
                    ),
                );
        } finally {
            setBusy(null);
        }
    }

    async function testConnection() {
        clearFeedback();
        setBusy('test');
        try {
            const { body } = await api.satusehatConnectionTest({
                body: settings.facility_id
                    ? { facility_id: settings.facility_id }
                    : {},
            });
            const name = body.data.name;
            setResult(
                name
                    ? t('Koneksi Sandbox berhasil untuk {name}.', { name })
                    : t('Koneksi Sandbox berhasil.'),
            );
        } catch (error) {
            setMessage(
                errorText(error, t('Koneksi Sandbox gagal diperiksa.'), t),
            );
        } finally {
            setBusy(null);
        }
    }

    const editing = settings.can_manage && busy === null;
    return (
        <div className="flex h-full min-h-0 flex-1 flex-col">
            <RecordActionBar title={t('Pengaturan koneksi')}>
                {settings.can_manage && (
                    <>
                        <ActionButton
                            action="save"
                            type="submit"
                            form="satusehat-settings"
                            disabled={!dirty || !editing}
                            pending={busy === 'save'}
                        />
                        <ActionButton
                            action="cancel"
                            onClick={reset}
                            disabled={!dirty || !editing}
                        />
                        <Button
                            variant="outline"
                            type="button"
                            disabled={!saved || dirty || !editing}
                            onClick={() => void testConnection()}
                        >
                            {busy === 'test'
                                ? t('Menguji koneksi…')
                                : t('Tes koneksi')}
                        </Button>
                    </>
                )}
            </RecordActionBar>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
                <div className="mb-4 max-w-sm">{facilitySelector}</div>
                <form
                    id="satusehat-settings"
                    noValidate
                    onSubmit={(event) => {
                        event.preventDefault();
                        void save();
                    }}
                >
                    <FormErrorHeader errors={errors} message={message} />
                    {result && (
                        <p role="status" className="pb-3 text-sm">
                            {result}
                        </p>
                    )}
                    <CollapsibleSectionGroup defaultValue={['sandbox']}>
                        <CollapsibleSection
                            value="sandbox"
                            title={t('SATUSEHAT Sandbox')}
                        >
                            <FormGrid>
                                <FormControl
                                    data-error-field="organization_id"
                                    error={errors.organization_id?.[0]}
                                >
                                    <Input
                                        label={t('Organization ID')}
                                        required
                                        value={organization}
                                        readOnly={Boolean(saved) || !editing}
                                        onChange={(event) =>
                                            setOrganization(event.target.value)
                                        }
                                    />
                                </FormControl>
                                {settings.can_manage && (
                                    <>
                                        <FormControl
                                            data-error-field="client_id"
                                            error={errors.client_id?.[0]}
                                        >
                                            <Input
                                                label={t('Client ID')}
                                                required={!saved}
                                                autoComplete="off"
                                                value={clientId}
                                                disabled={!editing}
                                                onChange={(event) =>
                                                    setClientId(
                                                        event.target.value,
                                                    )
                                                }
                                            />
                                        </FormControl>
                                        <FormControl
                                            data-error-field="client_secret"
                                            error={errors.client_secret?.[0]}
                                            hint={
                                                saved
                                                    ? t(
                                                          'Isi hanya jika ingin memperbarui Client Secret.',
                                                      )
                                                    : undefined
                                            }
                                        >
                                            <Input
                                                label={t('Client Secret')}
                                                type="password"
                                                required={!saved}
                                                autoComplete="new-password"
                                                value={secret}
                                                disabled={!editing}
                                                onChange={(event) =>
                                                    setSecret(
                                                        event.target.value,
                                                    )
                                                }
                                            />
                                        </FormControl>
                                    </>
                                )}
                                <FormControl
                                    data-error-field="enabled"
                                    error={errors.enabled?.[0]}
                                >
                                    <Field
                                        orientation="horizontal"
                                        className="w-auto"
                                    >
                                        <Switch
                                            id="satusehat-enabled"
                                            checked={enabled}
                                            disabled={!editing}
                                            onCheckedChange={setEnabled}
                                        />
                                        <FieldLabel htmlFor="satusehat-enabled">
                                            {t(
                                                'Aktifkan pengiriman ke Sandbox',
                                            )}
                                        </FieldLabel>
                                    </Field>
                                </FormControl>
                            </FormGrid>
                        </CollapsibleSection>
                    </CollapsibleSectionGroup>
                </form>
            </div>
            {leaveGuard}
        </div>
    );
}

function SatusehatSettingsPage(): ReactNode {
    const t = useT();
    const search = route.useSearch();
    const navigate = route.useNavigate();
    const { data: shell } = useSuspenseQuery(
        orpc.shell.queryOptions({ select: (response) => response.body }),
    );
    const units = shell.workspace.org_units;
    const unit =
        search.facility === 'legal'
            ? undefined
            : (units.find((entry) => entry.id === search.facility) ??
              shell.workspace.active_org_unit ??
              undefined);
    const query = useSuspenseQuery(
        orpc.satusehatSettings.queryOptions({
            input: { query: unit ? { facility_id: unit.id } : {} },
            refetchOnWindowFocus: false,
        }),
    );
    return (
        <ConnectionForm
            key={
                query.data.body.legal_entity_id +
                ':' +
                (query.data.body.facility_id ?? 'legal')
            }
            settings={query.data.body}
            facilitySelector={
                <FormGrid columns={1}>
                    <FormControl>
                        <Select
                            label={t('Fasyankes')}
                            value={unit?.id ?? 'legal'}
                            items={[
                                ...units.map((item) => ({
                                    value: item.id,
                                    label: item.name,
                                })),
                                {
                                    value: 'legal',
                                    label: t('Koneksi legal entity'),
                                },
                            ]}
                            searchPlaceholder={t('Cari fasyankes…')}
                            emptyMessage={t('Fasyankes tidak ditemukan.')}
                            onValueChange={(value) => {
                                if (value)
                                    void navigate({
                                        search: { facility: value },
                                    });
                            }}
                        />
                    </FormControl>
                </FormGrid>
            }
            onSaved={async () => {
                await query.refetch();
            }}
        />
    );
}

export const page = definePage({
    path: '/satusehat/settings',
    layout: 'app',
    validateSearch: searchSchema,
    title: 'Pengaturan koneksi',
    component: SatusehatSettingsPage,
});
