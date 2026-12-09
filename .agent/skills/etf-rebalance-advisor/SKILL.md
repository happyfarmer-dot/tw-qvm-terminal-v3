---
name: etf-rebalance-advisor
description: Calculate Core-Satellite Stock + Market/Factor ETF + High-Dividend ETF + Bond ETF rebalancing plans for Taiwan investors based on selectable Risk Profile (CONSERVATIVE / BALANCED / GROWTH), prioritizing tax-free new-cash inflows before selling.
---

# ETF Core-Satellite Rebalance Advisor Skill

Use this skill when the user wants to check portfolio asset allocation drift, deploy new cash/bonuses, or rebalance across Taiwan stocks and ETFs.

## Risk Profile Target Allocation Bands (±6% Tolerance)

- **CONSERVATIVE (保守收息)**: Bond ETF 40% | Market/Factor ETF 20% | High-Dividend ETF 20% | Individual Stocks 20% (Single stock max 8%, Sector cap 22%)
- **BALANCED (穩健複利)**: Bond ETF 20% | Market/Factor ETF 30% | High-Dividend ETF 15% | Individual Stocks 35% (Single stock max 12%, Sector cap 28%)
- **GROWTH (積極成長)**: Bond ETF 10% | Market/Factor ETF 25% | High-Dividend ETF 10% | Individual Stocks 55% (Single stock max 15%, Sector cap 30%)

## Workflow

1. **Gather Portfolio & Market Context**:
   - Collect the user's current holdings (symbol, shares, cost or market value), new cash available to deploy (if any), and chosen Risk Profile.
   - Pull latest prices, 200MA bias, US 10Y TNX yield, and ETF scores from `frontend/public/data/stocks_bundle.json` and `manifest.json`.
2. **Compute Drift & Tax-Optimal Rebalance**:
   - Group positions into the 4 Core-Satellite buckets (`etf_bond`, `etf_market_factor`, `etf_high_dividend`, `individualStock`) plus Sector concentration (especially Taiwan Tech/Semiconductor cap).
   - **Rule 1 (Zero-Tax Cash-Flow Rebalancing First)**: Always allocate new incoming cash to the most underweight bucket(s) first so the user avoids selling and paying transaction tax.
   - **Rule 2 (Threshold Rebalancing)**: Only recommend selling overweight positions if drift exceeds `+6%` (or single stock exceeds cap) after new cash is applied, and compute exact Taiwan friction costs (Common Stock 0.3% tax, Equity ETF 0.1% tax, Bond ETF 0% tax, broker fee 0.1425% × discount).
   - **Rule 3 (ETF Non-Stop-Loss Discipline)**: Never recommend stop-loss selling an A/B-grade core ETF solely because it fell below 200MA; treat 200MA discounts as left-side accumulation opportunities.
3. **Output Deliverable**:
   - Provide a clear comparison table (Actual % vs Target % vs Drift %), exact **整張 (1,000 股) + 零股** buy/sell execution list, and estimated fee/tax cost.
