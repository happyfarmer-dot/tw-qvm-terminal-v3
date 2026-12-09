---
name: tw-dividend-trap-scanner
description: Scan Taiwan high-dividend stocks and high-dividend ETFs for yield traps, capital-reserve dividend payouts ("配老本"), poor 5-year ex-dividend fill rates, and left-pocket-to-right-pocket total return shortfalls.
---

# TW Dividend Trap Scanner Skill

Use this skill during Taiwan ex-dividend season (May–August), ETF index rebalance months (May & November), or whenever the user evaluates high-yield Taiwan stocks or high-dividend ETFs.

## Workflow

1. **Load Real Compounding & ETF Data**:
   - Read `frontend/public/data/stocks_bundle.json` and inspect `compoundingMetrics` and `etfMetrics` for the target symbols (or scan all high-dividend stocks/ETFs with yield >= 4.5%).
2. **Apply Taiwan 4-Layer Yield-Trap Screening**:
   - **Trap 1 — Poor Real Fill Rate (`fillRate5yPct < 60%`)**: Stock/ETF repeatedly fails to recover its pre-ex-dividend price within 252 trading days.
   - **Trap 2 — Capital Reserve Payout ("配老本")**: `capitalReserveDivFlag === true` (`CashStatutorySurplus > 50%` of total cash dividend) or `nonDebtFundedDividend === false` (borrowing or burning cash to pay dividends).
   - **Trap 3 — Left-Pocket-to-Right-Pocket ETF (`totalReturnExceedsYield === false`)**: High-dividend ETF whose 3Y annualized total return CAGR is less than 85% of its trailing cash dividend yield (earning dividends while losing principal).
   - **Trap 4 — Cyclical Peak Yield Illusion**: Heavy-asset cyclical stocks (shipping, steel, petrochem, panel) showing high trailing dividend yield solely from last year's peak earnings while P/B percentile >= 80% or gross margin QoQ is declining.
3. **Output Deliverable**:
   - Classify scanned symbols into:
     - ✅ **真高息填息優等生**（5Y 填息率 >= 80%、含息總報酬 > 殖利率、非配老本）
     - ⚠️ **黃燈觀察**（填息天數拉長 > 90 天或殖利率過高 > 10% 需檢視永續性）
     - 🚩 **紅燈偽高息陷阱**（觸發上述任一陷阱條件，附具體數據與替代標的建議）
