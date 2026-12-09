/**
 * Payload contract expected by the lbh-aux API (POST /api/robot/extractions).
 * Kept local on purpose: the robot is deployed alone on its own server.
 */
export interface IngestBreakEntry {
  label: string;
  seconds: number;
}

export interface IngestAgentRow {
  name: string;
  login?: string | null;
  connectedSeconds: number;
  breaks: IngestBreakEntry[];
  extra?: Record<string, string>;
}

export interface IngestActivityBlock {
  activityCode: string;
  groups: string[];
  agents: IngestAgentRow[];
  error?: string | null;
}

export interface IngestExtractionPayload {
  runId: string;
  reportDate: string;
  startedAt: string;
  finishedAt: string;
  robotHost?: string;
  activities: IngestActivityBlock[];
}

export interface IngestFailurePayload {
  runId: string;
  reportDate: string;
  startedAt: string;
  finishedAt: string;
  robotHost?: string;
  error: string;
}

export interface RobotActivityConfig {
  code: string;
  name: string;
  groups: string[];
}
