import { IngestExtractionPayload, IngestFailurePayload, RobotActivityConfig } from '../contracts';
import { RobotEnv } from './config';
import { errorMessage, retry } from './utils';
import { Logger } from './logger';

/** HTTP client to the lbh-aux API (the robot runs on another server). */
export class ApiClient {
  constructor(
    private readonly env: RobotEnv,
    private readonly logger: Logger,
    private readonly attempts: number,
  ) {}

  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    return retry(
      `${method} ${path}`,
      this.attempts,
      async () => {
        const res = await fetch(`${this.env.apiBaseUrl}${path}`, {
          method,
          headers: { 'content-type': 'application/json', 'x-robot-key': this.env.robotApiKey },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(120_000),
        });
        const text = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 500)}`);
        return (text ? JSON.parse(text) : {}) as T;
      },
      (e, attempt) => this.logger.warn(`API ${method} ${this.env.apiBaseUrl}${path} attempt ${attempt} failed: ${errorMessage(e)}`),
    );
  }

  async activities(): Promise<RobotActivityConfig[]> {
    const res = await this.request<{ activities: RobotActivityConfig[] }>('GET', '/robot/config');
    return res.activities;
  }

  sendExtraction(payload: IngestExtractionPayload) {
    return this.request<{ extractionId: string; agents: number; newAlerts: number }>('POST', '/robot/extractions', payload);
  }

  sendFailure(payload: IngestFailurePayload) {
    return this.request('POST', '/robot/failures', payload);
  }
}
