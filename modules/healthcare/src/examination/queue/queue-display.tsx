import { Button } from '@operations-metta/ui/button';
import { cn } from '@operations-metta/ui/utils';
import type { ReactNode } from 'react';
import { ApiError, errorText } from '@core/platform/shell/index.ts';
import {
    isDestinationStatus,
    type DestinationStatus,
} from './queue.statuses.ts';

// Tampilan status antrean dan identitas pasien yang dipakai antrean poli dan halaman pemeriksaan. Kelas warna ditulis
// lengkap di berkas .tsx karena Tailwind hanya memindai .tsx.

export const destinationStatusLabels: Record<DestinationStatus, string> = {
    menunggu: 'Menunggu',
    dipanggil: 'Dipanggil',
    diperiksa: 'Diperiksa',
    selesai: 'Selesai',
    tidak_datang: 'Tidak datang',
    batal: 'Batal',
};

const statusDot: Record<DestinationStatus, string> = {
    menunggu: 'bg-muted-foreground',
    dipanggil: 'bg-warning',
    diperiksa: 'bg-primary',
    selesai: 'bg-success',
    tidak_datang: 'bg-destructive',
    batal: 'bg-destructive',
};

export function DestinationStatusDot({
    status,
}: {
    status: DestinationStatus;
}): ReactNode {
    return (
        <span
            aria-hidden="true"
            className={cn(
                'inline-block size-2 shrink-0 rounded-full',
                statusDot[status],
            )}
        />
    );
}

export function DestinationStatusText({
    status,
}: {
    status: string;
}): ReactNode {
    if (!isDestinationStatus(status)) return status;
    return (
        <span className="inline-flex items-center gap-1.5 font-medium">
            <DestinationStatusDot status={status} />
            {destinationStatusLabels[status]}
        </span>
    );
}

function ageFromBirthDate(
    birthDate: string,
    referenceDate?: string | null,
): string | null {
    const birth = new Date(`${birthDate.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(birth.getTime())) return null;
    const ref = referenceDate
        ? new Date(`${referenceDate.slice(0, 10)}T00:00:00Z`)
        : new Date();
    if (Number.isNaN(ref.getTime()) || ref < birth) return null;

    let years = ref.getUTCFullYear() - birth.getUTCFullYear();
    let months = ref.getUTCMonth() - birth.getUTCMonth();
    let days = ref.getUTCDate() - birth.getUTCDate();
    if (days < 0) {
        months -= 1;
        const prevMonthEnd = new Date(
            Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), 0),
        );
        days += prevMonthEnd.getUTCDate();
    }
    if (months < 0) {
        years -= 1;
        months += 12;
    }
    if (years > 0) return `${String(years)} thn ${String(months)} bln`;
    return `${String(months)} bln ${String(days)} hr`;
}

// Umur saat mendaftar, misalnya "34 thn 6 bln" atau "8 bln 12 hr" untuk bayi.
export function ageText(entry: {
    age_years: number | null;
    age_months: number | null;
    age_days: number | null;
    birth_date?: string | null;
    date?: string | null;
}): string | null {
    const hasRecordedAge =
        entry.age_years !== null &&
        (entry.age_years > 0 ||
            (entry.age_months ?? 0) > 0 ||
            (entry.age_days ?? 0) > 0);
    if (hasRecordedAge) {
        if ((entry.age_years ?? 0) > 0)
            return `${String(entry.age_years)} thn ${String(entry.age_months ?? 0)} bln`;
        return `${String(entry.age_months ?? 0)} bln ${String(entry.age_days ?? 0)} hr`;
    }
    if (entry.birth_date) {
        return ageFromBirthDate(entry.birth_date, entry.date);
    }
    if (entry.age_years === null) return null;
    return `${String(entry.age_months ?? 0)} bln ${String(entry.age_days ?? 0)} hr`;
}

export function timeText(value: string | null): string | null {
    return value
        ? new Date(value).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
          })
        : null;
}

export const examinationNotFound =
    'Kunjungan tidak ditemukan di legal entity dan unit kerja aktif.';

// Keadaan memuat halaman pemeriksaan: pesan memuat, atau kegagalannya beserta Coba lagi.
export function Loading({
    query,
    notFound,
    failed,
    loading,
}: {
    query: { isError: boolean; error: unknown; refetch: () => unknown };
    notFound: string;
    failed: string;
    loading: string;
}): ReactNode {
    return (
        <div className="space-y-3 p-6">
            <p
                role={query.isError ? 'alert' : 'status'}
                className={
                    query.isError
                        ? 'text-sm text-destructive'
                        : 'text-sm text-muted-foreground'
                }
            >
                {query.isError
                    ? query.error instanceof ApiError &&
                      query.error.status === 404
                        ? notFound
                        : errorText(query.error, failed)
                    : loading}
            </p>
            {query.isError && (
                <Button
                    type="button"
                    variant="outline"
                    onClick={() => void query.refetch()}
                >
                    Coba lagi
                </Button>
            )}
        </div>
    );
}
