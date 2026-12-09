import type { Database } from '@core/platform/database/index.ts';
import { publishEvent } from '@core/platform/events/index.ts';
import {
    satusehatLabOrderSchema,
    type ReadSatusehatLab,
} from '@core/foundation/satusehat/index.ts';
import {
    visitLabSummaryOrderSchema,
    type VisitLabSummaryOrder,
} from './lab-order.statuses.ts';

export const labChanged = 'healthcare.lab.changed.v1';

export { visitLabSummaryOrderSchema, type VisitLabSummaryOrder };

export async function publishLabChanged(
    db: Database,
    tenantId: string,
    legalEntityId: string,
    orgUnitId: string,
    visitId: string,
) {
    await publishEvent(db, {
        type: labChanged,
        tenantId,
        legalEntityId,
        orgUnitId,
        data: { visit_id: visitId },
    });
}

export async function readVisitLabSummaries(
    db: Database,
    tenantId: string,
    legalEntityId: string,
    filter: {
        visitId?: string;
        patientId?: string;
        sinceDate?: string | null;
    },
): Promise<VisitLabSummaryOrder[]> {
    const bindings: (string | null)[] = [tenantId, legalEntityId];
    const clauses: string[] = [
        'o.tenant_id = $1',
        'o.legal_entity_id = $2',
        'o.deleted_at is null',
        "o.status <> 'batal'",
    ];
    if (filter.visitId && filter.patientId) {
        bindings.push(filter.visitId, filter.patientId);
        const vIdx = `$${bindings.length - 1}`;
        const pIdx = `$${bindings.length}`;
        if (filter.sinceDate) {
            bindings.push(filter.sinceDate);
            const dIdx = `$${bindings.length}`;
            clauses.push(
                `(o.registrasi_id = ${vIdx} or (r.pasien_id = ${pIdx} and o.tanggal >= ${dIdx}::date))`,
            );
        } else {
            clauses.push(
                `(o.registrasi_id = ${vIdx} or r.pasien_id = ${pIdx})`,
            );
        }
    } else if (filter.visitId) {
        bindings.push(filter.visitId);
        clauses.push(`o.registrasi_id = $${bindings.length}`);
    } else if (filter.patientId) {
        bindings.push(filter.patientId);
        clauses.push(`r.pasien_id = $${bindings.length}`);
    } else {
        return [];
    }

    return db.rows(
        visitLabSummaryOrderSchema,
        `select o.id, o.registrasi_id as visit_id, o.no_order as number, o.status,
                to_char(o.dipesan_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as ordered_at,
                to_char(o.selesai_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as completed_at,
                coalesce((
                    select jsonb_agg(jsonb_build_object(
                        'id', i.id, 'name', p.nama, 'code', p.kode_loinc, 'cancelled', i.status = 'batal',
                        'results', coalesce((
                            select jsonb_agg(jsonb_build_object(
                                'id', h.id, 'code', h.kode_loinc, 'name', h.nama, 'type', h.tipe_hasil,
                                'value', h.hasil, 'numeric_value', h.hasil_numerik,
                                'unit', h.satuan, 'ucum', h.kode_ucum,
                                'reference_text', h.nilai_rujukan,
                                'interpretation', h.interpretasi,
                                'measured_at', to_char(h.diperiksa_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                            ) order by h.urutan, h.id)
                            from sim_tr_lab_hasil h
                            where h.tenant_id = i.tenant_id and h.lab_order_id = i.lab_order_id
                              and h.lab_order_item_id = i.id and not h.induk and h.deleted_at is null
                        ), '[]'::jsonb)
                    ) order by i.urutan, i.id)
                    from sim_tr_lab_order_item i
                    join sim_m_tindakan p on p.tenant_id = i.tenant_id and p.id = i.tindakan_id
                    where i.tenant_id = o.tenant_id and i.lab_order_id = o.id and i.deleted_at is null
                ), '[]'::jsonb) as items
         from sim_tr_lab_order o
         join sim_tr_registrasi r on r.tenant_id = o.tenant_id and r.id = o.registrasi_id and r.deleted_at is null
         where ${clauses.join(' and ')}
         order by o.dipesan_pada desc, o.id desc`,
        bindings,
    );
}

export const readSatusehatLab: ReadSatusehatLab = (db, scope, visitId) =>
    db.rows(
        satusehatLabOrderSchema,
        `select o.id, o.no_order as number, o.status, o.prioritas as priority, o.operating_unit_id,
                o.catatan_klinis as note, o.kesimpulan as conclusion,
                o.peminta_nakes_id as requester_id, o.pemeriksa_nakes_id as examiner_id,
                o.penanggung_jawab_nakes_id as responsible_id, o.dirujuk_eksternal as external,
                to_char(o.dipesan_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as ordered_at,
                to_char(o.selesai_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as completed_at,
                coalesce((
                    select jsonb_agg(jsonb_build_object(
                        'id', i.id, 'name', p.nama, 'code', p.kode_loinc, 'cancelled', i.status = 'batal',
                        'results', coalesce((
                            select jsonb_agg(jsonb_build_object(
                                'id', h.id, 'code', h.kode_loinc, 'name', h.nama, 'type', h.tipe_hasil,
                                'value', h.hasil, 'numeric_value', h.hasil_numerik,
                                'unit', h.satuan, 'ucum', h.kode_ucum, 'specimen_id', h.lab_sampel_id,
                                'reference_text', h.nilai_rujukan, 'reference_low', h.rujukan_bawah,
                                'reference_high', h.rujukan_atas, 'interpretation', h.interpretasi,
                                'note', h.catatan, 'performer_id', h.diperiksa_oleh_nakes_id,
                                'measured_at', to_char(h.diperiksa_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                            ) order by h.urutan, h.id)
                            from sim_tr_lab_hasil h
                            where h.tenant_id = i.tenant_id and h.lab_order_id = i.lab_order_id
                              and h.lab_order_item_id = i.id and not h.induk and h.deleted_at is null
                        ), '[]'::jsonb)
                    ) order by i.urutan, i.id)
                    from sim_tr_lab_order_item i
                    join sim_m_tindakan p on p.tenant_id = i.tenant_id and p.id = i.tindakan_id
                    where i.tenant_id = o.tenant_id and i.lab_order_id = o.id and i.deleted_at is null
                ), '[]'::jsonb) as items,
                coalesce((
                    select jsonb_agg(jsonb_build_object(
                        'id', s.id, 'number', s.no_sampel,
                        'name', s.jenis_spesimen_nama, 'code', s.kode_snomed, 'status', s.status,
                        'deleted', s.deleted_at is not null, 'quantity', s.jumlah,
                        'unit', s.satuan_takaran, 'ucum', s.kode_ucum, 'collector_id', s.diambil_oleh_nakes_id,
                        'method', s.metode_pengambilan, 'method_code', s.kode_metode_snomed,
                        'body_site', s.lokasi_tubuh, 'body_site_code', s.kode_lokasi_snomed,
                        'fasting_status', s.status_puasa, 'fasting_hours', s.durasi_puasa_jam,
                        'condition', s.kondisi_spesimen, 'note', s.catatan,
                        'collected_at', to_char(s.diambil_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                        'transported_at', to_char(s.dikirim_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                        'received_at', to_char(s.diterima_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                        'receiver_id', s.diterima_oleh_nakes_id
                    ) order by s.diambil_pada, s.id)
                    from sim_tr_lab_sampel s
                    where s.tenant_id = o.tenant_id and s.lab_order_id = o.id
                ), '[]'::jsonb) as specimens
         from sim_tr_lab_order o
         where o.tenant_id = $1 and o.legal_entity_id = $2 and o.registrasi_id = $3
           and o.deleted_at is null
         order by o.dipesan_pada, o.id`,
        [scope.tenantId, scope.legalEntityId, visitId],
    );
