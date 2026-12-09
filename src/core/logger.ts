import { appendFileSync, mkdirSync } from 'fs';
import { join } from 'path';

type Level = 'INFO' | 'WARN' | 'ERROR' | 'DEBUG';

/** Console + daily log file (one file per day in LOG_DIR). */
export class Logger {
  constructor(
    private readonly dir: string,
    private readonly runId: string,
  ) {
    mkdirSync(dir, { recursive: true });
  }

  private write(level: Level, message: string) {
    const line = `${new Date().toISOString()} [${level}] [${this.runId}] ${message}`;
    (level === 'ERROR' ? console.error : console.log)(line);
    appendFileSync(join(this.dir, `robot-${new Date().toISOString().slice(0, 10)}.log`), line + '\n');
  }

  info(m: string) {
    this.write('INFO', m);
  }
  warn(m: string) {
    this.write('WARN', m);
  }
  error(m: string) {
    this.write('ERROR', m);
  }
  debug(m: string) {
    if (process.env.ROBOT_DEBUG === 'true') this.write('DEBUG', m);
  }
}
