import { IngestActivityBlock, RobotActivityConfig } from '../contracts';
import { RobotEnv, RobotFileConfig } from './config';
import { Logger } from './logger';
import { errorMessage, retry } from './utils';
import { BrowserSession } from '../browser/session';
import { dumpDebug } from '../browser/dom';
import {
  apiRequest,
  BreakRow,
  DiabolocomGroup,
  fetchReport,
  mergeReports,
  OccupationRow,
  resolveGroupIds,
  todayPeriod,
} from './diabolocom-api';

/**
 * Extracts every activity from Diabolocom's report API (same data as the CSV export):
 * for each one, occupation + breaks filtered on its groups, merged per agent.
 */
export class Extractor {
  private groups?: DiabolocomGroup[];

  constructor(
    private readonly session: BrowserSession,
    private readonly env: RobotEnv,
    private readonly cfg: RobotFileConfig,
    private readonly logger: Logger,
  ) {}

  /** Signs in if needed (on the occupation page, a Diabolocom origin) and loads the group list once. */
  private async ensureReady() {
    if (this.groups && (await this.session.isSignedIn())) return;
    await this.session.goto(this.cfg.reports.occupation.url);
    this.groups = await apiRequest<DiabolocomGroup[]>(this.session.page, 'GET', this.cfg.login.sessionCheckApiPath);
    this.logger.info(`Signed in — ${this.groups.length} Diabolocom groups available`);
  }

  async extractActivity(activity: RobotActivityConfig): Promise<IngestActivityBlock> {
    const { reports, retries } = this.cfg;
    try {
      return await retry(
        `Activity ${activity.code}`,
        retries.perActivity,
        async () => {
          this.logger.info(`▶ ${activity.code} ${activity.name} — groups: ${activity.groups.join(', ')}`);
          await this.ensureReady();
          const groupIds = resolveGroupIds(this.groups!, activity.groups);
          const period = todayPeriod(this.env.timezone);
          const page = this.session.page;
          const occupation = await fetchReport<OccupationRow>(page, reports.occupation.apiPath, period, groupIds);
          const breaks = await fetchReport<BreakRow>(page, reports.breaks.apiPath, period, groupIds);
          const agents = mergeReports(occupation, breaks);
          this.logger.info(`✔ ${activity.code}: ${agents.length} agents (${occupation.length} occupation rows, ${breaks.length} break rows)`);
          return { activityCode: activity.code, groups: activity.groups, agents };
        },
        async (e, attempt) => {
          this.logger.warn(`${activity.code} attempt ${attempt} failed: ${errorMessage(e)}`);
          this.groups = undefined;
          const file = await dumpDebug(this.session.page, this.env.debugDir, `${activity.code}_attempt${attempt}`);
          this.logger.warn(`  debug dump: ${file}.png / .html`);
        },
      );
    } catch (e) {
      this.logger.error(errorMessage(e));
      return { activityCode: activity.code, groups: activity.groups, agents: [], error: errorMessage(e) };
    }
  }
}
