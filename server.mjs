import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, 'dist');
const PLAND_BIN = process.env.PLAND_BIN || path.resolve(__dirname, '../plan-core/bin/pland');
const CHAIN_HOME = process.env.CHAIN_HOME || path.resolve(__dirname, '../plan-core/testnet_data');
const CHAIN_ID = process.env.CHAIN_ID || 'plancoin-2-test-1';
const RPC_URL = process.env.RPC_URL || 'http://127.0.0.1:26657';
const RPC_TCP = process.env.RPC_TCP || RPC_URL.replace(/^http:\/\//, 'tcp://');
const REST_URL = process.env.REST_URL || 'http://127.0.0.1:1317';
const FARM_URL = process.env.FARM_URL || 'http://127.0.0.1:3099';
const FAUCET_KEY = process.env.FAUCET_KEY || 'testnet_faucet';
const PORT = Number(process.env.PORT || 3089);
const HOST = process.env.HOST || '127.0.0.1';

const BECH32_PLAN_RE = /^plan1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/;
const MAX_PROXY_BODY = 1024 * 1024; // 1 MB
const CACHE_TTL_MS = 4500;
const FAUCET_MAX_DAILY = Number(process.env.FAUCET_MAX_DAILY || 150);
const FAUCET_ADDR_COOLDOWN_MS = 20_000;
const FAUCET_IP_COOLDOWN_MS = 5_000;
const FAUCET_IP_HOURLY_MAX = Number(process.env.FAUCET_IP_HOURLY_MAX || 15);
const FAUCET_CHAIN_SPACING_MS = 5_600;
const HOUR_MS = 3_600_000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.zip': 'application/zip',
};

// Public read-only & broadcast RPC endpoints (excludes /net_info, /genesis, /dump_consensus_state, etc.)
const ALLOWED_RPC_PREFIXES = [
  '/status', '/health', '/block', '/blockchain', '/block_results',
  '/tx', '/tx_search', '/abci_query', '/abci_info',
  '/broadcast_tx_sync', '/broadcast_tx_async', '/broadcast_tx_commit',
  '/validators', '/commit', '/consensus_params',
  '/num_unconfirmed_txs', '/unconfirmed_txs',
];

const ttlCache = new Map();
const inFlightCache = new Map();

async function cached(key, ttlMs, fn) {
  const now = Date.now();
  const hit = ttlCache.get(key);
  if (hit && now < hit.exp) return hit.val;
  if (inFlightCache.has(key)) return inFlightCache.get(key);
  const p = (async () => {
    try {
      const val = await fn();
      ttlCache.set(key, { val, exp: Date.now() + ttlMs });
      return val;
    } finally {
      inFlightCache.delete(key);
    }
  })();
  inFlightCache.set(key, p);
  return p;
}

const faucetAddrCooldown = new Map();
const faucetIpLast = new Map();
const faucetIpHourly = new Map();
let faucetDayKey = new Date().toISOString().slice(0, 10);
let faucetDailyCount = 0;
let faucetQueue = Promise.resolve();
let lastFaucetBroadcastAt = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Periodic cleanup to prevent memory leaks
setInterval(() => {
  const now = Date.now();
  for (const [k, t] of faucetAddrCooldown) if (now - t > FAUCET_ADDR_COOLDOWN_MS * 3) faucetAddrCooldown.delete(k);
  for (const [k, t] of faucetIpLast) if (now - t > HOUR_MS) faucetIpLast.delete(k);
  for (const [k, arr] of faucetIpHourly) {
    const kept = arr.filter((t) => now - t < HOUR_MS);
    if (kept.length) faucetIpHourly.set(k, kept);
    else faucetIpHourly.delete(k);
  }
  for (const [k, v] of ttlCache) if (now >= v.exp + 30_000) ttlCache.delete(k);
}, 5 * 60_000).unref();

function getClientIp(req) {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function sendJson(res, status, data) {
  if (res.headersSent) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
}

async function fetchJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.json();
}

async function runPlandQuery(args) {
  const { stdout } = await execFileAsync(
    PLAND_BIN,
    ['query', ...args, '--node', RPC_TCP, '-o', 'json'],
    { timeout: 8000 }
  );
  return JSON.parse(stdout);
}

async function getOverviewData() {
  return cached('overview', CACHE_TTL_MS, async () => {
    const [statusData, supplyData, valData, mintInflation] = await Promise.all([
      fetchJson(`${RPC_URL}/status`),
      fetchJson(`${REST_URL}/cosmos/bank/v1beta1/supply/by_denom?denom=uplan`).catch(() => null),
      fetchJson(`${REST_URL}/cosmos/staking/v1beta1/validators?status=BOND_STATUS_BONDED`).catch(() => null),
      fetchJson(`${REST_URL}/cosmos/mint/v1beta1/inflation`).catch(() => ({ inflation: '0.135000000000000000' })),
    ]);

    let totalSupplyUplan = supplyData?.amount?.amount || '0';
    if (totalSupplyUplan === '0') {
      const cliSup = await runPlandQuery(['bank', 'total']);
      const found = (cliSup.supply || []).find((c) => c.denom === 'uplan');
      totalSupplyUplan = found?.amount || '0';
    }

    let rawVals = valData?.validators;
    if (!rawVals) {
      const cliVals = await runPlandQuery(['staking', 'validators']).catch(() => ({ validators: [] }));
      rawVals = cliVals.validators || [];
    }

    const height = Number(statusData.result.sync_info.latest_block_height || 0);
    const minH = Math.max(1, height - 8);
    const bc = await fetchJson(`${RPC_URL}/blockchain?minHeight=${minH}&maxHeight=${height}`).catch(() => ({ result: { block_metas: [] } }));
    const blocks = (bc.result?.block_metas || []).map((b) => ({
      height: Number(b.header.height),
      time: b.header.time,
      numTxs: Number(b.num_txs || 0),
      hash: b.block_id?.hash || '',
    }));

    const validators = rawVals.map((v) => ({
      operatorAddress: v.operator_address,
      moniker: v.description?.moniker || 'Validator',
      tokens: v.tokens || '0',
      commission: v.commission?.commission_rates?.rate || v.commission?.rate || '0.05',
      status: v.status,
      jailed: Boolean(v.jailed),
    }));

    const bondedUplan = validators.reduce((s, v) => s + Number(v.tokens || 0), 0);
    const supNum = Math.max(1, Number(totalSupplyUplan || 1));
    const inf = Number(mintInflation?.inflation || 0.135);
    const bondedRatio = Math.max(0.1, bondedUplan / supNum);
    const tier1AprPct = (inf / bondedRatio) * 0.98 * 100;

    return {
      chainId: statusData.result.node_info.network,
      height,
      blockTimeSec: 5,
      latestBlockTime: statusData.result.sync_info.latest_block_time,
      totalSupplyUplan,
      bondedUplan: String(Math.round(bondedUplan)),
      tier1AprPct: Number(tier1AprPct.toFixed(2)),
      tier1MonthlyPct: Number((tier1AprPct / 12).toFixed(2)),
      activeValidators: validators.length,
      validators,
      blocks,
    };
  });
}

async function handleOverview(res) {
  try {
    sendJson(res, 200, await getOverviewData());
  } catch (err) {
    sendJson(res, 502, { error: String(err.message || err) });
  }
}

async function getClaimStatusCached() {
  return cached('claim_status', CACHE_TTL_MS, () => runPlandQuery(['claim', 'status']));
}

async function getLockVaultStatusCached() {
  return cached('lockvault_status', CACHE_TTL_MS, () => runPlandQuery(['lockvault', 'status']));
}

async function handleClaimStatus(urlObj, res) {
  try {
    const status = await getClaimStatusCached();
    const addr = (urlObj.searchParams.get('address') || '').trim();
    let allocation = null;
    if (BECH32_PLAN_RE.test(addr)) {
      allocation = await cached(`claim_alloc:${addr}`, CACHE_TTL_MS, () =>
        runPlandQuery(['claim', 'allocation', addr]).catch(() => null)
      );
    }
    sendJson(res, 200, { status, allocation });
  } catch (err) {
    sendJson(res, 502, { error: String(err.message || err) });
  }
}

async function handleLockVaultStatus(urlObj, res) {
  try {
    const pool = await getLockVaultStatusCached();
    const addr = (urlObj.searchParams.get('address') || '').trim();
    let locks = [];
    if (BECH32_PLAN_RE.test(addr)) {
      const lr = await cached(`lock_owner:${addr}`, CACHE_TTL_MS, () =>
        runPlandQuery(['lockvault', 'locks', addr]).catch(() => ({ locks: [] }))
      );
      locks = lr.locks || [];
    }
    sendJson(res, 200, { pool, locks });
  } catch (err) {
    sendJson(res, 502, { error: String(err.message || err) });
  }
}

async function handleReinvestStatus(urlObj, res) {
  const addr = (urlObj.searchParams.get('address') || '').trim();
  const fallback = {
    last_reinvest_time: 0,
    next_available_time: 0,
    cooldown_seconds: 43200,
    is_exempt_operator: false,
  };
  if (!BECH32_PLAN_RE.test(addr)) {
    return sendJson(res, 200, fallback);
  }
  try {
    const data = await cached(`tier1_reinvest:${addr}`, CACHE_TTL_MS, () =>
      runPlandQuery(['lockvault', 'tier1-cooldown', addr]).catch(() => fallback)
    );
    return sendJson(res, 200, {
      last_reinvest_time: Number(data?.last_reinvest_time || 0),
      next_available_time: Number(data?.next_available_time || 0),
      cooldown_seconds: Number(data?.cooldown_seconds || 43200),
      is_exempt_operator: Boolean(data?.is_exempt_operator),
    });
  } catch {
    return sendJson(res, 200, fallback);
  }
}

async function handleGovProposals(res) {
  try {
    const proposals = await cached('gov_proposals', CACHE_TTL_MS, async () => {
      const data = await fetchJson(`${REST_URL}/cosmos/gov/v1/proposals?pagination.reverse=true`).catch(async () =>
        runPlandQuery(['gov', 'proposals']).catch(() => ({ proposals: [] }))
      );
      return data.proposals || [];
    });
    sendJson(res, 200, { proposals });
  } catch {
    sendJson(res, 200, { proposals: [] });
  }
}

async function handleSupply(pathOnly, res) {
  try {
    const data = await cached('supply_metrics', CACHE_TTL_MS, async () => {
      const [sup, clm, lck] = await Promise.all([
        runPlandQuery(['bank', 'total']),
        getClaimStatusCached(),
        getLockVaultStatusCached(),
      ]);
      const found = (sup.supply || []).find((c) => c.denom === 'uplan');
      if (!found?.amount) throw new Error('uplan total supply unavailable');
      const totU = BigInt(found.amount);
      const clmU = BigInt(clm.vault_liquid_uplan || '0') + BigInt(clm.vault_staked_uplan || '0');
      const lckU = BigInt(lck.vault_liquid_uplan || '0') + BigInt(lck.vault_staked_uplan || '0');
      const circU = totU > clmU + lckU ? totU - clmU - lckU : 0n;
      return {
        total: (Number(totU) / 1e6).toFixed(6),
        circulating: (Number(circU) / 1e6).toFixed(6),
      };
    });
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=4',
      'Access-Control-Allow-Origin': '*',
    });
    return res.end(pathOnly === '/api/supply/total' ? data.total : data.circulating);
  } catch (err) {
    // Fail closed with 503 so CoinGecko never indexes inflated circulating supply!
    return sendJson(res, 503, { error: 'Supply data temporarily unavailable', detail: String(err.message || err) });
  }
}

async function handleFaucet(req, res) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 4096) return sendJson(res, 413, { error: 'Payload too large' });
  }
  let payload;
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    return sendJson(res, 400, { error: 'Invalid JSON' });
  }
  const address = String(payload.address || '').trim();
  if (!BECH32_PLAN_RE.test(address)) {
    return sendJson(res, 400, { error: 'Некорректный адрес формата plan1...' });
  }

  const today = new Date().toISOString().slice(0, 10);
  if (today !== faucetDayKey) {
    faucetDayKey = today;
    faucetDailyCount = 0;
  }
  if (faucetDailyCount >= FAUCET_MAX_DAILY) {
    return sendJson(res, 429, { error: 'Суточный лимит тестового крана исчерпан' });
  }

  const now = Date.now();
  const ip = getClientIp(req);
  if (now - (faucetIpLast.get(ip) || 0) < FAUCET_IP_COOLDOWN_MS) {
    return sendJson(res, 429, { error: 'Подождите 5 секунд перед следующим запросом' });
  }
  const recentIpHits = (faucetIpHourly.get(ip) || []).filter((t) => now - t < HOUR_MS);
  if (recentIpHits.length >= FAUCET_IP_HOURLY_MAX) {
    return sendJson(res, 429, { error: 'Превышен часовой лимит крана с вашего IP (15/час)' });
  }
  if (now - (faucetAddrCooldown.get(address) || 0) < FAUCET_ADDR_COOLDOWN_MS) {
    return sendJson(res, 429, { error: 'Подождите 20 секунд перед повторным запросом' });
  }

  faucetAddrCooldown.set(address, now);
  faucetIpLast.set(ip, now);
  recentIpHits.push(now);
  faucetIpHourly.set(ip, recentIpHits);

  // Serialized FIFO queue + 5.6s block spacing + auto-retry on account sequence mismatch
  const runJob = async () => {
    const waitMs = Math.max(0, lastFaucetBroadcastAt + FAUCET_CHAIN_SPACING_MS - Date.now());
    if (waitMs > 0) await sleep(waitMs);

    const maxAttempts = 3;
    let lastErr = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        lastFaucetBroadcastAt = Date.now();
        const { stdout } = await execFileAsync(
          PLAND_BIN,
          [
            'tx', 'bank', 'send',
            FAUCET_KEY, address, '100000000uplan',
            '--chain-id', CHAIN_ID,
            '--home', CHAIN_HOME,
            '--keyring-backend', 'test',
            '--node', RPC_TCP,
            '--fees', '2000uplan',
            '--broadcast-mode', 'sync',
            '--yes',
            '-o', 'json',
          ],
          { timeout: 15000 }
        );
        const txRes = JSON.parse(stdout);
        if (txRes.code && txRes.code !== 0) {
          const msg = String(txRes.raw_log || `Tx code ${txRes.code}`);
          const isSeq = /account sequence mismatch|incorrect account sequence/i.test(msg);
          if (isSeq && attempt < maxAttempts) {
            await sleep(5500);
            continue;
          }
          throw new Error(msg);
        }
        faucetDailyCount += 1;
        return { ok: true, amountPlan: 100, txhash: txRes.txhash, address };
      } catch (err) {
        const msg = String(err.stderr || err.message || err);
        lastErr = msg;
        const isSeq = /account sequence mismatch|incorrect account sequence/i.test(msg);
        if (isSeq && attempt < maxAttempts) {
          await sleep(5500);
          continue;
        }
        break;
      }
    }
    // Roll back cooldowns so user can retry immediately after transient error
    faucetAddrCooldown.delete(address);
    faucetIpLast.delete(ip);
    throw new Error(String(lastErr || 'Faucet broadcast failed').slice(0, 300));
  };

  const jobPromise = faucetQueue.then(runJob, runJob);
  faucetQueue = jobPromise.catch(() => {});

  try {
    const result = await jobPromise;
    sendJson(res, 200, result);
  } catch (err) {
    sendJson(res, 500, { error: String(err.message || err).slice(0, 300) });
  }
}

function proxyRequest(req, res, targetBase, prefix, allowedPrefixes = null) {
  const rawUrl = req.url || '/';
  const rawSub = rawUrl.slice(prefix.length) || '/';
  if (rawSub.startsWith('//') || rawSub.includes('\\') || rawSub.includes('\0')) {
    return sendJson(res, 403, { error: 'Forbidden proxy path' });
  }
  let expectedBase;
  let targetUrl;
  try {
    expectedBase = new URL(targetBase);
    targetUrl = new URL(rawSub.startsWith('/') ? rawSub : '/' + rawSub, expectedBase);
  } catch {
    return sendJson(res, 400, { error: 'Invalid proxy URL' });
  }
  // Strict origin lock prevents SSRF (e.g. /rest//169.254.169.254/...)
  if (targetUrl.origin !== expectedBase.origin) {
    return sendJson(res, 403, { error: 'Forbidden proxy target' });
  }
  // Allowlist checked strictly against normalized pathname (prevents /rpc/status/../../... bypass!)
  if (allowedPrefixes) {
    const normPath = targetUrl.pathname;
    const ok = allowedPrefixes.some((p) => normPath === p || normPath.startsWith(p + '/'));
    if (!ok) return sendJson(res, 403, { error: 'RPC endpoint disabled on public gateway' });
  }

  const contentLength = Number(req.headers['content-length'] || 0);
  if (contentLength > MAX_PROXY_BODY) {
    return sendJson(res, 413, { error: 'Request body too large' });
  }

  const transport = targetUrl.protocol === 'https:' ? https : http;
  const proxyReq = transport.request(
    targetUrl,
    {
      method: req.method,
      headers: { ...req.headers, host: targetUrl.host },
      timeout: 12_000,
    },
    (proxyRes) => {
      const headers = {};
      for (const [k, v] of Object.entries(proxyRes.headers)) {
        if (k.toLowerCase() === 'access-control-allow-origin') continue;
        headers[k] = v;
      }
      headers['access-control-allow-origin'] = '*';
      res.writeHead(proxyRes.statusCode || 502, headers);
      proxyRes.pipe(res);
    }
  );
  proxyReq.on('timeout', () => {
    proxyReq.destroy(new Error('Upstream timeout'));
  });
  proxyReq.on('error', (err) => {
    sendJson(res, 502, { error: `Proxy error: ${err.message}` });
  });
  req.on('error', () => proxyReq.destroy());

  let seen = 0;
  req.on('data', (chunk) => {
    seen += chunk.length;
    if (seen > MAX_PROXY_BODY) {
      proxyReq.destroy();
      sendJson(res, 413, { error: 'Request body too large' });
    }
  });
  req.pipe(proxyReq);
}

function serveStatic(req, res) {
  let cleanUrl = '/';
  try {
    cleanUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`).pathname;
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }
  const relPath = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
  let filePath = path.resolve(DIST_DIR, relPath);
  if (filePath !== DIST_DIR && !filePath.startsWith(DIST_DIR + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(filePath).pipe(res);
}

const ALLOWED_RPC_METHODS = new Set([
  'status', 'health', 'block', 'blockchain', 'block_results',
  'tx', 'tx_search', 'abci_query', 'abci_info',
  'broadcast_tx_sync', 'broadcast_tx_async', 'broadcast_tx_commit',
  'validators', 'commit', 'consensus_params',
  'num_unconfirmed_txs', 'unconfirmed_txs',
]);

async function handleRpcJsonPost(req, res) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_PROXY_BODY) return sendJson(res, 413, { error: 'Request body too large' });
  }
  let body;
  try {
    body = JSON.parse(raw || '{}');
  } catch {
    return sendJson(res, 400, { error: 'Invalid JSON-RPC payload' });
  }
  const items = Array.isArray(body) ? body : [body];
  if (!items.length || items.some((it) => !it || !ALLOWED_RPC_METHODS.has(String(it.method || '')))) {
    return sendJson(res, 403, { error: 'RPC method disabled on public gateway' });
  }
  const targetUrl = new URL('/', RPC_URL);
  const transport = targetUrl.protocol === 'https:' ? https : http;
  const proxyReq = transport.request(
    targetUrl,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(raw),
        host: targetUrl.host,
      },
      timeout: 12_000,
    },
    (proxyRes) => {
      const headers = {};
      for (const [k, v] of Object.entries(proxyRes.headers)) {
        if (k.toLowerCase() === 'access-control-allow-origin') continue;
        headers[k] = v;
      }
      headers['access-control-allow-origin'] = '*';
      res.writeHead(proxyRes.statusCode || 502, headers);
      proxyRes.pipe(res);
    }
  );
  proxyReq.on('timeout', () => proxyReq.destroy(new Error('Upstream timeout')));
  proxyReq.on('error', (err) => sendJson(res, 502, { error: `Proxy error: ${err.message}` }));
  proxyReq.end(raw);
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept, Origin, X-Requested-With, X-Request-Id, X-Cosmos-Block-Height, Cache-Control, Pragma, Authorization',
    });
    return res.end();
  }
  const rawUrlStr = req.url || '/';
  // Reject path traversal & backslash tricks on raw URL before WHATWG URL normalization
  if (rawUrlStr.includes('..') || rawUrlStr.includes('\\') || rawUrlStr.includes('\0') || /^\/(rpc|rest|farm)\/\//.test(rawUrlStr)) {
    return sendJson(res, 403, { error: 'Forbidden path' });
  }
  let urlObj;
  try {
    urlObj = new URL(rawUrlStr, `http://${HOST}:${PORT}`);
  } catch {
    return sendJson(res, 400, { error: 'Malformed request URL' });
  }
  const pathOnly = urlObj.pathname;

  if (pathOnly === '/api/health') {
    return sendJson(res, 200, { ok: true, chainId: CHAIN_ID, ticker: 'PLAN', version: '2.0.12' });
  }
  if (pathOnly === '/api/supply/total' || pathOnly === '/api/supply/circulating') {
    return handleSupply(pathOnly, res);
  }
  if (pathOnly === '/api/overview' && req.method === 'GET') return handleOverview(res);
  if (pathOnly === '/api/claim' && req.method === 'GET') return handleClaimStatus(urlObj, res);
  if (pathOnly === '/api/lockvault' && req.method === 'GET') return handleLockVaultStatus(urlObj, res);
  if (pathOnly === '/api/reinvest-status' && req.method === 'GET') return handleReinvestStatus(urlObj, res);
  if (pathOnly === '/api/gov' && req.method === 'GET') return handleGovProposals(res);
  if (pathOnly === '/api/faucet' && req.method === 'POST') return handleFaucet(req, res);

  if (pathOnly === '/rpc' || pathOnly === '/rpc/') {
    if (req.method === 'POST') return handleRpcJsonPost(req, res);
    return sendJson(res, 403, { error: 'Use POST JSON-RPC or specific read-only /rpc/<endpoint>' });
  }
  if (pathOnly.startsWith('/rpc/')) {
    return proxyRequest(req, res, RPC_URL, '/rpc', ALLOWED_RPC_PREFIXES);
  }
  if (pathOnly === '/rest' || pathOnly.startsWith('/rest/')) {
    const allowedPost =
      pathOnly === '/rest/cosmos/tx/v1beta1/txs' || pathOnly === '/rest/cosmos/tx/v1beta1/simulate';
    if (req.method !== 'GET' && req.method !== 'HEAD' && !(req.method === 'POST' && allowedPost)) {
      return sendJson(res, 405, { error: 'REST gateway permits GET/HEAD and POST /cosmos/tx/v1beta1/{txs,simulate}' });
    }
    return proxyRequest(req, res, REST_URL, '/rest');
  }
  if (pathOnly === '/farm') {
    res.writeHead(302, { Location: '/farm/' });
    return res.end();
  }
  if (pathOnly.startsWith('/farm/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'Method not allowed' });
    }
    return proxyRequest(req, res, FARM_URL, '/farm');
  }
  return serveStatic(req, res);
});

// WebSocket pass-through strictly for CometBFT /rpc/websocket (Phase 3.3 readiness)
server.on('upgrade', (req, socket, head) => {
  try {
    const u = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    if (u.pathname !== '/rpc/websocket') {
      socket.destroy();
      return;
    }
    const rpc = new URL(RPC_URL);
    const upstream = net.connect(Number(rpc.port || 26657), rpc.hostname, () => {
      const headers = [`GET /websocket${u.search} HTTP/1.1`, `Host: ${rpc.host}`];
      for (const [k, v] of Object.entries(req.headers)) {
        if (k.toLowerCase() === 'host') continue;
        headers.push(`${k}: ${v}`);
      }
      upstream.write(headers.join('\r\n') + '\r\n\r\n');
      if (head && head.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  } catch {
    socket.destroy();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`PLANCOIN_2_WALLET_SERVER v2.0.12 listening on http://${HOST}:${PORT} (chain=${CHAIN_ID}, denom=uplan, faucet=${FAUCET_KEY})`);
});
