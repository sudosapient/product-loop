// Runs the protocol suite as parallel shards. Every shard is its own process with
// its own temporary Git repositories, so tests in different shards share no state.
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";

const suite = fileURLToPath(new URL("./validate_run_state.test.mjs", import.meta.url));
const requested = process.env.PROTOCOL_SHARDS ?? String(Math.min(8, availableParallelism()));
if (!/^[1-9]\d*$/.test(requested)) {
  console.error(`PROTOCOL_SHARDS must be a positive integer, got "${requested}"`);
  process.exit(2);
}
const total = Number(requested);

function runShard(index) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [suite], {
      env: { ...process.env, PROTOCOL_SHARD: `${index}/${total}` },
      stdio: ["ignore", "pipe", "pipe"]
    });
    const output = [];
    child.stdout.on("data", (chunk) => output.push(chunk));
    child.stderr.on("data", (chunk) => output.push(chunk));
    child.on("error", (error) => output.push(Buffer.from(`${error.stack}\n`)));
    child.on("close", (code) => {
      // Print each shard as one block so parallel output does not interleave.
      process.stdout.write(`\n# protocol shard ${index}/${total}\n${Buffer.concat(output)}`);
      resolve(code === 0);
    });
  });
}

const results = await Promise.all(Array.from({ length: total }, (_, index) => runShard(index + 1)));
const failed = results.flatMap((passed, index) => (passed ? [] : [index + 1]));
if (failed.length > 0) {
  console.error(`\nProtocol shards failed: ${failed.join(", ")} of ${total}`);
  process.exitCode = 1;
}
