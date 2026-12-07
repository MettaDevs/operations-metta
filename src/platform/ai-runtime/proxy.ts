import { Workspace } from '../access/index.ts';
import type { Database } from '../database/index.ts';
import type { EnvironmentRoute } from '../environment/index.ts';
import type { Session } from '../identity/index.ts';
import { getExportedExcel } from '../mcp/index.ts';
import {
    sharedAiRuntimePool,
    type AiRuntimeNode,
    type AiRuntimePool,
} from './pool.ts';

type SessionListItem = {
    session_id: string;
    tenant_id?: string;
    environment_id?: string | null;
    user_id?: string | null;
    title: string;
    message_count: number;
    updated_at_epoch_s: number;
};

type MemoryListItem = {
    id: string;
    tenant_id?: string;
    user_id?: string | null;
    scope?: string;
    status?: string;
    content?: string;
    category?: string;
    created_at_epoch_s?: number;
};

function readRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value))
        : null;
}

function pinStreamEvents(
    upstreamBody: ReadableStream<Uint8Array>,
    pool: AiRuntimePool,
    node: AiRuntimeNode,
): ReadableStream<Uint8Array> {
    const reader = upstreamBody.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let released = false;
    const finish = (ok: boolean) => {
        if (released) return;
        released = true;
        pool.release(node, ok);
    };
    const scanLine = (line: string) => {
        if (!line.startsWith('data:')) return;
        const raw = line.slice(5).trim();
        if (!raw) return;
        try {
            const parsed = readRecord(JSON.parse(raw));
            if (!parsed) return;
            const type = typeof parsed.type === 'string' ? parsed.type : '';
            if (
                type === 'session_started' &&
                typeof parsed.session_id === 'string'
            ) {
                pool.pinSession(parsed.session_id, node.id);
            } else if (
                type === 'approval_required' &&
                typeof parsed.approval_id === 'string'
            ) {
                pool.pinApproval(parsed.approval_id, node.id);
            } else if (
                type === 'decision_required' &&
                typeof parsed.decision_id === 'string'
            ) {
                pool.pinDecision(parsed.decision_id, node.id);
            }
        } catch {
            // Abaikan baris non-JSON pada komentar/keepalive SSE.
        }
    };
    return new ReadableStream<Uint8Array>({
        async pull(controller) {
            try {
                const { done, value } = await reader.read();
                if (done) {
                    if (buffer) scanLine(buffer);
                    finish(true);
                    controller.close();
                    return;
                }
                controller.enqueue(value);
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() ?? '';
                for (const line of lines) scanLine(line);
            } catch (err) {
                finish(false);
                controller.error(err);
            }
        },
        async cancel(reason) {
            finish(true);
            try {
                await reader.cancel(reason);
            } catch {
                // Abaikan error cancel upstream.
            }
        },
    });
}

async function listSessionsFanOut(
    pool: AiRuntimePool,
    tenantId: string,
    userId: string,
    limit: string | null,
): Promise<Response> {
    const params = new URLSearchParams({
        tenant_id: tenantId,
        user_id: userId,
    });
    if (limit) params.set('limit', limit);
    const merged = new Map<string, SessionListItem>();

    await Promise.all(
        pool.allNodes().map(async (node) => {
            try {
                const res = await fetch(
                    `${node.baseUrl}/v1/sessions?${params.toString()}`,
                    { signal: AbortSignal.timeout(3000) },
                );
                if (!res.ok) return;
                const raw = readRecord(await res.json());
                const list = Array.isArray(raw?.sessions) ? raw.sessions : [];
                for (const entry of list) {
                    const item = readRecord(entry);
                    if (!item || typeof item.session_id !== 'string') continue;
                    const existing = merged.get(item.session_id);
                    const updated = Number(item.updated_at_epoch_s ?? 0);
                    if (
                        !existing ||
                        updated >= Number(existing.updated_at_epoch_s ?? 0)
                    ) {
                        merged.set(item.session_id, {
                            session_id: item.session_id,
                            tenant_id:
                                typeof item.tenant_id === 'string'
                                    ? item.tenant_id
                                    : undefined,
                            environment_id:
                                typeof item.environment_id === 'string'
                                    ? item.environment_id
                                    : null,
                            user_id:
                                typeof item.user_id === 'string'
                                    ? item.user_id
                                    : null,
                            title:
                                typeof item.title === 'string'
                                    ? item.title
                                    : 'Percakapan baru',
                            message_count: Number(item.message_count ?? 0),
                            updated_at_epoch_s: updated,
                        });
                        pool.pinSession(item.session_id, node.id);
                    }
                }
            } catch {
                // Lewati node yang sedang offline saat fan-out.
            }
        }),
    );

    const sessions = [...merged.values()].sort(
        (a, b) => b.updated_at_epoch_s - a.updated_at_epoch_s,
    );
    return Response.json({ count: sessions.length, sessions });
}

async function listMemoriesFanOut(
    pool: AiRuntimePool,
    tenantId: string,
    userId: string,
    status: string | null,
): Promise<{
    items: MemoryListItem[];
    nodeById: Map<string, AiRuntimeNode>;
}> {
    const params = new URLSearchParams({
        tenant_id: tenantId,
        user_id: userId,
    });
    if (status) params.set('status', status);
    const merged = new Map<string, MemoryListItem>();
    const nodeById = new Map<string, AiRuntimeNode>();

    await Promise.all(
        pool.allNodes().map(async (node) => {
            try {
                const res = await fetch(
                    `${node.baseUrl}/v1/memories?${params.toString()}`,
                    { signal: AbortSignal.timeout(3000) },
                );
                if (!res.ok) return;
                const raw = readRecord(await res.json());
                const list = Array.isArray(raw?.memories) ? raw.memories : [];
                for (const entry of list) {
                    const item = readRecord(entry);
                    if (!item || typeof item.id !== 'string') continue;
                    const normalized: MemoryListItem = {
                        id: item.id,
                        tenant_id:
                            typeof item.tenant_id === 'string'
                                ? item.tenant_id
                                : undefined,
                        user_id:
                            typeof item.user_id === 'string'
                                ? item.user_id
                                : null,
                        scope:
                            typeof item.scope === 'string'
                                ? item.scope
                                : undefined,
                        status:
                            typeof item.status === 'string'
                                ? item.status
                                : undefined,
                        content:
                            typeof item.content === 'string'
                                ? item.content
                                : undefined,
                        category:
                            typeof item.category === 'string'
                                ? item.category
                                : undefined,
                        created_at_epoch_s:
                            typeof item.created_at_epoch_s === 'number'
                                ? item.created_at_epoch_s
                                : undefined,
                    };
                    merged.set(normalized.id, normalized);
                    nodeById.set(normalized.id, node);
                    pool.pinMemory(normalized.id, node.id);
                }
            } catch {
                // Lewati node yang sedang offline saat fan-out.
            }
        }),
    );

    const items = [...merged.values()].sort(
        (a, b) =>
            Number(b.created_at_epoch_s ?? 0) -
            Number(a.created_at_epoch_s ?? 0),
    );
    return { items, nodeById };
}

export async function handleAiHealthRequest(): Promise<Response> {
    const health = await sharedAiRuntimePool().checkHealth();
    return Response.json(health, {
        status: health.status === 'unavailable' ? 503 : 200,
        headers: { 'Cache-Control': 'no-cache, private' },
    });
}

export async function handleAiProxyRequest(
    request: Request,
    requestUrl: URL,
    db: Database,
    session: Session,
    environment: EnvironmentRoute | null,
    mcpPermissionCodes: string[],
): Promise<Response> {
    const user = session.requireUser();
    const ws = await Workspace.core(db, session);
    const targetPath = requestUrl.pathname.slice('/api/v1/ai'.length);

    if (request.method === 'GET' && targetPath.startsWith('/exports/')) {
        const exportId = targetPath.split('/')[2] ?? '';
        const exported = getExportedExcel(exportId);
        if (
            !exported ||
            (exported.tenantId && exported.tenantId !== ws.tenantId)
        ) {
            return Response.json(
                {
                    message:
                        'File ekspor tidak ditemukan atau sudah kedaluwarsa.',
                },
                { status: 404 },
            );
        }
        return new Response(new Uint8Array(exported.bytes), {
            status: 200,
            headers: {
                'Content-Type':
                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'Content-Disposition': `attachment; filename="${exported.filename}"`,
                'Cache-Control': 'no-store',
            },
        });
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
        session.csrf(undefined);
    }

    const pool = sharedAiRuntimePool();
    if (!pool.configured) {
        return Response.json(
            { status: 'unavailable', error: 'AI runtime tidak aktif.' },
            { status: 503 },
        );
    }

    if (targetPath === '/sessions' && request.method === 'GET') {
        return listSessionsFanOut(
            pool,
            ws.tenantId,
            ws.userId,
            requestUrl.searchParams.get('limit'),
        );
    }

    if (targetPath.startsWith('/sessions/')) {
        if (targetPath.endsWith('/feedback') && request.method === 'POST') {
            const sessionId = decodeURIComponent(
                targetPath.slice('/sessions/'.length, -'/feedback'.length),
            );
            const rawBody = readRecord(await request.json().catch(() => null));
            const messageKey =
                typeof rawBody?.message_key === 'string'
                    ? rawBody.message_key.trim()
                    : '';
            const rating =
                rawBody?.rating === 'up' || rawBody?.rating === 'down'
                    ? rawBody.rating
                    : null;
            if (!sessionId || !messageKey || !rating) {
                return Response.json(
                    {
                        ok: false,
                        error: 'feedback_invalid',
                        message: 'Penilaian feedback tidak valid.',
                    },
                    { status: 422 },
                );
            }
            const upstreamPayload = {
                tenant_id: ws.tenantId,
                environment_id: environment?.kind ?? 'production',
                user_id: ws.userId,
                user_name: user.name,
                message_key: messageKey,
                rating,
                model:
                    typeof rawBody?.model === 'string' && rawBody.model.trim()
                        ? rawBody.model.trim()
                        : undefined,
                prompt_text:
                    typeof rawBody?.prompt_text === 'string'
                        ? rawBody.prompt_text
                        : undefined,
                assistant_text:
                    typeof rawBody?.assistant_text === 'string'
                        ? rawBody.assistant_text
                        : undefined,
                screen_path:
                    typeof rawBody?.screen_path === 'string'
                        ? rawBody.screen_path
                        : undefined,
            };
            for (const node of pool.orderedForSession(sessionId)) {
                try {
                    const res = await fetch(
                        `${node.baseUrl}/v1/sessions/${encodeURIComponent(sessionId)}/feedback`,
                        {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(upstreamPayload),
                            signal: AbortSignal.timeout(4000),
                        },
                    );
                    if (res.ok) {
                        pool.pinSession(sessionId, node.id);
                        return new Response(res.body, {
                            status: res.status,
                            headers: {
                                'Content-Type': 'application/json',
                                'x-ai-node': node.id,
                            },
                        });
                    }
                } catch {
                    // Coba node berikutnya bila node saat ini gagal.
                }
            }
            return Response.json(
                { ok: false, error: 'session not found' },
                { status: 404 },
            );
        }

        const sessionId = decodeURIComponent(
            targetPath.slice('/sessions/'.length),
        );
        const params = new URLSearchParams({
            tenant_id: ws.tenantId,
            user_id: ws.userId,
        });
        const nodes = pool.orderedForSession(sessionId);
        if (request.method === 'GET') {
            for (const node of nodes) {
                try {
                    const res = await fetch(
                        `${node.baseUrl}/v1/sessions/${encodeURIComponent(sessionId)}?${params.toString()}`,
                        { signal: AbortSignal.timeout(4000) },
                    );
                    if (res.ok) {
                        pool.pinSession(sessionId, node.id);
                        return new Response(res.body, {
                            status: res.status,
                            headers: {
                                'Content-Type': 'application/json',
                                'x-ai-node': node.id,
                            },
                        });
                    }
                } catch {
                    // Coba node berikutnya bila node saat ini gagal.
                }
            }
            return Response.json(
                { error: 'session not found' },
                { status: 404 },
            );
        }
        if (request.method === 'DELETE') {
            let deletedAny = false;
            await Promise.all(
                nodes.map(async (node) => {
                    try {
                        const res = await fetch(
                            `${node.baseUrl}/v1/sessions/${encodeURIComponent(sessionId)}?${params.toString()}`,
                            {
                                method: 'DELETE',
                                signal: AbortSignal.timeout(4000),
                            },
                        );
                        if (res.ok) deletedAny = true;
                    } catch {
                        // Abaikan node yang gagal saat penghapusan.
                    }
                }),
            );
            return deletedAny
                ? Response.json({ ok: true, session_id: sessionId })
                : Response.json(
                      { ok: false, error: 'session not found' },
                      { status: 404 },
                  );
        }
    }

    if (targetPath === '/memories' && request.method === 'GET') {
        const { items } = await listMemoriesFanOut(
            pool,
            ws.tenantId,
            ws.userId,
            requestUrl.searchParams.get('status'),
        );
        return Response.json({ count: items.length, memories: items });
    }

    if (targetPath.startsWith('/memories/')) {
        const rawRest = targetPath.slice('/memories/'.length);
        const isReview = rawRest.endsWith('/review');
        const memoryId = decodeURIComponent(
            isReview ? rawRest.slice(0, -'/review'.length) : rawRest,
        );
        const { items, nodeById } = await listMemoriesFanOut(
            pool,
            ws.tenantId,
            ws.userId,
            null,
        );
        const targetMemory = items.find((m) => m.id === memoryId);
        if (!targetMemory) {
            return Response.json(
                { ok: false, error: 'memory not found' },
                { status: 404 },
            );
        }
        if (targetMemory.scope === 'tenant') {
            const held = await ws.holds(db, ['core.access.update']);
            if (!held.has('core.access.update')) {
                return Response.json(
                    {
                        message:
                            'Hanya admin akses yang dapat meninjau atau menghapus memori organisasi.',
                    },
                    { status: 403 },
                );
            }
        } else if (targetMemory.user_id && targetMemory.user_id !== ws.userId) {
            return Response.json(
                { message: 'Tidak diizinkan.' },
                { status: 403 },
            );
        }

        const ownerNode =
            nodeById.get(memoryId) ?? pool.orderedForMemory(memoryId)[0];
        if (!ownerNode) {
            return Response.json(
                { status: 'unavailable', error: 'AI runtime tidak aktif.' },
                { status: 503 },
            );
        }
        const upstreamUrl = new URL(
            `${ownerNode.baseUrl}/v1${targetPath}?tenant_id=${encodeURIComponent(ws.tenantId)}`,
        );
        const rawBody =
            request.method !== 'GET' && request.method !== 'HEAD'
                ? await request.text()
                : undefined;
        const upstream = await fetch(upstreamUrl.toString(), {
            method: request.method,
            headers: { 'Content-Type': 'application/json' },
            body: rawBody,
        });
        return new Response(upstream.body, {
            status: upstream.status,
            headers: {
                'Content-Type':
                    upstream.headers.get('Content-Type') ?? 'application/json',
                'x-ai-node': ownerNode.id,
            },
        });
    }

    if (targetPath === '/chat/stream' && request.method === 'POST') {
        const text = await request.text();
        let parsed: Record<string, unknown>;
        try {
            const raw = readRecord(JSON.parse(text));
            if (!raw) {
                return Response.json(
                    { message: 'Body permintaan AI tidak valid.' },
                    { status: 400 },
                );
            }
            parsed = raw;
        } catch {
            return Response.json(
                { message: 'Body permintaan AI tidak valid.' },
                { status: 400 },
            );
        }

        const environmentHost = request.headers.get('host') ?? requestUrl.host;
        const heldPermissions = await ws.holds(db, mcpPermissionCodes);
        const mcpToken = session.signMcpToken({
            tenantId: ws.tenantId,
            userId: ws.userId,
            permissions: [...heldPermissions],
            host: environmentHost,
        });
        const requestedSessionId =
            typeof parsed.session_id === 'string'
                ? parsed.session_id
                : undefined;

        const maxAttempts = Math.min(2, pool.allNodes().length);
        const tried = new Set<string>();
        let lastError: unknown = null;

        for (let attempt = 0; attempt < maxAttempts; attempt++) {
            const node =
                attempt === 0
                    ? pool.forSession(requestedSessionId)
                    : pool.acquire();
            if (!node || tried.has(node.id)) {
                if (node) pool.release(node, true);
                break;
            }
            tried.add(node.id);

            const payload = {
                ...parsed,
                mcp_endpoints: [
                    {
                        id: 'ops',
                        url: pool.mcpUrlFor(node, requestUrl, request.headers),
                    },
                ],
                auth: {
                    authorization: `Bearer ${mcpToken}`,
                    tenant_id: ws.tenantId,
                    environment_id: environment?.kind ?? 'production',
                    ...(ws.legalEntityId
                        ? { legal_entity_id: ws.legalEntityId }
                        : {}),
                    user_id: ws.userId,
                    environment_host: environmentHost,
                },
            };

            try {
                const upstream = await fetch(`${node.baseUrl}/v1/chat/stream`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });
                if (upstream.status >= 500 || !upstream.body) {
                    pool.release(node, false);
                    lastError = new Error(`Upstream HTTP ${upstream.status}`);
                    continue;
                }
                const pinnedStream = pinStreamEvents(upstream.body, pool, node);
                return new Response(pinnedStream, {
                    status: upstream.status,
                    headers: {
                        'Content-Type':
                            upstream.headers.get('Content-Type') ??
                            'text/event-stream',
                        'Cache-Control': 'no-cache',
                        'x-ai-node': node.id,
                    },
                });
            } catch (err) {
                pool.release(node, false);
                lastError = err;
            }
        }

        return Response.json(
            {
                status: 'unavailable',
                error:
                    lastError instanceof Error
                        ? lastError.message
                        : 'AI runtime tidak tersedia.',
            },
            { status: 503 },
        );
    }

    // Approval & Decision routing wajib menuju node pemegang SSE stream yang aktif.
    let node: AiRuntimeNode | null = null;
    if (targetPath.startsWith('/approvals/')) {
        const approvalId = decodeURIComponent(
            targetPath.slice('/approvals/'.length),
        );
        node = pool.forApproval(approvalId);
    } else if (targetPath.startsWith('/decisions/')) {
        const decisionId = decodeURIComponent(
            targetPath.slice('/decisions/'.length),
        );
        node = pool.forDecision(decisionId);
    } else {
        node = pool.acquire();
    }
    if (!node) {
        return Response.json(
            { status: 'unavailable', error: 'AI runtime tidak aktif.' },
            { status: 503 },
        );
    }

    const body =
        request.method !== 'GET' && request.method !== 'HEAD'
            ? await request.text()
            : undefined;
    try {
        const upstream = await fetch(
            `${node.baseUrl}/v1${targetPath}${requestUrl.search}`,
            {
                method: request.method,
                headers: { 'Content-Type': 'application/json' },
                body,
            },
        );
        pool.release(node, upstream.status < 500);
        return new Response(upstream.body, {
            status: upstream.status,
            headers: {
                'Content-Type':
                    upstream.headers.get('Content-Type') ?? 'application/json',
                'Cache-Control': 'no-cache',
                'x-ai-node': node.id,
            },
        });
    } catch {
        pool.release(node, false);
        return Response.json(
            { status: 'unavailable', error: 'AI runtime tidak terjangkau.' },
            { status: 503 },
        );
    }
}
