/**
 * File Organizer MCP Server - Cron Catchup Local Time Tests
 *
 * The bug in issue #235 (BUG-54): catchup decided whether a scheduled run was
 * missed by computing the previous run in UTC, while node-cron fires the
 * schedule in local time. A watch daemon under TZ=Australia/Sydney therefore
 * either skipped runs or caught up on every single start, depending on the
 * sign of the offset. The daily branch of getPreviousRunTime now uses local
 * setters; these cases pin that against a specific zone so a UTC-only machine
 * still exercises the bug.
 *
 * The zone cannot be pinned with an in-process process.env.TZ: jest's vm never
 * forwards it to V8's date cache, so the pin silently does nothing. It is
 * inherited at child-process spawn instead, the same workaround
 * tests/unit/utils/cron-utils.test.ts uses.
 */

import { describe, it, expect } from '@jest/globals';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

type PinnedCatchupResult = {
  offsetMinutes: number;
  previous: string;
  catchupMissed: boolean;
  catchupRecent: boolean;
};

type CatchupScenario = {
  tz: string;
  cron: string;
  /** Base instant for getPreviousRunTime. */
  previousFromIso: string;
  /** "Now" for both shouldCatchup calls. */
  currentIso: string;
  /** Last run before the scheduled slot: a catchup is due. */
  missedLastRunIso: string;
  /** Last run inside the slot: no catchup is due. */
  recentLastRunIso: string;
};

/**
 * Run the catchup calculations in a child process pinned to `scenario.tz`.
 *
 * The child transpiles src/utils/cron-utils.ts at call time rather than
 * importing dist/, so a stale build cannot answer for code that no longer
 * exists. `offsetMinutes` is the pin's own guard: if the platform cannot load
 * the zone it comes back as 0, and the caller's first assertion fails instead
 * of every later one quietly answering for UTC.
 */
function runCatchupUnderTz(scenario: CatchupScenario): PinnedCatchupResult {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cron-catchup-tz-'));
  try {
    const source = fs.readFileSync(
      path.resolve('src/utils/cron-utils.ts'),
      'utf8',
    );
    const js = ts.transpileModule(source, {
      fileName: 'cron-utils.ts',
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    const modulePath = path.join(dir, 'cron-utils.mjs');
    fs.writeFileSync(modulePath, js);

    const script = [
      `import { getPreviousRunTime, shouldCatchup } from ${JSON.stringify(pathToFileURL(modulePath).href)};`,
      `const cron = ${JSON.stringify(scenario.cron)};`,
      `const previousFrom = new Date(${JSON.stringify(scenario.previousFromIso)});`,
      `const current = new Date(${JSON.stringify(scenario.currentIso)});`,
      `const missedLastRun = new Date(${JSON.stringify(scenario.missedLastRunIso)});`,
      `const recentLastRun = new Date(${JSON.stringify(scenario.recentLastRunIso)});`,
      `console.log(JSON.stringify({`,
      `  offsetMinutes: previousFrom.getTimezoneOffset(),`,
      `  previous: getPreviousRunTime(cron, previousFrom).toISOString(),`,
      `  catchupMissed: shouldCatchup(cron, missedLastRun, current),`,
      `  catchupRecent: shouldCatchup(cron, recentLastRun, current),`,
      `}));`,
    ].join('\n');

    const out = execFileSync(
      process.execPath,
      ['--input-type=module', '-e', script],
      { env: { ...process.env, TZ: scenario.tz }, encoding: 'utf8' },
    );
    return JSON.parse(out) as PinnedCatchupResult;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('cron catchup local time contract', () => {
  describe('America/Los_Angeles (UTC-8 in February)', () => {
    const scenario: CatchupScenario = {
      tz: 'America/Los_Angeles',
      cron: '0 9 * * *',
      // 17:30Z on Feb 8, 2026 is 09:30 PST.
      previousFromIso: '2026-02-08T17:30:00.000Z',
      currentIso: '2026-02-08T17:30:00.000Z',
      // 16:00Z is 08:00 local, before the 9am slot.
      missedLastRunIso: '2026-02-08T16:00:00.000Z',
      // 17:10Z is 09:10 local, inside the 9am slot.
      recentLastRunIso: '2026-02-08T17:10:00.000Z',
    };

    it('computes the previous 9am run at 9am local, not 9am UTC', () => {
      const { offsetMinutes, previous } = runCatchupUnderTz(scenario);

      // Fails first if the zone did not load, rather than reporting 9amZ.
      // getTimezoneOffset reports UTC minus local, so UTC-8 comes back +480.
      expect(offsetMinutes).toBe(480);
      // The UTC answer was 09:00Z, which is 01:00 for this user.
      expect(previous).toBe('2026-02-08T17:00:00.000Z');
    });

    it('asks for a catchup when the 9am local run was missed', () => {
      // 08:00 local last run, 09:00 local slot already passed at 09:30.
      const { offsetMinutes, catchupMissed } = runCatchupUnderTz(scenario);

      expect(offsetMinutes).toBe(480);
      expect(catchupMissed).toBe(true);
    });

    it('does not ask for a catchup when the 9am local run already happened', () => {
      // 09:10 local last run, so today's 09:00 slot is covered.
      const { offsetMinutes, catchupRecent } = runCatchupUnderTz(scenario);

      expect(offsetMinutes).toBe(480);
      expect(catchupRecent).toBe(false);
    });
  });

  describe('Asia/Kolkata (UTC+5:30)', () => {
    const scenario: CatchupScenario = {
      tz: 'Asia/Kolkata',
      cron: '0 9 * * *',
      // 05:00Z on Feb 8, 2026 is 10:30 IST.
      previousFromIso: '2026-02-08T05:00:00.000Z',
      currentIso: '2026-02-08T05:00:00.000Z',
      // 03:00Z is 08:30 local, before the 9am slot.
      missedLastRunIso: '2026-02-08T03:00:00.000Z',
      // 03:40Z is 09:10 local, inside the 9am slot.
      recentLastRunIso: '2026-02-08T03:40:00.000Z',
    };

    it('computes the previous 9am run at 9am local with a half-hour offset', () => {
      const { offsetMinutes, previous } = runCatchupUnderTz(scenario);

      // A whole-hour UTC assumption gets this wrong by 30 minutes; the UTC
      // answer was 09:00Z, which is 14:30 for this user.
      expect(offsetMinutes).toBe(-330);
      expect(previous).toBe('2026-02-08T03:30:00.000Z');
    });

    it('asks for a catchup when the 9am local run was missed', () => {
      const { offsetMinutes, catchupMissed } = runCatchupUnderTz(scenario);

      expect(offsetMinutes).toBe(-330);
      expect(catchupMissed).toBe(true);
    });

    it('does not ask for a catchup when the 9am local run already happened', () => {
      // 09:10 local last run, so today's 09:00 slot is covered.
      const { offsetMinutes, catchupRecent } = runCatchupUnderTz(scenario);

      expect(offsetMinutes).toBe(-330);
      expect(catchupRecent).toBe(false);
    });
  });
});
