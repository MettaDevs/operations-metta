// Lampiran berkas pada record, padanan Document Attachment BC: satu tabel Core (`document_attachments`) untuk semua
// record. Pemilik record mendaftarkan tabelnya lewat `registerAttachmentRecordType` beserta jawaban atas hak
// record-nya; route pengguna di bawah `/api/v1/records/{recordType}/{recordId}/attachments`.
export {
    attachmentRecordType,
    registerAttachmentRecordType,
    type AttachmentRecordType,
} from './attachment-record-types.ts';
export { attachmentRoutes } from './attachment.routes.ts';
export {
    attachmentExtensions,
    maxAttachmentBytes,
    type AttachmentRow,
} from './attachment.schema.ts';
