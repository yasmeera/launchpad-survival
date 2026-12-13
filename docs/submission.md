# Superteam Earn submission draft — CoinGecko Long Tail, Analytics track

**Project name:** Launchpad Survival

**One-liner:** A live cohort study of Solana token launches — what share still have real liquidity and trading after 24h, 7d and 30d, split by launch venue, powered by CoinGecko + GeckoTerminal data.

**Description:**
Thousands of tokens launch on Solana every day, and the standard advice is vibes. Launchpad Survival replaces vibes with a measured death rate. It samples Solana pools from GeckoTerminal's new-pools feed and the top pools of eight launch venues (Pump.fun, PumpSwap, Raydium, Raydium LaunchLab, Meteora DBC, Meteora DAMM v2, Orca, Moonshot), deduplicates them, and classifies each pool as alive / weak / dead using explicit liquidity, volume and trade-count thresholds. The dashboard shows the survival curve by age cohort, survival by launch venue, median liquidity decay, and what statistically separates survivors (liquidity, volume persistence, unique-buyer pressure). A cohort explorer lists every sampled pool with filters and GeckoTerminal links; a live-refresh button merges the newest pools straight from the API; a wallet checker scores any Solana wallet's holdings for exit-liquidity risk; and a one-click generator produces a shareable weekly insight card and text report.

CoinGecko data is the core: GeckoTerminal (CoinGecko's onchain product) supplies pool creation time, reserves, volume, transactions and buyers; CoinGecko API supplies SOL price and Solana-ecosystem context. The pipeline runs keyless on the public APIs with pacing, backoff and a bundled snapshot, and automatically upgrades to CoinGecko API onchain endpoints when a Demo/Pro key is provided via .env. Methodology and survivorship bias are documented honestly in-app and in the README — older-cohort survival is labelled an upper bound, with sample sizes shown everywhere.

**Track fit:** Analytics, Data & Media — it turns CoinGecko onchain data into an insight people read and share (survival curve + weekly card), exactly the "launchpad survival study" suggested in the track brief. Solana integration is native: Solana pool cohorts plus mainnet wallet exposure scoring.

**Links:**
- Live app: https://yasmeera.github.io/launchpad-survival/
- GitHub repo: https://github.com/yasmeera/launchpad-survival
- Demo video (≤3 min): docs/demo.mp4 in repo (upload to YouTube/Loom/X before submitting)
- Builder X: @Loxoury1

**How to run:** `npm run dev` (zero dependencies, Node ≥18), then open http://localhost:4173. Refresh data with `npm run fetch-data`.
