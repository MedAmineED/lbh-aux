import 'dotenv/config';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { RobotActivityConfig } from '../contracts';

export interface ReportBreaksConfig {
  url: string;
  /** Internal report endpoint (same data as the CSV export). */
  apiPath: string;
  layout: 'auto' | 'wide' | 'long';
  agentColumn: string[];
  breakNameColumn: string[];
  durationColumn: string[];
  ignoreColumns: string[];
}

export interface ReportOccupationConfig {
  url: string;
  apiPath: string;
  agentColumn: string[];
  connectedColumn: string[];
  loginColumn: string[];
}

export interface RobotFileConfig {
  baseUrl: string;
  timeouts: { navigation: number; element: number; tableSettle: number };
  retries: { perActivity: number; api: number };
  login: {
    url: string;
    usernameSelector: string;
    passwordSelector: string;
    submitSelector: string;
    /** Language <select> of the login form; reports labels depend on it. */
    languageSelector: string;
    language: string;
    /** Small authenticated API endpoint: answers OK only with a valid session (more reliable than URLs in the SPA). */
    sessionCheckApiPath: string;
    /** How long to wait for the session after submitting the credentials. */
    signInWaitSeconds: number;
    /** Visible window only: how long a person has to finish a sign-in (reCAPTCHA challenge, wrong password…). */
    manualLoginTimeoutMinutes: number;
  };
  reports: { breaks: ReportBreaksConfig; occupation: ReportOccupationConfig };
  filters: {
    dateRange: { openSelector: string; presetSelector: string; todayTexts: string[]; applySelector: string };
    groups: {
      openSelector: string;
      itemSelector: string;
      itemLabelAttribute: string;
      itemSelectedSelector: string;
      filterSelector: string;
      closeSelector: string;
    };
  };
  table: {
    selector: string;
    headerCellSelector: string;
    rowSelector: string;
    cellSelector: string;
    loadingSelector: string;
    rowsPerPage: { triggerSelector: string; optionSelector: string; optionTexts: string[] };
    nextPageSelector: string;
    maxPages: number;
    emptyTexts: string[];
  };
  fallbackActivities: RobotActivityConfig[];
}

export interface RobotEnv {
  apiBaseUrl: string;
  robotApiKey: string;
  username: string;
  password: string;
  timezone: string;
  headless: boolean;
  chromePath?: string;
  profileDir: string;
  logDir: string;
  debugDir: string;
}

export interface CliFlags {
  dryRun: boolean;
  inspect: boolean;
  headful: boolean;
  /** Opens a visible browser to log in manually once; the session is kept in BROWSER_PROFILE_DIR. */
  login: boolean;
  only?: string[];
}

const ROOT = resolve(__dirname, '..', '..');
export const fromRoot = (p: string) => resolve(ROOT, p);

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name} (see robot/.env.example)`);
  return value;
}

export function loadEnv(): RobotEnv {
  return {
    apiBaseUrl: required('API_BASE_URL').replace(/\/$/, ''),
    robotApiKey: required('ROBOT_API_KEY'),
    username: process.env.DIABOLOCOM_USERNAME ?? '',
    password: process.env.DIABOLOCOM_PASSWORD ?? '',
    timezone: process.env.REPORT_TIMEZONE ?? 'Europe/Paris',
    headless: (process.env.HEADLESS ?? 'true') !== 'false',
    chromePath: process.env.CHROME_PATH || undefined,
    profileDir: fromRoot(process.env.BROWSER_PROFILE_DIR ?? '.browser-profile'),
    logDir: fromRoot(process.env.LOG_DIR ?? 'logs'),
    debugDir: fromRoot(process.env.DEBUG_DIR ?? 'debug'),
  };
}

export function loadFileConfig(): RobotFileConfig {
  const file = fromRoot(process.env.ROBOT_CONFIG_FILE ?? 'config/robot.config.json');
  return JSON.parse(readFileSync(file, 'utf8')) as RobotFileConfig;
}

export function parseFlags(argv = process.argv.slice(2)): CliFlags {
  const onlyArg = argv.find((a) => a.startsWith('--only='));
  return {
    dryRun: argv.includes('--dry-run'),
    inspect: argv.includes('--inspect'),
    headful: argv.includes('--headful') || argv.includes('--login'),
    login: argv.includes('--login'),
    only: onlyArg ? onlyArg.slice('--only='.length).split(',') : undefined,
  };
}
