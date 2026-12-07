import type {
    ClinicIcd10Prior,
    ClinicNotePattern,
    ClinicPatternBundle,
    LexicalIcd10Candidate,
    NoteKind,
    PatientHistoryDiagnosis,
    PatientHistoryPrior,
    RankedIcd10Candidate,
    RawClinicalCase,
} from './clinic-patterns.schema.ts';

const NOISE_CLINICAL_TEXTS = new Set([
    '-',
    '--',
    '---',
    '.',
    ',',
    'sama',
    'kontrol',
    'dbn',
    'tidak ada',
    'n/a',
    'none',
    'null',
    'nihil',
]);

export function normalizeSectionKey(
    sectionName: string | null | undefined,
): string {
    if (!sectionName) return '*';
    const cleaned = sectionName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .slice(0, 80)
        .trim();
    return cleaned || '*';
}

export function normalizeSymptomKey(raw: string): string {
    return raw
        .toLowerCase()
        .replace(/[^a-z0-9.]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120)
        .trim();
}

export function cleanClinicalText(
    raw: string | null | undefined,
): string | null {
    if (!raw) return null;
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 4) return null;
    if (NOISE_CLINICAL_TEXTS.has(cleaned.toLowerCase())) return null;
    if (/^[-.,;:/\s]+$/.test(cleaned)) return null;
    return cleaned;
}

export function computeRecencyDecay(
    daysSince: number,
    halfLifeDays = 90,
): number {
    if (halfLifeDays <= 0) return 1;
    const clampedDays = Math.max(0, Number.isFinite(daysSince) ? daysSince : 0);
    return Math.min(1, Math.max(0, Math.pow(0.5, clampedDays / halfLifeDays)));
}

function wilsonLowerBound(successes: number, total: number): number {
    if (successes <= 0 || total <= 0) return 0;
    const n = Math.max(successes, total);
    const p = successes / n;
    const z = 1.96;
    const z2 = z * z;
    const denom = 1 + z2 / n;
    const center = p + z2 / (2 * n);
    const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n);
    return Math.min(1, Math.max(0, (center - margin) / denom));
}

export function computeClinicPriorScore(
    supportCount: number,
    totalForKey: number,
    recencyWeight: number,
): number {
    const wilson = wilsonLowerBound(supportCount, totalForKey);
    const clampedRecency = Math.min(
        1,
        Math.max(0, Number.isFinite(recencyWeight) ? recencyWeight : 0),
    );
    return Math.min(1, Math.max(0, wilson * clampedRecency));
}

const COMPLAINT_STOPWORDS = new Set([
    'dan',
    'yang',
    'dengan',
    'untuk',
    'pada',
    'dari',
    'ke',
    'di',
    'pasien',
    'keluhan',
    'sejak',
    'hari',
    'lalu',
    'sudah',
    'masih',
    'terasa',
    'rasa',
    'sakit',
    'mau',
    'ingin',
    'kontrol',
    'cek',
]);

function extractComplaintTokens(raw: string | null | undefined): string[] {
    if (!raw) return [];
    const cleaned = raw
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    if (!cleaned) return [];
    const tokens = new Set<string>();
    for (const part of cleaned.split(' ')) {
        if (part.length < 3 || COMPLAINT_STOPWORDS.has(part)) continue;
        tokens.add(part);
    }
    return Array.from(tokens);
}

function complaintTokenOverlap(
    a: readonly string[],
    b: readonly string[],
): number {
    if (a.length === 0 || b.length === 0) return 0;
    const setA = new Set(a);
    let intersection = 0;
    for (const tok of b) {
        if (setA.has(tok)) intersection += 1;
    }
    const union = setA.size + b.length - intersection;
    return union > 0 ? intersection / union : 0;
}

export type ScorePatientHistoryOptions = {
    currentSectionName?: string | null;
    currentComplaintText?: string | null;
    now?: Date;
};

/**
 * Menghitung bobot bersyarat (~10% maks 0.35) dari riwayat pemeriksaan pasien yang sama.
 * Mencegah anchoring bias lintas poli: diagnosa poli lain dengan keluhan tidak terkait
 * mendapat boost 0 dan hanya ditandai sebagai konteks kronis (bila muncul >= 2x).
 */
export function scorePatientHistoryPriors(
    entries: readonly PatientHistoryDiagnosis[],
    options: ScorePatientHistoryOptions = {},
): PatientHistoryPrior[] {
    if (entries.length === 0) return [];
    const nowMs = (options.now ?? new Date()).getTime();
    const currentSectionKey = normalizeSectionKey(options.currentSectionName);
    const currentTokens = extractComplaintTokens(options.currentComplaintText);

    const grouped = new Map<
        string,
        {
            code: string;
            name: string;
            visitCount: number;
            lastSeenAt: string;
            minDaysSince: number;
            bestSameSection: boolean;
            bestOverlap: number;
            bestSingleBoost: number;
            bestSectionName: string | null;
        }
    >();

    for (const entry of entries) {
        const code = entry.icd10_code.trim().toUpperCase();
        const name = entry.icd10_name.trim();
        if (!code || !name) continue;

        const observedMs = Date.parse(entry.observed_at);
        const daysSince = Number.isFinite(observedMs)
            ? Math.max(0, (nowMs - observedMs) / 86_400_000)
            : 999;
        const entrySectionKey = normalizeSectionKey(entry.section_name);
        const sameSection =
            currentSectionKey !== '*' &&
            entrySectionKey !== '*' &&
            entrySectionKey === currentSectionKey;
        const entryTokens = extractComplaintTokens(entry.chief_complaint);
        const overlap = complaintTokenOverlap(currentTokens, entryTokens);

        let singleBoost = 0;
        if (sameSection && daysSince <= 30) {
            const recency = computeRecencyDecay(daysSince, 30);
            const overlapBonus = overlap >= 0.25 ? 0.07 * overlap : 0;
            singleBoost = Math.min(0.32, 0.26 * recency + overlapBonus);
        } else if (overlap >= 0.3) {
            const recency = computeRecencyDecay(daysSince, 90);
            singleBoost = Math.min(
                0.28,
                0.22 * Math.min(1, overlap + 0.3) * recency,
            );
        }

        const existing = grouped.get(code);
        if (existing) {
            existing.visitCount += 1;
            if (entry.observed_at > existing.lastSeenAt) {
                existing.lastSeenAt = entry.observed_at;
                existing.name = name;
            }
            if (daysSince < existing.minDaysSince) {
                existing.minDaysSince = daysSince;
            }
            if (sameSection) existing.bestSameSection = true;
            if (overlap > existing.bestOverlap) existing.bestOverlap = overlap;
            if (singleBoost > existing.bestSingleBoost) {
                existing.bestSingleBoost = singleBoost;
                existing.bestSectionName = entry.section_name;
            }
        } else {
            grouped.set(code, {
                code,
                name,
                visitCount: 1,
                lastSeenAt: entry.observed_at,
                minDaysSince: daysSince,
                bestSameSection: sameSection,
                bestOverlap: overlap,
                bestSingleBoost: singleBoost,
                bestSectionName: entry.section_name,
            });
        }
    }

    const results: PatientHistoryPrior[] = [];
    for (const acc of grouped.values()) {
        const repeatFactor =
            acc.bestSingleBoost > 0
                ? 1 + Math.min(0.25, (acc.visitCount - 1) * 0.08)
                : 0;
        const boostScore = Number(
            Math.min(0.35, acc.bestSingleBoost * repeatFactor).toFixed(4),
        );
        const isChronicContext = acc.visitCount >= 2;
        const daysRounded = Math.round(acc.minDaysSince);
        let reason: string;
        if (boostScore > 0 && acc.bestSameSection && acc.minDaysSince <= 30) {
            reason = `Kontrol poli sama ${daysRounded} hari lalu (${acc.visitCount}x riwayat)`;
        } else if (boostScore > 0 && acc.bestOverlap >= 0.3) {
            reason = `Keluhan serupa kunjungan ${daysRounded} hari lalu (${acc.visitCount}x riwayat)`;
        } else if (isChronicContext) {
            reason = `Riwayat berulang ${acc.visitCount}x (konteks saja, beda poli/keluhan)`;
        } else {
            reason = `Riwayat lama ${daysRounded} hari lalu (tidak membobot)`;
        }

        results.push({
            icd10_code: acc.code,
            icd10_name: acc.name,
            visit_count: acc.visitCount,
            last_seen_at: acc.lastSeenAt,
            days_since: daysRounded,
            same_section: acc.bestSameSection,
            complaint_overlap: Number(acc.bestOverlap.toFixed(3)),
            boost_score: boostScore,
            is_chronic_context: isChronicContext,
            reason,
        });
    }

    return results.sort(
        (a, b) =>
            b.boost_score - a.boost_score ||
            b.visit_count - a.visit_count ||
            a.days_since - b.days_since ||
            a.icd10_code.localeCompare(b.icd10_code),
    );
}

export function rankIcd10WithClinicPriors(
    lexicalRows: LexicalIcd10Candidate[],
    priors: ClinicIcd10Prior[],
    patientPriors: readonly PatientHistoryPrior[] = [],
): RankedIcd10Candidate[] {
    const priorByCode = new Map<
        string,
        { prior: ClinicIcd10Prior; priorScore: number }
    >();
    const patientPriorByCode = new Map<string, PatientHistoryPrior>();
    for (const pp of patientPriors) {
        const codeKey = pp.icd10_code.trim().toUpperCase();
        if (codeKey) patientPriorByCode.set(codeKey, pp);
    }

    for (const prior of priors) {
        const codeKey = prior.icd10_code.trim().toUpperCase();
        if (!codeKey) continue;
        const priorScore =
            prior.wilson_score > 0
                ? Math.min(
                      1,
                      Math.max(
                          0,
                          prior.wilson_score *
                              Math.min(1, Math.max(0, prior.recency_weight)),
                      ),
                  )
                : computeClinicPriorScore(
                      prior.support_count,
                      prior.total_for_key,
                      prior.recency_weight,
                  );
        const existing = priorByCode.get(codeKey);
        if (
            !existing ||
            priorScore > existing.priorScore ||
            (priorScore === existing.priorScore &&
                prior.support_count > existing.prior.support_count)
        ) {
            priorByCode.set(codeKey, { prior, priorScore });
        }
    }

    const seenCodes = new Set<string>();
    const ranked: RankedIcd10Candidate[] = lexicalRows.map((row) => {
        const codeKey = row.kode.trim().toUpperCase();
        seenCodes.add(codeKey);
        const matched = priorByCode.get(codeKey);
        const clinicSupport = matched?.prior.support_count ?? 0;
        const clinicPriorScore = matched?.priorScore ?? 0;
        const patientPrior = patientPriorByCode.get(codeKey);
        const patientBoost = patientPrior?.boost_score ?? 0;
        return {
            ...row,
            clinic_support_count: clinicSupport,
            clinic_prior_score: clinicPriorScore,
            ...(patientBoost > 0
                ? {
                      patient_history_boost: patientBoost,
                      patient_history_reason: patientPrior?.reason ?? null,
                  }
                : {}),
            combined_score: row.score + clinicPriorScore * 0.65 + patientBoost,
        };
    });

    const injected = Array.from(priorByCode.entries())
        .filter(([codeKey, entry]) => {
            if (seenCodes.has(codeKey)) return false;
            return entry.priorScore >= 0.15 || entry.prior.support_count >= 2;
        })
        .sort(
            (a, b) =>
                b[1].priorScore - a[1].priorScore ||
                b[1].prior.support_count - a[1].prior.support_count ||
                a[0].localeCompare(b[0]),
        )
        .slice(0, 5);

    for (const [codeKey, { prior, priorScore }] of injected) {
        seenCodes.add(codeKey);
        const patientPrior = patientPriorByCode.get(codeKey);
        const patientBoost = patientPrior?.boost_score ?? 0;
        ranked.push({
            kode: prior.icd10_code,
            kode_bpjs: null,
            nama: prior.icd10_name,
            grup_icd: null,
            non_spesialis: true,
            skdr: false,
            score: 0,
            clinic_support_count: prior.support_count,
            clinic_prior_score: priorScore,
            ...(patientBoost > 0
                ? {
                      patient_history_boost: patientBoost,
                      patient_history_reason: patientPrior?.reason ?? null,
                  }
                : {}),
            combined_score: priorScore * 0.85 + patientBoost,
        });
    }

    const injectedPatient = patientPriors
        .filter((pp) => {
            const codeKey = pp.icd10_code.trim().toUpperCase();
            return !seenCodes.has(codeKey) && pp.boost_score >= 0.18;
        })
        .slice(0, 2);

    for (const pp of injectedPatient) {
        ranked.push({
            kode: pp.icd10_code,
            kode_bpjs: null,
            nama: pp.icd10_name,
            grup_icd: null,
            non_spesialis: true,
            skdr: false,
            score: 0,
            clinic_support_count: 0,
            clinic_prior_score: 0,
            patient_history_boost: pp.boost_score,
            patient_history_reason: pp.reason,
            combined_score: pp.boost_score * 0.9,
        });
    }

    return ranked.sort(
        (a, b) =>
            b.combined_score - a.combined_score ||
            b.clinic_support_count - a.clinic_support_count ||
            a.kode.localeCompare(b.kode),
    );
}

export type AggregateClinicPatternsOptions = {
    now?: Date;
    minSupport?: number;
    maxPerKey?: number;
    halfLifeDays?: number;
};

type Icd10Acc = {
    section_key: string;
    symptom_key: string;
    icd10_code: string;
    icd10_name: string;
    support_count: number;
    recency_sum: number;
    last_seen_at: string;
};

type NoteAcc = {
    section_key: string;
    note_kind: NoteKind;
    trigger_key: string;
    canonical_text: string;
    snomed_code: string | null;
    snomed_display: string | null;
    support_count: number;
    recency_sum: number;
    last_seen_at: string;
};

export function aggregateClinicPatterns(
    cases: RawClinicalCase[],
    options: AggregateClinicPatternsOptions = {},
): ClinicPatternBundle {
    const now = options.now ?? new Date();
    const minSupport = Math.max(1, options.minSupport ?? 2);
    const maxPerKey = Math.max(1, options.maxPerKey ?? 5);
    const halfLifeDays = options.halfLifeDays ?? 90;

    const icd10Totals = new Map<string, number>();
    const icd10Map = new Map<string, Icd10Acc>();
    const noteMap = new Map<string, NoteAcc>();

    for (const item of cases) {
        const icdCode = item.icd10_code.trim().toUpperCase();
        const icdName = item.icd10_name.trim();
        if (!icdCode || !icdName) continue;

        const sectionKey = normalizeSectionKey(item.section_name);
        const sections = sectionKey === '*' ? ['*'] : [sectionKey, '*'];
        const observedMs = Date.parse(item.observed_at);
        const daysSince = Number.isFinite(observedMs)
            ? Math.max(0, (now.getTime() - observedMs) / 86_400_000)
            : 0;
        const decay = computeRecencyDecay(daysSince, halfLifeDays);

        const symptomKeys = Array.from(
            new Set(item.symptom_keys.map(normalizeSymptomKey).filter(Boolean)),
        );

        for (const sec of sections) {
            for (const symKey of symptomKeys) {
                const totalKey = `${sec}\0${symKey}`;
                icd10Totals.set(totalKey, (icd10Totals.get(totalKey) ?? 0) + 1);

                const priorKey = `${sec}\0${symKey}\0${icdCode}`;
                const existing = icd10Map.get(priorKey);
                if (existing) {
                    existing.support_count += 1;
                    existing.recency_sum += decay;
                    if (item.observed_at > existing.last_seen_at) {
                        existing.last_seen_at = item.observed_at;
                        existing.icd10_name = icdName;
                    }
                } else {
                    icd10Map.set(priorKey, {
                        section_key: sec,
                        symptom_key: symKey,
                        icd10_code: icdCode,
                        icd10_name: icdName,
                        support_count: 1,
                        recency_sum: decay,
                        last_seen_at: item.observed_at,
                    });
                }
            }

            const noteFields: Array<{
                kind: NoteKind;
                text: string | null;
                snomedCode: string | null;
                snomedDisplay: string | null;
            }> = [
                {
                    kind: 'education',
                    text: cleanClinicalText(item.education),
                    snomedCode: item.education_snomed_code?.trim() || null,
                    snomedDisplay:
                        item.education_snomed_display?.trim() || null,
                },
                {
                    kind: 'plan',
                    text: cleanClinicalText(item.plan),
                    snomedCode: null,
                    snomedDisplay: null,
                },
                {
                    kind: 'nursing_care',
                    text: cleanClinicalText(item.nursing_care),
                    snomedCode: null,
                    snomedDisplay: null,
                },
                {
                    kind: 'nursing_actions',
                    text: cleanClinicalText(item.nursing_actions),
                    snomedCode: null,
                    snomedDisplay: null,
                },
            ];

            const triggerKeys = Array.from(
                new Set(
                    [normalizeSymptomKey(icdCode), ...symptomKeys].filter(
                        Boolean,
                    ),
                ),
            );

            for (const field of noteFields) {
                if (!field.text) continue;
                for (const trigger of triggerKeys) {
                    const nKey = `${sec}\0${field.kind}\0${trigger}\0${field.text}`;
                    const existing = noteMap.get(nKey);
                    if (existing) {
                        existing.support_count += 1;
                        existing.recency_sum += decay;
                        if (item.observed_at > existing.last_seen_at) {
                            existing.last_seen_at = item.observed_at;
                        }
                        if (!existing.snomed_code && field.snomedCode) {
                            existing.snomed_code = field.snomedCode;
                            existing.snomed_display = field.snomedDisplay;
                        }
                    } else {
                        noteMap.set(nKey, {
                            section_key: sec,
                            note_kind: field.kind,
                            trigger_key: trigger,
                            canonical_text: field.text,
                            snomed_code: field.snomedCode,
                            snomed_display: field.snomedDisplay,
                            support_count: 1,
                            recency_sum: decay,
                            last_seen_at: item.observed_at,
                        });
                    }
                }
            }
        }
    }

    const icd10ByGroup = new Map<string, ClinicIcd10Prior[]>();
    for (const acc of icd10Map.values()) {
        if (acc.support_count < minSupport) continue;
        const total =
            icd10Totals.get(`${acc.section_key}\0${acc.symptom_key}`) ??
            acc.support_count;
        const avgRecency = acc.recency_sum / acc.support_count;
        const wilson = wilsonLowerBound(acc.support_count, total);
        const groupKey = `${acc.section_key}\0${acc.symptom_key}`;
        const list = icd10ByGroup.get(groupKey) ?? [];
        list.push({
            section_key: acc.section_key,
            symptom_key: acc.symptom_key,
            icd10_code: acc.icd10_code,
            icd10_name: acc.icd10_name,
            support_count: acc.support_count,
            total_for_key: total,
            wilson_score: wilson,
            recency_weight: avgRecency,
            last_seen_at: acc.last_seen_at,
        });
        icd10ByGroup.set(groupKey, list);
    }

    const icd10Priors: ClinicIcd10Prior[] = [];
    for (const list of icd10ByGroup.values()) {
        list.sort(
            (a, b) =>
                b.wilson_score * b.recency_weight -
                    a.wilson_score * a.recency_weight ||
                b.support_count - a.support_count ||
                a.icd10_code.localeCompare(b.icd10_code),
        );
        icd10Priors.push(...list.slice(0, maxPerKey));
    }

    const notesByGroup = new Map<string, ClinicNotePattern[]>();
    for (const acc of noteMap.values()) {
        if (acc.support_count < minSupport) continue;
        const avgRecency = acc.recency_sum / acc.support_count;
        const groupKey = `${acc.section_key}\0${acc.note_kind}\0${acc.trigger_key}`;
        const list = notesByGroup.get(groupKey) ?? [];
        list.push({
            section_key: acc.section_key,
            note_kind: acc.note_kind,
            trigger_key: acc.trigger_key,
            canonical_text: acc.canonical_text,
            snomed_code: acc.snomed_code,
            snomed_display: acc.snomed_display,
            support_count: acc.support_count,
            recency_weight: avgRecency,
            last_seen_at: acc.last_seen_at,
        });
        notesByGroup.set(groupKey, list);
    }

    const notePatterns: ClinicNotePattern[] = [];
    for (const list of notesByGroup.values()) {
        list.sort(
            (a, b) =>
                b.support_count - a.support_count ||
                b.recency_weight - a.recency_weight ||
                a.canonical_text.localeCompare(b.canonical_text),
        );
        notePatterns.push(...list.slice(0, maxPerKey));
    }

    return { icd10Priors, notePatterns };
}

export class BoundedLruCache<V> {
    private readonly maxEntries: number;
    private readonly ttlMs: number;
    private readonly store = new Map<string, { value: V; expiresAt: number }>();
    private readonly inflight = new Map<string, Promise<V>>();

    constructor(options?: { maxEntries?: number; ttlMs?: number }) {
        this.maxEntries = Math.max(1, options?.maxEntries ?? 512);
        this.ttlMs = Math.max(1, options?.ttlMs ?? 300_000);
    }

    get size(): number {
        return this.store.size;
    }

    get(key: string): V | undefined {
        const entry = this.store.get(key);
        if (!entry) return undefined;
        if (Date.now() > entry.expiresAt) {
            this.store.delete(key);
            return undefined;
        }
        // Promote to most-recently-used position.
        this.store.delete(key);
        this.store.set(key, entry);
        return entry.value;
    }

    set(key: string, value: V): void {
        if (this.store.has(key)) {
            this.store.delete(key);
        }
        this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
        while (this.store.size > this.maxEntries) {
            const oldestKey = this.store.keys().next().value;
            if (oldestKey === undefined) break;
            this.store.delete(oldestKey);
        }
    }

    async getOrLoad(key: string, loader: () => Promise<V>): Promise<V> {
        const cached = this.get(key);
        if (cached !== undefined) return cached;

        const existing = this.inflight.get(key);
        if (existing) return existing;

        const pending = loader()
            .then((value) => {
                this.set(key, value);
                return value;
            })
            .finally(() => {
                this.inflight.delete(key);
            });
        this.inflight.set(key, pending);
        return pending;
    }

    invalidatePrefix(prefix: string): void {
        for (const key of Array.from(this.store.keys())) {
            if (key.startsWith(prefix)) {
                this.store.delete(key);
            }
        }
    }

    clear(): void {
        this.store.clear();
        this.inflight.clear();
    }
}
