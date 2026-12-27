/** One `--report-interval` progress report. */
export interface SpamProgress {
  readonly elapsedSeconds: number;
  readonly txsSent: number;
  readonly txsConfirmed: number;
  readonly txsFailed: number;
  readonly currentTps: number;
}

/** What a `contender spam` run printed. Totals come from the last progress report. */
export interface SpamOutput {
  /** Container output without ANSI colours. */
  readonly logs: string;
  /** contender's run id (`contender report` / database). */
  readonly runId?: number;
  readonly progress: readonly SpamProgress[];
  readonly txsSent: number;
  readonly txsConfirmed: number;
  readonly txsFailed: number;
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
const PROGRESS = /spam_progress\{run_id=(\d+)\}:\s*(\{.*\})\s*$/;
const RUN_ID = /\brun_id[=:]\s*(\d+)/;

/** Container output without ANSI colours. */
export function stripAnsi(raw: string): string {
  return raw.replace(ANSI, "");
}

/** Parses contender's output (logs and `--report-interval` JSON lines). */
export function parseSpamOutput(raw: string): SpamOutput {
  const logs = stripAnsi(raw);
  const progress: SpamProgress[] = [];
  let runId: number | undefined;
  for (const line of logs.split("\n")) {
    const match = PROGRESS.exec(line);
    if (match) {
      runId ??= Number(match[1]);
      const report = toProgress(match[2]);
      if (report) progress.push(report);
      continue;
    }
    const id = RUN_ID.exec(line);
    if (id) runId ??= Number(id[1]);
  }
  const last = progress.at(-1);
  return {
    logs,
    runId,
    progress,
    txsSent: last?.txsSent ?? 0,
    txsConfirmed: last?.txsConfirmed ?? 0,
    txsFailed: last?.txsFailed ?? 0,
  };
}

function toProgress(json: string): SpamProgress | undefined {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const fields = [
    "elapsed_s",
    "txs_sent",
    "txs_confirmed",
    "txs_failed",
    "current_tps",
  ];
  if (!fields.every((field) => typeof record[field] === "number")) {
    return undefined;
  }
  const n = (field: string) => record[field] as number;
  return {
    elapsedSeconds: n("elapsed_s"),
    txsSent: n("txs_sent"),
    txsConfirmed: n("txs_confirmed"),
    txsFailed: n("txs_failed"),
    currentTps: n("current_tps"),
  };
}
