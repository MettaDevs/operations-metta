import { z } from 'zod';
import type { listParametersSchema } from '@core/platform/http/index.ts';
import {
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
    patientSatusehatRecordParams,
} from './patient.satusehat.ts';

type Input = z.input<typeof patientInputSchema>;
const candidateInput = z.object({
    satusehat_candidate: patientCandidateTokenSchema,
});
const createCandidateInput = candidateInput.partial();
type CreateInput = Input & z.input<typeof createCandidateInput>;

async function patients(context: Context, body?: unknown) {
    return new Patients(context.db, await moduleWorkspace(context, body));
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
            .handler(async ({ context }) =>
                ok(
                    await (
                        await patients(context)
                    ).list(new URL(context.request.url).searchParams),
                ),
            ),
        healthcarePatientMetadata: route('GET', '/metadata').handler(
            async ({ context }) =>
                ok(await (await patients(context)).metadata()),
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
                        await patients(context)
                    ).occupations(new URL(context.request.url).searchParams),
                ),
            ),
        healthcarePatientShow: route('GET', '/{id}')
            .input(recordInput)
            .handler(async ({ context, input }) =>
                ok(await (await patients(context)).show(input.params.id)),
            ),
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
                    .object({ params: patientSatusehatRecordParams })
                    .extend(typedBody<z.input<typeof candidateInput>>().shape),
            )
            .handler(async ({ context, input }) => {
                const workspace = await moduleWorkspace(context, input.body);
                workspace.guard('patient', 'update');
                const checked = candidateInput.safeParse(input.body);
                if (!checked.success)
                    validation({
                        satusehat_candidate:
                            'Cari dan pilih pasien SATUSEHAT kembali.',
                    });
                return ok(
                    await new Patients(context.db, workspace).linkSatusehat(
                        input.params.id,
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
                const workspace = await moduleWorkspace(context, input.body);
                workspace.guard('patient', 'create');
                const checked = createCandidateInput.safeParse(input.body);
                if (!checked.success)
                    validation({
                        satusehat_candidate:
                            'Cari dan pilih pasien SATUSEHAT kembali.',
                    });
                const token = checked.data.satusehat_candidate;
                return new Patients(context.db, workspace).create(
                    context.request,
                    input.body,
                    token
                        ? patientCandidateLink(context, workspace, token)
                        : undefined,
                );
            }),
        healthcarePatientUpdate: route('PATCH', '/{id}')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<Input>(),
                }),
            )
            .handler(async ({ context, input }) =>
                (await patients(context, input.body)).update(
                    context.request,
                    input.params.id,
                    input.body,
                ),
            ),
        healthcarePatientDelete: route('DELETE', '/{id}')
            .input(
                z.object({
                    params: z.object({ id: z.string() }),
                    body: z.custom<{ version: number }>(),
                }),
            )
            .handler(async ({ context, input }) =>
                (await patients(context, input.body)).destroy(
                    context.request,
                    input.params.id,
                    input.body,
                ),
            ),
    };
}
