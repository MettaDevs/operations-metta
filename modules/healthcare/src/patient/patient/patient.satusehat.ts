import { z } from 'zod';
import type { Workspace } from '@core/platform/access/index.ts';
import { abort, validation, type Context } from '@core/platform/http/index.ts';
import {
    attachPatientCandidate,
    patientSearchInputSchema,
    patientSearchScope,
    readPatientCandidate,
    searchSatusehatPatients,
} from '@core/foundation/satusehat/index.ts';
import { readSatusehatIdentity } from '../../registration/visit/visit.satusehat.ts';

function appKey(context: Context) {
    if (!context.appKey) abort(503, 'Kunci aplikasi tidak tersedia.');
    return context.appKey;
}

function workspaceScope(workspace: Workspace, unitId = workspace.orgUnitId) {
    if (!workspace.legalEntityId || !unitId)
        validation({
            unit_id: 'Pilih unit kerja fasyankes sebelum mencari pasien.',
        });
    workspace.require(workspace.legalEntityId, unitId);
    return {
        tenantId: workspace.tenantId,
        legalEntityId: workspace.legalEntityId,
        unitId,
        membershipId: workspace.membershipId,
    };
}

export async function findPatientsInSatusehat(
    context: Context,
    workspace: Workspace,
    body: unknown,
) {
    // Access belongs to the patient workflow, independently of the integration administration role.
    if (
        !workspace.permissions.has('healthcare.patient.create') &&
        !workspace.permissions.has('healthcare.patient.update')
    )
        abort(
            403,
            'Anda tidak mempunyai izin pendaftaran atau perubahan pasien.',
        );
    const checked = patientSearchInputSchema.safeParse(body);
    if (!checked.success) {
        const fields = checked.error.issues.map(
            (issue) =>
                [
                    issue.path.map(String).join('.') || 'body',
                    issue.code === 'custom'
                        ? issue.message
                        : 'Periksa format isian pencarian.',
                ] as const,
        );
        validation(Object.fromEntries(fields));
    }
    const scope = await patientSearchScope(
        context.db,
        workspaceScope(workspace, checked.data.unit_id),
    );
    const permission = await workspace.holds(context.db, [
        'core.party-identification.read',
    ]);
    return searchSatusehatPatients(
        context.db,
        scope,
        appKey(context),
        checked.data,
        permission.has('core.party-identification.read'),
    );
}

export function patientCandidateLink(
    context: Context,
    workspace: Workspace,
    token: string,
) {
    const key = appKey(context);
    const active = workspaceScope(workspace);
    const proof = readPatientCandidate(key, token, active);
    const unit = workspaceScope(workspace, proof.unit);
    return async (localId: string) => {
        const scope = await patientSearchScope(context.db, unit);
        const source = await readSatusehatIdentity(
            context.db,
            workspace.tenantId,
            'Patient',
            localId,
        );
        if (!source) abort(404, 'Pasien lokal tidak ditemukan.');
        return attachPatientCandidate(context.db, scope, key, proof, source);
    };
}

export const patientSatusehatRecordParams = z.object({ id: z.uuid() });
