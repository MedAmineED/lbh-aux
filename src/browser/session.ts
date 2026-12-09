import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import puppeteer, { Browser, Page } from 'puppeteer';
import { RobotEnv, RobotFileConfig } from '../core/config';
import { Logger } from '../core/logger';
import { typeInto, settle } from './dom';
import { sleep } from '../core/utils';

export class SessionExpiredError extends Error {}

/**
 * Browser + Diabolocom session.
 *
 * The session cookies live in a persistent profile (BROWSER_PROFILE_DIR) so most runs skip the login.
 * When a login is needed the robot submits the .env credentials, then checks the session with a small
 * authenticated API call. If the sign-in does not complete (reCAPTCHA challenge, wrong password…),
 * a visible window waits for a person to finish it; an unattended (headless) run stops with an error.
 * The robot never tries to solve a CAPTCHA.
 */
export class BrowserSession {
  private browser!: Browser;
  page!: Page;

  constructor(
    private readonly env: RobotEnv,
    private readonly cfg: RobotFileConfig,
    private readonly logger: Logger,
    private readonly headful: boolean,
  ) {}

  /** True when the browser window is shown (HEADLESS=false or --headful / --login). */
  private get visible() {
    return this.headful || !this.env.headless;
  }

  async open() {
    markCleanExit(this.env.profileDir);
    this.browser = await puppeteer.launch({
      headless: !this.visible,
      executablePath: this.env.chromePath,
      userDataDir: this.env.profileDir,
      defaultViewport: this.visible ? null : { width: 1600, height: 1000 },
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check', '--hide-crash-restore-bubble'],
    });
    this.page = (await this.browser.pages())[0] ?? (await this.browser.newPage());
    this.page.setDefaultTimeout(this.cfg.timeouts.element);
    this.page.setDefaultNavigationTimeout(this.cfg.timeouts.navigation);
    return this.page;
  }

  /** Asks Diabolocom's API whether the session is valid (the SPA URL alone is unreliable). */
  async isSignedIn(): Promise<boolean> {
    if (!this.page.url().startsWith(this.cfg.baseUrl)) return false; // fetch must run on the Diabolocom origin
    const url = new URL(this.cfg.login.sessionCheckApiPath, this.cfg.baseUrl).href;
    return this.page
      .evaluate(async (u) => {
        try {
          return (await fetch(u, { credentials: 'include' })).ok;
        } catch {
          return false;
        }
      }, url)
      .catch(() => false);
  }

  /** Opens a report URL, signing in first when the session is missing. */
  async goto(url: string) {
    await this.page.goto(url, { waitUntil: 'networkidle2' });
    if (await this.isSignedIn()) return;

    this.logger.info('Not signed in to Diabolocom');
    await this.signIn();
    await this.page.goto(url, { waitUntil: 'networkidle2' });
    if (!(await this.isSignedIn())) throw new SessionExpiredError(`Still not signed in (url: ${this.page.url()})`);
  }

  /** `npm run login`: makes sure a session exists (credentials, or by hand in the window). */
  async manualLogin() {
    await this.signIn();
  }

  private async signIn() {
    const { login } = this.cfg;
    await this.page.goto(login.url, { waitUntil: 'domcontentloaded' });
    if ((await this.waitForLoginState()) === 'signed-in') {
      this.logger.info('Existing session reused');
      return;
    }

    if (this.env.username && this.env.password) {
      this.logger.info('Signing in with the .env credentials');
      await typeInto(this.page, login.usernameSelector, this.env.username, this.cfg.timeouts.element);
      await typeInto(this.page, login.passwordSelector, this.env.password, this.cfg.timeouts.element);
      await this.fillLanguage();
      await this.page.click(login.submitSelector);
      if (await this.waitSignedIn(login.signInWaitSeconds * 1000)) {
        await settle(this.page, 1000);
        this.logger.info('Signed in');
        return;
      }
      this.logger.warn('Sign-in not completed (reCAPTCHA challenge or wrong credentials?)');
    } else {
      this.logger.warn('DIABOLOCOM_USERNAME / DIABOLOCOM_PASSWORD not set');
    }

    if (!this.visible) {
      throw new SessionExpiredError(
        `Diabolocom sign-in failed and nobody is at the window (stopped at ${this.page.url()}) — check the credentials or run "npm run login"`,
      );
    }
    this.logger.info(`Finish the sign-in in the browser window (waiting up to ${login.manualLoginTimeoutMinutes} min)…`);
    if (!(await this.waitSignedIn(login.manualLoginTimeoutMinutes * 60_000))) throw new SessionExpiredError('Manual sign-in timed out');
    await settle(this.page, 1500);
    this.logger.info('Signed in — session saved in the browser profile');
  }

  /** With a saved session the app redirects away while loading: wait for either the session or the form. */
  private async waitForLoginState(): Promise<'signed-in' | 'login-form'> {
    const deadline = Date.now() + this.cfg.timeouts.navigation;
    while (Date.now() < deadline) {
      if (await this.isSignedIn()) return 'signed-in';
      if (await this.page.$(this.cfg.login.usernameSelector).catch(() => null)) return 'login-form';
      await sleep(500);
    }
    throw new SessionExpiredError(`Diabolocom showed neither its login form nor a session (at ${this.page.url()})`);
  }

  /** Polls the session check; survives the navigations a sign-in causes. */
  private async waitSignedIn(timeoutMs: number) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await this.isSignedIn()) return true;
      await sleep(1000);
    }
    return false;
  }

  private async fillLanguage() {
    const { languageSelector, language } = this.cfg.login;
    if (languageSelector && language) await this.page.select(languageSelector, language).catch(() => undefined);
  }

  /** Closes tabs first so Chrome writes the session cookies before the process stops. */
  async close() {
    if (!this.browser) return;
    for (const p of await this.browser.pages().catch(() => [] as Page[])) await p.close().catch(() => undefined);
    await this.browser.close().catch(() => undefined);
  }
}

/**
 * Puppeteer stops Chrome before it records a clean shutdown, so the next launch shows
 * "Chrome didn't shut down correctly" and may drop the session. Reset the flag.
 */
function markCleanExit(profileDir: string) {
  const file = join(profileDir, 'Default', 'Preferences');
  try {
    const prefs = JSON.parse(readFileSync(file, 'utf8'));
    if (prefs.profile?.exit_type === 'Normal') return;
    prefs.profile = { ...prefs.profile, exit_type: 'Normal', exited_cleanly: true };
    writeFileSync(file, JSON.stringify(prefs));
  } catch {
    /* first run: no profile yet */
  }
}
