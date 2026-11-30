import { z } from 'zod';
import type { Database } from '../database/index.ts';
export {
    createExcelExport,
    excelExportMcpTool,
    getExportedExcel,
} from './excel.ts';

export type McpToolContext = {
    db: Database;
    referenceDb: Database;
    tenantId: string;
};

export type McpTool = {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    annotations: {
        readOnlyHint: boolean;
        destructiveHint: boolean;
    };
    execute: (
        ctx: McpToolContext,
        args: Record<string, unknown>,
    ) => Promise<unknown>;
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

export function mcpCatalog(tools: McpTool[]) {
    const byName = new Map<string, McpTool>();
    for (const tool of tools) {
        if (byName.has(tool.name)) {
            throw new Error(`Duplicate MCP tool name: ${tool.name}`);
        }
        byName.set(tool.name, tool);
    }

    const definitions = tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        annotations: t.annotations,
    }));

    return {
        list: () => definitions,
        async handle(
            request: Request,
            db: Database,
            referenceDb: Database = db,
        ): Promise<Response> {
            if (request.method !== 'POST') {
                return Response.json(
                    { error: 'Method Not Allowed' },
                    { status: 405 },
                );
            }

            const auth = request.headers.get('authorization')?.trim() ?? '';
            const tenantId = request.headers.get('x-tenant-id')?.trim() ?? '';
            if (!auth || !tenantId) {
                return Response.json(
                    { error: 'unauthorized' },
                    { status: 401 },
                );
            }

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
                const filtered = filterParam
                    ? (() => {
                          const allow = new Set(
                              filterParam
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                          );
                          return definitions.filter((d) => allow.has(d.name));
                      })()
                    : definitions;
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

                try {
                    const result = await tool.execute(
                        { db, referenceDb, tenantId },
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
                error: {
                    code: -32601,
                    message: `unknown method: ${String(rpc.method ?? '')}`,
                },
            });
        },
    };
}
