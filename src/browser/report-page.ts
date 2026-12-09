import { Page } from 'puppeteer';
import { RobotFileConfig } from '../core/config';
import { Logger } from '../core/logger';
import { RawTable } from '../parsing/report-parsers';
import { clickFirstVisible, settle, norm } from './dom';
import { sleep } from '../core/utils';

/**
 * Drives one Diabolocom statistics report (PrimeNG UI):
 *   date range = Today → groups = exactly the activity groups → rows per page = All → read table.
 * Filters apply automatically (no global apply button). Selectors come from robot.config.json.
 */
export class ReportPage {
  constructor(
    private readonly page: Page,
    private readonly cfg: RobotFileConfig,
    private readonly logger: Logger,
  ) {}

  /** Clicks the visible element of `selector` whose text matches one of `texts`. */
  private async clickMatching(selector: string, texts: string[]): Promise<boolean> {
    return this.page.evaluate(
      (selector: string, targets: string[]) => {
        const n = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
        const el = Array.from(document.querySelectorAll<HTMLElement>(selector)).find((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && targets.includes(n(e.innerText || e.getAttribute('aria-label') || ''));
        });
        el?.click();
        return !!el;
      },
      selector,
      texts.map(norm),
    );
  }

  async waitForData() {
    const { loadingSelector } = this.cfg.table;
    await settle(this.page, 300);
    if (loadingSelector) {
      await this.page.waitForSelector(loadingSelector, { hidden: true, timeout: this.cfg.timeouts.navigation }).catch(() => undefined);
    }
    await sleep(this.cfg.timeouts.tableSettle);
  }

  /** The SPA shows a spinner after navigation: wait until the report filters are rendered. */
  async ready() {
    const { openSelector } = this.cfg.filters.dateRange;
    await this.page
      .waitForSelector(openSelector, { visible: true, timeout: this.cfg.timeouts.navigation })
      .catch(() => {
        throw new Error(`Report did not finish loading (no date range input after ${this.cfg.timeouts.navigation / 1000}s)`);
      });
    await this.waitForData();
  }

  async setToday() {
    const d = this.cfg.filters.dateRange;
    if (!(await clickFirstVisible(this.page, d.openSelector))) throw new Error('Date range input not found');
    await this.page.waitForSelector(d.presetSelector, { visible: true });
    if (!(await this.clickMatching(d.presetSelector, d.todayTexts))) {
      throw new Error(`Date preset "${d.todayTexts.join('/')}" not found`);
    }
    await sleep(300);
    // The preset may close the panel itself; click Apply only if still visible
    await clickFirstVisible(this.page, d.applySelector);
    await this.waitForData();
    this.logger.info('  date range: today');
  }

  /** Leaves exactly `groups` selected (others are unselected so activities never mix). */
  async setGroups(groups: string[]) {
    const g = this.cfg.filters.groups;
    if (!(await clickFirstVisible(this.page, g.openSelector))) throw new Error('Groups filter not found');
    await this.page.waitForSelector(g.itemSelector, { visible: true });

    const wanted = groups.map(norm);
    const state = await this.page.evaluate(
      (itemSel: string, attr: string, selectedSel: string) =>
        Array.from(document.querySelectorAll<HTMLElement>(itemSel)).map((li) => ({
          label: (li.getAttribute(attr) || li.innerText).trim(),
          selected: !!li.querySelector(selectedSel) || li.getAttribute('aria-selected') === 'true',
        })),
      g.itemSelector,
      g.itemLabelAttribute,
      g.itemSelectedSelector,
    );

    const missing = groups.filter((x) => !state.some((s) => norm(s.label) === norm(x)));
    if (missing.length) throw new Error(`Group(s) not available in Diabolocom: ${missing.join(', ')}`);

    const toToggle = state.filter((s) => s.selected !== wanted.includes(norm(s.label))).map((s) => s.label);
    for (const label of toToggle) {
      await this.page.evaluate(
        (itemSel: string, attr: string, label: string) => {
          const li = Array.from(document.querySelectorAll<HTMLElement>(itemSel)).find(
            (e) => (e.getAttribute(attr) || e.innerText).trim() === label,
          );
          li?.click();
        },
        g.itemSelector,
        g.itemLabelAttribute,
        label,
      );
      await sleep(250);
    }

    if (!(await clickFirstVisible(this.page, g.closeSelector))) await this.page.keyboard.press('Escape');
    await this.waitForData();
    this.logger.info(`  groups: ${groups.join(', ')}`);
  }

  /** Shows every row on one page when the paginator allows it. */
  async showAllRows() {
    const r = this.cfg.table.rowsPerPage;
    if (!(await clickFirstVisible(this.page, r.triggerSelector))) return;
    await sleep(300);
    if (await this.clickMatching(r.optionSelector, r.optionTexts)) await this.waitForData();
    else await this.page.keyboard.press('Escape');
  }

  /** Reads the body rows (footer TOTAL/Average are in tfoot, ignored), following pagination if needed. */
  async readTable(): Promise<RawTable> {
    const t = this.cfg.table;
    await this.page.waitForSelector(t.selector, { visible: true, timeout: this.cfg.timeouts.navigation }).catch(() => {
      throw new Error('Result table not found — update table.selector in robot.config.json');
    });
    await this.showAllRows();

    let headers: string[] = [];
    const rows: string[][] = [];

    for (let pageIndex = 0; pageIndex < t.maxPages; pageIndex++) {
      const chunk = await this.page.evaluate(
        (tableSel: string, headSel: string, rowSel: string, cellSel: string) => {
          const text = (el: Element) => ((el as HTMLElement).innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
          const table = document.querySelector(tableSel);
          if (!table) return { headers: [] as string[], rows: [] as string[][] };
          return {
            headers: Array.from(table.querySelectorAll(headSel)).map(text),
            rows: Array.from(table.querySelectorAll(rowSel))
              .map((r) => Array.from(r.querySelectorAll(cellSel)).map(text))
              .filter((cells) => cells.some(Boolean)),
          };
        },
        t.selector,
        t.headerCellSelector,
        t.rowSelector,
        t.cellSelector,
      );
      if (!headers.length) headers = chunk.headers;
      rows.push(...chunk.rows);

      if (!(await clickFirstVisible(this.page, t.nextPageSelector))) break;
      await this.waitForData();
    }

    const empty = t.emptyTexts.map(norm);
    const realRows = rows.filter((r) => !(r.length === 1 && empty.some((e) => norm(r[0]).includes(e))));
    this.logger.info(`  table: [${headers.join(' | ')}] — ${realRows.length} rows`);
    return { headers, rows: realRows };
  }
}
