/** Invalid value, conflicting flags or missing setting; names the methods and flags involved. */
export class ContenderConfigurationError extends Error {
  /** Flag that triggered the error, e.g. `"--txs-per-second"`. */
  public readonly flag?: string;
  /** Other flags involved (conflicts). */
  public readonly relatedFlags: readonly string[];

  constructor(
    message: string,
    details: { flag?: string; relatedFlags?: readonly string[] } = {},
  ) {
    super(message);
    this.name = "ContenderConfigurationError";
    this.flag = details.flag;
    this.relatedFlags = details.relatedFlags ?? [];
  }
}

/** contender exited with an error, or Docker failed; carries the command and logs. */
export class ContenderRunError extends Error {
  public readonly command: readonly string[];
  /** `undefined` when the container never ran to completion. */
  public readonly exitCode?: number;
  public readonly logs?: string;

  constructor(
    message: string,
    details: {
      command: readonly string[];
      exitCode?: number;
      logs?: string;
      cause?: unknown;
    },
  ) {
    super(message, { cause: details.cause });
    this.name = "ContenderRunError";
    this.command = details.command;
    this.exitCode = details.exitCode;
    this.logs = details.logs;
  }
}
