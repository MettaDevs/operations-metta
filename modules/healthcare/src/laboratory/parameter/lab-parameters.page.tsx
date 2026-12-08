import { ActionButton } from '@operations-metta/ui/action-button';
import { Field, FieldLabel } from '@operations-metta/ui/field';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { useT } from '@operations-metta/ui/i18n';
import { Input } from '@operations-metta/ui/input';
import { RecordActionBar } from '@operations-metta/ui/record-action-bar';
import { Select } from '@operations-metta/ui/select';
import { Switch } from '@operations-metta/ui/switch';
import { useSuspenseQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import {
    api,
    ApiError,
    definePage,
    errorText,
    FormErrorHeader,
    orpc,
} from '@core/platform/shell/index.ts';
import {
    isLabChargeTiming,
    type LabChargeTiming,
} from './lab-parameter.schema.ts';

function LabParametersPage(): ReactNode {
    const t = useT();
    const { data: parameters, refetch } = useSuspenseQuery(
        orpc.healthcareLabParameters.queryOptions({
            select: (response) => response.body.data,
        }),
    );
    const editing = parameters.can_update;
    const [chargeTiming, setChargeTiming] = useState<LabChargeTiming>(
        parameters.charge_timing,
    );
    const [holdCashier, setHoldCashier] = useState(
        parameters.hold_cashier_until_complete,
    );
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [message, setMessage] = useState<string | null>(null);
    const holdId = useId();

    const chargeTimingItems: { value: LabChargeTiming; label: string }[] = [
        {
            value: 'saat_order',
            label: t('Saat order dibuat (Registrasi / Poli)'),
        },
        {
            value: 'saat_selesai',
            label: t('Saat pemeriksaan Lab selesai'),
        },
    ];

    const reset = () => {
        setChargeTiming(parameters.charge_timing);
        setHoldCashier(parameters.hold_cashier_until_complete);
        setErrors({});
        setMessage(null);
    };

    const submit = async () => {
        setBusy(true);
        setErrors({});
        setMessage(null);
        try {
            const { body } = await api.healthcareLabParametersUpdate({
                body: {
                    charge_timing: chargeTiming,
                    hold_cashier_until_complete: holdCashier,
                    ...(parameters.version === null
                        ? {}
                        : { version: parameters.version }),
                },
            });
            toast.success(t('Parameter laboratorium disimpan.'));
            setChargeTiming(body.data.charge_timing);
            setHoldCashier(body.data.hold_cashier_until_complete);
            await refetch();
        } catch (caught) {
            if (caught instanceof ApiError && caught.status === 422)
                setErrors(caught.errors);
            else
                setMessage(
                    errorText(
                        caught,
                        t('Parameter laboratorium belum disimpan.'),
                    ),
                );
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
            <RecordActionBar title={t('Parameter laboratorium')}>
                {editing && (
                    <>
                        <ActionButton
                            action="save"
                            type="submit"
                            form="lab-parameters"
                            disabled={busy}
                            pending={busy}
                        />
                        <ActionButton
                            action="cancel"
                            type="button"
                            disabled={busy}
                            onClick={reset}
                        />
                    </>
                )}
            </RecordActionBar>
            <FormErrorHeader
                errors={errors}
                message={message}
                operation={t('Parameter laboratorium belum disimpan')}
            />
            <form
                id="lab-parameters"
                noValidate
                className="flex-1 overflow-y-auto p-4 sm:p-6"
                onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                }}
            >
                <div className="max-w-2xl space-y-6">
                    <FormGrid columns={1}>
                        <FormControl
                            error={errors.charge_timing?.[0]}
                            hint={t(
                                'Menentukan kapan tagihan Jasa Lab dikirim ke Kasir. Setelan ini aman diubah kapan saja meskipun sudah ada order Lab tersimpan: order yang sudah terkirim ke Kasir tetap terjaga.',
                            )}
                        >
                            {editing ? (
                                <Select
                                    label={t(
                                        'Waktu kirim tagihan Lab ke Kasir',
                                    )}
                                    items={chargeTimingItems}
                                    value={chargeTiming}
                                    onValueChange={(value) =>
                                        setChargeTiming(
                                            isLabChargeTiming(value)
                                                ? value
                                                : 'saat_order',
                                        )
                                    }
                                />
                            ) : (
                                <Input
                                    label={t(
                                        'Waktu kirim tagihan Lab ke Kasir',
                                    )}
                                    value={
                                        chargeTimingItems.find(
                                            (item) =>
                                                item.value === chargeTiming,
                                        )?.label ?? chargeTiming
                                    }
                                    readOnly
                                />
                            )}
                        </FormControl>
                        <FormControl
                            hint={t(
                                'Jika aktif, Kasir menahan pembayaran kunjungan selama masih ada order Lab yang menunggu atau diproses. Matikan untuk lab multi-hari agar pasien bisa bayar di muka sebelum hasil keluar.',
                            )}
                        >
                            <Field orientation="horizontal" className="w-auto">
                                <Switch
                                    id={holdId}
                                    checked={holdCashier}
                                    disabled={!editing}
                                    onCheckedChange={setHoldCashier}
                                />
                                <FieldLabel htmlFor={holdId}>
                                    {t(
                                        'Tahan pembayaran Kasir sampai pemeriksaan Lab selesai',
                                    )}
                                </FieldLabel>
                            </Field>
                        </FormControl>
                    </FormGrid>
                </div>
            </form>
        </div>
    );
}

export const page = definePage({
    path: '/healthcare/laboratory/parameters',
    layout: 'app',
    title: 'Parameter laboratorium',
    usageCategory: 'administration',
    component: LabParametersPage,
});
