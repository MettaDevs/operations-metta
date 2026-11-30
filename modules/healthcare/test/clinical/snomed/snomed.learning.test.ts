import { describe, expect, test } from 'bun:test';
import {
    evaluateConsensusDecision,
    shannonEntropyBits,
    wilsonLowerBound,
} from '../../../src/clinical/snomed/snomed.learning.ts';

describe('snomed.learning Wilson Score + Shannon Entropy gate', () => {
    test('rejects small noisy samples (1-4 votes) so stray clicks or 50/50 coin-flip streaks never poison the glossary', () => {
        expect(wilsonLowerBound(3, 3)).toBeLessThan(0.56);
        expect(
            evaluateConsensusDecision([
                {
                    chosen_code: '27355003',
                    chosen_display: 'Toothache',
                    votes: 3,
                },
            ]),
        ).toEqual({ kind: 'none' });

        expect(
            evaluateConsensusDecision([
                {
                    chosen_code: '27355003',
                    chosen_display: 'Toothache',
                    votes: 4,
                },
            ]),
        ).toEqual({ kind: 'none' });
    });

    test('promotes to tenant glossary once 95% Wilson lower bound reaches >= 0.56 (e.g. 5/5 or 8/9)', () => {
        expect(wilsonLowerBound(5, 5)).toBeGreaterThanOrEqual(0.56);
        expect(
            evaluateConsensusDecision([
                {
                    chosen_code: '27355003',
                    chosen_display: 'Toothache',
                    votes: 5,
                },
            ]),
        ).toEqual({
            kind: 'promote_glossary',
            code: '27355003',
            display: 'Toothache',
        });

        expect(
            evaluateConsensusDecision([
                {
                    chosen_code: '27355003',
                    chosen_display: 'Toothache',
                    votes: 8,
                },
                {
                    chosen_code: '80967001',
                    chosen_display: 'Dental caries',
                    votes: 1,
                },
            ]),
        ).toEqual({
            kind: 'promote_glossary',
            code: '27355003',
            display: 'Toothache',
        });
    });

    test('promotes high-entropy split votes (H >= 0.85, N >= 5, >= 2 strong options) to tenant ambiguous table', () => {
        const splitVotes = [
            {
                chosen_code: '405737000',
                chosen_display: 'Pharyngitis',
                votes: 3,
            },
            {
                chosen_code: '90176007',
                chosen_display: 'Tonsillitis',
                votes: 2,
            },
        ];
        expect(shannonEntropyBits(splitVotes)).toBeGreaterThanOrEqual(0.85);
        expect(evaluateConsensusDecision(splitVotes)).toEqual({
            kind: 'promote_ambiguous',
            candidates: [
                { code: '405737000', display: 'Pharyngitis' },
                { code: '90176007', display: 'Tonsillitis' },
            ],
        });
    });
});
