import { z } from 'zod';
import { Workspace } from '@core/platform/access/index.ts';
import {
    nowSql,
    type Bind,
    type Database,
} from '@core/platform/database/index.ts';
import { abort, type Context } from '@core/platform/http/index.ts';
import {
    identitySourceSchema,
    visitSourceSchema,
    type IdentityType,
    type Scope,
} from '@core/foundation/satusehat/index.ts';
import { patientPolicy } from '../../module.ts';
import { PatientSharing } from '../../patient/patient-sharing/patient-sharing.service.ts';

export async function readSatusehatIdentity(
    db: Database,
    tenantId: string,
    type: IdentityType,
    id: string,
) {
    const table = type === 'Patient' ? 'sim_m_pasien' : 'sim_m_nakes';
    return db.one(
        identitySourceSchema,
        `select s.id, p.name, p.birth_date::text, p.gender, nik.number as nik
         from ${table} s join parties p on p.tenant_id = s.tenant_id and p.id = s.party_id
         left join lateral (
            select number from party_identifications
            where tenant_id = s.tenant_id and party_id = s.party_id and type_code = 'nik' and deleted_at is null
            order by id limit 1
         ) nik on true
         where s.tenant_id = $1 and s.id = $2 and s.deleted_at is null`,
        [tenantId, id],
    );
}

export async function readSatusehatVisit(
    db: Database,
    scope: Scope,
    id: string,
) {
    return db.one(
        visitSourceSchema,
        `select r.id, r.no_reg as number, r.operating_unit_id as unit_id, r.pasien_id as patient_id, r.status,
            to_char(r.didaftarkan_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as registered_at,
            to_char(r.selesai_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as finished_at,
            to_char(r.batal_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as cancelled_at,
            coalesce((select json_agg(json_build_object(
                'section_id', d.section_id, 'room_id', d.ruangan_id, 'status', d.status,
                'started_at', to_char(d.mulai_periksa_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'ended_at', to_char(d.selesai_periksa_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'cancelled_at', to_char(d.batal_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'scheduled_id', d.nakes_id, 'doctor_id', e.dokter_id, 'nurse_id', e.perawat_id,
                'discharge_present', d.status_pulang_id is not null,
                'discharge_internal', coalesce(s.perilaku = 'rujuk_internal', false),
                'discharge_code', s.kode_satusehat
            ) order by d.urutan, d.id)
            from sim_tr_registrasi_tujuan d
            left join sim_tr_pemeriksaan e on e.tenant_id = d.tenant_id and e.tujuan_id = d.id and e.deleted_at is null
            left join sim_m_status_pulang s on s.tenant_id = d.tenant_id and s.id = d.status_pulang_id
            where d.tenant_id = r.tenant_id and d.registrasi_id = r.id and d.deleted_at is null), '[]'::json) as destinations,
            coalesce((select json_agg(json_build_object('id', g.id, 'code', i.kode, 'name', i.nama, 'kind', j.kode)
                order by (j.kode = 'PRIMER') desc, d.urutan, g.urutan, g.id)
            from sim_tr_pemeriksaan_diagnosa g
            join sim_tr_pemeriksaan e on e.tenant_id = g.tenant_id and e.id = g.pemeriksaan_id and e.deleted_at is null
            join sim_tr_registrasi_tujuan d on d.tenant_id = e.tenant_id and d.id = e.tujuan_id and d.deleted_at is null
            join sim_m_icd10 i on i.tenant_id = g.tenant_id and i.id = g.icd10_id
            join sim_m_diagnosa_jenis j on j.tenant_id = g.tenant_id and j.id = g.jenis_id
            where g.tenant_id = r.tenant_id and e.registrasi_id = r.id and g.deleted_at is null), '[]'::json) as diagnoses,
            coalesce((select json_agg(json_build_object(
                'id', e.id, 'chief_complaint', e.keluhan_utama, 'additional_complaint', e.keluhan_tambahan, 'doctor_id', e.dokter_id,
                'chief_code', complaint.codes->'chief_complaint', 'additional_code', complaint.codes->'additional_complaint',
                'illness_duration', json_build_object('years', e.lama_sakit_tahun,
                    'months', e.lama_sakit_bulan, 'days', e.lama_sakit_hari),
                'vital', case when p.id is null then null else json_build_object(
                    'measured_at', to_char(p.diukur_pada, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                    'performer_id', p.diukur_oleh_nakes_id, 'consciousness', p.kesadaran,
                    'systolic', p.sistole, 'diastolic', p.diastole, 'height', p.tinggi_badan, 'weight', p.berat_badan,
                    'waist', p.lingkar_perut, 'pulse', p.detak_nadi, 'respiratory', p.nafas,
                    'oxygen', p.saturasi, 'temperature', p.suhu
                ) end
            ) order by d.urutan, e.id)
            from sim_tr_pemeriksaan e
            join sim_tr_registrasi_tujuan d on d.tenant_id = e.tenant_id and d.id = e.tujuan_id and d.deleted_at is null
            left join sim_tr_pemeriksaan_fisik p on p.tenant_id = e.tenant_id and p.pemeriksaan_id = e.id and p.deleted_at is null
            left join lateral (
                select jsonb_object_agg(m.source_field, m.code) as codes from (
                    select s.source_field, jsonb_build_object(
                        'code', min(s.snomed_code), 'display', min(s.snomed_display)
                    ) as code
                    from sim_tr_pemeriksaan_keluhan_snomed s
                    where s.tenant_id = e.tenant_id and s.pemeriksaan_id = e.id
                      and s.status = 'matched' and s.assertion = 'present'
                      and s.method in ('manual_clinician', 'exact_term_gate')
                      and s.snomed_code ~ '^[0-9]{6,18}$' and btrim(s.snomed_display) <> ''
                      and lower(btrim(s.source_span)) = lower(btrim(case s.source_field
                          when 'chief_complaint' then e.keluhan_utama else e.keluhan_tambahan end))
                    group by s.source_field
                    having count(distinct s.snomed_code) = 1
                ) m
            ) complaint on true
            where e.tenant_id = r.tenant_id and e.registrasi_id = r.id and e.deleted_at is null), '[]'::json) as examinations
         from sim_tr_registrasi r
         where r.tenant_id = $1 and r.legal_entity_id = $2 and r.id = $3 and r.deleted_at is null`,
        [scope.tenantId, scope.legalEntityId, id],
    );
}

export async function satusehatHealthcareWorkspace(
    context: Context,
    workspace: Workspace,
) {
    const healthcare = await Workspace.core(
        context.db,
        context.session,
        patientPolicy,
    );
    if (
        healthcare.tenantId !== workspace.tenantId ||
        healthcare.legalEntityId !== workspace.legalEntityId
    )
        abort(403, 'Tempat kerja layanan kesehatan berbeda.');
    return healthcare;
}

export async function authorizeSatusehatIdentity(
    context: Context,
    workspace: Workspace,
    type: IdentityType,
    id: string,
) {
    if (type !== 'Patient') return;
    const { db } = context;
    const healthcare = await satusehatHealthcareWorkspace(context, workspace);
    const bindings: Bind[] = [workspace.tenantId, id];
    const visible = await new PatientSharing(db, workspace.tenantId).visible(
        healthcare,
        (value) => {
            bindings.push(value);
            return '$' + String(bindings.length);
        },
    );
    const patient = await db.one(
        z.object({ id: z.uuid() }),
        `select k.id from sim_m_pasien k where k.tenant_id = $1 and k.id = $2 and k.deleted_at is null and ${visible}`,
        bindings,
    );
    if (!patient) abort(404, 'Pasien tidak ditemukan.');
}

export async function authorizeSatusehatLocation(
    db: Database,
    workspace: Workspace,
    sectionId: string,
    roomId: string | null,
) {
    const section = await db.one(
        z.object({ operating_unit_id: z.uuid() }),
        `select s.operating_unit_id from sim_m_section s
         where s.tenant_id = $1 and s.id = $2 and s.deleted_at is null and s.aktif
           and ($3::uuid is null or exists (
               select 1 from sim_m_section_ruangan sr join sim_m_ruangan r on r.tenant_id = sr.tenant_id and r.id = sr.ruangan_id
               where sr.tenant_id = s.tenant_id and sr.section_id = s.id and sr.ruangan_id = $3
                 and sr.deleted_at is null and r.deleted_at is null and r.aktif
           ))`,
        [workspace.tenantId, sectionId, roomId],
    );
    if (!section || !workspace.legalEntityId)
        abort(404, 'Poli atau ruangan tidak ditemukan.');
    workspace.require(workspace.legalEntityId, section.operating_unit_id);
    return section.operating_unit_id;
}

export async function mapSatusehatDischarge(
    db: Database,
    workspace: Workspace,
    id: string,
    code: string | null,
) {
    workspace.guard('satusehat', 'update');
    const updated = await db.execute(
        `update sim_m_status_pulang set kode_satusehat = $3, updated_at = $4
          where tenant_id = $1 and id = $2 and deleted_at is null
            and perilaku is distinct from 'rujuk_internal'`,
        [workspace.tenantId, id, code, nowSql()],
    );
    if (!updated)
        abort(
            404,
            'Status pulang tidak ditemukan atau merupakan rujuk internal.',
        );
}
