export type AiRuntimeNodeStatus = {
    id: string;
    healthy: boolean;
    inflight: number;
    requests: number;
    errors: number;
};

export type AiRuntimeNode = {
    id: string;
    baseUrl: string;
    isLocal: boolean;
    healthy: boolean;
    inflight: number;
    requests: number;
    errors: number;
    cooldownUntil: number;
};

const COOLDOWN_MS = 15_000;
const MAX_AFFINITY_ENTRIES = 5_000;

function parseNodeEntries(
    rawList: string | undefined,
    rawSingle: string | undefined,
): AiRuntimeNode[] {
    const entries = (rawList ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    if (!entries.length && rawSingle?.trim()) {
        entries.push(rawSingle.trim());
    }
    const nodes: AiRuntimeNode[] = [];
    const seen = new Set<string>();
    entries.forEach((entry, index) => {
        const eq = entry.indexOf('=');
        const hasLabel = eq > 0 && !entry.slice(0, eq).includes('://');
        const customId = hasLabel ? entry.slice(0, eq).trim() : '';
        const baseUrl = (hasLabel ? entry.slice(eq + 1) : entry)
            .trim()
            .replace(/\/+$/, '');
        if (!baseUrl || seen.has(baseUrl)) return;
        seen.add(baseUrl);
        let hostname = '';
        try {
            hostname = new URL(baseUrl).hostname;
        } catch {
            hostname = '';
        }
        const isLocal =
            hostname === 'ops-ai' ||
            hostname === 'localhost' ||
            hostname === '127.0.0.1';
        nodes.push({
            id: customId || `node-${index + 1}`,
            baseUrl,
            isLocal,
            healthy: true,
            inflight: 0,
            requests: 0,
            errors: 0,
            cooldownUntil: 0,
        });
    });
    return nodes;
}

function setBounded<K, V>(map: Map<K, V>, key: K, value: V): void {
    if (map.has(key)) map.delete(key);
    map.set(key, value);
    while (map.size > MAX_AFFINITY_ENTRIES) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
    }
}

/**
 * Load balancer dan pengelola failover untuk klaster `ai-runtime-metta` (`ops-ai`):
 * - Distribusi beban via least-inflight dengan tie-breaker round-robin.
 * - Afinitas `session_id`, `approval_id`, `decision_id`, dan `memory_id` ke node pemiliknya.
 * - Circuit breaker otomatis saat node gagal atau 5xx, dengan pemulihan saat `/up` sehat kembali.
 */
export class AiRuntimePool {
    private nodes: AiRuntimeNode[];
    private cursor = 0;
    private readonly sessionAffinity = new Map<string, string>();
    private readonly approvalAffinity = new Map<string, string>();
    private readonly decisionAffinity = new Map<string, string>();
    private readonly memoryAffinity = new Map<string, string>();

    constructor(rawUrls?: string, fallbackUrl?: string) {
        this.nodes = parseNodeEntries(rawUrls, fallbackUrl);
    }

    static fromEnv(): AiRuntimePool {
        return new AiRuntimePool(
            process.env.AI_RUNTIME_URLS,
            process.env.AI_RUNTIME_URL,
        );
    }

    get configured(): boolean {
        return this.nodes.length > 0;
    }

    allNodes(): readonly AiRuntimeNode[] {
        return this.nodes;
    }

    nodeById(id: string | undefined): AiRuntimeNode | null {
        if (!id) return null;
        return this.nodes.find((n) => n.id === id) ?? null;
    }

    private isAvailable(node: AiRuntimeNode, now: number): boolean {
        if (node.healthy) return true;
        return now >= node.cooldownUntil;
    }

    acquire(preferredNodeId?: string): AiRuntimeNode | null {
        if (!this.nodes.length) return null;
        const now = Date.now();
        if (preferredNodeId) {
            const preferred = this.nodeById(preferredNodeId);
            if (preferred && this.isAvailable(preferred, now)) {
                preferred.inflight += 1;
                preferred.requests += 1;
                return preferred;
            }
        }
        const candidates = this.nodes.filter((n) => this.isAvailable(n, now));
        const pool = candidates.length > 0 ? candidates : this.nodes;

        let chosen: AiRuntimeNode | null = null;
        let minInflight = Number.POSITIVE_INFINITY;
        const n = pool.length;
        for (let offset = 0; offset < n; offset++) {
            const idx = (this.cursor + offset) % n;
            const node = pool[idx];
            if (node && node.inflight < minInflight) {
                minInflight = node.inflight;
                chosen = node;
            }
        }
        if (!chosen) return null;
        this.cursor = (this.cursor + 1) % n;
        chosen.inflight += 1;
        chosen.requests += 1;
        return chosen;
    }

    release(node: AiRuntimeNode, ok: boolean): void {
        node.inflight = Math.max(0, node.inflight - 1);
        if (ok) {
            node.healthy = true;
            node.cooldownUntil = 0;
        } else {
            node.errors += 1;
            node.healthy = false;
            node.cooldownUntil = Date.now() + COOLDOWN_MS;
        }
    }

    forSession(sessionId: string | null | undefined): AiRuntimeNode | null {
        const preferred = sessionId
            ? this.sessionAffinity.get(sessionId)
            : undefined;
        return this.acquire(preferred);
    }

    forApproval(approvalId: string): AiRuntimeNode | null {
        return this.acquire(this.approvalAffinity.get(approvalId));
    }

    forDecision(decisionId: string): AiRuntimeNode | null {
        return this.acquire(this.decisionAffinity.get(decisionId));
    }

    orderedForSession(sessionId: string): AiRuntimeNode[] {
        const preferredId = this.sessionAffinity.get(sessionId);
        return this.orderedNodes(preferredId);
    }

    orderedForMemory(memoryId: string): AiRuntimeNode[] {
        const preferredId = this.memoryAffinity.get(memoryId);
        return this.orderedNodes(preferredId);
    }

    private orderedNodes(preferredId: string | undefined): AiRuntimeNode[] {
        const now = Date.now();
        const available = this.nodes.filter((n) => this.isAvailable(n, now));
        const base = available.length > 0 ? available : [...this.nodes];
        if (!preferredId) return base;
        const first = base.find((n) => n.id === preferredId);
        if (!first) return base;
        return [first, ...base.filter((n) => n.id !== preferredId)];
    }

    pinSession(sessionId: string, nodeId: string): void {
        if (sessionId) setBounded(this.sessionAffinity, sessionId, nodeId);
    }

    pinApproval(approvalId: string, nodeId: string): void {
        if (approvalId) setBounded(this.approvalAffinity, approvalId, nodeId);
    }

    pinDecision(decisionId: string, nodeId: string): void {
        if (decisionId) setBounded(this.decisionAffinity, decisionId, nodeId);
    }

    pinMemory(memoryId: string, nodeId: string): void {
        if (memoryId) setBounded(this.memoryAffinity, memoryId, nodeId);
    }

    mcpUrlFor(node: AiRuntimeNode, requestUrl: URL, headers: Headers): string {
        const localMcp = process.env.AI_MCP_URL?.trim();
        if (node.isLocal && localMcp) {
            return localMcp;
        }
        const proto =
            headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
            requestUrl.protocol.replace(':', '');
        const host = headers.get('host') ?? requestUrl.host;
        return `${proto}://${host}/api/v1/mcp`;
    }

    async checkHealth(): Promise<{
        status: 'ok' | 'degraded' | 'unavailable';
        active_nodes: number;
        total_nodes: number;
        nodes: AiRuntimeNodeStatus[];
    }> {
        if (!this.nodes.length) {
            return {
                status: 'unavailable',
                active_nodes: 0,
                total_nodes: 0,
                nodes: [],
            };
        }
        await Promise.all(
            this.nodes.map(async (node) => {
                try {
                    const res = await fetch(`${node.baseUrl}/up`, {
                        signal: AbortSignal.timeout(2500),
                    });
                    node.healthy = res.ok;
                    node.cooldownUntil = res.ok ? 0 : Date.now() + COOLDOWN_MS;
                } catch {
                    node.healthy = false;
                    node.cooldownUntil = Date.now() + COOLDOWN_MS;
                }
            }),
        );
        const active = this.nodes.filter((n) => n.healthy).length;
        const status =
            active === 0
                ? 'unavailable'
                : active === this.nodes.length
                  ? 'ok'
                  : 'degraded';
        return {
            status,
            active_nodes: active,
            total_nodes: this.nodes.length,
            nodes: this.nodes.map((n) => ({
                id: n.id,
                healthy: n.healthy,
                inflight: n.inflight,
                requests: n.requests,
                errors: n.errors,
            })),
        };
    }
}

let sharedPool: AiRuntimePool | null = null;
let sharedPoolKey: string | null = null;

export function sharedAiRuntimePool(): AiRuntimePool {
    const key = `${process.env.AI_RUNTIME_URLS ?? ''}|${process.env.AI_RUNTIME_URL ?? ''}`;
    if (!sharedPool || sharedPoolKey !== key) {
        sharedPool = AiRuntimePool.fromEnv();
        sharedPoolKey = key;
    }
    return sharedPool;
}
