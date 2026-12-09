import { ElementHandle, Page } from 'puppeteer';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { sleep } from '../core/utils';

/** Reusable, text-based DOM helpers: the Diabolocom UI is matched by visible text where possible. */

const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Clicks the first visible element whose own text equals one of `texts` (case / accent insensitive). */
export async function clickByText(page: Page, texts: string[], opts: { within?: string; exact?: boolean } = {}): Promise<boolean> {
  const targets = texts.map(norm);
  const handle = await page.evaluateHandle(
    (targets: string[], within: string | null, exact: boolean) => {
      const n = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
      const root: ParentNode = (within && document.querySelector(within)) || document;
      const candidates = Array.from(root.querySelectorAll<HTMLElement>('button, a, li, label, span, div, [role="option"], [role="button"], [role="menuitem"]'));
      const visible = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      };
      // Prefer the deepest element (smallest) matching the text
      const matches = candidates.filter((el) => {
        const t = n(el.innerText || el.textContent || '');
        return visible(el) && targets.some((x) => (exact ? t === x : t === x || t.startsWith(x)));
      });
      matches.sort((a, b) => a.innerText.length - b.innerText.length);
      return matches[0] ?? null;
    },
    targets,
    opts.within ?? null,
    opts.exact ?? true,
  );
  const el = handle.asElement() as ElementHandle<Element> | null;
  if (!el) return false;
  await el.click();
  return true;
}

/** Clicks the first visible element matching a CSS selector list. */
export async function clickFirstVisible(page: Page, selector: string): Promise<boolean> {
  if (!selector) return false;
  const handles = await page.$$(selector);
  for (const h of handles) {
    if (await h.isVisible()) {
      await h.click();
      return true;
    }
  }
  return false;
}

export async function typeInto(page: Page, selector: string, value: string, timeout: number) {
  const el = await page.waitForSelector(selector, { visible: true, timeout });
  if (!el) throw new Error(`Input ${selector} not found`);
  await el.click({ count: 3 });
  await el.press('Backspace');
  await el.type(value, { delay: 25 });
}

/** Waits until the network is quiet-ish and the DOM stops changing. */
export async function settle(page: Page, ms: number) {
  try {
    await page.waitForNetworkIdle({ idleTime: 500, timeout: 15000 });
  } catch {
    /* some apps keep a websocket / polling open */
  }
  await sleep(ms);
}

/** Screenshot + HTML dump to help calibrate selectors when something fails. */
export async function dumpDebug(page: Page, dir: string, name: string) {
  mkdirSync(dir, { recursive: true });
  const base = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}_${name.replace(/[^a-z0-9_-]/gi, '_')}`);
  try {
    await page.screenshot({ path: `${base}.png`, fullPage: true });
    writeFileSync(`${base}.html`, await page.content());
  } catch {
    /* page may be closed */
  }
  return base;
}

export { norm };
