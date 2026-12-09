---
name: tw-quarterly-pit-audit
description: Run a strict Point-In-Time (PIT) quarterly earnings & Stage-0 audit on Taiwan stock and ETF holdings in tw-qvm-terminal after Taiwan statutory filing deadlines (Apr 1, May 16, Aug 15, Nov 15).
---

# TW Quarterly PIT Audit Skill

Use this skill whenever the user asks to audit their Taiwan stock/ETF portfolio after quarterly earnings or monthly revenue releases, or asks for a quarterly PIT checkup.

## Workflow

1. **Locate and Inspect Live Data**:
   - Read `frontend/public/data/manifest.json` and `frontend/public/data/stocks_bundle.json` (pull latest from `origin main` first if in a clean workspace).
   - Identify the user's holdings (from user input, exported backup JSON, or watchlist).
2. **Evaluate by Asset Class & Sector Profile (Strict Industry Differentiation)**:
   - **Never evaluate different industries with the same yardstick**:
     - `standard` (Quality/Tech/AI Server/Telecom/Consumer/Biotech): Check Stage 0 (Beneish M, Altman Z for mfg / Z'' for non-mfg, 3Y OCF, Pledge, AR/Inv bloat), 3Y ROIC, GPA, FCF Yield, 5Y Fill-Rate, and 3M vs 12M revenue momentum.
     - `cyclical_heavy_asset` (Shipping, Steel, Petrochem, Memory, Panel, Cement, Paper): Check 5–7Y P/B River percentile, Normalized EV/EBIT, Peak Circuit Breaker, 5Y OCF, and trough liquidity.
     - `cyclical_inventory_order` (Semicon Equipment, IC Design, Construction/Real Estate): Check Contract Liabilities (預收房地款/合約負債), DIO inventory inflection, Gross Margin QoQ, and Normalized EV/EBIT.
     - `financial_bank` / `financial_life_fhc` (Banks & FHCs): Check 5Y ROE stability, Gordon Growth Justified P/B ratio, and prompt/verify MOPS regulatory ratios (CAR, BIS, CET1, DLR, NPL, Coverage, RBC/TW-ICS).
     - `etf_market_factor` / `etf_high_dividend` / `etf_bond`: Check AUM >= 5B, TER, 3Y total return vs yield (no left-pocket-to-right-pocket trap), 5Y fill rate, and bond yield spread vs US 10Y TNX.
3. **Qualitative Moat Verification (Web Research)**:
   - For any holding showing a score drop below the user's Risk Profile buffer (`55` Conservative / `60` Balanced / `65` Growth) or a new Stage 0 warning, search recent earnings call notes and MOPS announcements via web search to distinguish temporary cyclical softness from permanent moat impairment (`moatPermanentlyBroken`).
4. **Output Deliverable**:
   - Produce a concise one-page **《季度 PIT 持倉體檢與汰弱留強行動清單》** grouped into:
     - 🔴 **P0 / P1-F / P1-C 立即處置**（地雷、金融信用惡化、循環見頂）
     - 🟡 **觀察／待補 MOPS 監理查核**
     - 🟢 **核心續抱／左側加碼候選**（含分軌證交稅率提醒：個股 0.3%、股票 ETF 0.1%、債券 ETF 0%）
