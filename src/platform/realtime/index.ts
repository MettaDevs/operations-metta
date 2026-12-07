import type postgres from 'postgres';
import { z } from 'zod';

// Sinyal invalidasi realtime berbasis PostgreSQL LISTEN/NOTIFY (hanya terkirim sesudah COMMIT) dan SSE. Payload hanya
// membawa identitas cakupan (tenant, legal entity, unit, section, tanggal), tanpa isi record.
export const realtimeChannel = 'runtime_events';

export const realtimeEventSchema = z.object({
    topic: z.string(),
    tenant_id: z.string(),
    legal_entity_id: z.string().nullable().optional(),
    operating_unit_id: z.string().nullable().optional(),
    section_id: z.string().nullable().optional(),
    date: z.string().nullable().optional(),
});
export type RealtimeEvent = z.infer<typeof realtimeEventSchema>;

type Listener = (event: RealtimeEvent) => void;

export class RealtimeHub {
    private readonly listeners = new Set<Listener>();
    private listenPromise: Promise<postgres.ListenMeta> | null = null;
    private closed = false;

    constructor(
        private readonly sql: postgres.Sql,
        private readonly channel = realtimeChannel,
    ) {}

    async ensureListening(): Promise<void> {
        if (this.closed) return;
        if (!this.listenPromise) {
            this.listenPromise = this.sql
                .listen(this.channel, (payload) => {
                    let raw: unknown;
                    try {
                        raw = JSON.parse(payload);
                    } catch {
                        return;
                    }
                    const parsed = realtimeEventSchema.safeParse(raw);
                    if (!parsed.success) return;
                    for (const listener of this.listeners) {
                        try {
                            listener(parsed.data);
                        } catch {}
                    }
                })
                .catch((error) => {
                    this.listenPromise = null;
                    throw error;
                });
        }
        await this.listenPromise;
    }

    subscribe(listener: Listener): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    get subscriberCount(): number {
        return this.listeners.size;
    }

    async close(): Promise<void> {
        this.closed = true;
        this.listeners.clear();
        const active = this.listenPromise;
        this.listenPromise = null;
        if (!active) return;
        try {
            const meta = await active;
            await meta.unlisten();
        } catch {}
    }
}

export async function sseStreamResponse({
    request,
    hub,
    accept,
    serialize,
    heartbeatMs = 25_000,
}: {
    request: Request;
    hub: RealtimeHub;
    accept: (event: RealtimeEvent) => boolean;
    serialize: (event: RealtimeEvent) => { event: string; data: unknown };
    heartbeatMs?: number;
}) {
    await hub.ensureListening();
    const encoder = new TextEncoder();
    let cleanup = () => {};

    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            let disposed = false;
            let heartbeat: ReturnType<typeof setInterval> | null = null;
            let unsubscribe = () => {};

            const send = (chunk: string) => {
                if (disposed) return;
                try {
                    controller.enqueue(encoder.encode(chunk));
                } catch {
                    cleanup();
                }
            };

            cleanup = () => {
                if (disposed) return;
                disposed = true;
                unsubscribe();
                if (heartbeat !== null) {
                    clearInterval(heartbeat);
                    heartbeat = null;
                }
                request.signal.removeEventListener('abort', cleanup);
                try {
                    controller.close();
                } catch {}
            };

            unsubscribe = hub.subscribe((event) => {
                if (!accept(event)) return;
                const frame = serialize(event);
                send(
                    `event: ${frame.event}\ndata: ${JSON.stringify(frame.data)}\n\n`,
                );
            });

            heartbeat = setInterval(() => {
                send(': keepalive\n\n');
            }, heartbeatMs);

            if (request.signal.aborted) {
                cleanup();
                return;
            }
            request.signal.addEventListener('abort', cleanup, { once: true });
            send(': connected\n\nevent: ready\ndata: {}\n\n');
        },
        cancel() {
            cleanup();
        },
    });

    return {
        status: 200 as const,
        headers: {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-transform',
            'x-accel-buffering': 'no',
        },
        body,
    };
}
