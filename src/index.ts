import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { loadEnv, loadFileConfig, parseFlags } from './core/config';
import { Logger } from './core/logger';
import { ApiClient } from './core/api-client';
import { Extractor } from './core/extractor';
import { BrowserSession } from './browser/session';
import { dumpDebug } from './browser/dom';
import { errorMessage, newRunId, robotHost, toDateKey } from './core/utils';
import { IngestActivityBlock, IngestExtractionPayload, RobotActivityConfig } from './contracts';

/**
 * One execution = one extraction of every activity, then exit.
 * Scheduling is done by Windows Task Scheduler (see scripts/register-task.ps1).
 * Flags: --login (one-time manual login) · --dry-run (print payload, don't send) · --inspect (login + dump pages) · --headful · --only=ACT-10001,ACT-10002
 * Exit codes: 0 success · 1 partial · 2 failure
 */
async function main(): Promise<number> {
  const flags = parseFlags();
  const env = loadEnv();
  const cfg = loadFileConfig();
  const runId = newRunId();
  const logger = new Logger(env.logDir, runId);
  const api = new ApiClient(env, logger, cfg.retries.api);
  const startedAt = new Date();
  const reportDate = toDateKey(startedAt, env.timezone);
  const session = new BrowserSession(env, cfg, logger, flags.headful);

  logger.info(`Run started — report date ${reportDate}${flags.dryRun ? ' (dry run)' : ''}`);

  try {
    let activities: RobotActivityConfig[];
    try {
      activities = await api.activities();
      logger.info(`Activities from API: ${activities.map((a) => a.code).join(', ')}`);
    } catch (e) {
      logger.warn(`API config unavailable (${errorMessage(e)}) — using fallbackActivities`);
      activities = cfg.fallbackActivities;
    }
    if (flags.only) activities = activities.filter((a) => flags.only!.includes(a.code));

    await session.open();

    if (flags.login) {
      await session.manualLogin();
      return 0;
    }

    if (flags.inspect) {
      for (const [name, report] of Object.entries(cfg.reports)) {
        await session.goto(report.url);
        logger.info(`Inspect dump: ${await dumpDebug(session.page, env.debugDir, `inspect_${name}`)}`);
      }
      return 0;
    }

    const extractor = new Extractor(session, env, cfg, logger);
    const blocks: IngestActivityBlock[] = [];
    for (const activity of activities) blocks.push(await extractor.extractActivity(activity));

    const payload: IngestExtractionPayload = {
      runId,
      reportDate,
      startedAt: startedAt.toISOString(),
      finishedAt: new Date().toISOString(),
      robotHost: robotHost(),
      activities: blocks,
    };

    if (flags.dryRun) {
      mkdirSync(env.debugDir, { recursive: true });
      const file = join(env.debugDir, `payload_${runId}.json`);
      writeFileSync(file, JSON.stringify(payload, null, 2));
      logger.info(`Dry run — payload written to ${file}`);
    } else {
      const result = await api.sendExtraction(payload);
      logger.info(`Sent to API — extraction ${result.extractionId}: ${result.agents} agents, ${result.newAlerts} new alerts`);
    }

    const failed = blocks.filter((b) => b.error).length;
    logger.info(`Run finished — ${blocks.length - failed}/${blocks.length} activities OK`);
    return failed === 0 ? 0 : failed === blocks.length ? 2 : 1;
  } catch (e) {
    logger.error(`Run failed: ${errorMessage(e)}`);
    if (!flags.dryRun) {
      await api
        .sendFailure({
          runId,
          reportDate,
          startedAt: startedAt.toISOString(),
          finishedAt: new Date().toISOString(),
          robotHost: robotHost(),
          error: errorMessage(e),
        })
        .catch((err) => logger.error(`Could not report failure to API: ${errorMessage(err)}`));
    }
    return 2;
  } finally {
    await session.close();
  }
}

main().then((code) => process.exit(code));
