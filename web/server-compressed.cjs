/**
 * Production front server that serves Brotli-precompressed static assets.
 *
 * The standalone Next server compresses responses with gzip at runtime and
 * cannot serve precompressed siblings. This wrapper owns the public port:
 * requests for immutable `/_next/static/*` assets that have a `.br` sibling
 * (created by scripts/precompress-static.mjs) and a client that accepts
 * Brotli are answered straight from disk; everything else is piped
 * unchanged to the standalone server on a loopback port, preserving
 * streaming responses.
 *
 * Run it where `server.js` (the generated standalone entry) would be run;
 * it starts that entry itself on an internal port.
 */

const http = require("http");
const { createReadStream, statSync } = require("fs");
const path = require("path");

const publicPort = parseInt(process.env.PORT ?? "", 10) || 3000;
const hostname = process.env.HOSTNAME || "0.0.0.0";
const internalPort =
  parseInt(process.env.NEXT_INTERNAL_PORT ?? "", 10) || 3999;

const staticRoot = path.join(__dirname, ".next", "static");
const STATIC_PREFIX = "/_next/static/";

/** @type {Record<string, string>} */
const CONTENT_TYPES = {
  ".js": "application/javascript; charset=UTF-8",
  ".css": "text/css; charset=UTF-8",
};

// Start the generated standalone server on the loopback-only internal port.
// It reads PORT/HOSTNAME synchronously at require time.
process.env.PORT = String(internalPort);
process.env.HOSTNAME = "127.0.0.1";
require(path.join(__dirname, "server.js"));
process.env.PORT = String(publicPort);
process.env.HOSTNAME = hostname;

const agent = new http.Agent({ keepAlive: true, maxSockets: 256 });

/**
 * @param {import("http").IncomingMessage} req
 * @param {import("http").ServerResponse} res
 * @returns {boolean} whether the request was answered from a .br sibling
 */
function tryServePrecompressed(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const acceptEncoding = req.headers["accept-encoding"];
  if (typeof acceptEncoding !== "string" || !/\bbr\b/.test(acceptEncoding))
    return false;

  let pathname;
  try {
    pathname = decodeURIComponent((req.url ?? "").split("?")[0]);
  } catch {
    return false;
  }
  if (!pathname.startsWith(STATIC_PREFIX)) return false;

  const contentType = CONTENT_TYPES[path.extname(pathname)];
  if (!contentType) return false;

  const relative = path.normalize(pathname.slice(STATIC_PREFIX.length));
  if (relative.startsWith("..") || path.isAbsolute(relative)) return false;

  const filePath = path.join(staticRoot, `${relative}.br`);
  let size;
  try {
    size = statSync(filePath).size;
  } catch {
    return false;
  }

  res.writeHead(200, {
    "content-type": contentType,
    "content-encoding": "br",
    "content-length": size,
    vary: "Accept-Encoding",
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
  });
  if (req.method === "HEAD") {
    res.end();
    return true;
  }
  createReadStream(filePath).pipe(res);
  return true;
}

/**
 * @param {import("http").IncomingMessage} req
 * @param {import("http").ServerResponse} res
 */
function proxy(req, res) {
  const upstream = http.request(
    {
      host: "127.0.0.1",
      port: internalPort,
      method: req.method,
      path: req.url,
      headers: req.headers,
      agent,
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    },
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
  if (!tryServePrecompressed(req, res)) proxy(req, res);
});

const keepAliveTimeout = parseInt(process.env.KEEP_ALIVE_TIMEOUT ?? "", 10);
if (Number.isFinite(keepAliveTimeout) && keepAliveTimeout >= 0) {
  server.keepAliveTimeout = keepAliveTimeout;
}

server.listen(publicPort, hostname, () => {
  console.log(
    `compressed front server listening on ${hostname}:${publicPort} (next on 127.0.0.1:${internalPort})`,
  );
});
