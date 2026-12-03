import { Workspace } from '@core/platform/access/index.ts';
import type { Context } from '@core/platform/http/index.ts';

// Kode app module ini. Route, izin, menu, dan reference nomor diturunkan darinya.
export const moduleId = 'procurement';

// Tahap ini tidak menyatakan kebijakan data per unit kerja: setelan pengadaan milik tenant dan dijaga izin duty.
export async function moduleWorkspace(context: Context, body?: unknown) {
    context.session.csrf(body);
    return Workspace.resolve(context.db, context.session, moduleId, moduleId);
}
