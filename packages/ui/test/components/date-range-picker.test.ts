import { test } from 'bun:test';
import { runScenario } from '../support/scenario.ts';

test('adjusting a range extends without wiping and double-clicking the active date clears it', () => {
    runScenario('date-range-picker');
}, 30_000);
