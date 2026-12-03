import { z } from 'zod';
import { coreWorkspace } from '../../../platform/access/index.ts';
import {
    base,
    ok,
    typedBody,
    typedQuery,
    type Context,
} from '../../../platform/http/index.ts';
import type {
    vendorBankAccountInputSchema,
    vendorBankAccountListQuerySchema,
} from './vendor-bank-account.schema.ts';
import { VendorBankAccounts } from './vendor-bank-account.service.ts';

type Input = z.input<typeof vendorBankAccountInputSchema>;

async function accounts(context: Context, body?: unknown) {
    return new VendorBankAccounts(
        context.db,
        await coreWorkspace(context, body),
    );
}

const record = <T>() =>
    z.object({ params: z.object({ id: z.string() }), body: z.custom<T>() });

export function vendorBankAccountRoutes() {
    const path = '/api/v1/purchasing/vendor-bank-accounts';
    const route = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', suffix = '') =>
        base.route({
            method,
            path: `${path}${suffix}`,
            inputStructure: 'detailed',
            outputStructure: 'detailed',
        });
    return {
        purchasingVendorBankAccountList: route('GET')
            .input(
                typedQuery<z.input<typeof vendorBankAccountListQuerySchema>>(),
            )
            .handler(async ({ context }) =>
                ok(
                    await (
                        await accounts(context)
                    ).list(new URL(context.request.url).searchParams),
                ),
            ),
        purchasingVendorBankAccountCreate: route('POST')
            .input(typedBody<Input>())
            .handler(async ({ context, input }) =>
                (await accounts(context, input.body)).create(input.body),
            ),
        purchasingVendorBankAccountUpdate: route('PATCH', '/{id}')
            .input(record<Input>())
            .handler(async ({ context, input }) =>
                (await accounts(context, input.body)).update(
                    context.request,
                    input.params.id,
                    input.body,
                ),
            ),
        purchasingVendorBankAccountDelete: route('DELETE', '/{id}')
            .input(record<{ version: number }>())
            .handler(async ({ context, input }) =>
                (await accounts(context, input.body)).destroy(
                    context.request,
                    input.params.id,
                    input.body,
                ),
            ),
    };
}
