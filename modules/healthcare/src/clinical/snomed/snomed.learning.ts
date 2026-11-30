import { z } from 'zod';
import type { Database } from '@core/platform/database/index.ts';
import { normalizeStandaloneKey } from './snomed.decision-gate.ts';
import type {
    ClinicalAssertion,
    SnomedClinicalDomain,
} from './snomed.schema.ts';

export type SnomedFeedbackDomain = 'complaint' | SnomedClinicalDomain;

export type ClinicianFeedbackInput = {
    domain: SnomedFeedbackDomain;
    raw_span: string;
    term_id: string;
    chosen_code: string;
    chosen_display: string;
    assertion: ClinicalAssertion;
};

export type VoteSummary = {
    chosen_code: string;
    chosen_display: string;
    votes: number;
};

export type ConsensusDecision =
    | { kind: 'none' }
    | { kind: 'promote_glossary'; code: string; display: string }
    | {
          kind: 'promote_ambiguous';
          candidates: Array<{ code: string; display: string }>;
      };

export const WILSON_Z_95 = 1.96;
export const WILSON_PROMOTE_LOWER_BOUND = 0.56;
export const SHANNON_AMBIGUITY_ENTROPY = 0.85;
export const AMBIGUITY_MIN_VOTES = 5;

export function wilsonLowerBound(
    successes: number,
    total: number,
    z = WILSON_Z_95,
): number {
    if (total <= 0 || successes <= 0) return 0;
    const p = successes / total;
    const z2 = z * z;
    const denom = 1 + z2 / total;
    const center = p + z2 / (2 * total);
    const radius =
        z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total));
    return (center - radius) / denom;
}

export function shannonEntropyBits(votes: ReadonlyArray<VoteSummary>): number {
    const total = votes.reduce((s, v) => s + Math.max(0, v.votes), 0);
    if (total <= 0) return 0;
    let entropy = 0;
    for (const v of votes) {
        if (v.votes <= 0) continue;
        const p = v.votes / total;
        entropy -= p * Math.log2(p);
    }
    return entropy;
}

export function evaluateConsensusDecision(
    votes: ReadonlyArray<VoteSummary>,
): ConsensusDecision {
    const sorted = [...votes]
        .filter((v) => v.votes > 0)
        .sort(
            (a, b) =>
                b.votes - a.votes || a.chosen_code.localeCompare(b.chosen_code),
        );
    const total = sorted.reduce((s, v) => s + v.votes, 0);
    const top = sorted[0];
    if (!top || total < 4) {
        return { kind: 'none' };
    }

    const lowerBound = wilsonLowerBound(top.votes, total);
    if (lowerBound >= WILSON_PROMOTE_LOWER_BOUND) {
        return {
            kind: 'promote_glossary',
            code: top.chosen_code,
            display: top.chosen_display,
        };
    }

    const entropy = shannonEntropyBits(sorted);
    const strongCompetitors = sorted.filter((v) => v.votes >= 2);
    if (
        total >= AMBIGUITY_MIN_VOTES &&
        entropy >= SHANNON_AMBIGUITY_ENTROPY &&
        strongCompetitors.length >= 2
    ) {
        return {
            kind: 'promote_ambiguous',
            candidates: strongCompetitors.slice(0, 3).map((v) => ({
                code: v.chosen_code,
                display: v.chosen_display,
            })),
        };
    }

    return { kind: 'none' };
}

const verifiedTermSchema = z.object({
    kode: z.string(),
    preferred_term: z.string(),
});

const voteRowSchema = z.object({
    chosen_code: z.string(),
    chosen_display: z.string(),
    votes: z.coerce.number(),
});

function referenceTableForDomain(domain: SnomedFeedbackDomain): string {
    switch (domain) {
        case 'allergy_substance':
            return 'sim_ref_snomed_substance';
        case 'education':
            return 'sim_ref_snomed_procedure';
        case 'body_structure':
            return 'sim_ref_snomed_body_structure';
        case 'complaint':
        case 'personal_history':
        case 'allergy_reaction':
            return 'sim_ref_snomed_finding';
    }
}

export async function recordClinicianSnomedFeedback(
    tenantDb: Database,
    referenceDb: Database,
    tenantId: string,
    practitionerId: string | null,
    items: ReadonlyArray<ClinicianFeedbackInput>,
    onTenantPromoted?: (tenantId: string) => void,
): Promise<{
    recorded: number;
    promotedGlossary: number;
    promotedAmbiguous: number;
}> {
    if (items.length === 0) {
        return { recorded: 0, promotedGlossary: 0, promotedAmbiguous: 0 };
    }

    const touched = new Map<
        string,
        { domain: SnomedFeedbackDomain; phrase: string; termId: string }
    >();
    let recorded = 0;

    for (const item of items) {
        const phrase = normalizeStandaloneKey(item.raw_span);
        if (!phrase || phrase.length < 2 || phrase.length > 160) continue;

        const refTable = referenceTableForDomain(item.domain);
        const verified = await referenceDb.one(
            verifiedTermSchema,
            `SELECT kode, preferred_term FROM ${refTable} WHERE kode = $1`,
            [item.chosen_code],
        );
        if (!verified) continue;

        await tenantDb.execute(
            `INSERT INTO sim_snomed_feedback_event
                (id, tenant_id, domain, normalized_phrase, raw_span, chosen_code, chosen_display, assertion, practitioner_id)
             VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9::uuid)`,
            [
                Bun.randomUUIDv7(),
                tenantId,
                item.domain,
                phrase,
                item.raw_span.trim().slice(0, 500),
                verified.kode,
                verified.preferred_term,
                item.assertion,
                practitionerId,
            ],
        );
        recorded += 1;
        touched.set(`${item.domain}||${phrase}`, {
            domain: item.domain,
            phrase,
            termId: item.term_id.trim().slice(0, 160) || phrase,
        });
    }

    let promotedGlossary = 0;
    let promotedAmbiguous = 0;

    for (const { domain, phrase, termId } of touched.values()) {
        const voteRows = await tenantDb.rows(
            voteRowSchema,
            `SELECT chosen_code, MAX(chosen_display) AS chosen_display, COUNT(*)::int AS votes
             FROM sim_snomed_feedback_event
             WHERE tenant_id = $1::uuid AND domain = $2 AND normalized_phrase = $3
             GROUP BY chosen_code
             ORDER BY votes DESC, chosen_code ASC`,
            [tenantId, domain, phrase],
        );
        const decision = evaluateConsensusDecision(voteRows);

        if (decision.kind === 'promote_glossary') {
            if (domain === 'complaint') {
                const updated = await tenantDb.execute(
                    `UPDATE sim_snomed_tenant_glossary
                     SET snomed_code = $3, snomed_display = $4, term_id = $5, priority = GREATEST(priority, 220), active = TRUE, updated_at = now()
                     WHERE tenant_id = $1::uuid AND phrase_id = $2`,
                    [tenantId, phrase, decision.code, decision.display, termId],
                );
                if (updated === 0) {
                    await tenantDb.execute(
                        `INSERT INTO sim_snomed_tenant_glossary
                            (id, tenant_id, phrase_id, term_id, snomed_code, snomed_display, assertion_override, priority, active)
                         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, NULL, 220, TRUE)`,
                        [
                            Bun.randomUUIDv7(),
                            tenantId,
                            phrase,
                            termId,
                            decision.code,
                            decision.display,
                        ],
                    );
                }
            } else {
                await tenantDb.execute(
                    `INSERT INTO sim_snomed_tenant_domain_glossary
                        (tenant_id, domain, phrase_id, term_id, snomed_code, snomed_display, assertion_override, priority, active, updated_at)
                     VALUES ($1::uuid, $2, $3, $4, $5, $6, NULL, 220, TRUE, now())
                     ON CONFLICT (tenant_id, domain, phrase_id) DO UPDATE SET
                        term_id = EXCLUDED.term_id,
                        snomed_code = EXCLUDED.snomed_code,
                        snomed_display = EXCLUDED.snomed_display,
                        priority = GREATEST(sim_snomed_tenant_domain_glossary.priority, EXCLUDED.priority),
                        active = TRUE,
                        updated_at = now()`,
                    [
                        tenantId,
                        domain,
                        phrase,
                        termId,
                        decision.code,
                        decision.display,
                    ],
                );
            }
            await tenantDb.execute(
                `UPDATE sim_snomed_tenant_ambiguous_phrase
                 SET active = FALSE, updated_at = now()
                 WHERE tenant_id = $1::uuid AND domain = $2 AND phrase_id = $3`,
                [tenantId, domain, phrase],
            );
            promotedGlossary += 1;
        } else if (decision.kind === 'promote_ambiguous') {
            await tenantDb.execute(
                `UPDATE sim_snomed_tenant_ambiguous_phrase
                 SET active = FALSE, updated_at = now()
                 WHERE tenant_id = $1::uuid AND domain = $2 AND phrase_id = $3`,
                [tenantId, domain, phrase],
            );
            const reason =
                'Frasa ini memiliki beberapa pilihan kode dari nakes di faskes ini. Pilih yang paling sesuai.';
            for (let idx = 0; idx < decision.candidates.length; idx++) {
                const cand = decision.candidates[idx];
                if (!cand) continue;
                await tenantDb.execute(
                    `INSERT INTO sim_snomed_tenant_ambiguous_phrase
                        (tenant_id, domain, phrase_id, snomed_code, label_id, reason, rank_order, active, updated_at)
                     VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, TRUE, now())
                     ON CONFLICT (tenant_id, domain, phrase_id, snomed_code) DO UPDATE SET
                        label_id = EXCLUDED.label_id,
                        reason = EXCLUDED.reason,
                        rank_order = EXCLUDED.rank_order,
                        active = TRUE,
                        updated_at = now()`,
                    [
                        tenantId,
                        domain,
                        phrase,
                        cand.code,
                        cand.display,
                        reason,
                        idx + 1,
                    ],
                );
            }
            promotedAmbiguous += 1;
        }
    }

    if ((promotedGlossary > 0 || promotedAmbiguous > 0) && onTenantPromoted) {
        onTenantPromoted(tenantId);
    }

    return { recorded, promotedGlossary, promotedAmbiguous };
}
