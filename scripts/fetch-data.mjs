#!/usr/bin/env node
/**
 * Launchpad Survival — data pipeline
 * Sources (CoinGecko data is core):
 *  - GeckoTerminal public API (CoinGecko's onchain DEX product): Solana pools
 *  - CoinGecko public API: SOL price + Solana ecosystem context
 * Optional keys via env: COINGECKO_DEMO_API_KEY / COINGECKO_PRO_API_KEY
 * (when set, onchain calls go through CoinGecko API /onchain endpoints).
 * Writes data/snapshot.json used by the app offline.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GT = 'https://api.geckoterminal.com/api/v2';
const CG = 'https://api.coingecko.com/api/v3';
const DEMO_KEY = process.env.COINGECKO_DEMO_API_KEY || '';
const PRO_KEY = process.env.COINGECKO_PRO_API_KEY || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let calls = 0;
async function getJSON(url, headers = {}, tries = 3) {
  for (let i = 0; i < tries; i++) {
    calls++;
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json;version=20230203', ...headers } });
      if (res.status === 429) { const wait = 15000 * (i + 1); console.log(`  429 rate-limit, waiting ${wait / 1000}s`); await sleep(wait); continue; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i === tries - 1) { console.log(`  FAILED ${url} (${e.message})`); return null; }
      await sleep(4000 * (i + 1));
    }
  }
  return null;
}
// Pace calls to stay under public limits (~10/min GeckoTerminal, ~5/min CoinGecko keyless)
const pace = () => sleep(DEMO_KEY || PRO_KEY ? 1200 : 6800);

function onchainURL(path) {
  if (PRO_KEY) return `https://pro-api.coingecko.com/api/v3/onchain${path}`;
  if (DEMO_KEY) return `${CG}/onchain${path}`;
  return `${GT}${path}`;
}
function onchainHeaders() {
  if (PRO_KEY) return { 'x-cg-pro-api-key': PRO_KEY };
  if (DEMO_KEY) return { 'x-cg-demo-api-key': DEMO_KEY };
  return {};
}

const DEXES = [
  ['pump-fun', 'Pump.fun'], ['pumpswap', 'PumpSwap'], ['raydium', 'Raydium'],
  ['raydium-launchlab', 'Raydium LaunchLab'], ['meteora-dbc', 'Meteora DBC'],
  ['meteora-damm-v2', 'Meteora DAMM v2'], ['orca', 'Orca'], ['moonshot', 'Moonshot'],
];
const now = Date.now();
const pools = new Map();

function ingest(json, source) {
  if (!json?.data) return 0;
  const inc = new Map((json.included || []).map((i) => [i.id, i]));
  let n = 0;
  for (const p of json.data) {
    const a = p.attributes; if (!a?.address || pools.has(a.address)) continue;
    const dexId = p.relationships?.dex?.data?.id || 'unknown';
    const base = inc.get(p.relationships?.base_token?.data?.id);
    const created = a.pool_created_at ? Date.parse(a.pool_created_at) : null;
    const tx24 = a.transactions?.h24 || {};
    pools.set(a.address, {
      pool: a.address, name: a.name, dex: dexId,
      token: base?.attributes?.address || null,
      symbol: (a.name || '').split('/')[0].trim(),
      createdAt: a.pool_created_at, ageHours: created ? +((now - created) / 36e5).toFixed(2) : null,
      reserveUsd: +(a.reserve_in_usd || 0), fdvUsd: a.fdv_usd ? +a.fdv_usd : null,
      priceUsd: a.base_token_price_usd ? +a.base_token_price_usd : null,
      vol24h: +(a.volume_usd?.h24 || 0), vol6h: +(a.volume_usd?.h6 || 0), vol1h: +(a.volume_usd?.h1 || 0),
      tx24h: (tx24.buys || 0) + (tx24.sells || 0), buyers24h: tx24.buyers || 0, sellers24h: tx24.sellers || 0,
      change24h: a.price_change_percentage?.h24 != null ? +a.price_change_percentage.h24 : null,
      source,
    }); n++;
  }
  return n;
}

console.log('Fetching Solana new pools (last ~48h, pages 1-10)…');
for (let page = 1; page <= 10; page++) {
  const j = await getJSON(onchainURL(`/networks/solana/new_pools?include=base_token,dex&page=${page}`), onchainHeaders());
  console.log(`  new_pools p${page}: +${ingest(j, 'new_pools')} (total ${pools.size})`);
  await pace();
}
for (const [dex] of DEXES) {
  console.log(`Fetching ${dex} pools (pages 1-4)…`);
  for (let page = 1; page <= 4; page++) {
    const j = await getJSON(onchainURL(`/networks/solana/dexes/${dex}/pools?include=base_token,dex&page=${page}`), onchainHeaders());
    console.log(`  ${dex} p${page}: +${ingest(j, 'dex_pools')} (total ${pools.size})`);
    await pace();
  }
}
console.log('Fetching CoinGecko context (SOL price, Solana ecosystem)…');
const cgHeaders = DEMO_KEY ? { 'x-cg-demo-api-key': DEMO_KEY } : PRO_KEY ? { 'x-cg-pro-api-key': PRO_KEY } : {};
const cgBase = PRO_KEY ? 'https://pro-api.coingecko.com/api/v3' : CG;
const solPrice = await getJSON(`${cgBase}/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true&include_market_cap=true`, cgHeaders);
await pace();
const eco = await getJSON(`${cgBase}/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=10&page=1`, cgHeaders);

const all = [...pools.values()].filter((p) => p.ageHours != null && p.ageHours >= 0);
// "Alive" = real liquidity AND real trading in last 24h. Tiers reported separately.
const alive = (p) => p.reserveUsd >= 1000 && p.vol24h >= 100 && p.tx24h >= 10;
const liquid = (p) => p.reserveUsd >= 10000;
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const pct = (a, b) => (b ? +(100 * a / b).toFixed(1) : null);

const BUCKETS = [
  ['0-6h', 0, 6], ['6-24h', 6, 24], ['1-3d', 24, 72], ['3-7d', 72, 168],
  ['7-14d', 168, 336], ['14-30d', 336, 720], ['30d+', 720, 1e9],
];
const cohorts = BUCKETS.map(([label, lo, hi]) => {
  const g = all.filter((p) => p.ageHours >= lo && p.ageHours < hi);
  return {
    label, n: g.length, alive: g.filter(alive).length, alivePct: pct(g.filter(alive).length, g.length),
    liquid10kPct: pct(g.filter(liquid).length, g.length),
    medianReserveUsd: median(g.map((p) => p.reserveUsd)),
    medianVol24h: median(g.map((p) => p.vol24h)),
    zeroReservePct: pct(g.filter((p) => p.reserveUsd < 10).length, g.length),
  };
});
const dexName = Object.fromEntries(DEXES);
const byDex = DEXES.map(([id]) => {
  const g = all.filter((p) => p.dex === id);
  const young = g.filter((p) => p.ageHours < 168), old = g.filter((p) => p.ageHours >= 168);
  return {
    dex: id, name: dexName[id] || id, n: g.length,
    alivePct: pct(g.filter(alive).length, g.length),
    alivePctUnder7d: pct(young.filter(alive).length, young.length), nUnder7d: young.length,
    alivePct7dPlus: pct(old.filter(alive).length, old.length), n7dPlus: old.length,
    medianReserveUsd: median(g.map((p) => p.reserveUsd)),
    totalVol24h: Math.round(g.reduce((s, p) => s + p.vol24h, 0)),
  };
}).filter((d) => d.n > 0).sort((a, b) => b.n - a.n);

// What distinguishes survivors among pools aged 24h-30d?
const mid = all.filter((p) => p.ageHours >= 24 && p.ageHours < 720);
const surv = mid.filter(alive), dead = mid.filter((p) => !alive(p));
const traits = {
  sample: mid.length, survivors: surv.length, survivalPct: pct(surv.length, mid.length),
  medianReserveSurvivors: median(surv.map((p) => p.reserveUsd)),
  medianReserveDead: median(dead.map((p) => p.reserveUsd)),
  medianVolSurvivors: median(surv.map((p) => p.vol24h)),
  medianVolDead: median(dead.map((p) => p.vol24h)),
  medianBuyersSurvivors: median(surv.map((p) => p.buyers24h)),
  medianBuyersDead: median(dead.map((p) => p.buyers24h)),
  buySellRatioSurvivors: (() => { const b = surv.reduce((s, p) => s + p.buyers24h, 0), s2 = surv.reduce((s, p) => s + p.sellers24h, 0); return s2 ? +(b / s2).toFixed(2) : null; })(),
};

const snapshot = {
  generatedAt: new Date(now).toISOString(),
  source: 'CoinGecko API + GeckoTerminal API (CoinGecko onchain)',
  keyMode: PRO_KEY ? 'pro' : DEMO_KEY ? 'demo' : 'keyless-public',
  apiCalls: calls,
  sol: solPrice?.solana || null,
  solanaEcosystemTop: (eco || []).map((c) => ({ name: c.name, symbol: c.symbol, price: c.current_price, mcap: c.market_cap, change24h: c.price_change_percentage_24h })),
  totalPools: all.length,
  cohorts, byDex, traits,
  pools: all.sort((a, b) => b.vol24h - a.vol24h).slice(0, 600),
};
mkdirSync(join(ROOT, 'data'), { recursive: true });
mkdirSync(join(ROOT, 'public'), { recursive: true });
writeFileSync(join(ROOT, 'data/snapshot.json'), JSON.stringify(snapshot, null, 1));
writeFileSync(join(ROOT, 'public/snapshot.json'), JSON.stringify(snapshot));
console.log(`\nDone: ${all.length} pools, ${calls} API calls.`);
console.table(cohorts);
console.table(byDex);
console.log('Traits 24h-30d:', traits);
