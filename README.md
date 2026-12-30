# PlanCoin 2.0 (`PLAN`) — Non-Custodial Web Wallet, Explorer & Gateway (`plan-wallet v2.0.12`)

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Live Testnet](https://img.shields.io/badge/Live_Testnet-xpl.sib--line.net-a3e635.svg)](https://wallet.plancoin.net)

Official non-custodial Web Wallet, Block Explorer, and hardened RPC/REST/Supply Gateway for **PlanCoin 2.0 (`PLAN`)**.

## Key Features (`v2.0.12`)
- **100% Non-Custodial Signing:** Local AES-GCM PIN-encrypted BIP-39 wallet (`24` words never leave the browser) + 1-click **Keplr** wallet integration (`experimentalSuggestChain`).
- **Built-in Live Explorer:** Universal search (`plan1...` address, `64`-hex TxHash, block height) with shareable receipt links (`?tx=...`, `?addr=...`, `?block=...`), Live Network Economics strip (`Total / Circulating / Bonded % / Claim Vault 2022`), and clickable transaction history.
- **Delegation UX:** Live reward calculator (`day / month / year`), privacy balance toggle (`•••• PLAN`), automatic `0.05 PLAN` gas reserve, QR scanner (camera + screenshot), and `Tier-1` `12h` manual compound countdown.
- **Trilingual UI:** Instant zero-reload localization in **Russian (`RU`)**, **English (`EN`)**, and **Chinese (`中文`)** (`280/280` keys verified).
- **Security-Hardened Node.js Gateway (`server.mjs`):** SSRF & path-traversal filtering (`403`), JSON-RPC method allowlist, WebSocket `/rpc/websocket` forwarding, fail-closed CoinGecko supply endpoints (`/api/supply/total`, `/api/supply/circulating`), and CORS `*` for `Keplr` / `Osmosis`.

## Quick Start

```bash
npm install
npm run build
node server.mjs
```
