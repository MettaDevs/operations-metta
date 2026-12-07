import { z } from 'zod';
import type { Workspace } from '@core/platform/access/index.ts';
import { nowSql, type Database } from '@core/platform/database/index.ts';
import { abort, lookupId, validation } from '@core/platform/http/index.ts';

export const maxCoverageLogoBytes = 512 * 1024;
export const maxCardNumberLabelLength = 40;

const mimeExtensions = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
} as const;
type AllowedMime = keyof typeof mimeExtensions;

const readableCoveragePermissions = [
    'healthcare.patient-type.read',
    'healthcare.guarantor.read',
    'healthcare.patient.read',
    'healthcare.visit.read',
    'healthcare.examination.read',
] as const;

const logoRowSchema = z.object({
    logo: z.instanceof(Uint8Array),
    logo_mime: z.string(),
});

function detectLogoMime(bytes: Uint8Array): AllowedMime | null {
    if (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
    )
        return 'image/png';
    if (
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
    )
        return 'image/jpeg';
    if (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    )
        return 'image/webp';
    return null;
}

export function normalizeCardNumberLabel(value: string | null | undefined): {
    value: string | null;
    error?: string;
} {
    const trimmed = value?.trim() ?? '';
    if (!trimmed) return { value: null };
    if (trimmed.length > maxCardNumberLabelLength)
        return {
            value: null,
            error: `Paling panjang ${String(maxCardNumberLabelLength)} karakter.`,
        };
    return { value: trimmed };
}

export async function inspectLogoUpload(
    body: unknown,
): Promise<{ bytes: Uint8Array; mime: AllowedMime }> {
    const file =
        body !== null && typeof body === 'object'
            ? Reflect.get(body, 'file')
            : undefined;
    if (!(file instanceof Blob) || file.size === 0)
        validation({
            file: 'Pilih gambar PNG, JPG, atau WebP.',
        });
    if (file.size > maxCoverageLogoBytes)
        validation({
            file: 'Ukuran logo paling besar 512 KB.',
        });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = detectLogoMime(bytes);
    if (!mime)
        validation({
            file: 'Format logo harus PNG, JPG, atau WebP.',
        });
    return { bytes, mime };
}

export function guardCoverageLogoRead(workspace: Workspace): void {
    if (
        !readableCoveragePermissions.some((permission) =>
            workspace.permissions.has(permission),
        )
    )
        abort(403, 'Tidak diizinkan.');
}

export async function serveCoverageLogo(
    db: Database,
    workspace: Workspace,
    table: 'sim_m_tipe_pasien' | 'sim_m_penjamin',
    id: string,
    filePrefix: string,
) {
    guardCoverageLogoRead(workspace);
    const found = lookupId(id)
        ? await db.one(
              logoRowSchema,
              `select logo, logo_mime from ${table}
               where tenant_id = $1 and id = $2 and logo is not null and logo_mime is not null
                 and deleted_at is null`,
              [workspace.tenantId, id],
          )
        : undefined;
    if (!found) abort(404, 'Not Found');
    const mime = detectLogoMime(new Uint8Array(found.logo));
    if (!mime) abort(404, 'Not Found');
    const file = new File(
        [new Uint8Array(found.logo)],
        `${filePrefix}-${id}.${mimeExtensions[mime]}`,
        { type: mime },
    );
    return {
        status: 200 as const,
        headers: {
            'cache-control': 'private, max-age=86400',
            'x-content-type-options': 'nosniff',
        },
        body: file,
    };
}

export async function storeCoverageLogo(
    db: Database,
    workspace: Workspace,
    table: 'sim_m_tipe_pasien' | 'sim_m_penjamin',
    id: string,
    body: unknown,
): Promise<boolean> {
    if (!lookupId(id)) abort(404, 'Not Found');
    const { bytes, mime } = await inspectLogoUpload(body);
    const updated = await db.execute(
        `update ${table} set logo = $1, logo_mime = $2, updated_at = $3
         where tenant_id = $4 and id = $5 and deleted_at is null`,
        [bytes, mime, nowSql(), workspace.tenantId, id],
    );
    return updated > 0;
}

export async function clearCoverageLogo(
    db: Database,
    workspace: Workspace,
    table: 'sim_m_tipe_pasien' | 'sim_m_penjamin',
    id: string,
): Promise<boolean> {
    if (!lookupId(id)) abort(404, 'Not Found');
    const updated = await db.execute(
        `update ${table} set logo = null, logo_mime = null, updated_at = $1
         where tenant_id = $2 and id = $3 and deleted_at is null`,
        [nowSql(), workspace.tenantId, id],
    );
    return updated > 0;
}
