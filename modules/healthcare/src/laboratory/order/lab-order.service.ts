import { z } from 'zod';
import { lockChargeForChange } from '@core/foundation/billing/index.ts';
import { NumberIssuer } from '@core/foundation/number-sequence/index.ts';
import type { Workspace } from '@core/platform/access/index.ts';
import {
    maskNumber,
    PartyAddresses,
} from '@core/platform/address-book/index.ts';
import {
    nowSql,
    type Bind,
    type Database,
} from '@core/platform/database/index.ts';
import {
    abort,
    coded,
    expectedVersion,
    incrementalList,
    lookupId,
    staleMessage,
    validation,
} from '@core/platform/http/index.ts';
import { ProcedurePrices } from '../../clinical/procedure/procedure-price.service.ts';
import { moduleId } from '../../module.ts';
import { grantedUnits } from '../../patient/patient-sharing/patient-sharing.service.ts';
import { publishVisitCompleted } from '../../registration/visit/visit.events.ts';
import { readLabPolicy } from '../parameter/lab-parameter.service.ts';
import { publishLabOrderCharges } from './lab-order.charges.ts';
import {
    labCatalogPackageSchema,
    labCatalogProcedureSchema,
    labOrderAddItemsInputSchema,
    labOrderCancelInputSchema,
    labOrderCancelItemInputSchema,
    labOrderCreateInputSchema,
    labOrderItemRowSchema,
    labOrderQueueRowSchema,
    labOrderSaveInputSchema,
    labResultRowSchema,
    labSpecimenInputSchema,
    type labVisitOrderRowSchema,
    labSpecimenRowSchema,
} from './lab-order.schema.ts';
import { publishLabChanged } from './lab-order.satusehat.ts';
import {
    canTransitionLabOrder,
    isLabOrderEditableClinically,
    type LabOrderSource,
    type LabOrderStatus,
    type LabPriority,
} from './lab-order.statuses.ts';

export const labOrderNumberReference = `${moduleId}.lab-order-number`;
export const labSampleNumberReference = `${moduleId}.lab-sample-number`;

function parseOptionalNumber(
    raw: string | number | null | undefined,
): string | null | undefined {
    if (raw === null || raw === undefined) return null;
    const text = String(raw).trim().replace(',', '.');
    if (text === '') return null;
    if (!/^-?\d+(\.\d{1,4})?$/.test(text)) return undefined;
    return text;
}

function parseSpecimenMetrics(data: {
    quantity?: string | number | null;
    fasting_duration_hours?: string | number | null;
}): { qty: string | null; fastingHours: string | null } {
    const qty = parseOptionalNumber(data.quantity);
    if (qty === undefined)
        validation({ quantity: 'Isi jumlah spesimen berupa angka.' });
    const fastingHours = parseOptionalNumber(data.fasting_duration_hours);
    if (fastingHours === undefined)
        validation({
            fasting_duration_hours: 'Isi durasi puasa berupa angka.',
        });
    return { qty, fastingHours };
}

function parseNumericResult(raw: string | null): string | null {
    if (!raw) return null;
    const normalized = raw.trim().replace(',', '.');
    if (!/^-?\d+(\.\d{1,4})?$/.test(normalized)) return null;
    return normalized;
}

function unitCondition(
    workspace: Workspace,
    column: string,
    bindings: Bind[],
): string {
    const units = grantedUnits(workspace);
    if (!workspace.legalEntityId) return 'false';
    if (units === null) return 'true';
    if (units.length === 0) return 'false';
    const index = bindings.push(`{${units.join(',')}}`);
    return `${column} = any($${index}::uuid[])`;
}

export class LabOrders {
    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
    ) {}

    private async publishChange(visitId: string, operatingUnitId: string) {
        const { tenantId, legalEntityId } = this.workspace;
        if (legalEntityId)
            await publishLabChanged(
                this.db,
                tenantId,
                legalEntityId,
                operatingUnitId,
                visitId,
            );
    }

    private guardReadOrOrder() {
        const has = (perm: string) => this.workspace.permissions.has(perm);
        if (
            !has('healthcare.laboratory.read') &&
            !has('healthcare.visit.read') &&
            !has('healthcare.visit.create') &&
            !has('healthcare.examination.read') &&
            !has('healthcare.examination.manage')
        )
            abort(
                403,
                'Anda tidak memiliki izin mengakses katalog laboratorium.',
            );
    }

    async catalog(parameters: URLSearchParams) {
        this.guardReadOrOrder();
        const tenantId = this.workspace.tenantId;
        const sectionBindings: Bind[] = [tenantId];
        const unitFilter = unitCondition(
            this.workspace,
            's.operating_unit_id',
            sectionBindings,
        );
        const sections = await this.db.rows(
            z.object({
                id: z.string(),
                code: z.string(),
                name: z.string(),
                operating_unit_id: z.string(),
            }),
            `select s.id, s.kode as code, s.nama as name, s.operating_unit_id
             from sim_m_section s
             where s.tenant_id = $1 and s.deleted_at is null and s.aktif
               and s.jenis = 'laboratorium' and ${unitFilter}
             order by s.nama`,
            sectionBindings,
        );

        const requestedSection = parameters.get('section_id');
        const activeSection =
            sections.find((s) => s.id === requestedSection) ??
            sections[0] ??
            null;

        if (!activeSection) {
            return {
                sections: [],
                section_id: null,
                procedures: [],
                packages: [],
            };
        }

        let patientTypeId = parameters.get('patient_type_id');
        let ktpPatient = false;
        const visitId = parameters.get('visit_id');
        if (visitId && lookupId(visitId)) {
            const visit = await this.db.one(
                z.object({
                    patient_type_id: z.string(),
                    ktp_patient: z.boolean(),
                }),
                `select tipe_pasien_id as patient_type_id, pasien_ktp as ktp_patient
                 from sim_tr_registrasi
                 where tenant_id = $1 and id = $2 and deleted_at is null`,
                [tenantId, visitId],
            );
            if (visit) {
                patientTypeId = visit.patient_type_id;
                ktpPatient = visit.ktp_patient;
            }
        }

        const rawProcedures = await this.db.rows(
            z.object({
                id: z.string(),
                code: z.string(),
                name: z.string(),
                category_id: z.string().nullable(),
                category_name: z.string().nullable(),
                loinc_code: z.string().nullable(),
                parameter_count: z.number(),
            }),
            `select t.id, t.kode as code, t.nama as name, t.kategori_id as category_id,
                    c.nama as category_name, t.kode_loinc as loinc_code,
                    (select count(*)::int from sim_m_tindakan_lab_parameter lp
                     where lp.tenant_id = t.tenant_id and lp.tindakan_id = t.id
                       and lp.aktif and lp.deleted_at is null) as parameter_count
             from sim_m_tindakan t
             join sim_m_tindakan_section ts
               on ts.tenant_id = t.tenant_id and ts.tindakan_id = t.id
              and ts.section_id = $2 and ts.deleted_at is null
             left join sim_m_tindakan_kategori c
               on c.tenant_id = t.tenant_id and c.id = t.kategori_id
             where t.tenant_id = $1 and t.deleted_at is null and t.aktif
               and exists (select 1 from sim_m_tindakan_lab_parameter lp
                           where lp.tenant_id = t.tenant_id and lp.tindakan_id = t.id
                             and lp.aktif and lp.deleted_at is null)
             order by c.nama nulls last, t.nama`,
            [tenantId, activeSection.id],
        );

        const priceLookup = new ProcedurePrices(this.db, tenantId);
        const procedures = await Promise.all(
            rawProcedures.map(async (proc) => {
                let tariff: string | null = null;
                if (patientTypeId && lookupId(patientTypeId)) {
                    const found = await priceLookup.lookup({
                        procedureId: proc.id,
                        patientTypeId,
                        practitionerId: null,
                        careClassId: null,
                        ktpPatient,
                        location: 'RJ',
                    });
                    tariff = found?.price?.price ?? '0';
                }
                return labCatalogProcedureSchema.parse({ ...proc, tariff });
            }),
        );

        const availableIds = new Set(procedures.map((p) => p.id));
        const rawPackages = await this.db.rows(
            z.object({
                id: z.string(),
                code: z.string(),
                name: z.string(),
                procedure_ids: z.array(z.string()),
            }),
            `select p.id, p.kode as code, p.nama as name,
                    coalesce((select json_agg(d.tindakan_id order by d.urutan)
                              from sim_m_paket_lab_detail d
                              where d.tenant_id = p.tenant_id and d.paket_lab_id = p.id
                                and d.deleted_at is null), '[]'::json) as procedure_ids
             from sim_m_paket_lab p
             where p.tenant_id = $1 and p.deleted_at is null and p.aktif
             order by p.urutan, p.nama`,
            [tenantId],
        );

        const packages = rawPackages
            .map((pkg) => ({
                ...pkg,
                procedure_ids: pkg.procedure_ids.filter((id) =>
                    availableIds.has(id),
                ),
            }))
            .filter((pkg) => pkg.procedure_ids.length > 0)
            .map((pkg) => labCatalogPackageSchema.parse(pkg));

        return {
            sections,
            section_id: activeSection.id,
            procedures,
            packages,
        };
    }

    async metadata() {
        this.workspace.guard('laboratory', 'read');
        const tenantId = this.workspace.tenantId;
        const bindings: Bind[] = [tenantId];
        const unitFilter = unitCondition(
            this.workspace,
            's.operating_unit_id',
            bindings,
        );
        const [sections, practitioners, specimenTypes, units, policy] =
            await Promise.all([
                this.db.rows(
                    z.object({
                        id: z.string(),
                        code: z.string(),
                        name: z.string(),
                    }),
                    `select s.id, s.kode as code, s.nama as name
                     from sim_m_section s
                     where s.tenant_id = $1 and s.deleted_at is null and s.aktif
                       and s.jenis = 'laboratorium' and ${unitFilter}
                     order by s.nama`,
                    bindings,
                ),
                this.db.rows(
                    z.object({
                        id: z.string(),
                        name: z.string(),
                        profession_name: z.string().nullable(),
                    }),
                    `select n.id, p.name, pr.nama as profession_name
                     from sim_m_nakes n
                     join parties p on p.id = n.party_id
                     left join sim_m_profesi pr on pr.tenant_id = n.tenant_id and pr.id = n.profesi_id
                     where n.tenant_id = $1 and n.deleted_at is null and n.aktif
                     order by p.name`,
                    [tenantId],
                ),
                this.db.rows(
                    z.object({
                        id: z.string(),
                        code: z.string(),
                        name: z.string(),
                        snomed_code: z.string(),
                        snomed_name: z.string(),
                    }),
                    `select id, kode as code, nama as name, kode_snomed as snomed_code, nama_snomed as snomed_name
                     from sim_m_lab_jenis_spesimen
                     where tenant_id = $1 and deleted_at is null and aktif
                     order by urutan, nama`,
                    [tenantId],
                ),
                this.workspace.legalEntityId
                    ? this.db.rows(
                          z.object({
                              id: z.string(),
                              code: z.string(),
                              name: z.string(),
                          }),
                          `select id, kode as code, nama as name
                           from gd_m_satuan
                           where tenant_id = $1 and legal_entity_id = $2 and deleted_at is null
                           order by nama`,
                          [tenantId, this.workspace.legalEntityId],
                      )
                    : Promise.resolve([]),
                readLabPolicy(this.db, tenantId),
            ]);
        return {
            today: new Date().toISOString().slice(0, 10),
            sections,
            practitioners,
            specimen_types: specimenTypes,
            units,
            policy: {
                charge_timing: policy.chargeTiming,
                hold_cashier_until_complete: policy.holdCashierUntilComplete,
            },
            permissions: {
                read: this.workspace.permissions.has(
                    'healthcare.laboratory.read',
                ),
                manage: this.workspace.permissions.has(
                    'healthcare.laboratory.manage',
                ),
            },
        };
    }

    async queue(parameters: URLSearchParams) {
        this.workspace.guard('laboratory', 'read');
        const tenantId = this.workspace.tenantId;
        const legalEntityId = this.workspace.legalEntityId;
        if (!legalEntityId)
            return {
                data: [],
                next_cursor: null,
                counts: {
                    waiting: 0,
                    in_progress: 0,
                    done: 0,
                    cancelled: 0,
                    total: 0,
                },
            };

        const bindings: Bind[] = [tenantId, legalEntityId];
        const unitFilter = unitCondition(
            this.workspace,
            'o.operating_unit_id',
            bindings,
        );
        const baseFilters: string[] = [unitFilter];

        const date = parameters.get('date');
        const dateFrom = parameters.get('date_from');
        const dateTo = parameters.get('date_to');
        if (dateFrom)
            baseFilters.push(`o.tanggal >= $${bindings.push(dateFrom)}::date`);
        if (dateTo)
            baseFilters.push(`o.tanggal <= $${bindings.push(dateTo)}::date`);
        if (!dateFrom && !dateTo && date)
            baseFilters.push(`o.tanggal = $${bindings.push(date)}::date`);

        const sectionId = parameters.get('section_id');
        if (sectionId && lookupId(sectionId))
            baseFilters.push(`o.section_id = $${bindings.push(sectionId)}`);

        const source = parameters.get('source');
        if (source === 'registrasi' || source === 'poli')
            baseFilters.push(`o.sumber = $${bindings.push(source)}`);

        const baseWhere = baseFilters.join(' and ');
        const countsRow = await this.db.one(
            z.object({
                waiting: z.number(),
                in_progress: z.number(),
                done: z.number(),
                cancelled: z.number(),
                total: z.number(),
            }),
            `select count(*) filter (where o.status = 'menunggu')::int as waiting,
                    count(*) filter (where o.status = 'diproses')::int as in_progress,
                    count(*) filter (where o.status = 'selesai')::int as done,
                    count(*) filter (where o.status = 'batal')::int as cancelled,
                    count(*) filter (where o.status <> 'batal')::int as total
             from sim_tr_lab_order o
             where o.tenant_id = $1 and o.legal_entity_id = $2 and o.deleted_at is null
               and ${baseWhere}`,
            bindings,
        );

        const listBindings = [...bindings];
        const statusFilters = [...baseFilters];
        const status = parameters.get('status');
        if (
            status === 'menunggu' ||
            status === 'diproses' ||
            status === 'selesai' ||
            status === 'batal'
        )
            statusFilters.push(`o.status = $${listBindings.push(status)}`);

        const query = `select * from (
            select o.id, o.no_order as order_number, o.registrasi_id as visit_id,
                   r.no_reg as registration_number, o.tanggal::text as date,
                   o.dipesan_pada::text as ordered_at, o.sumber as source,
                   o.section_id, s.nama as section_name, ss.nama as source_section_name,
                   r.pasien_id as patient_id, ps.nrm as medical_record_number,
                   pp.name as patient_name, pp.gender as patient_gender,
                   tp.nama as patient_type_name, reqp.name as requester_name,
                   o.status, o.prioritas as priority, o.hasil_kritis as critical_result,
                   (select count(*)::int from sim_tr_lab_order_item i
                    where i.tenant_id = o.tenant_id and i.lab_order_id = o.id
                      and i.status = 'aktif' and i.deleted_at is null) as item_count,
                   o.tagihan_dikirim_pada::text as charges_sent_at,
                   o.version
            from sim_tr_lab_order o
            join sim_tr_registrasi r on r.tenant_id = o.tenant_id and r.id = o.registrasi_id
            join sim_m_pasien ps on ps.tenant_id = r.tenant_id and ps.id = r.pasien_id
            join parties pp on pp.id = ps.party_id
            join sim_m_section s on s.tenant_id = o.tenant_id and s.id = o.section_id
            left join sim_tr_registrasi_tujuan at on at.tenant_id = o.tenant_id and at.id = o.asal_tujuan_id
            left join sim_m_section ss on ss.tenant_id = at.tenant_id and ss.id = at.section_id
            left join sim_m_tipe_pasien tp on tp.tenant_id = r.tenant_id and tp.id = r.tipe_pasien_id
            left join sim_m_nakes reqn on reqn.tenant_id = o.tenant_id and reqn.id = o.peminta_nakes_id
            left join parties reqp on reqp.id = reqn.party_id
            where o.tenant_id = $1 and o.legal_entity_id = $2 and o.deleted_at is null
              and ${statusFilters.join(' and ')}
        ) orders where true`;

        const batch = await incrementalList(this.db, {
            query,
            bindings: listBindings,
            parameters,
            columns: {
                ordered_at: 'ordered_at',
                order_number: 'order_number',
                patient_name: 'patient_name',
                status: 'status',
            },
            searchColumns: [
                'order_number',
                'registration_number',
                'medical_record_number',
                'patient_name',
            ],
            numericColumns: [],
            defaultSort: 'ordered_at',
            defaultDirection: 'desc',
        });

        return {
            data: batch.data.map((row) => labOrderQueueRowSchema.parse(row)),
            next_cursor: batch.next_cursor,
            counts: countsRow ?? {
                waiting: 0,
                in_progress: 0,
                done: 0,
                cancelled: 0,
                total: 0,
            },
        };
    }

    async listByVisit(visitId: string) {
        this.guardReadOrOrder();
        if (!lookupId(visitId)) abort(404, 'Not Found');
        const tenantId = this.workspace.tenantId;
        const headerRows = await this.db.rows(
            labOrderQueueRowSchema.extend({
                conclusion: z.string().nullable(),
                examiner_name: z.string().nullable(),
                responsible_name: z.string().nullable(),
                external_referral: z.boolean(),
                external_vendor_name: z.string().nullable(),
            }),
            `select o.id, o.no_order as order_number, o.registrasi_id as visit_id,
                    r.no_reg as registration_number, o.tanggal::text as date,
                    o.dipesan_pada::text as ordered_at, o.sumber as source,
                    o.section_id, s.nama as section_name, ss.nama as source_section_name,
                    r.pasien_id as patient_id, ps.nrm as medical_record_number,
                    pp.name as patient_name, pp.gender as patient_gender,
                    tp.nama as patient_type_name, reqp.name as requester_name,
                    o.status, o.prioritas as priority, o.hasil_kritis as critical_result,
                    o.kesimpulan as conclusion,
                    examp.name as examiner_name,
                    respp.name as responsible_name,
                    o.rujuk_eksternal as external_referral,
                    o.nama_vendor_eksternal as external_vendor_name,
                    (select count(*)::int from sim_tr_lab_order_item i
                     where i.tenant_id = o.tenant_id and i.lab_order_id = o.id
                       and i.status = 'aktif' and i.deleted_at is null) as item_count,
                    o.tagihan_dikirim_pada::text as charges_sent_at,
                    o.version
             from sim_tr_lab_order o
             join sim_tr_registrasi r on r.tenant_id = o.tenant_id and r.id = o.registrasi_id
             join sim_m_pasien ps on ps.tenant_id = r.tenant_id and ps.id = r.pasien_id
             join parties pp on pp.id = ps.party_id
             join sim_m_section s on s.tenant_id = o.tenant_id and s.id = o.section_id
             left join sim_tr_registrasi_tujuan at on at.tenant_id = o.tenant_id and at.id = o.asal_tujuan_id
             left join sim_m_section ss on ss.tenant_id = at.tenant_id and ss.id = at.section_id
             left join sim_m_tipe_pasien tp on tp.tenant_id = r.tenant_id and tp.id = r.tipe_pasien_id
             left join sim_m_nakes reqn on reqn.tenant_id = o.tenant_id and reqn.id = o.peminta_nakes_id
             left join parties reqp on reqp.id = reqn.party_id
             left join sim_m_nakes examn on examn.tenant_id = o.tenant_id and examn.id = o.pemeriksa_nakes_id
             left join parties examp on examp.id = examn.party_id
             left join sim_m_nakes respn on respn.tenant_id = o.tenant_id and respn.id = o.penanggung_jawab_nakes_id
             left join parties respp on respp.id = respn.party_id
             where o.tenant_id = $1 and o.registrasi_id = $2 and o.deleted_at is null
             order by o.dipesan_pada desc`,
            [tenantId, visitId],
        );

        if (headerRows.length === 0) {
            const empty: z.infer<typeof labVisitOrderRowSchema>[] = [];
            return { data: empty };
        }

        const orderIdsParam = `{${headerRows.map((r) => r.id).join(',')}}`;
        const allItems = await this.db.rows(
            labOrderItemRowSchema.extend({ order_id: z.string() }),
            `select i.id, i.lab_order_id as order_id, i.urutan as sort_order,
                    i.tindakan_id as procedure_id,
                    m.kode as procedure_code, m.nama as procedure_name,
                    c.nama as category_name, m.kode_loinc as loinc_code,
                    trim_scale(i.tarif)::text as tariff, i.status,
                    i.batal_pada::text as cancelled_at, i.alasan_batal as cancel_reason
             from sim_tr_lab_order_item i
             join sim_m_tindakan m on m.tenant_id = i.tenant_id and m.id = i.tindakan_id
             left join sim_m_tindakan_kategori c on c.tenant_id = m.tenant_id and c.id = m.kategori_id
             where i.tenant_id = $1 and i.lab_order_id = any($2::uuid[]) and i.deleted_at is null
             order by i.urutan, i.id`,
            [tenantId, orderIdsParam],
        );

        const allResults = await this.db.rows(
            labResultRowSchema.extend({ order_id: z.string() }),
            `select h.id, h.lab_order_id as order_id,
                    h.lab_order_item_id as order_item_id, h.parameter_id,
                    h.parent_hasil_id as parent_result_id, h.lab_sampel_id as specimen_id,
                    h.kode as code, h.nama as name, h.urutan as sort_order, h.level,
                    h.induk as is_parent, h.satuan as unit, h.kode_ucum as ucum_code,
                    h.nilai_rujukan as reference_value,
                    case when h.rujukan_bawah is null then null else trim_scale(h.rujukan_bawah)::text end as reference_low,
                    case when h.rujukan_atas is null then null else trim_scale(h.rujukan_atas)::text end as reference_high,
                    h.tipe_hasil as result_type, h.kode_loinc as loinc_code,
                    h.hasil as value,
                    case when h.hasil_numerik is null then null else trim_scale(h.hasil_numerik)::text end as numeric_value,
                    h.interpretasi as interpretation, h.catatan as note,
                    h.diperiksa_pada::text as examined_at,
                    h.diperiksa_oleh_nakes_id as examiner_practitioner_id
             from sim_tr_lab_hasil h
             where h.tenant_id = $1 and h.lab_order_id = any($2::uuid[]) and h.deleted_at is null
             order by h.urutan, h.kode, h.id`,
            [tenantId, orderIdsParam],
        );

        const itemsByOrder = new Map<
            string,
            z.infer<typeof labOrderItemRowSchema>[]
        >();
        for (const item of allItems) {
            const { order_id, ...rest } = item;
            const list = itemsByOrder.get(order_id) ?? [];
            list.push(rest);
            itemsByOrder.set(order_id, list);
        }

        const resultsByOrder = new Map<
            string,
            z.infer<typeof labResultRowSchema>[]
        >();
        for (const result of allResults) {
            const { order_id, ...rest } = result;
            const list = resultsByOrder.get(order_id) ?? [];
            list.push(rest);
            resultsByOrder.set(order_id, list);
        }

        return {
            data: headerRows.map((row) => ({
                ...row,
                items: itemsByOrder.get(row.id) ?? [],
                results: resultsByOrder.get(row.id) ?? [],
            })),
        };
    }

    async show(id: string) {
        this.guardReadOrOrder();
        if (!lookupId(id)) abort(404, 'Not Found');
        const tenantId = this.workspace.tenantId;
        const legalEntityId = this.workspace.legalEntityId;
        if (!legalEntityId) abort(404, 'Not Found');

        const bindings: Bind[] = [tenantId, legalEntityId, id];
        const unitFilter = unitCondition(
            this.workspace,
            'o.operating_unit_id',
            bindings,
        );
        const order = await this.db.one(
            z.object({
                id: z.string(),
                order_number: z.string(),
                visit_id: z.string(),
                registration_number: z.string(),
                destination_id: z.string().nullable(),
                source_destination_id: z.string().nullable(),
                operating_unit_id: z.string(),
                section_id: z.string(),
                section_name: z.string(),
                source_section_name: z.string().nullable(),
                source: z.enum(['registrasi', 'poli']),
                date: z.string(),
                ordered_at: z.string(),
                status: z.enum(['menunggu', 'diproses', 'selesai', 'batal']),
                priority: z.enum(['routine', 'stat']),
                critical_result: z.boolean(),
                clinical_note: z.string().nullable(),
                conclusion: z.string().nullable(),
                requester_practitioner_id: z.string().nullable(),
                requester_name: z.string().nullable(),
                examiner_practitioner_id: z.string().nullable(),
                responsible_practitioner_id: z.string().nullable(),
                external_referral: z.boolean(),
                external_vendor_name: z.string().nullable(),
                external_referral_note: z.string().nullable(),
                started_at: z.string().nullable(),
                completed_at: z.string().nullable(),
                cancelled_at: z.string().nullable(),
                cancel_reason: z.string().nullable(),
                charges_sent_at: z.string().nullable(),
                patient_id: z.string(),
                patient_party_id: z.string(),
                medical_record_number: z.string(),
                patient_old_number: z.string().nullable(),
                patient_document_number: z.string().nullable(),
                patient_blood_type_code: z.string().nullable(),
                patient_father_name: z.string().nullable(),
                patient_mother_name: z.string().nullable(),
                patient_name: z.string(),
                patient_gender: z.string().nullable(),
                patient_birth_place: z.string().nullable(),
                patient_birth_date: z.string().nullable(),
                patient_age_years: z.number().nullable(),
                patient_age_months: z.number().nullable(),
                patient_age_days: z.number().nullable(),
                patient_marital_status_code: z.string().nullable(),
                patient_religion_code: z.string().nullable(),
                patient_education_code: z.string().nullable(),
                patient_occupation_name: z.string().nullable(),
                patient_family_status_code: z.string().nullable(),
                patient_nationality_name: z.string().nullable(),
                patient_type_name: z.string().nullable(),
                patient_type_id: z.string().nullable(),
                version: z.number(),
            }),
            `select o.id, o.no_order as order_number, o.registrasi_id as visit_id,
                    r.no_reg as registration_number, o.tujuan_id as destination_id,
                    o.asal_tujuan_id as source_destination_id, o.operating_unit_id,
                    o.section_id, s.nama as section_name, ss.nama as source_section_name,
                    o.sumber as source, o.tanggal::text as date,
                    o.dipesan_pada::text as ordered_at, o.status, o.prioritas as priority,
                    o.hasil_kritis as critical_result, o.catatan_klinis as clinical_note,
                    o.kesimpulan as conclusion, o.peminta_nakes_id as requester_practitioner_id,
                    reqp.name as requester_name,
                    o.pemeriksa_nakes_id as examiner_practitioner_id,
                    o.penanggung_jawab_nakes_id as responsible_practitioner_id,
                    o.dirujuk_eksternal as external_referral,
                    o.vendor_rujukan_nama as external_vendor_name,
                    o.catatan_rujukan as external_referral_note,
                    o.mulai_pada::text as started_at, o.selesai_pada::text as completed_at,
                    o.batal_pada::text as cancelled_at, o.alasan_batal as cancel_reason,
                    o.tagihan_dikirim_pada::text as charges_sent_at,
                    r.pasien_id as patient_id, ps.party_id as patient_party_id,
                    ps.nrm as medical_record_number, ps.nrm_lama as patient_old_number,
                    ps.no_dokumen_rm as patient_document_number,
                    ps.golongan_darah as patient_blood_type_code,
                    ps.nama_ayah as patient_father_name,
                    ps.nama_ibu as patient_mother_name,
                    pp.name as patient_name, pp.gender as patient_gender,
                    pp.birth_place as patient_birth_place,
                    pp.birth_date::text as patient_birth_date,
                    r.umur_tahun as patient_age_years,
                    r.umur_bulan as patient_age_months,
                    r.umur_hari as patient_age_days,
                    pp.marital_status as patient_marital_status_code,
                    pp.religion as patient_religion_code,
                    pp.education as patient_education_code,
                    oc.name as patient_occupation_name,
                    ps.status_keluarga as patient_family_status_code,
                    cr.name as patient_nationality_name,
                    tp.nama as patient_type_name, r.tipe_pasien_id as patient_type_id, o.version
             from sim_tr_lab_order o
             join sim_tr_registrasi r on r.tenant_id = o.tenant_id and r.id = o.registrasi_id
             join sim_m_pasien ps on ps.tenant_id = r.tenant_id and ps.id = r.pasien_id
             join parties pp on pp.id = ps.party_id
             join sim_m_section s on s.tenant_id = o.tenant_id and s.id = o.section_id
             left join sim_tr_registrasi_tujuan at on at.tenant_id = o.tenant_id and at.id = o.asal_tujuan_id
             left join sim_m_section ss on ss.tenant_id = at.tenant_id and ss.id = at.section_id
             left join sim_m_tipe_pasien tp on tp.tenant_id = r.tenant_id and tp.id = r.tipe_pasien_id
             left join sim_m_nakes reqn on reqn.tenant_id = o.tenant_id and reqn.id = o.peminta_nakes_id
             left join parties reqp on reqp.id = reqn.party_id
             left join occupations oc on oc.id = pp.occupation_id
             left join country_regions cr on cr.code = pp.nationality_country_code
             where o.tenant_id = $1 and o.legal_entity_id = $2 and o.id = $3
               and o.deleted_at is null and ${unitFilter}`,
            bindings,
        );
        if (!order) abort(404, 'Not Found');

        const [
            items,
            results,
            specimens,
            referenceRows,
            identifications,
            locations,
            contacts,
            policy,
        ] = await Promise.all([
            this.db.rows(
                labOrderItemRowSchema,
                `select i.id, i.urutan as sort_order, i.tindakan_id as procedure_id,
                        m.kode as procedure_code, m.nama as procedure_name,
                        c.nama as category_name, m.kode_loinc as loinc_code,
                        trim_scale(i.tarif)::text as tariff, i.status,
                        i.batal_pada::text as cancelled_at, i.alasan_batal as cancel_reason
                 from sim_tr_lab_order_item i
                 join sim_m_tindakan m on m.tenant_id = i.tenant_id and m.id = i.tindakan_id
                 left join sim_m_tindakan_kategori c on c.tenant_id = m.tenant_id and c.id = m.kategori_id
                 where i.tenant_id = $1 and i.lab_order_id = $2 and i.deleted_at is null
                 order by i.urutan, i.id`,
                [tenantId, order.id],
            ),
            this.db.rows(
                labResultRowSchema,
                `select h.id, h.lab_order_item_id as order_item_id, h.parameter_id,
                        h.parent_hasil_id as parent_result_id, h.lab_sampel_id as specimen_id,
                        h.kode as code, h.nama as name, h.urutan as sort_order, h.level,
                        h.induk as is_parent, h.satuan as unit, h.kode_ucum as ucum_code,
                        h.nilai_rujukan as reference_value,
                        case when h.rujukan_bawah is null then null else trim_scale(h.rujukan_bawah)::text end as reference_low,
                        case when h.rujukan_atas is null then null else trim_scale(h.rujukan_atas)::text end as reference_high,
                        h.tipe_hasil as result_type, h.kode_loinc as loinc_code,
                        h.hasil as value,
                        case when h.hasil_numerik is null then null else trim_scale(h.hasil_numerik)::text end as numeric_value,
                        h.interpretasi as interpretation, h.catatan as note,
                        h.diperiksa_pada::text as examined_at,
                        h.diperiksa_oleh_nakes_id as examiner_practitioner_id
                 from sim_tr_lab_hasil h
                 where h.tenant_id = $1 and h.lab_order_id = $2 and h.deleted_at is null
                 order by h.urutan, h.kode, h.id`,
                [tenantId, order.id],
            ),
            this.db.rows(
                labSpecimenRowSchema,
                `select sp.id, sp.no_sampel as sample_number,
                        sp.nomor_spesimen_nasional as national_specimen_number,
                        sp.status, sp.jenis_spesimen_id as specimen_type_id,
                        sp.jenis_spesimen_nama as specimen_type_name,
                        sp.kode_snomed as snomed_code,
                        case when sp.jumlah is null then null else trim_scale(sp.jumlah)::text end as quantity,
                        sp.satuan_takaran as quantity_unit, sp.kode_ucum as ucum_code,
                        sp.diambil_pada::text as collected_at,
                        sp.diambil_oleh_nakes_id as collector_practitioner_id,
                        cp.name as collector_name,
                        sp.metode_pengambilan as collection_method,
                        sp.kode_metode_snomed as collection_method_snomed,
                        sp.lokasi_tubuh as body_site, sp.kode_lokasi_snomed as body_site_snomed,
                        sp.status_puasa as fasting_status,
                        case when sp.durasi_puasa_jam is null then null else trim_scale(sp.durasi_puasa_jam)::text end as fasting_duration_hours,
                        sp.dikirim_pada::text as transported_at,
                        sp.diterima_pada::text as received_at,
                        sp.diterima_oleh_nakes_id as receiver_practitioner_id,
                        rp.name as receiver_name,
                        sp.kondisi_spesimen as specimen_condition,
                        sp.batas_waktu_pada::text as expires_at,
                        sp.penanggung_jawab_nakes_id as responsible_practitioner_id,
                        pjp.name as responsible_name,
                        sp.catatan as note, sp.version
                 from sim_tr_lab_sampel sp
                 left join sim_m_nakes cn on cn.tenant_id = sp.tenant_id and cn.id = sp.diambil_oleh_nakes_id
                 left join parties cp on cp.id = cn.party_id
                 left join sim_m_nakes rn on rn.tenant_id = sp.tenant_id and rn.id = sp.diterima_oleh_nakes_id
                 left join parties rp on rp.id = rn.party_id
                 left join sim_m_nakes pjn on pjn.tenant_id = sp.tenant_id and pjn.id = sp.penanggung_jawab_nakes_id
                 left join parties pjp on pjp.id = pjn.party_id
                 where sp.tenant_id = $1 and sp.lab_order_id = $2 and sp.deleted_at is null
                 order by sp.diambil_pada desc, sp.id desc`,
                [tenantId, order.id],
            ),
            this.db.rows(
                z.object({
                    category: z.string(),
                    code: z.string(),
                    name: z.string(),
                }),
                `select category, code, name
                 from party_reference_values
                 where category in ('marital_status', 'religion', 'education', 'blood_type', 'family_status', 'gender')`,
            ),
            this.db.rows(
                z.object({
                    type_code: z.string(),
                    number: z.string(),
                    data_sensitivity: z.string(),
                }),
                `select i.type_code, i.number, t.data_sensitivity
                 from party_identifications i
                 join party_identification_types t on t.code = i.type_code
                 where i.tenant_id = $1 and i.party_id = $2 and i.deleted_at is null`,
                [tenantId, order.patient_party_id],
            ),
            new PartyAddresses(this.db, this.workspace).locations(
                order.patient_party_id,
            ),
            new PartyAddresses(this.db, this.workspace).contacts(
                order.patient_party_id,
            ),
            readLabPolicy(this.db, tenantId),
        ]);

        const refMap = new Map(
            referenceRows.map((row) => [
                `${row.category}:${row.code}`,
                row.name,
            ]),
        );
        const refLabel = (category: string, code: string | null) =>
            code ? (refMap.get(`${category}:${code}`) ?? code) : null;
        const fullIdentification = this.workspace.permissions.has(
            'healthcare.patient.identification',
        );
        const identification = (type: string) => {
            const row = identifications.find((item) => item.type_code === type);
            if (!row) return null;
            return row.data_sensitivity === 'sensitive' && !fullIdentification
                ? maskNumber(row.number)
                : row.number;
        };
        const chosenAddress =
            locations.find((item) => item.purposes.includes('domicile')) ??
            locations.find((item) => item.purposes.includes('identity_card')) ??
            locations[0] ??
            null;
        const contactValue = (type: string) =>
            contacts.find((item) => item.type === type && item.is_primary)
                ?.value ??
            contacts.find((item) => item.type === type)?.value ??
            null;

        return {
            data: {
                ...order,
                patient_profile: {
                    old_number: order.patient_old_number,
                    document_number: order.patient_document_number,
                    blood_type: refLabel(
                        'blood_type',
                        order.patient_blood_type_code,
                    ),
                    email: contactValue('email'),
                    nik: identification('nik'),
                    family_card_number: identification('family_card'),
                    father_name: order.patient_father_name,
                    mother_name: order.patient_mother_name,
                    birth_place: order.patient_birth_place,
                    birth_date: order.patient_birth_date,
                    age_years: order.patient_age_years,
                    age_months: order.patient_age_months,
                    age_days: order.patient_age_days,
                    marital_status: refLabel(
                        'marital_status',
                        order.patient_marital_status_code,
                    ),
                    religion: refLabel('religion', order.patient_religion_code),
                    education: refLabel(
                        'education',
                        order.patient_education_code,
                    ),
                    occupation_name: order.patient_occupation_name,
                    phone: contactValue('phone'),
                    gender: refLabel('gender', order.patient_gender),
                    family_status: refLabel(
                        'family_status',
                        order.patient_family_status_code,
                    ),
                    nationality_name: order.patient_nationality_name,
                    address: chosenAddress?.formatted ?? null,
                    province_name: chosenAddress?.province ?? null,
                    regency_name: chosenAddress?.city ?? null,
                    district_name: chosenAddress?.district ?? null,
                    village_name: chosenAddress?.village ?? null,
                },
                items,
                results,
                specimens,
                policy: {
                    charge_timing: policy.chargeTiming,
                    hold_cashier_until_complete:
                        policy.holdCashierUntilComplete,
                },
            },
        };
    }

    async createInTransaction(input: {
        visitId: string;
        sectionId: string;
        source: LabOrderSource;
        destinationId?: string | null;
        sourceDestinationId?: string | null;
        procedureIds: string[];
        priority?: LabPriority;
        clinicalNote?: string | null;
        requesterPractitionerId?: string | null;
    }): Promise<string> {
        const tenantId = this.workspace.tenantId;
        const legalEntityId = this.workspace.legalEntityId;
        if (!legalEntityId) abort(400, 'Legal entity aktif belum dipilih.');

        const uniqueProcedureIds = [...new Set(input.procedureIds)];
        if (uniqueProcedureIds.length === 0)
            validation({
                procedure_ids: 'Pilih minimal satu pemeriksaan laboratorium.',
            });

        const visit = await this.db.one(
            z.object({
                id: z.string(),
                operating_unit_id: z.string(),
                patient_type_id: z.string(),
                ktp_patient: z.boolean(),
                date: z.string(),
                status: z.string(),
            }),
            `select id, operating_unit_id, tipe_pasien_id as patient_type_id,
                    pasien_ktp as ktp_patient, tanggal::text as date, status
             from sim_tr_registrasi
             where tenant_id = $1 and legal_entity_id = $2 and id = $3 and deleted_at is null
             for update`,
            [tenantId, legalEntityId, input.visitId],
        );
        if (!visit) abort(404, 'Kunjungan tidak ditemukan.');
        if (visit.status === 'batal')
            validation({
                visit_id:
                    'Kunjungan yang sudah dibatalkan tidak bisa memesan lab.',
            });

        const section = await this.db.one(
            z.object({
                id: z.string(),
                operating_unit_id: z.string(),
                kind: z.string(),
                active: z.boolean(),
            }),
            `select id, operating_unit_id, jenis as kind, aktif as active
             from sim_m_section
             where tenant_id = $1 and id = $2 and deleted_at is null`,
            [tenantId, input.sectionId],
        );
        if (!section || !section.active || section.kind !== 'laboratorium')
            validation({
                section_id: 'Pilih section berjenis Laboratorium yang aktif.',
            });

        const validProcedures = await this.db.rows(
            z.object({ id: z.string() }),
            `select t.id from sim_m_tindakan t
             join sim_m_tindakan_section ts
               on ts.tenant_id = t.tenant_id and ts.tindakan_id = t.id
              and ts.section_id = $2 and ts.deleted_at is null
             where t.tenant_id = $1 and t.deleted_at is null and t.aktif
               and t.id = any($3::uuid[])
               and exists (select 1 from sim_m_tindakan_lab_parameter lp
                           where lp.tenant_id = t.tenant_id and lp.tindakan_id = t.id
                             and lp.aktif and lp.deleted_at is null)`,
            [tenantId, section.id, `{${uniqueProcedureIds.join(',')}}`],
        );
        if (validProcedures.length !== uniqueProcedureIds.length)
            validation({
                procedure_ids:
                    'Setiap Jasa Lab harus aktif, memiliki Detail Lab, dan ditawarkan di section Laboratorium ini.',
            });

        const orderId = Bun.randomUUIDv7();
        const stamp = nowSql();
        const issuer = new NumberIssuer(this.db, { tenantId, moduleId });
        const orderNumber = await issuer.issue({
            reference: labOrderNumberReference,
            key: `lab-order:${orderId}`,
            documentDate: visit.date,
            operatingUnitId: section.operating_unit_id,
        });

        const orderDate = new Date().toISOString().slice(0, 10);
        const policy = await readLabPolicy(this.db, tenantId);
        const sendNow = policy.chargeTiming === 'saat_order';

        await this.db.insert('sim_tr_lab_order', {
            id: orderId,
            tenant_id: tenantId,
            legal_entity_id: legalEntityId,
            operating_unit_id: section.operating_unit_id,
            registrasi_id: visit.id,
            tujuan_id: input.destinationId ?? null,
            asal_tujuan_id: input.sourceDestinationId ?? null,
            section_id: section.id,
            sumber: input.source,
            no_order: orderNumber,
            tanggal: orderDate,
            dipesan_pada: stamp,
            peminta_nakes_id: input.requesterPractitionerId ?? null,
            status: 'menunggu',
            prioritas: input.priority ?? 'routine',
            hasil_kritis: false,
            catatan_klinis: input.clinicalNote?.trim() || null,
            tagihan_dikirim_pada: sendNow ? stamp : null,
            created_at: stamp,
            updated_at: stamp,
        });

        await this.insertOrderItems({
            tenantId,
            orderId,
            procedureIds: uniqueProcedureIds,
            patientTypeId: visit.patient_type_id,
            ktpPatient: visit.ktp_patient,
            startSortOrder: 1,
            stamp,
        });

        if (sendNow) {
            await publishLabOrderCharges(this.db, tenantId, orderId);
            if (
                input.source === 'registrasi' &&
                !policy.holdCashierUntilComplete
            ) {
                await publishVisitCompleted(this.db, tenantId, visit.id);
            }
        }

        await this.publishChange(visit.id, section.operating_unit_id);
        return orderId;
    }

    private async insertOrderItems(input: {
        tenantId: string;
        orderId: string;
        procedureIds: string[];
        patientTypeId: string | null;
        ktpPatient: boolean;
        startSortOrder: number;
        stamp: string;
    }) {
        const priceLookup = new ProcedurePrices(this.db, input.tenantId);
        for (const [idx, procedureId] of input.procedureIds.entries()) {
            const itemId = Bun.randomUUIDv7();
            const tariffResult = input.patientTypeId
                ? await priceLookup.lookup({
                      procedureId,
                      patientTypeId: input.patientTypeId,
                      practitionerId: null,
                      careClassId: null,
                      ktpPatient: input.ktpPatient,
                      location: 'RJ',
                  })
                : null;
            await this.db.insert('sim_tr_lab_order_item', {
                id: itemId,
                tenant_id: input.tenantId,
                lab_order_id: input.orderId,
                urutan: input.startSortOrder + idx,
                tindakan_id: procedureId,
                tarif: tariffResult?.price?.price ?? '0',
                jenis_tarif: tariffResult?.tariff ?? 'none',
                kelompok_harga_id: tariffResult?.priceGroupId ?? null,
                tindakan_harga_id: tariffResult?.price?.priceRowId ?? null,
                status: 'aktif',
                created_at: input.stamp,
                updated_at: input.stamp,
            });
            for (const comp of tariffResult?.price?.components ?? []) {
                await this.db.insert('sim_tr_lab_order_item_komponen', {
                    id: Bun.randomUUIDv7(),
                    tenant_id: input.tenantId,
                    lab_order_item_id: itemId,
                    komponen_biaya_id: comp.chargeComponentId,
                    qty: comp.quantity,
                    harga_awal: comp.initialPrice,
                    persen_pajak_titipan: comp.taxDepositPercent,
                    persen_insentif: comp.incentivePercent,
                    include_insentif: comp.includesIncentive,
                    harga: comp.price,
                    created_at: input.stamp,
                    updated_at: input.stamp,
                });
            }

            const params = await this.db.rows(
                z.object({
                    id: z.string(),
                    parent_id: z.string().nullable(),
                    code: z.string(),
                    name: z.string(),
                    sort_order: z.number(),
                    level: z.number(),
                    unit: z.string().nullable(),
                    ucum_code: z.string().nullable(),
                    reference_value: z.string().nullable(),
                    reference_low: z.string().nullable(),
                    reference_high: z.string().nullable(),
                    result_type: z.enum(['numerik', 'teks']),
                    loinc_code: z.string().nullable(),
                }),
                `select id, parent_id, kode as code, nama as name, urutan as sort_order, level,
                        satuan as unit, kode_ucum as ucum_code, nilai_rujukan as reference_value,
                        case when rujukan_bawah is null then null else trim_scale(rujukan_bawah)::text end as reference_low,
                        case when rujukan_atas is null then null else trim_scale(rujukan_atas)::text end as reference_high,
                        tipe_hasil as result_type, kode_loinc as loinc_code
                 from sim_m_tindakan_lab_parameter
                 where tenant_id = $1 and tindakan_id = $2 and aktif and deleted_at is null
                 order by level, urutan, kode, id`,
                [input.tenantId, procedureId],
            );

            const parentParamIds = new Set(
                params
                    .map((p) => p.parent_id)
                    .filter((pid): pid is string => pid !== null),
            );
            const paramToResultId = new Map<string, string>();
            for (const p of params)
                paramToResultId.set(p.id, Bun.randomUUIDv7());

            for (const p of params) {
                const resultId = paramToResultId.get(p.id);
                if (!resultId) continue;
                await this.db.insert('sim_tr_lab_hasil', {
                    id: resultId,
                    tenant_id: input.tenantId,
                    lab_order_id: input.orderId,
                    lab_order_item_id: itemId,
                    parameter_id: p.id,
                    parent_hasil_id: p.parent_id
                        ? (paramToResultId.get(p.parent_id) ?? null)
                        : null,
                    kode: p.code,
                    nama: p.name,
                    urutan: p.sort_order,
                    level: p.level,
                    induk: parentParamIds.has(p.id),
                    satuan: p.unit,
                    kode_ucum: p.ucum_code,
                    nilai_rujukan: p.reference_value,
                    rujukan_bawah: p.reference_low,
                    rujukan_atas: p.reference_high,
                    tipe_hasil: p.result_type,
                    kode_loinc: p.loinc_code,
                    created_at: input.stamp,
                    updated_at: input.stamp,
                });
            }
        }
    }

    async create(body: unknown) {
        const has = (perm: string) => this.workspace.permissions.has(perm);
        if (
            !has('healthcare.examination.manage') &&
            !has('healthcare.visit.create')
        )
            abort(
                403,
                'Order laboratorium hanya dapat dibuat dari Registrasi atau Poli.',
            );
        const parsed = labOrderCreateInputSchema.safeParse(body);
        if (!parsed.success)
            validation({
                procedure_ids: 'Data order laboratorium tidak valid.',
            });
        const orderId = await this.db.transaction(() =>
            this.createInTransaction({
                visitId: parsed.data.visit_id,
                sectionId: parsed.data.section_id,
                source: parsed.data.source,
                destinationId: parsed.data.destination_id,
                sourceDestinationId: parsed.data.source_destination_id,
                procedureIds: parsed.data.procedure_ids,
                priority: parsed.data.priority,
                clinicalNote: parsed.data.clinical_note,
                requesterPractitionerId: parsed.data.requester_practitioner_id,
            }),
        );
        return {
            status: 201,
            headers: {},
            body: await this.show(orderId),
        };
    }

    async start(request: Request, id: string, body: unknown) {
        this.workspace.guard('laboratory', 'manage');
        const current = (await this.show(id)).data;
        if (!canTransitionLabOrder(current.status, 'diproses'))
            validation({
                status: 'Pemeriksaan laboratorium ini tidak dapat dimulai dari status saat ini.',
            });
        const stamp = nowSql();
        const updated = await this.db.transaction(async () => {
            const count = await this.db.execute(
                `update sim_tr_lab_order
                 set status = 'diproses', mulai_pada = coalesce(mulai_pada, $1), updated_at = $1
                 where tenant_id = $2 and id = $3 and version = $4 and deleted_at is null`,
                [
                    stamp,
                    this.workspace.tenantId,
                    current.id,
                    expectedVersion(request, body),
                ],
            );
            if (count && current.destination_id) {
                await this.db.execute(
                    `update sim_tr_registrasi_tujuan
                     set status = 'diperiksa', mulai_periksa_pada = coalesce(mulai_periksa_pada, $1), updated_at = $1
                     where tenant_id = $2 and id = $3 and status in ('menunggu', 'dipanggil') and deleted_at is null`,
                    [stamp, this.workspace.tenantId, current.destination_id],
                );
                await this.db.execute(
                    `update sim_tr_registrasi
                     set status = 'diperiksa', updated_at = $1
                     where tenant_id = $2 and id = $3 and status = 'terdaftar' and deleted_at is null`,
                    [stamp, this.workspace.tenantId, current.visit_id],
                );
            }
            return count;
        });
        if (!updated) coded(409, 'stale_version', staleMessage);
        return this.show(id);
    }

    private async applyClinicalSave(
        request: Request,
        id: string,
        body: unknown,
        markComplete: boolean,
    ) {
        this.workspace.guard('laboratory', 'manage');
        const current = (await this.show(id)).data;
        if (!isLabOrderEditableClinically(current.status))
            validation({
                status: 'Order laboratorium yang sudah dibatalkan tidak bisa diubah.',
            });
        const parsed = labOrderSaveInputSchema.safeParse(body);
        if (!parsed.success)
            validation({ results: 'Isian hasil laboratorium tidak valid.' });

        const data = parsed.data;
        const stamp = nowSql();
        const tenantId = this.workspace.tenantId;
        const nextStatus: LabOrderStatus = markComplete
            ? 'selesai'
            : current.status === 'menunggu'
              ? 'diproses'
              : current.status;

        const updated = await this.db.transaction(async () => {
            const shouldSendCharges =
                markComplete || current.charges_sent_at !== null;
            const count = await this.db.execute(
                `update sim_tr_lab_order
                 set status = $1,
                     prioritas = $2,
                     hasil_kritis = $3,
                     kesimpulan = $4,
                     pemeriksa_nakes_id = $5,
                     penanggung_jawab_nakes_id = $6,
                     dirujuk_eksternal = $7,
                     vendor_rujukan_nama = $8,
                     catatan_rujukan = $9,
                     mulai_pada = coalesce(mulai_pada, $10),
                     selesai_pada = case when $15 then coalesce(selesai_pada, $10) else selesai_pada end,
                     tagihan_dikirim_pada = case when $11 then coalesce(tagihan_dikirim_pada, $10) else tagihan_dikirim_pada end,
                     updated_at = $10
                 where tenant_id = $12 and id = $13 and version = $14 and deleted_at is null`,
                [
                    nextStatus,
                    data.priority ?? current.priority,
                    data.critical_result ?? current.critical_result,
                    data.conclusion?.trim() || null,
                    data.examiner_practitioner_id ??
                        current.examiner_practitioner_id,
                    data.responsible_practitioner_id ??
                        current.responsible_practitioner_id,
                    data.external_referral ?? current.external_referral,
                    data.external_referral
                        ? data.external_vendor_name?.trim() || null
                        : null,
                    data.external_referral
                        ? data.external_referral_note?.trim() || null
                        : null,
                    stamp,
                    shouldSendCharges,
                    tenantId,
                    current.id,
                    expectedVersion(request, body),
                    markComplete,
                ],
            );
            if (!count) return 0;

            const validIds = new Set(current.results.map((r) => r.id));
            for (const row of data.results) {
                if (!validIds.has(row.id)) continue;
                const val = row.value?.trim() || null;
                const numericVal = parseNumericResult(val);
                await this.db.execute(
                    `update sim_tr_lab_hasil
                     set hasil = $1,
                         hasil_numerik = $2,
                         nilai_rujukan = coalesce($3, nilai_rujukan),
                         satuan = coalesce($4, satuan),
                         interpretasi = $5,
                         lab_sampel_id = $6,
                         catatan = $7,
                         diperiksa_pada = case when $1::text is not null then coalesce(diperiksa_pada, $8) else diperiksa_pada end,
                         diperiksa_oleh_nakes_id = coalesce($9, diperiksa_oleh_nakes_id),
                         updated_at = $8
                     where tenant_id = $10 and lab_order_id = $11 and id = $12 and not induk and deleted_at is null`,
                    [
                        val,
                        numericVal,
                        row.reference_value !== undefined
                            ? row.reference_value?.trim() || null
                            : null,
                        row.unit !== undefined
                            ? row.unit?.trim() || null
                            : null,
                        row.interpretation ?? null,
                        row.specimen_id ?? null,
                        row.note?.trim() || null,
                        stamp,
                        data.examiner_practitioner_id ??
                            current.examiner_practitioner_id,
                        tenantId,
                        current.id,
                        row.id,
                    ],
                );
            }

            if (shouldSendCharges) {
                await publishLabOrderCharges(this.db, tenantId, current.id);
            }

            if (markComplete && current.destination_id) {
                await this.db.execute(
                    `update sim_tr_registrasi_tujuan
                     set status = 'selesai',
                         mulai_periksa_pada = coalesce(mulai_periksa_pada, $1),
                         selesai_periksa_pada = coalesce(selesai_periksa_pada, $1),
                         updated_at = $1
                     where tenant_id = $2 and id = $3 and status <> 'batal' and deleted_at is null`,
                    [stamp, tenantId, current.destination_id],
                );
                const remaining = await this.db.one(
                    z.object({ count: z.number() }),
                    `select count(*)::int as count from sim_tr_registrasi_tujuan
                     where tenant_id = $1 and registrasi_id = $2
                       and status not in ('selesai', 'batal') and deleted_at is null`,
                    [tenantId, current.visit_id],
                );
                if (remaining && remaining.count === 0) {
                    await this.db.execute(
                        `update sim_tr_registrasi
                         set status = 'selesai', selesai_pada = coalesce(selesai_pada, $1), updated_at = $1
                         where tenant_id = $2 and id = $3 and status <> 'batal' and deleted_at is null`,
                        [stamp, tenantId, current.visit_id],
                    );
                    await publishVisitCompleted(
                        this.db,
                        tenantId,
                        current.visit_id,
                    );
                }
            }
            await this.publishChange(
                current.visit_id,
                current.operating_unit_id,
            );
            return count;
        });

        if (!updated) coded(409, 'stale_version', staleMessage);
        return this.show(id);
    }

    async saveResults(request: Request, id: string, body: unknown) {
        return this.applyClinicalSave(request, id, body, false);
    }

    async complete(request: Request, id: string, body: unknown) {
        return this.applyClinicalSave(request, id, body, true);
    }

    async sendCharges(id: string) {
        this.workspace.guard('laboratory', 'manage');
        const current = (await this.show(id)).data;
        if (current.status === 'batal')
            validation({
                status: 'Order yang sudah dibatalkan tidak bisa dikirim ke kasir.',
            });
        const stamp = nowSql();
        await this.db.transaction(async () => {
            await this.db.execute(
                `update sim_tr_lab_order
                 set tagihan_dikirim_pada = coalesce(tagihan_dikirim_pada, $1), updated_at = $1
                 where tenant_id = $2 and id = $3 and deleted_at is null`,
                [stamp, this.workspace.tenantId, current.id],
            );
            await publishLabOrderCharges(
                this.db,
                this.workspace.tenantId,
                current.id,
            );
        });
        return this.show(id);
    }

    async addItems(request: Request, id: string, body: unknown) {
        this.workspace.guard('laboratory', 'manage');
        const current = (await this.show(id)).data;
        if (!isLabOrderEditableClinically(current.status))
            validation({
                status: 'Order laboratorium yang sudah dibatalkan tidak bisa ditambah.',
            });
        const parsed = labOrderAddItemsInputSchema.safeParse(body);
        if (!parsed.success)
            validation({
                procedure_ids: 'Pilih minimal satu pemeriksaan laboratorium.',
            });

        const existingIds = new Set(
            current.items
                .filter((i) => i.status === 'aktif')
                .map((i) => i.procedure_id),
        );
        const newIds = Array.from(new Set(parsed.data.procedure_ids)).filter(
            (pid) => lookupId(pid) && !existingIds.has(pid),
        );
        if (newIds.length === 0)
            validation({
                procedure_ids:
                    'Semua pemeriksaan yang dipilih sudah ada di order ini.',
            });

        const tenantId = this.workspace.tenantId;
        const placeholders = newIds.map((_, i) => `$${i + 2}`).join(', ');
        const validProcedures = await this.db.rows(
            z.object({ id: z.string() }),
            `select id from sim_m_tindakan
             where tenant_id = $1 and id in (${placeholders}) and jenis = 'laboratorium'
               and aktif and deleted_at is null`,
            [tenantId, ...newIds],
        );
        if (validProcedures.length !== newIds.length)
            validation({
                procedure_ids:
                    'Sebagian pemeriksaan laboratorium tidak ditemukan atau tidak aktif.',
            });

        const visitInfo = await this.db.one(
            z.object({
                patient_type_id: z.string().nullable(),
                ktp_patient: z.boolean(),
            }),
            `select r.tipe_pasien_id as patient_type_id,
                    coalesce(pp.nationality_country_code = 'ID', false) as ktp_patient
             from sim_tr_registrasi r
             join sim_m_pasien ps on ps.tenant_id = r.tenant_id and ps.id = r.pasien_id
             join parties pp on pp.id = ps.party_id
             where r.tenant_id = $1 and r.id = $2`,
            [tenantId, current.visit_id],
        );

        const stamp = nowSql();
        const updated = await this.db.transaction(async () => {
            if (current.charges_sent_at !== null) {
                await lockChargeForChange(this.db, this.workspace, {
                    documentId: current.visit_id,
                    message:
                        'Kunjungan ini sudah dibayar di kasir. Batalkan pembayarannya dulu untuk menambah pemeriksaan lab.',
                });
            }
            const count = await this.db.execute(
                `update sim_tr_lab_order set updated_at = $1
                 where tenant_id = $2 and id = $3 and version = $4 and deleted_at is null`,
                [stamp, tenantId, current.id, expectedVersion(request, body)],
            );
            if (!count) return 0;

            await this.insertOrderItems({
                tenantId,
                orderId: current.id,
                procedureIds: newIds,
                patientTypeId: visitInfo?.patient_type_id ?? null,
                ktpPatient: visitInfo?.ktp_patient ?? false,
                startSortOrder: current.items.length + 1,
                stamp,
            });

            if (current.charges_sent_at !== null) {
                await publishLabOrderCharges(this.db, tenantId, current.id);
            }
            return count;
        });

        if (!updated) coded(409, 'stale_version', staleMessage);
        return this.show(id);
    }

    async cancelItem(request: Request, id: string, body: unknown) {
        this.workspace.guard('laboratory', 'manage');
        const current = (await this.show(id)).data;
        const parsed = labOrderCancelItemInputSchema.safeParse(body);
        if (!parsed.success)
            validation({ item_id: 'Data pembatalan item tidak valid.' });
        const activeItems = current.items.filter((i) => i.status === 'aktif');
        const target = activeItems.find((i) => i.id === parsed.data.item_id);
        if (!target)
            validation({
                item_id: 'Pemeriksaan sudah dibatalkan atau tidak ditemukan.',
            });
        if (activeItems.length <= 1)
            validation({
                item_id:
                    'Pemeriksaan terakhir tidak dapat dibatalkan satuan. Gunakan Batalkan Order untuk membatalkan seluruh pemeriksaan lab.',
            });

        const stamp = nowSql();
        const updated = await this.db.transaction(async () => {
            if (current.charges_sent_at !== null) {
                await lockChargeForChange(this.db, this.workspace, {
                    documentId: current.visit_id,
                    message:
                        'Kunjungan ini sudah dibayar di kasir. Batalkan pembayarannya dulu untuk membatalkan item pemeriksaan lab.',
                });
            }
            const count = await this.db.execute(
                `update sim_tr_lab_order set updated_at = $1
                 where tenant_id = $2 and id = $3 and version = $4 and deleted_at is null`,
                [
                    stamp,
                    this.workspace.tenantId,
                    current.id,
                    expectedVersion(request, body),
                ],
            );
            if (!count) return 0;
            await this.db.execute(
                `update sim_tr_lab_order_item
                 set status = 'batal', batal_pada = $1, alasan_batal = $2, updated_at = $1
                 where tenant_id = $3 and lab_order_id = $4 and id = $5 and deleted_at is null`,
                [
                    stamp,
                    parsed.data.reason?.trim() || null,
                    this.workspace.tenantId,
                    current.id,
                    target.id,
                ],
            );
            if (current.charges_sent_at !== null) {
                await publishLabOrderCharges(
                    this.db,
                    this.workspace.tenantId,
                    current.id,
                );
            }
            await this.publishChange(
                current.visit_id,
                current.operating_unit_id,
            );
            return count;
        });
        if (!updated) coded(409, 'stale_version', staleMessage);
        return this.show(id);
    }

    async cancelOrder(request: Request, id: string, body: unknown) {
        this.workspace.guard('laboratory', 'manage');
        const current = (await this.show(id)).data;
        const parsed = labOrderCancelInputSchema.safeParse(body);
        if (!parsed.success || !parsed.data.reason.trim())
            validation({ reason: 'Isi alasan pembatalan order laboratorium.' });
        if (current.status === 'batal')
            validation({ status: 'Order laboratorium ini sudah dibatalkan.' });

        const stamp = nowSql();
        const updated = await this.db.transaction(async () => {
            if (current.charges_sent_at !== null) {
                await lockChargeForChange(this.db, this.workspace, {
                    documentId: current.visit_id,
                    message:
                        'Kunjungan ini sudah dibayar di kasir. Batalkan pembayarannya dulu untuk membatalkan order lab.',
                });
            }
            const count = await this.db.execute(
                `update sim_tr_lab_order
                 set status = 'batal', batal_pada = $1, batal_oleh_user_id = $2,
                     alasan_batal = $3, updated_at = $1
                 where tenant_id = $4 and id = $5 and version = $6 and deleted_at is null`,
                [
                    stamp,
                    this.workspace.userId,
                    parsed.data.reason.trim(),
                    this.workspace.tenantId,
                    current.id,
                    expectedVersion(request, body),
                ],
            );
            if (!count) return 0;
            if (current.charges_sent_at !== null) {
                await publishLabOrderCharges(
                    this.db,
                    this.workspace.tenantId,
                    current.id,
                );
            }
            await this.publishChange(
                current.visit_id,
                current.operating_unit_id,
            );
            return count;
        });
        if (!updated) coded(409, 'stale_version', staleMessage);
        return this.show(id);
    }

    async createSpecimen(orderId: string, body: unknown) {
        this.workspace.guard('laboratory', 'manage');
        const current = (await this.show(orderId)).data;
        if (!isLabOrderEditableClinically(current.status))
            validation({
                status: 'Order laboratorium yang dibatalkan tidak dapat menerima spesimen.',
            });
        const parsed = labSpecimenInputSchema.safeParse(body);
        if (!parsed.success)
            validation({ specimen_type_id: 'Data spesimen tidak valid.' });
        const data = parsed.data;
        const tenantId = this.workspace.tenantId;

        let specimenTypeName = data.specimen_type_name?.trim() || '';
        let snomedCode = data.snomed_code?.trim() || null;
        if (data.specimen_type_id && lookupId(data.specimen_type_id)) {
            const typeRow = await this.db.one(
                z.object({ nama: z.string(), kode_snomed: z.string() }),
                `select nama, kode_snomed from sim_m_lab_jenis_spesimen
                 where tenant_id = $1 and id = $2 and deleted_at is null`,
                [tenantId, data.specimen_type_id],
            );
            if (typeRow) {
                specimenTypeName = specimenTypeName || typeRow.nama;
                snomedCode = snomedCode || typeRow.kode_snomed;
            }
        }
        if (!specimenTypeName)
            validation({
                specimen_type_id: 'Pilih atau isi jenis spesimen.',
            });

        const { qty, fastingHours } = parseSpecimenMetrics(data);

        const specimenId = Bun.randomUUIDv7();
        const stamp = nowSql();
        await this.db.transaction(async () => {
            const issuer = new NumberIssuer(this.db, { tenantId, moduleId });
            const sampleNumber = await issuer.issue({
                reference: labSampleNumberReference,
                key: `lab-sample:${specimenId}`,
                documentDate: current.date,
                operatingUnitId: current.operating_unit_id,
            });
            await this.db.insert('sim_tr_lab_sampel', {
                id: specimenId,
                tenant_id: tenantId,
                lab_order_id: current.id,
                no_sampel: sampleNumber,
                nomor_spesimen_nasional:
                    data.national_specimen_number?.trim() || null,
                status: data.status ?? 'available',
                jenis_spesimen_id: data.specimen_type_id || null,
                jenis_spesimen_nama: specimenTypeName,
                kode_snomed: snomedCode,
                jumlah: qty ?? null,
                satuan_takaran: data.quantity_unit?.trim() || null,
                kode_ucum:
                    data.ucum_code?.trim() ||
                    data.quantity_unit?.trim() ||
                    null,
                diambil_pada: data.collected_at || stamp,
                diambil_oleh_nakes_id: data.collector_practitioner_id || null,
                metode_pengambilan: data.collection_method?.trim() || null,
                kode_metode_snomed:
                    data.collection_method_snomed?.trim() || null,
                lokasi_tubuh: data.body_site?.trim() || null,
                kode_lokasi_snomed: data.body_site_snomed?.trim() || null,
                status_puasa: data.fasting_status ?? null,
                durasi_puasa_jam: fastingHours ?? null,
                dikirim_pada: data.transported_at || null,
                diterima_pada: data.received_at || null,
                diterima_oleh_nakes_id: data.receiver_practitioner_id || null,
                kondisi_spesimen: data.specimen_condition?.trim() || null,
                batas_waktu_pada: data.expires_at || null,
                penanggung_jawab_nakes_id:
                    data.responsible_practitioner_id || null,
                catatan: data.note?.trim() || null,
                created_at: stamp,
                updated_at: stamp,
            });
            await this.publishChange(
                current.visit_id,
                current.operating_unit_id,
            );
        });

        return {
            status: 201,
            headers: {},
            body: await this.show(orderId),
        };
    }

    async updateSpecimen(
        request: Request,
        orderId: string,
        specimenId: string,
        body: unknown,
    ) {
        this.workspace.guard('laboratory', 'manage');
        const current = (await this.show(orderId)).data;
        const target = current.specimens.find((s) => s.id === specimenId);
        if (!target) abort(404, 'Not Found');
        const parsed = labSpecimenInputSchema.safeParse(body);
        if (!parsed.success)
            validation({ specimen_type_id: 'Data spesimen tidak valid.' });
        const data = parsed.data;
        const { qty, fastingHours } = parseSpecimenMetrics(data);

        const stamp = nowSql();
        const updated = await this.db.transaction(async () => {
            const count = await this.db.execute(
                `update sim_tr_lab_sampel
             set status = $1,
                 nomor_spesimen_nasional = $2,
                 jumlah = $3,
                 satuan_takaran = $4,
                 kode_ucum = $5,
                 diambil_pada = coalesce($6, diambil_pada),
                 diambil_oleh_nakes_id = $7,
                 metode_pengambilan = $8,
                 kode_metode_snomed = $9,
                 lokasi_tubuh = $10,
                 kode_lokasi_snomed = $11,
                 status_puasa = $12,
                 durasi_puasa_jam = $13,
                 dikirim_pada = $14,
                 diterima_pada = $15,
                 diterima_oleh_nakes_id = $16,
                 kondisi_spesimen = $17,
                 batas_waktu_pada = $18,
                 penanggung_jawab_nakes_id = $19,
                 catatan = $20,
                 updated_at = $21
             where tenant_id = $22 and lab_order_id = $23 and id = $24 and version = $25 and deleted_at is null`,
                [
                    data.status ?? target.status,
                    data.national_specimen_number?.trim() || null,
                    qty ?? null,
                    data.quantity_unit?.trim() || null,
                    data.ucum_code?.trim() ||
                        data.quantity_unit?.trim() ||
                        null,
                    data.collected_at || null,
                    data.collector_practitioner_id ?? null,
                    data.collection_method?.trim() || null,
                    data.collection_method_snomed?.trim() || null,
                    data.body_site?.trim() || null,
                    data.body_site_snomed?.trim() || null,
                    data.fasting_status ?? null,
                    fastingHours ?? null,
                    data.transported_at || null,
                    data.received_at || null,
                    data.receiver_practitioner_id ?? null,
                    data.specimen_condition?.trim() || null,
                    data.expires_at || null,
                    data.responsible_practitioner_id ?? null,
                    data.note?.trim() || null,
                    stamp,
                    this.workspace.tenantId,
                    current.id,
                    target.id,
                    expectedVersion(request, body),
                ],
            );
            if (count)
                await this.publishChange(
                    current.visit_id,
                    current.operating_unit_id,
                );
            return count;
        });
        if (!updated) coded(409, 'stale_version', staleMessage);
        return this.show(orderId);
    }

    async deleteSpecimen(
        request: Request,
        orderId: string,
        specimenId: string,
        body: unknown,
    ) {
        this.workspace.guard('laboratory', 'manage');
        const current = (await this.show(orderId)).data;
        const target = current.specimens.find((s) => s.id === specimenId);
        if (!target) abort(404, 'Not Found');
        const stamp = nowSql();
        const deleted = await this.db.transaction(async () => {
            const count = await this.db.execute(
                `update sim_tr_lab_sampel set deleted_at = $1, updated_at = $1
                 where tenant_id = $2 and lab_order_id = $3 and id = $4 and version = $5 and deleted_at is null`,
                [
                    stamp,
                    this.workspace.tenantId,
                    current.id,
                    target.id,
                    expectedVersion(request, body),
                ],
            );
            if (count) {
                await this.db.execute(
                    `update sim_tr_lab_hasil set lab_sampel_id = null, updated_at = $1
                     where tenant_id = $2 and lab_order_id = $3 and lab_sampel_id = $4 and deleted_at is null`,
                    [stamp, this.workspace.tenantId, current.id, target.id],
                );
                await this.publishChange(
                    current.visit_id,
                    current.operating_unit_id,
                );
            }
            return count;
        });
        if (!deleted) coded(409, 'stale_version', staleMessage);
        return this.show(orderId);
    }
}
