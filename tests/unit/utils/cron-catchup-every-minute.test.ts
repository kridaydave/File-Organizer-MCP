/**
 * File Organizer MCP Server - every-minute cron regression tests
 *
 * GitHub issue #233 (BUG-52): "* * * * *" fell through to the 1-day interval
 * fallback, so a watch that fires every minute was reported -- and caught up --
 * as a schedule that runs once a day. getNextRunTime answered a day later and
 * shouldCatchup stayed quiet for a whole day of missed runs.
 *
 * The calculation functions run in local time (the same clock node-cron fires
 * on, issue #99), so every input is built from local Date components and every
 * result is read back with local getters. The every-minute branch does no
 * zone arithmetic, so these assertions need no pinned offset: they hold on any
 * machine, and they fail everywhere if the expression reaches the one-day
 * fallback again.
 */

import { describe, it, expect } from '@jest/globals';
import {
  getNextRunTime,
  getPreviousRunTime,
  shouldCatchup,
} from '../../../src/utils/cron-utils.js';

describe('cron-utils: "* * * * *" fires every minute', () => {
  describe('getNextRunTime', () => {
    it('should return the next minute, not the next day', () => {
      const from = new Date(2026, 1, 8, 10, 30, 45);
      const next = getNextRunTime('* * * * *', from);

      expect(next.getFullYear()).toBe(2026);
      expect(next.getMonth()).toBe(1);
      expect(next.getDate()).toBe(8);
      expect(next.getHours()).toBe(10);
      expect(next.getMinutes()).toBe(31);
      expect(next.getSeconds()).toBe(0);
      expect(next.getTime() - from.getTime()).toBe(15 * 1000);
    });
  });

  describe('getPreviousRunTime', () => {
    it('should return the minute that just started', () => {
      const from = new Date(2026, 1, 8, 10, 30, 45);
      const previous = getPreviousRunTime('* * * * *', from);

      expect(previous.getFullYear()).toBe(2026);
      expect(previous.getMonth()).toBe(1);
      expect(previous.getDate()).toBe(8);
      expect(previous.getHours()).toBe(10);
      expect(previous.getMinutes()).toBe(30);
      expect(previous.getSeconds()).toBe(0);
      expect(from.getTime() - previous.getTime()).toBe(45 * 1000);
    });
  });

  describe('shouldCatchup', () => {
    it('should catch up when the schedule has never run', () => {
      const now = new Date(2026, 1, 8, 10, 30, 30);

      expect(shouldCatchup('* * * * *', null, now)).toBe(true);
    });

    it('should catch up when the previous minute was missed', () => {
      const lastRun = new Date(2026, 1, 8, 10, 29, 0);
      const now = new Date(2026, 1, 8, 10, 30, 30);

      expect(shouldCatchup('* * * * *', lastRun, now)).toBe(true);
    });

    it('should not catch up when the current minute already ran', () => {
      const lastRun = new Date(2026, 1, 8, 10, 30, 10);
      const now = new Date(2026, 1, 8, 10, 30, 30);

      expect(shouldCatchup('* * * * *', lastRun, now)).toBe(false);
    });

    it('should treat a run inside the previous minute as on schedule', () => {
      const lastRun = new Date(2026, 1, 8, 10, 30, 0);
      const now = new Date(2026, 1, 8, 10, 31, 0);

      expect(shouldCatchup('* * * * *', lastRun, now)).toBe(false);
    });

  });
});
