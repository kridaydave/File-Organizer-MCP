// File Organizer MCP Server - Hour-step cron regression tests
//
// Issue #199 (BUG-18): the every-six-hours expression reached a calculation
// branch that called setHours() with the step string itself, which produced an
// Invalid Date. shouldCatchup() then compared the last run against NaN, so a
// missed 12:00 run never triggered a catchup. The hour-step branch in
// src/utils/cron-utils.ts now resolves the step arithmetically, and these cases
// pin its answers.
//
// As in tests/unit/utils/cron-utils.test.ts, the calculations run in LOCAL time
// (the clock node-cron fires on, issue #99), so every fixture is built from
// local Date components and read back with local getters: that holds on any
// machine, and it fails if the hour-step branch ever stops landing on the
// wall-clock time the schedule names.

import { describe, it, expect } from '@jest/globals';
import {
  getNextRunTime,
  getPreviousRunTime,
  shouldCatchup,
} from '../../../src/utils/cron-utils.js';

const EVERY_SIX_HOURS = '0 */6 * * *';

describe('cron-utils hour steps (0 */6 * * *)', () => {
  describe('getPreviousRunTime', () => {
    it('answers the 06:00 run earlier the same local day', () => {
      // 10:00 is between the 06:00 and 12:00 runs.
      const base = new Date(2026, 1, 8, 10, 0);

      const previous = getPreviousRunTime(EVERY_SIX_HOURS, base);

      expect(Number.isFinite(previous.getTime())).toBe(true);
      expect(previous.getFullYear()).toBe(2026);
      expect(previous.getMonth()).toBe(1);
      expect(previous.getDate()).toBe(8);
      expect(previous.getHours()).toBe(6);
      expect(previous.getMinutes()).toBe(0);
    });

    it('answers 12:00 once the hour is past noon', () => {
      const base = new Date(2026, 1, 8, 13, 10);

      const previous = getPreviousRunTime(EVERY_SIX_HOURS, base);

      expect(previous.getDate()).toBe(8);
      expect(previous.getHours()).toBe(12);
      expect(previous.getMinutes()).toBe(0);
      expect(previous.getTime()).toBeLessThan(base.getTime());
    });
  });

  describe('getNextRunTime', () => {
    it('answers 18:00 later the same local day', () => {
      const base = new Date(2026, 1, 8, 13, 10);

      const next = getNextRunTime(EVERY_SIX_HOURS, base);

      expect(Number.isFinite(next.getTime())).toBe(true);
      expect(next.getDate()).toBe(8);
      expect(next.getHours()).toBe(18);
      expect(next.getMinutes()).toBe(0);
      expect(next.getTime()).toBeGreaterThan(base.getTime());
    });
  });

  describe('shouldCatchup', () => {
    it('catches up when the 12:00 run was missed', () => {
      // Last ran at 11:00, so the 12:00 run never happened.
      const lastRunTime = new Date(2026, 1, 8, 11, 0);
      const currentTime = new Date(2026, 1, 8, 13, 0);

      const result = shouldCatchup(EVERY_SIX_HOURS, lastRunTime, currentTime);

      expect(result).toBe(true);
    });

    it('stays quiet when the 12:00 run already happened', () => {
      const lastRunTime = new Date(2026, 1, 8, 12, 5);
      const currentTime = new Date(2026, 1, 8, 13, 0);

      const result = shouldCatchup(EVERY_SIX_HOURS, lastRunTime, currentTime);

      expect(result).toBe(false);
    });
  });
});
