import { describe, expect, test } from 'bun:test';
import type { ShellData } from '../../../src/platform/shell/api.ts';
import {
    buildDynamicSuggestedPrompts,
    classifyPromptIntent,
    containsLikelyPii,
    recordBehaviourSignal,
    scoreHabitBucket,
    type PromptHabitBucket,
} from '../../../src/platform/shell/cometta-prompts.ts';

function fakeShell(areas: Array<{ id: string; paths: string[] }>): ShellData {
    return {
        auth: {
            user: {
                id: 'u-1',
                name: 'Metta',
                email: 'metta@example.com',
                preferences: {
                    dialog_layout: 'compact',
                    language: 'inherit',
                    format_region: 'inherit',
                },
            },
            membership: null,
        },
        locale: { language: 'id', format_region: 'id-ID' },
        workspace: {
            memberships: [],
            active_legal_entity: null,
            active_org_unit: null,
            legal_entities: [],
            org_units: [],
        },
        navigation: areas.map((area) => ({
            id: area.id,
            label: area.id,
            href: `/${area.id}`,
            icon: null,
            groups: [
                {
                    id: 'main',
                    label: 'Utama',
                    icon: null,
                    items: area.paths.map((href, idx) => ({
                        id: `item-${idx}`,
                        label: `Menu ${idx}`,
                        href,
                        section: null,
                    })),
                },
            ],
        })),
        uninstalled_apps: [],
        environment: { kind: 'demo', name: 'Demo' },
    };
}

describe('buildDynamicSuggestedPrompts', () => {
    test('prioritizes clinical prompts on examination page and excludes billing prompts for doctors', () => {
        const dokterShell = fakeShell([
            {
                id: 'healthcare',
                paths: ['/healthcare/examination', '/healthcare/visits'],
            },
        ]);
        const prompts = buildDynamicSuggestedPrompts(
            '/healthcare/examination',
            dokterShell,
        );
        expect(prompts.length).toBeGreaterThan(0);
        expect(prompts[0]).toContain('keluhan');
        expect(prompts.some((p) => p.toLowerCase().includes('snomed'))).toBe(
            true,
        );
        expect(prompts.some((p) => p.toLowerCase().includes('kasir'))).toBe(
            false,
        );
    });

    test('prioritizes cashier prompts on billing page and excludes healthcare prompts for cashiers', () => {
        const kasirShell = fakeShell([
            { id: 'billing', paths: ['/billing/payments'] },
        ]);
        const prompts = buildDynamicSuggestedPrompts(
            '/billing/payments',
            kasirShell,
        );
        expect(prompts.length).toBeGreaterThan(0);
        expect(prompts[0]).toContain('omzet');
        expect(prompts.some((p) => p.toLowerCase().includes('snomed'))).toBe(
            false,
        );
    });

    test('merges non-1:1 paraphrases into the same canonical intent bucket', () => {
        const now = Date.UTC(2026, 11, 4, 10, 0, 0);
        let habits: PromptHabitBucket[] = [];

        habits = recordBehaviourSignal(habits, {
            pathname: '/healthcare/examination/123',
            signal: 'send',
            rawText: 'isi askep edukasi sama saran icd 10 dong',
            nowMs: now,
        });
        habits = recordBehaviourSignal(habits, {
            pathname: '/healthcare/examination/456',
            signal: 'send',
            rawText: 'lengkapi field lainnya berdasarkan keluhan, kasi icd-10',
            nowMs: now + 60_000,
        });

        expect(habits).toHaveLength(1);
        expect(habits[0]?.intentId).toBe('exam_fill_lainnya_icd');
        expect(habits[0]?.uses).toBe(2);
    });

    test('merges custom non-catalog paraphrases via Jaccard token similarity and rejects PII', () => {
        const now = Date.UTC(2026, 11, 4, 10, 0, 0);
        let habits: PromptHabitBucket[] = [];

        habits = recordBehaviourSignal(habits, {
            pathname: '/healthcare/examination/123',
            signal: 'send',
            rawText: 'buat surat rujukan bpjs faskes lanjutan',
            nowMs: now,
        });
        habits = recordBehaviourSignal(habits, {
            pathname: '/healthcare/examination/456',
            signal: 'send',
            rawText: 'tolong buat surat rujukan bpjs ke faskes lanjutan',
            nowMs: now + 30_000,
        });

        expect(habits).toHaveLength(1);
        expect(habits[0]?.isCatalog).toBe(false);
        expect(habits[0]?.uses).toBe(2);

        // Prompt containing NRM / registration number / phone must be filtered out
        expect(containsLikelyPii('cek pasien 01.35.91')).toBe(true);
        expect(containsLikelyPii('buka registrasi K1-261109001')).toBe(true);
        expect(containsLikelyPii('hubungi 081234567890')).toBe(true);
        expect(classifyPromptIntent('cek pasien NRM 01.35.91')).toBeNull();
    });

    test('implicit accept boosts intent while implicit reject (Undo/Stop) demotes it', () => {
        const now = Date.UTC(2026, 11, 4, 10, 0, 0);
        const dokterShell = fakeShell([
            {
                id: 'healthcare',
                paths: ['/healthcare/examination', '/healthcare/visits'],
            },
        ]);

        // Doctor repeatedly compares history & accepts it, while rejecting exam_fill_lainnya_icd
        let habits: PromptHabitBucket[] = [];
        habits = recordBehaviourSignal(habits, {
            pathname: '/healthcare/examination/123',
            signal: 'send',
            rawText: 'bandingin riwayat kunjungan sebelumnya',
            nowMs: now,
        });
        habits = recordBehaviourSignal(habits, {
            pathname: '/healthcare/examination/123',
            signal: 'accept',
            intentId: 'exam_compare_history',
            nowMs: now + 5_000,
        });
        habits = recordBehaviourSignal(habits, {
            pathname: '/healthcare/examination/123',
            signal: 'reject',
            intentId: 'exam_fill_lainnya_icd',
            nowMs: now + 10_000,
        });
        habits = recordBehaviourSignal(habits, {
            pathname: '/healthcare/examination/123',
            signal: 'reject',
            intentId: 'exam_fill_lainnya_icd',
            nowMs: now + 15_000,
        });

        const prompts = buildDynamicSuggestedPrompts(
            '/healthcare/examination/123',
            dokterShell,
            5,
            { habits, nowMs: now + 20_000 },
        );

        expect(prompts[0]).toContain('Bandingkan riwayat');
    });

    test('decays stale habits over 14-day half-life and boosts fill prompt when Lainnya is empty', () => {
        const day0 = Date.UTC(2026, 10, 1, 10, 0, 0);
        const day28 = day0 + 28 * 86_400_000;
        const bucket: PromptHabitBucket = {
            key: 'intent:exam_map_snomed',
            routeGroup: 'healthcare:examination',
            label: 'Carikan kode SNOMED yang sesuai untuk keluhan pasien',
            isCatalog: true,
            intentId: 'exam_map_snomed',
            tokens: ['snomed', 'keluhan'],
            uses: 4,
            accepts: 2,
            rejects: 0,
            lastUsedAt: day0,
        };

        const freshScore = scoreHabitBucket(bucket, day0);
        const staleScore = scoreHabitBucket(bucket, day28);
        expect(staleScore).toBeLessThan(freshScore * 0.35);

        const dokterShell = fakeShell([
            {
                id: 'healthcare',
                paths: ['/healthcare/examination'],
            },
        ]);
        const prompts = buildDynamicSuggestedPrompts(
            '/healthcare/examination/99',
            dokterShell,
            5,
            {
                formContext: {
                    hasChiefComplaint: true,
                    hasEmptyLainnya: true,
                },
                nowMs: day28,
            },
        );
        expect(prompts[0]).toContain('Lengkapi bagian Lainnya');
    });
});
