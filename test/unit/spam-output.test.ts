import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parseSpamOutput } from "../../src/index.ts";

const FIXTURE = readFileSync(
  new URL("../fixtures/spam-output.txt", import.meta.url),
  "utf8",
);

describe("parseSpamOutput", () => {
  it("strips ANSI colours from the logs", () => {
    const output = parseSpamOutput(FIXTURE);
    assert.ok(!output.logs.includes("\u001b["));
    assert.match(output.logs, /INFO done\. run_id: 1/);
  });

  it("reads the run id and the --report-interval progress lines", () => {
    const output = parseSpamOutput(FIXTURE);
    assert.equal(output.runId, 1);
    assert.equal(output.progress.length, 4);
    assert.deepEqual(output.progress[0], {
      elapsedSeconds: 1,
      txsSent: 0,
      txsConfirmed: 0,
      txsFailed: 0,
      currentTps: 0,
    });
  });

  it("summarises the last progress report", () => {
    const output = parseSpamOutput(FIXTURE);
    assert.equal(output.txsSent, 39);
    assert.equal(output.txsConfirmed, 39);
    assert.equal(output.txsFailed, 0);
  });

  it("returns zeros when contender reported no progress", () => {
    const output = parseSpamOutput("Error: invalid arg(s)\n");
    assert.equal(output.runId, undefined);
    assert.deepEqual(output.progress, []);
    assert.equal(output.txsSent, 0);
    assert.equal(output.txsConfirmed, 0);
    assert.equal(output.txsFailed, 0);
  });

  it("skips malformed progress lines", () => {
    const output = parseSpamOutput(
      'INFO spam_progress{run_id=2}: {"elapsed_s":1,\n' +
        'INFO spam_progress{run_id=2}: {"elapsed_s":"x"}\n' +
        'INFO spam_progress{run_id=2}: {"elapsed_s":2,"txs_sent":5,"txs_confirmed":4,"txs_failed":1,"current_tps":2.5}\n',
    );
    assert.equal(output.progress.length, 1);
    assert.equal(output.runId, 2);
    assert.equal(output.txsFailed, 1);
  });
});
