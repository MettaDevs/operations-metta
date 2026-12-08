import { z } from 'zod';
import type { Workspace } from '@core/platform/access/index.ts';
import { nowSql, type Database } from '@core/platform/database/index.ts';
import {
    coded,
    expectedVersion,
    staleMessage,
    validation,
} from '@core/platform/http/index.ts';
import {
    labChargeTimings,
    labParameterInputSchema,
    type LabChargeTiming,
} from './lab-parameter.schema.ts';

export const defaultLabChargeTiming: LabChargeTiming = 'saat_order';
export const defaultHoldCashierUntilComplete = false;

const rowSchema = z.object({
    waktu_tagih_lab: z.enum(labChargeTimings),
    tahan_kasir_saat_lab_berjalan: z.boolean(),
    version: z.number(),
});

export async function readLabPolicy(
    db: Database,
    tenantId: string,
): Promise<{
    chargeTiming: LabChargeTiming;
    holdCashierUntilComplete: boolean;
}> {
    const row = await db.one(
        rowSchema,
        `select waktu_tagih_lab, tahan_kasir_saat_lab_berjalan, version
         from sim_m_parameter_lab
         where tenant_id = $1 and deleted_at is null`,
        [tenantId],
    );
    return {
        chargeTiming: row?.waktu_tagih_lab ?? defaultLabChargeTiming,
        holdCashierUntilComplete:
            row?.tahan_kasir_saat_lab_berjalan ??
            defaultHoldCashierUntilComplete,
    };
}

export class LabParameters {
    constructor(
        private readonly db: Database,
        private readonly workspace: Workspace,
    ) {}

    async show() {
        this.workspace.guard('laboratory', 'read');
        const row = await this.db.one(
            rowSchema,
            `select waktu_tagih_lab, tahan_kasir_saat_lab_berjalan, version
             from sim_m_parameter_lab
             where tenant_id = $1 and deleted_at is null`,
            [this.workspace.tenantId],
        );
        return {
            data: {
                charge_timing: row?.waktu_tagih_lab ?? defaultLabChargeTiming,
                hold_cashier_until_complete:
                    row?.tahan_kasir_saat_lab_berjalan ??
                    defaultHoldCashierUntilComplete,
                version: row?.version ?? null,
                can_update: this.workspace.permissions.has(
                    'healthcare.laboratory.manage',
                ),
            },
        };
    }

    async update(request: Request, body: unknown) {
        this.workspace.guard('laboratory', 'manage');
        const parsed = labParameterInputSchema.safeParse(body);
        if (!parsed.success)
            validation({
                charge_timing: 'Isian parameter laboratorium tidak sah.',
            });
        const tenantId = this.workspace.tenantId;
        const stamp = nowSql();
        const current = await this.show();
        if (current.data.version === null) {
            await this.db.execute(
                `insert into sim_m_parameter_lab
                 (id, tenant_id, waktu_tagih_lab, tahan_kasir_saat_lab_berjalan, created_at, updated_at)
                 values ($1, $2, $3, $4, $5, $5)
                 on conflict (tenant_id) do update
                 set waktu_tagih_lab = excluded.waktu_tagih_lab,
                     tahan_kasir_saat_lab_berjalan = excluded.tahan_kasir_saat_lab_berjalan,
                     deleted_at = null,
                     updated_at = excluded.updated_at`,
                [
                    Bun.randomUUIDv7(),
                    tenantId,
                    parsed.data.charge_timing,
                    parsed.data.hold_cashier_until_complete,
                    stamp,
                ],
            );
        } else {
            const changed = await this.db.execute(
                `update sim_m_parameter_lab
                 set waktu_tagih_lab = $1, tahan_kasir_saat_lab_berjalan = $2, updated_at = $3
                 where tenant_id = $4 and version = $5 and deleted_at is null`,
                [
                    parsed.data.charge_timing,
                    parsed.data.hold_cashier_until_complete,
                    stamp,
                    tenantId,
                    expectedVersion(request, body),
                ],
            );
            if (!changed) coded(409, 'stale_version', staleMessage);
        }
        return this.show();
    }
}
