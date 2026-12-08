import { Button } from '@operations-metta/ui/button';
import { DatePicker, displayDate } from '@operations-metta/ui/date-picker';
import { FormControl, FormGrid } from '@operations-metta/ui/form-control';
import { Input } from '@operations-metta/ui/input';
import {
    PageDialog,
    PageDialogBody,
    PageDialogContent,
} from '@operations-metta/ui/page-dialog';
import { Select } from '@operations-metta/ui/select';
import { Search } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
    api,
    ApiError,
    errorText,
    FormErrorHeader,
    type ApiBody,
} from '@core/platform/shell/index.ts';

type Lookup = ApiBody<'healthcarePatientSatusehatSearch'>;
export type SatusehatPatientCandidate = Lookup['data'][number];
type Gender = 'male' | 'female';

export function SatusehatPatientSearch({
    unitId,
    onClose,
    onNew,
    localPatient,
    onLinked,
}: {
    unitId?: string;
    onClose: () => void;
    onNew?: (candidate: SatusehatPatientCandidate) => void;
    localPatient?: { id: string; name: string };
    onLinked?: (ihs: string) => void;
}): ReactNode {
    const content = useRef<HTMLDivElement>(null);
    const [nik, setNik] = useState('');
    const [name, setName] = useState('');
    const [birth, setBirth] = useState('');
    const [gender, setGender] = useState<Gender | null>(null);
    const [result, setResult] = useState<Lookup | null>(null);
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [message, setMessage] = useState<string | null>(null);

    function resetResult() {
        setErrors({});
        setMessage(null);
        setResult(null);
    }

    function report(caught: unknown, fallback: string) {
        if (
            caught instanceof ApiError &&
            caught.status === 422 &&
            Object.keys(caught.errors).length
        )
            setErrors(caught.errors);
        else setMessage(errorText(caught, fallback));
    }

    async function search() {
        if (busy) return;
        setBusy(true);
        resetResult();
        try {
            const response = await api.healthcarePatientSatusehatSearch({
                body: {
                    ...(unitId ? { unit_id: unitId } : {}),
                    ...(nik.trim() ? { nik: nik.trim() } : {}),
                    ...(name.trim() ? { name: name.trim() } : {}),
                    ...(birth ? { birth_date: birth } : {}),
                    ...(gender ? { gender } : {}),
                },
            });
            setResult(response.body);
        } catch (caught) {
            report(caught, 'Pencarian pasien gagal.');
        } finally {
            setBusy(false);
        }
    }

    async function link(candidate: SatusehatPatientCandidate) {
        if (busy || !localPatient || !candidate.token || !onLinked) return;
        setBusy(true);
        setErrors({});
        setMessage(null);
        try {
            const { body } = await api.healthcarePatientSatusehatLink({
                params: { id: localPatient.id },
                body: { satusehat_candidate: candidate.token },
            });
            toast.success('IHS SATUSEHAT berhasil ditautkan.');
            onLinked(body.data.ihs);
            onClose();
        } catch (caught) {
            report(caught, 'IHS belum dapat ditautkan.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <PageDialog
            open
            onOpenChange={(open) => {
                if (!open && !busy) onClose();
            }}
        >
            <PageDialogContent
                ref={content}
                title="Cari Pasien SATUSEHAT"
                busy={busy}
            >
                <PageDialogBody className="space-y-4 py-3">
                    <form
                        noValidate
                        onSubmit={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            void search();
                        }}
                    >
                        <p className="mb-3 text-sm text-muted-foreground">
                            Masukkan NIK atau nama, tanggal lahir, dan jenis
                            kelamin.
                        </p>
                        <FormErrorHeader errors={errors} message={message} />
                        <FormGrid>
                            <FormControl
                                error={errors.nik?.[0]}
                                data-error-field="nik"
                            >
                                <Input
                                    label="NIK"
                                    inputMode="numeric"
                                    maxLength={16}
                                    value={nik}
                                    disabled={busy}
                                    onChange={(event) => {
                                        setNik(event.target.value);
                                        resetResult();
                                    }}
                                />
                            </FormControl>
                            <FormControl
                                error={errors.name?.[0]}
                                data-error-field="name"
                            >
                                <Input
                                    label="Nama pasien"
                                    maxLength={150}
                                    value={name}
                                    disabled={busy}
                                    onChange={(event) => {
                                        setName(event.target.value);
                                        resetResult();
                                    }}
                                />
                            </FormControl>
                            <FormControl
                                error={errors.birth_date?.[0]}
                                data-error-field="birth_date"
                            >
                                <DatePicker
                                    label="Tanggal lahir"
                                    value={birth}
                                    disabled={busy}
                                    portalContainer={content}
                                    onValueChange={(value) => {
                                        setBirth(value);
                                        resetResult();
                                    }}
                                />
                            </FormControl>
                            <FormControl
                                error={errors.gender?.[0]}
                                data-error-field="gender"
                            >
                                <Select
                                    label="Jenis kelamin"
                                    value={gender}
                                    portalContainer={content}
                                    items={[
                                        { value: 'male', label: 'Laki-laki' },
                                        { value: 'female', label: 'Perempuan' },
                                    ]}
                                    onValueChange={(value) => {
                                        if (!busy) {
                                            setGender(
                                                value === 'male' ||
                                                    value === 'female'
                                                    ? value
                                                    : null,
                                            );
                                            resetResult();
                                        }
                                    }}
                                />
                            </FormControl>
                        </FormGrid>
                        <Button type="submit" className="mt-3" disabled={busy}>
                            <Search aria-hidden="true" />{' '}
                            {busy ? 'Memproses…' : 'Cari pasien'}
                        </Button>
                    </form>
                    {result && (
                        <section
                            aria-label="Kandidat pasien SATUSEHAT"
                            className="space-y-2"
                        >
                            <p
                                role="status"
                                className="text-sm text-muted-foreground"
                            >
                                {result.data.length === 0
                                    ? 'Pasien tidak ditemukan.'
                                    : `${result.data.length} kandidat ditemukan.`}
                                {result.incomplete
                                    ? ' Persempit pencarian untuk melihat hasil yang lebih tepat.'
                                    : ''}
                            </p>
                            {result.data.length > 0 && (
                                <ul className="divide-y divide-border">
                                    {result.data.map((candidate) => (
                                        <li
                                            key={candidate.ihs}
                                            className="flex flex-wrap items-center justify-between gap-3 py-3"
                                        >
                                            <div className="min-w-0 text-sm">
                                                <p className="font-medium break-words">
                                                    {candidate.name ??
                                                        'Nama tidak tersedia'}
                                                </p>
                                                <p>IHS {candidate.ihs}</p>
                                                <p className="text-muted-foreground">
                                                    {[
                                                        candidate.nik_hint &&
                                                            `NIK ${candidate.nik_hint}`,
                                                        candidate.birth_date &&
                                                            displayDate(
                                                                candidate.birth_date,
                                                            ),
                                                        candidate.gender ===
                                                        'male'
                                                            ? 'Laki-laki'
                                                            : candidate.gender ===
                                                                'female'
                                                              ? 'Perempuan'
                                                              : null,
                                                        candidate.region,
                                                        candidate.marital_status,
                                                    ]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                </p>
                                            </div>
                                            <div className="flex flex-wrap gap-2">
                                                {localPatient && onLinked && (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        disabled={
                                                            busy ||
                                                            !candidate.token
                                                        }
                                                        aria-label={`Tautkan IHS ${candidate.ihs} ke ${localPatient.name}`}
                                                        onClick={() =>
                                                            void link(candidate)
                                                        }
                                                    >
                                                        Tautkan ke pasien lokal
                                                    </Button>
                                                )}
                                                {onNew && (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        disabled={
                                                            busy ||
                                                            !(
                                                                candidate.token ||
                                                                candidate.name ||
                                                                candidate.birth_date ||
                                                                candidate.gender
                                                            )
                                                        }
                                                        aria-label={`Isi form pasien baru dari IHS ${candidate.ihs}`}
                                                        onClick={() =>
                                                            onNew(candidate)
                                                        }
                                                    >
                                                        Isi form pasien baru
                                                    </Button>
                                                )}
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    )}
                </PageDialogBody>
            </PageDialogContent>
        </PageDialog>
    );
}
