# TW-QVM Quant Terminal v3.0

台股雙引擎（防禦收息＋進攻 Alpha）選股評分、Core-Satellite 核心衛星倉位配置、連續風險預算與嚴格 Point-In-Time Walk-Forward 回測驗證終端。

## v3.0 核心升級亮點
- **100% 免費公開資料源**：串接 TWSE／TPEx OpenAPI（含 `TWT85U` 全額交割、`MI_MARGN` 融資餘額）、FinMind 免費端點、`yfinance` 與選配 TDCC 集保大戶，完全免付費 API。
- **雙引擎評分架構**：
  - **引擎 A（防禦收息 Defensive Income）**：有效填息殖利率（`Yield × FillRate`）44% ＋ 低波動 28% ＋ 低最大回撤 18% ＋ 穩定配息 10%，`FCF Yield` 與靜態品質改為財務底線排雷。
  - **引擎 B（進攻 Alpha Growth）**：6M 相對 `0050` 強弱度 26% ＋ 12-1M 動能 22% ＋ 月營收加速度 20% ＋ 正規化投信籌碼流 18% ＋ 免費盈餘動能代理 14%，解除低估值與嚴格防追高枷鎖。
- **連續風險預算（`riskBudgetPct`, 30%–100%）**：綜合 TAIEX 200MA 乖離、20 日年化波動率與美股 VIX 平滑計算，動態調節雙引擎混合比例與現金緩衝。
- **Core-Satellite 核心衛星配置器**：預設 `50% 0050 核心 ＋ 30% 防禦衛星 ＋ 20% 進攻衛星`，支援滑桿自訂與一鍵切換純個股／分桶反波動率模式。
- **前端拆包懶載入與效能瘦身**：`stocks_index.json` 由 `6.0 MB` 瘦身至 `447 KB`（`-92.7%`），`details/<symbol>.json` 按需懶載入；Vite `manualChunks` 將主 JS 由 `1,098 KB` 降至 `329 KB`。
- **排程止血**：改為交易日盤後更新（`30 6 * * 1-5` 與 `30 0 * * 2-6` UTC），大型資料 JSON 與 `pipeline/cache/*.json.gz` 不再寫入 `main` 分支歷史，改以單次覆寫直接發布至 `gh-pages`。

## 線上部署網址
- GitHub Pages: https://happyfarmer-dot.github.io/tw-qvm-terminal-v3/

## 本地開發與測試
```bash
# Python 資料管線與回測測試
pip install -e "./pipeline[dev]"
pytest pipeline/tests -q

# 前端測試與建置
cd frontend
npm ci
npm test
npm run build
```
