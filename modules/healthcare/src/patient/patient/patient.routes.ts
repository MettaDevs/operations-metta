import { z } from 'zod';
import type { listParametersSchema } from '@core/platform/http/index.ts';
import {
    abort,
    base,
    ok,
    recordInput,
    typedBody,
    typedQuery,
    validation,
    type Context,
} from '@core/platform/http/index.ts';
import {
    patientCandidateTokenSchema,
    type patientSearchInputSchema,
} from '@core/foundation/satusehat/index.ts';
import { moduleId, moduleWorkspace } from '../../module.ts';
import type {
    patientInputSchema,
    patientListQuerySchema,
} from './patient.schema.ts';
import { Patients } from './patient.service.ts';
import {
    findPatientsInSatusehat,
    patientCandidateLink,
} from './patient.satusehat.ts';

type Input = z.input<typeof patientInputSchema>;
const candidateInput = z.object({
    satusehat_candidate: patientCandidateTokenSchema,
});
const createCandidateInput = candidateInput.partial();
type CreateInput = Input & z.input<typeof createCandidateInput>;

async function openPatients(context: Context, body?: unknown) {
    const workspace = await moduleWorkspace(context, body);
    return {
        workspace,
        service: new Patients(context.db, workspace),
    };
}

function withPatientToken<T extends { id: string }>(
    context: Context,
    tenantId: string,
    row: T,
): T & { url_token: string } {
    return {
        ...row,
        url_token: context.urlToken.encode({
            tenantId,
            resource: 'patient',
            id: row.id,
        }),
    };
}

function resolvePatientId(
    context: Context,
    tenantId: string,
    rawId: string,
): string {
    if (!rawId.startsWith('ps_')) return rawId;
    const decoded = context.urlToken.decode(rawId, {
        tenantId,
        resource: 'patient',
    });
    if (!decoded) abort(404, 'Not Found');
    return decoded;
}

// Master pasien: daftar dan pencarian, data form, detail, daftar baru, ubah, dan hapus.
export function patientRoutes() {
    const path: `/${string}` = `/api/modules/${moduleId}/v1/patients`;
    const route = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', suffix = '') =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    return {
        healthcarePatientList: route('GET')
            .input(typedQuery<z.input<typeof patientListQuerySchema>>())
            .handler(async ({ context }) => {
                const { workspace, service } = await openPatients(context);
                const listed = await service.list(
                    new URL(context.request.url).searchParams,
                );
                return ok({
                    ...listed,
                    data: listed.data.map((row) =>
                        withPatientToken(context, workspace.tenantId, row),
                    ),
                });
            }),
        healthcarePatientMetadata: route('GET', '/metadata').handler(
            async ({ context }) =>
                ok(await (await openPatients(context)).service.metadata()),
        ),
        healthcarePatientOccupations: base
            .route({
                method: 'GET',
                path: `/api/modules/${moduleId}/v1/occupations`,
                inputStructure: 'detailed',
                outputStructure: 'detailed',
            })
            .input(typedQuery<z.input<typeof listParametersSchema>>())
            .handler(async ({ context }) =>
                ok(
                    await (
                        await openPatients(context)
                    ).service.occupations(
                        new URL(context.request.url).searchParams,
                    ),
                ),
            ),
        healthcarePatientShow: route('GET', '/{id}')
            .input(recordInput)
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openPatients(context);
                const shown = await service.show(
                    resolvePatientId(
                        context,
                        workspace.tenantId,
                        input.params.id,
                    ),
                );
                return ok({
                    data: withPatientToken(
                        context,
                        workspace.tenantId,
                        shown.data,
                    ),
                });
            }),
        healthcarePatientSatusehatSearch: route('POST', '/satusehat/search')
            .input(typedBody<z.input<typeof patientSearchInputSchema>>())
            .handler(async ({ context, input }) => {
                const workspace = await moduleWorkspace(context, input.body);
                return ok(
                    await findPatientsInSatusehat(
                        context,
                        workspace,
                        input.body,
                    ),
                );
            }),
        healthcarePatientSatusehatLink: route('POST', '/{id}/satusehat')
            .input(
                z
                    .object({ params: z.object({ id: z.string() }) })
                    .extend(typedBody<z.input<typeof candidateInput>>().shape),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openPatients(
                    context,
                    input.body,
                );
                workspace.guard('patient', 'update');
                const checked = candidateInput.safeParse(input.body);
                if (!checked.success)
                    validation({
                        satusehat_candidate:
                            'Cari dan pilih pasien SATUSEHAT kembali.',
                    });
                return ok(
                    await service.linkSatusehat(
                        resolvePatientId(
                            context,
                            workspace.tenantId,
                            input.params.id,
                        ),
                        patientCandidateLink(
                            context,
                            workspace,
                            checked.data.satusehat_candidate,
                        ),
                    ),
                );
            }),
        healthcarePatientCreate: route('POST')
            .input(typedBody<CreateInput>())
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openPatients(
                    context,
                    input.body,
                );
                workspace.guard('patient', 'create');
                const checked = createCandidateInput.safeParse(input.body);
                if (!checked.success)
                    validation({
                        satusehat_candidate:
                            'Cari dan pilih pasien SATUSEHAT kembali.',
                    });
                const token = checked.data.satusehat_candidate;
                const created = await service.create(
                    context.request,
                    input.body,
                    token
                        ? patientCandidateLink(context, workspace, token)
                        : undefined,
                );
                return {
                    ...created,
                    body: {
                        ...created.body,
                        data: withPatientToken(
                            context,
                            workspace.tenantId,
                            created.body.data,
                        ),
                    },
                };
            }),
        healthcarePatientUpdate: route('PATCH', '/{id}')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<Input>(),
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openPatients(
                    context,
                    input.body,
                );
                const updated = await service.update(
                    context.request,
                    resolvePatientId(
                        context,
                        workspace.tenantId,
                        input.params.id,
                    ),
                    input.body,
                );
                return {
                    ...updated,
                    body: {
                        ...updated.body,
                        data: withPatientToken(
                            context,
                            workspace.tenantId,
                            updated.body.data,
                        ),
                    },
                };
            }),
        healthcarePatientDelete: route('DELETE', '/{id}')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<{ version: number }>(),
                }),
            )
            .handler(async ({ context, input }) => {
                const { workspace, service } = await openPatients(
                    context,
                    input.body,
                );
                return service.destroy(
                    context.request,
                    resolvePatientId(
                        context,
                        workspace.tenantId,
                        input.params.id,
                    ),
                    input.body,
                );
            }),
    };
}
