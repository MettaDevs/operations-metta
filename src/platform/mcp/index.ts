import { z } from 'zod';
import type { Database } from '../database/index.ts';
import { createUrlTokenCodec, type UrlTokenCodec } from '../url-token/index.ts';
import { verifyMcpToken } from './token.ts';
export {
    createExcelExport,
    excelExportMcpTool,
    getExportedExcel,
} from './excel.ts';
export { issueMcpToken, verifyMcpToken, type McpTokenClaims } from './token.ts';

export type McpToolContext = {
    db: Database;
    referenceDb: Database;
    tenantId: string;
    userId: string;
    permissions: Set<string>;
    urlToken?: UrlTokenCodec;
};

export type McpTool = {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    annotations: {
        readOnlyHint: boolean;
        destructiveHint: boolean;
    };
    /** Bila diisi, pemanggil wajib memegang minimal satu dari kode permission ini. */
    anyPermissions?: string[];
    execute: (
        ctx: McpToolContext,
        args: Record<string, unknown>,
    ) => Promise<unknown>;
};

export type McpHandleOptions = {
    signingKey: Buffer;
    expectedTenantId?: string | null;
};

const jsonRpcRequestSchema = z.object({
    id: z.union([z.string(), z.number()]).nullable().optional(),
    method: z.string().optional(),
    params: z
        .object({
            name: z.string().optional(),
            arguments: z.record(z.string(), z.unknown()).optional(),
        })
        .optional(),
});

type JsonRpcRequest = z.infer<typeof jsonRpcRequestSchema>;

function hasToolAccess(tool: McpTool, held: Set<string>): boolean {
    if (!tool.anyPermissions?.length) return true;
    return tool.anyPermissions.some((code) => held.has(code));
}

export function mcpCatalog(tools: McpTool[]) {
    const byName = new Map<string, McpTool>();
    for (const tool of tools) {
        if (byName.has(tool.name)) {
            throw new Error(`Duplicate MCP tool name: ${tool.name}`);
        }
        byName.set(tool.name, tool);
    }

    const toDefinition = (t: McpTool) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        annotations: t.annotations,
    });

    return {
        list: () => tools.map(toDefinition),
        permissionCodes: () => [
            ...new Set(tools.flatMap((t) => t.anyPermissions ?? [])),
        ],
        async handle(
            request: Request,
            db: Database,
            referenceDb: Database,
            options: McpHandleOptions,
        ): Promise<Response> {
            if (request.method !== 'POST') {
                return Response.json(
                    { error: 'Method Not Allowed' },
                    { status: 405 },
                );
            }

            const claims = verifyMcpToken(
                options.signingKey,
                request.headers.get('authorization'),
            );
            if (!claims) {
                return Response.json(
                    { error: 'unauthorized' },
                    { status: 401 },
                );
            }

            const headerTenant =
                request.headers.get('x-tenant-id')?.trim() ?? '';
            if (headerTenant && headerTenant !== claims.tenantId) {
                return Response.json(
                    { error: 'unauthorized' },
                    { status: 401 },
                );
            }
            if (
                options.expectedTenantId &&
                options.expectedTenantId !== claims.tenantId
            ) {
                return Response.json(
                    { error: 'unauthorized' },
                    { status: 401 },
                );
            }

            const heldPermissions = new Set(claims.permissions);

            let rpc: JsonRpcRequest;
            try {
                rpc = jsonRpcRequestSchema.parse(await request.json());
            } catch {
                return Response.json(
                    {
                        jsonrpc: '2.0',
                        id: null,
                        error: { code: -32700, message: 'parse error' },
                    },
                    { status: 400 },
                );
            }

            const id = rpc.id ?? null;
            if (rpc.method === 'tools/list') {
                const filterParam = new URL(request.url).searchParams
                    .get('tools')
                    ?.trim();
                const allow = filterParam
                    ? new Set(
                          filterParam
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                      )
                    : null;
                const filtered = tools
                    .filter((t) => hasToolAccess(t, heldPermissions))
                    .filter((t) => !allow || allow.has(t.name))
                    .map(toDefinition);
                return Response.json({
                    jsonrpc: '2.0',
                    id,
                    result: { tools: filtered },
                });
            }

            if (rpc.method === 'tools/call') {
                const name = rpc.params?.name ?? '';
                const tool = byName.get(name);
                if (!tool) {
                    return Response.json({
                        jsonrpc: '2.0',
                        id,
                        error: {
                            code: -32601,
                            message: `unknown tool: ${name}`,
                        },
                    });
                }

                if (!hasToolAccess(tool, heldPermissions)) {
                    return Response.json({
                        jsonrpc: '2.0',
                        id,
                        error: {
                            code: -32003,
                            message: 'Tidak diizinkan menjalankan tool ini.',
                        },
                    });
                }

                try {
                    const result = await tool.execute(
                        {
                            db,
                            referenceDb,
                            tenantId: claims.tenantId,
                            userId: claims.userId,
                            permissions: heldPermissions,
                            urlToken: createUrlTokenCodec(options.signingKey),
                        },
                        rpc.params?.arguments ?? {},
                    );
                    return Response.json({
                        jsonrpc: '2.0',
                        id,
                        result,
                    });
                } catch (error) {
                    const message =
                        error instanceof Error
                            ? error.message
                            : 'tool execution failed';
                    return Response.json({
                        jsonrpc: '2.0',
                        id,
                        error: { code: -32000, message },
                    });
                }
            }

            return Response.json({
                jsonrpc: '2.0',
                id,
                error: { code: -32601, message: 'method not found' },
            });
        },
    };
}
