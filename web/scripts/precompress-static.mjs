/**
 * Precompress immutable static assets with Brotli after `next build`.
 *
 * The production server compresses responses with gzip at runtime, which is
 * both less dense than Brotli and paid on every request. Pre-generating .br
 * siblings at build time lets the server hand browsers ~15-20% fewer bytes
 * for the JS/CSS on the boot critical path at zero runtime CPU cost.
 * Serving is handled by server-compressed.cjs, which falls back to the
 * regular runtime-gzip path whenever a sibling is missing.
 */

import { brotliCompressSync, constants } from "node:zlib";
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Worker,
  isMainThread,
  workerData,
  parentPort,
} from "node:worker_threads";
import { cpus } from "node:os";

const COMPRESS_EXTENSIONS = [".js", ".css"];
// Below this size the gzip/brotli difference is a handful of bytes and the
// sibling only adds inodes to the image.
const MIN_SIZE_BYTES = 1024;

/**
 * @param {string} dir
 * @param {string[]} out
 * @returns {string[]}
 */
function collectFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(path, out);
    else if (
      COMPRESS_EXTENSIONS.some((ext) => entry.name.endsWith(ext)) &&
      statSync(path).size >= MIN_SIZE_BYTES
    )
      out.push(path);
  }
  return out;
}

/**
 * @param {string} path
 */
function compressFile(path) {
  const source = readFileSync(path);
  const compressed = brotliCompressSync(source, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_SIZE_HINT]: source.length,
    },
  });
  // Only keep siblings that actually save bytes.
  if (compressed.length < source.length) {
    writeFileSync(`${path}.br`, compressed);
  }
}

if (isMainThread) {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const staticDir = join(scriptDir, "..", ".next", "static");
  const files = collectFiles(staticDir, []);
  const started = Date.now();

  const workerCount = Math.min(cpus().length, 4);
  /** @type {string[][]} */
  const buckets = Array.from({ length: workerCount }, () => []);
  files.forEach((file, i) => buckets[i % workerCount].push(file));

  let done = 0;
  await Promise.all(
    buckets
      .filter((bucket) => bucket.length > 0)
      .map(
        (bucket) =>
          /** @type {Promise<void>} */ (
            new Promise((resolve, reject) => {
              const worker = new Worker(fileURLToPath(import.meta.url), {
                workerData: bucket,
              });
              worker.on("message", (n) => {
                done += Number(n);
              });
              worker.on("error", reject);
              worker.on("exit", (code) =>
                code === 0
                  ? resolve(undefined)
                  : reject(new Error(`precompress worker exited with ${code}`)),
              );
            })
          ),
      ),
  );

  console.log(
    `precompress-static: ${done}/${files.length} assets brotli-compressed in ${Math.round((Date.now() - started) / 1000)}s`,
  );
} else {
  const bucket = /** @type {string[]} */ (workerData);
  let count = 0;
  for (const file of bucket) {
    compressFile(file);
    count += 1;
  }
  parentPort?.postMessage(count);
  process.exit(0);
}
