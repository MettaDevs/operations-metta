import { z } from 'zod';
import { coreWorkspace } from '../../../platform/access/index.ts';
import type { AttachmentRecordType } from '../../../platform/attachments/index.ts';
import { activeLegalEntity } from '../../inventory/index.ts';

// Lampiran kartu vendor (dokumen legalitas, surat penawaran, dan sejenisnya), sama dengan Attachments di Vendor Card
// BC. Vendor milik legal entity yang aktif, jadi vendor legal entity lain dijawab seperti tidak ada.
export const vendorAttachments: AttachmentRecordType = {
    recordType: 'vendors',
    dataClass: 'CustomerContent',
    workspace: coreWorkspace,
    async canRead(db, workspace, recordId) {
        if (!workspace.permissions.has('core.vendor.read')) return false;
        const found = await db.one(
            z.object({ id: z.string() }),
            'select id from vendors where tenant_id = $1 and legal_entity_id = $2 and id = $3',
            [workspace.tenantId, activeLegalEntity(workspace), recordId],
        );
        return found !== undefined;
    },
    async canChange(_db, workspace) {
        return workspace.permissions.has('core.vendor.update');
    },
};
