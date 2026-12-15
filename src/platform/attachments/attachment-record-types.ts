import type { Workspace } from '../access/index.ts';
import type { Database } from '../database/index.ts';
import type { Context } from '../http/index.ts';

// Tabel yang boleh diberi lampiran, didaftarkan pemiliknya (layanan Core atau module), padanan `AttachmentRecordType`
// di CoreERP. Lampiran tidak punya permission sendiri: hak atas lampiran mengikuti hak atas record induknya, dan yang
// menjawabnya pemilik record, karena permission dan kebijakan organisasi record itu miliknya.
export type AttachmentRecordType = {
    // Nama tabel induk, misalnya `vendors`. Hanya tabel milik pendaftar sendiri. Baris dokumen tidak didaftarkan
    // sendiri: lampirannya menempel ke tabel header dengan nomor baris.
    recordType: string;
    // Klasifikasi isi lampiran mengikuti induknya (DataClassification BC), disalin ke `data_class` setiap lampiran.
    dataClass: string;
    // Konteks kerja pemilik record, sama dengan yang dipakai route detailnya (Core: `coreWorkspace`, module: konteks
    // module-nya). Body diteruskan untuk pemeriksaan CSRF.
    workspace(context: Context, body?: unknown): Promise<Workspace>;
    // Boleh membuka record itu: permission baca dan kebijakan organisasinya, persis seperti route detailnya. Record
    // yang tidak ada atau diarsipkan: false.
    canRead(
        db: Database,
        workspace: Workspace,
        recordId: string,
    ): Promise<boolean>;
    // Boleh mengubah record itu, yang juga berarti boleh melampirkan dan mengarsipkan lampirannya.
    canChange(
        db: Database,
        workspace: Workspace,
        recordId: string,
    ): Promise<boolean>;
    // Dokumen itu punya baris bernomor ini. Tidak diisi untuk tabel tanpa baris.
    hasLine?(
        db: Database,
        workspace: Workspace,
        recordId: string,
        lineNumber: number,
    ): Promise<boolean>;
};

const recordTypes = new Map<string, AttachmentRecordType>();

export function registerAttachmentRecordType(type: AttachmentRecordType): void {
    if (recordTypes.has(type.recordType))
        throw new Error(
            `Tabel ${type.recordType} sudah didaftarkan untuk lampiran.`,
        );
    recordTypes.set(type.recordType, type);
}

export function attachmentRecordType(
    recordType: string,
): AttachmentRecordType | undefined {
    return recordTypes.get(recordType);
}
