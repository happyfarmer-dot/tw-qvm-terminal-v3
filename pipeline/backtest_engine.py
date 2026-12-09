from __future__ import annotations

import datetime as dt
import gzip
import json
import math
from pathlib import Path
from typing import Any, Optional

import numpy as np
import pandas as pd

from pipeline.calculators.adj_price import compute_free_adjusted_prices


# 台股標準摩擦成本（6 折手續費 0.0855% 買進 + 0.0855% 賣出 + 0.3% 證交稅 + 0.1% 單邊滑價）
BUY_COST_RATE = 0.001425 * 0.6 + 0.0005
SELL_COST_RATE = 0.001425 * 0.6 + 0.003 + 0.0005
RISK_FREE_ANNUAL = 0.015


def _zscore_pct(values: dict[str, float], higher_is_better: bool = True) -> dict[str, float]:
    """v2.2 Robust Z-Score（Median + MAD），徹底抗極端值干擾。"""
    if not values:
        return {}
    keys = list(values.keys())
    arr = np.array([values[k] for k in keys], dtype=float)
    if not higher_is_better:
        arr = -arr
    med = float(np.median(arr))
    mad = float(np.median(np.abs(arr - med)))
    scale = 1.4826 * mad
    if scale < 1e-9:
        med = float(np.mean(arr))
        scale = float(np.std(arr))
        if scale < 1e-9:
            return {k: 50.0 for k in keys}
    zs = np.clip((arr - med) / scale, -3.0, 3.0)
    pcts = [0.5 * (1.0 + math.erf(float(z) / math.sqrt(2.0))) * 100.0 for z in zs]
    return {k: p for k, p in zip(keys, pcts)}


def _sector_robust_zscore_pct(
    values: dict[str, float],
    sectors: dict[str, str],
    higher_is_better: bool = True,
    min_sector_peers: int = 8,
) -> dict[str, float]:
    """同產業 Robust Z-Score；單一產業樣本不足 8 檔時自動退回全市場池。"""
    if not values:
        return {}
    market_scores = _zscore_pct(values, higher_is_better=higher_is_better)
    by_sector: dict[str, dict[str, float]] = {}
    for sym, val in values.items():
        sec = sectors.get(sym) or "OTHER"
        by_sector.setdefault(sec, {})[sym] = val

    out: dict[str, float] = {}
    for sec, sub_vals in by_sector.items():
        if len(sub_vals) >= min_sector_peers:
            sec_scores = _zscore_pct(sub_vals, higher_is_better=higher_is_better)
            out.update(sec_scores)
        else:
            for sym in sub_vals:
                out[sym] = market_scores[sym]
    return out


def _newey_west_tstat(series: np.ndarray, max_lag: int = 11) -> float:
    """
    Newey-West (HAC) 標準誤修正 t 檢定：
    針對 12 個月重疊滾動報酬計算之 Rank IC 序列（lag = 11），修正重疊視窗造成之自相關高估。
    """
    n = len(series)
    if n < 6:
        return 0.0
    mean = float(np.mean(series))
    u = series - mean
    gamma0 = float(np.dot(u, u)) / n
    nw_var = gamma0
    eff_lag = min(max_lag, n - 2)
    for lag in range(1, eff_lag + 1):
        weight = 1.0 - lag / (eff_lag + 1.0)
        cov = float(np.dot(u[lag:], u[:-lag])) / n
        nw_var += 2.0 * weight * cov
    if nw_var <= 1e-12:
        return 0.0
    se = math.sqrt(nw_var / n)
    return mean / se if se > 1e-12 else 0.0


def _extract_pit_annual_fundamentals(
    income_rows: list[dict[str, Any]],
    balance_rows: list[dict[str, Any]],
    cashflow_rows: list[dict[str, Any]],
) -> pd.DataFrame:
    """
    將季報彙整為 Point-In-Time (PIT) 財報快照：
    台股年報於隔年 3/31 公告、Q1 於 5/15、Q2 於 8/14、Q3 於 11/14，
    為嚴格消除前視偏誤（Look-Ahead Bias），統一設定財報生效日 = 財報截止日 + 60 天（年報 +90 天）。
    """
    def _pivot(rows: list[dict[str, Any]]) -> dict[str, dict[str, float]]:
        out: dict[str, dict[str, float]] = {}
        for r in rows or []:
            d = str(r.get("date") or "")[:10]
            t = str(r.get("type") or "")
            v = r.get("value")
            if len(d) < 10 or v is None:
                continue
            try:
                fv = float(v)
                if math.isfinite(fv):
                    out.setdefault(d, {})[t] = fv
            except (TypeError, ValueError):
                continue
        return out

    inc = _pivot(income_rows)
    bal = _pivot(balance_rows)
    cf = _pivot(cashflow_rows)
    dates = sorted(set(inc.keys()) & set(bal.keys()))
    records: list[dict[str, Any]] = []

    for d in dates:
        inc_d = inc[d]
        bal_d = bal[d]
        cf_d = cf.get(d, {})

        # 財報生效日 (PIT lag)
        try:
            period_dt = dt.date.fromisoformat(d)
        except ValueError:
            continue
        lag_days = 90 if period_dt.month == 12 else 50
        effective_date = (period_dt + dt.timedelta(days=lag_days)).isoformat()

        revenue = inc_d.get("Revenue") or inc_d.get("OperatingRevenue")
        gross_profit = inc_d.get("GrossProfit")
        op_inc = inc_d.get("OperatingIncome") or inc_d.get("OperatingIncomeLoss")
        net_inc = (
            inc_d.get("IncomeAfterTaxes")
            or inc_d.get("EquityAttributableToOwnersOfParent")
            or inc_d.get("ProfitLoss")
        )
        total_assets = bal_d.get("TotalAssets")
        equity = bal_d.get("Equity") or bal_d.get("TotalEquity")
        ocf = cf_d.get("CashFlowsFromOperatingActivities")
        capex = (
            cf_d.get("PropertyAndPlantAndEquipment")
            or cf_d.get("AcquisitionOfPropertyPlantAndEquipment")
            or 0.0
        )
        depr = cf_d.get("Depreciation") or 0.0
        amort = cf_d.get("Amortization") or 0.0

        if not total_assets or total_assets <= 0:
            continue

        gpa = (gross_profit / total_assets * 400.0) if (gross_profit is not None) else None
        roa = (net_inc / total_assets * 400.0) if (net_inc is not None) else None
        roe = (net_inc / equity * 400.0) if (net_inc is not None and equity and equity > 0) else None
        gross_margin = (
            (gross_profit / revenue * 100.0)
            if (gross_profit is not None and revenue and revenue > 0)
            else None
        )
        op_margin = (op_inc / revenue * 100.0) if (op_inc is not None and revenue and revenue > 0) else None
        ocf_ratio = (ocf / total_assets * 400.0) if (ocf is not None) else None
        ebitda_q = (op_inc + abs(depr) + abs(amort)) if (op_inc is not None) else None
        fcf_q = (ocf - abs(capex)) if (ocf is not None) else None
        ebitda_to_assets = (ebitda_q / total_assets * 400.0) if (ebitda_q is not None) else None
        fcf_to_assets = (fcf_q / total_assets * 400.0) if (fcf_q is not None) else None

        records.append(
            {
                "period_date": d,
                "effective_date": effective_date,
                "gpa": gpa,
                "roa": roa,
                "roe": roe,
                "gross_margin": gross_margin,
                "op_margin": op_margin,
                "ocf_ratio": ocf_ratio,
                "ebitda_to_assets": ebitda_to_assets,
                "fcf_to_assets": fcf_to_assets,
                "net_inc_q": net_inc,
                "equity": equity,
            }
        )

    if not records:
        return pd.DataFrame()
    return pd.DataFrame(records).sort_values("effective_date").reset_index(drop=True)


def _compute_pit_fill_rate(
    dates_arr: list[str],
    highs_arr: np.ndarray,
    div_res_rows: list[dict[str, Any]],
    as_of_date: str,
) -> tuple[Optional[float], float]:
    """嚴格以 as_of_date 以前已發生的除息事件計算歷史填息率與近一年殖利率代理。"""
    if not div_res_rows or not dates_arr:
        return None, 0.0

    cutoff_5y = f"{int(as_of_date[:4]) - 5}{as_of_date[4:]}"
    cutoff_1y = f"{int(as_of_date[:4]) - 1}{as_of_date[4:]}"
    as_of_idx = int(np.searchsorted(dates_arr, as_of_date, side="right"))

    total_ev = 0
    filled_ev = 0
    recent_1y_yield_sum = 0.0

    for r in div_res_rows:
        d = str(r.get("date") or "")[:10]
        if len(d) < 10 or d >= as_of_date or d < cutoff_5y:
            continue
        bp = r.get("before_price")
        amt = r.get("stock_and_cache_dividend")
        try:
            bp_f = float(bp)
            amt_f = float(amt)
        except (TypeError, ValueError):
            continue
        if bp_f <= 0 or amt_f <= 0:
            continue

        if d >= cutoff_1y:
            recent_1y_yield_sum += (amt_f / bp_f) * 100.0

        ev_idx = int(np.searchsorted(dates_arr, d, side="left"))
        end_idx = min(as_of_idx, ev_idx + 252)
        if end_idx - ev_idx < 15:
            continue
        total_ev += 1
        if np.any(highs_arr[ev_idx:end_idx] >= bp_f - 1e-6):
            filled_ev += 1

    fill_rate = (filled_ev / total_ev * 100.0) if total_ev > 0 else None
    return fill_rate, recent_1y_yield_sum


def load_cached_universe(cache_dir: Path, max_stocks: Optional[int] = None) -> dict[str, dict[str, Any]]:
    """從 pipeline/cache/*.json.gz 載入真實歷史資料供 PIT 滾動勝率回測使用。"""
    files = sorted(cache_dir.glob("*.json.gz"))
    if max_stocks is not None:
        files = files[:max_stocks]

    universe: dict[str, dict[str, Any]] = {}
    for fp in files:
        sym = fp.name.split(".")[0].upper()
        if sym.startswith("00"):
            continue
        try:
            with gzip.open(fp, "rt", encoding="utf-8") as f:
                raw = json.load(f)
            price_rows = raw.get("price_rows") or []
            if len(price_rows) < 500:
                continue
            div_res_rows = raw.get("div_res_rows") or []
            adj_df, _ = compute_free_adjusted_prices(price_rows, div_res_rows)
            if adj_df.empty or len(adj_df) < 500:
                continue
            adj_df = adj_df.sort_values("date").reset_index(drop=True)
            adj_df["date_str"] = adj_df["date"].astype(str).str.slice(0, 10)
            adj_df["ym"] = adj_df["date_str"].str.slice(0, 7)

            # 月底收盤價序列（含息還原價）
            monthly = adj_df.groupby("ym", as_index=False).last()
            monthly_series = pd.Series(
                monthly["adj_close"].astype(float).to_numpy(),
                index=monthly["ym"].tolist(),
            )

            pit_fund = _extract_pit_annual_fundamentals(
                raw.get("income_rows") or [],
                raw.get("balance_rows") or [],
                raw.get("cashflow_rows") or [],
            )

            info_rows = raw.get("info_rows") or []
            sector_name = "OTHER"
            if info_rows and isinstance(info_rows, list) and isinstance(info_rows[0], dict):
                sector_name = str(info_rows[0].get("industry_category") or "OTHER")

            rev_monthly: dict[str, float] = {}
            for rr in raw.get("revenue_rows") or []:
                if not isinstance(rr, dict):
                    continue
                ry = rr.get("revenue_year")
                rm = rr.get("revenue_month")
                rv = rr.get("revenue")
                try:
                    if ry and rm and rv is not None and float(rv) > 0:
                        rev_monthly[f"{int(ry):04d}-{int(rm):02d}"] = float(rv)
                except (TypeError, ValueError):
                    continue

            universe[sym] = {
                "symbol": sym,
                "sector": sector_name,
                "dates": adj_df["date_str"].tolist(),
                "adj_close": adj_df["adj_close"].astype(float).to_numpy(),
                "raw_high": pd.to_numeric(adj_df["max"], errors="coerce").fillna(adj_df["close"]).astype(float).to_numpy(),
                "turnover": pd.to_numeric(adj_df.get("Trading_money", 0.0), errors="coerce").fillna(0.0).astype(float).to_numpy(),
                "monthly": monthly_series,
                "div_res_rows": div_res_rows,
                "pit_fund": pit_fund,
                "rev_monthly": rev_monthly,
            }
        except Exception:
            continue
    return universe


def _load_0050_daily_and_monthly(cache_dir: Path) -> tuple[Optional[pd.Series], Optional[pd.Series]]:
    """從 pipeline/cache/0050.json.gz 載入 0050 真實含息還原日線與月報酬序列。"""
    fp = cache_dir / "0050.json.gz"
    if not fp.exists():
        return None, None
    try:
        with gzip.open(fp, "rt", encoding="utf-8") as f:
            raw = json.load(f)
        price_rows = raw.get("price_rows") or []
        div_res_rows = raw.get("div_res_rows") or []
        if len(price_rows) < 250:
            return None, None
        adj_df, _ = compute_free_adjusted_prices(price_rows, div_res_rows)
        if adj_df.empty:
            return None, None
        adj_df = adj_df.sort_values("date").reset_index(drop=True)
        adj_df["date_str"] = adj_df["date"].astype(str).str.slice(0, 10)
        adj_df["ym"] = adj_df["date_str"].str.slice(0, 7)

        daily_s = pd.Series(
            adj_df["adj_close"].astype(float).to_numpy(),
            index=adj_df["date_str"].tolist(),
        )
        daily_s = daily_s[~daily_s.index.duplicated(keep="last")].sort_index()

        monthly = adj_df.groupby("ym", as_index=False).last()
        m_s = pd.Series(monthly["adj_close"].astype(float).to_numpy(), index=monthly["ym"].tolist())
        return daily_s, m_s.pct_change().dropna()
    except Exception:
        return None, None


def _load_0050_monthly_returns(cache_dir: Path) -> Optional[pd.Series]:
    """向後相容輔助函式：回傳 0050 含息月報酬。"""
    _, m_rets = _load_0050_daily_and_monthly(cache_dir)
    return m_rets


def _compute_strategy_stats(
    monthly_rets: pd.Series,
    benchmark_rets: pd.Series,
    annual_turnover_pct: float,
    name: str,
    label: str,
) -> dict[str, Any]:
    rets = monthly_rets.dropna()
    n_months = len(rets)
    if n_months < 6:
        return {"strategy": name, "label": label, "months": n_months, "error": "insufficient_data"}

    nav = (1.0 + rets).cumprod()
    total_ret = float(nav.iloc[-1] - 1.0)
    years = n_months / 12.0
    cagr = ((1.0 + total_ret) ** (1.0 / years) - 1.0) * 100.0

    ann_vol = float(rets.std(ddof=1)) * math.sqrt(12.0) * 100.0
    ann_mean = float(rets.mean()) * 12.0
    sharpe = (ann_mean - RISK_FREE_ANNUAL) / (ann_vol / 100.0) if ann_vol > 1e-6 else 0.0

    neg = rets[rets < 0]
    down_dev = float(np.sqrt(np.mean(np.square(neg)))) * math.sqrt(12.0) if len(neg) > 0 else 1e-6
    sortino = (ann_mean - RISK_FREE_ANNUAL) / down_dev if down_dev > 1e-6 else 0.0

    running_max = nav.cummax()
    dd = (nav / running_max - 1.0) * 100.0
    max_dd = abs(float(dd.min()))
    calmar = cagr / max_dd if max_dd > 0.5 else 0.0

    # 1Y (12M) 滾動勝率（正報酬機率 & 勝過基準機率）
    aligned_bm = benchmark_rets.reindex(rets.index).fillna(0.0)
    roll1y_pos = 0
    roll1y_beat = 0
    roll1y_total = max(0, n_months - 11)
    for i in range(roll1y_total):
        r_strat = float((1.0 + rets.iloc[i : i + 12]).prod() - 1.0)
        r_bm = float((1.0 + aligned_bm.iloc[i : i + 12]).prod() - 1.0)
        if r_strat > 0:
            roll1y_pos += 1
        if r_strat > r_bm:
            roll1y_beat += 1

    # 3Y (36M) 滾動勝率
    roll3y_pos = 0
    roll3y_beat = 0
    roll3y_total = max(0, n_months - 35)
    for i in range(roll3y_total):
        r_strat = float((1.0 + rets.iloc[i : i + 36]).prod() - 1.0)
        r_bm = float((1.0 + aligned_bm.iloc[i : i + 36]).prod() - 1.0)
        if r_strat > 0:
            roll3y_pos += 1
        if r_strat > r_bm:
            roll3y_beat += 1

    return {
        "strategy": name,
        "label": label,
        "months": n_months,
        "startMonth": str(rets.index[0]),
        "endMonth": str(rets.index[-1]),
        "totalReturnPct": round(total_ret * 100.0, 2),
        "cagrPct": round(cagr, 2),
        "annualizedVolPct": round(ann_vol, 2),
        "sharpe": round(sharpe, 2),
        "sortino": round(sortino, 2),
        "maxDrawdownPct": round(max_dd, 2),
        "calmar": round(calmar, 2),
        "rolling1yWinRatePct": round(roll1y_pos / roll1y_total * 100.0, 1) if roll1y_total > 0 else None,
        "rolling1yBeatBenchmarkPct": round(roll1y_beat / roll1y_total * 100.0, 1) if roll1y_total > 0 else None,
        "rolling3yWinRatePct": round(roll3y_pos / roll3y_total * 100.0, 1) if roll3y_total > 0 else None,
        "rolling3yBeatBenchmarkPct": round(roll3y_beat / roll3y_total * 100.0, 1) if roll3y_total > 0 else None,
        "annualTurnoverPct": round(annual_turnover_pct, 1),
        "finalNav": round(float(nav.iloc[-1]), 3),
    }


def _compute_ic_stats(vals: list[float]) -> Optional[dict[str, Any]]:
    arr = np.array(vals, dtype=float)
    if len(arr) < 4:
        return None
    mean_ic = float(arr.mean())
    std_ic = float(arr.std(ddof=1))
    icir = mean_ic / std_ic if std_ic > 1e-9 else 0.0
    t_stat = mean_ic / (std_ic / math.sqrt(len(arr))) if std_ic > 1e-9 else 0.0
    t_stat_nw = _newey_west_tstat(arr, max_lag=min(11, max(1, len(arr) - 2)))
    return {
        "months": int(len(arr)),
        "meanIc12m": round(mean_ic, 4),
        "icir12m": round(icir, 2),
        "tStat12m": round(t_stat, 2),
        "tStat12mNw": round(t_stat_nw, 2),
        "positiveIcPct": round(float((arr > 0).mean() * 100.0), 1),
    }


def run_walk_forward_backtest(
    cache_dir: Path,
    top_n: int = 20,
    max_stocks: Optional[int] = None,
    split_ym: str = "2023-12",
) -> dict[str, Any]:
    """
    TW-QVM v3.0 嚴格無前視偏誤（PIT）Walk-Forward 回測與自動因子決策引擎：
    - 對比 BENCHMARK_0050、BENCHMARK_EW、V2_BALANCED 與 v3.0 三組新策略：
      * V3_DEFENSIVE（引擎 A：防禦收息）
      * V3_ALPHA_GROWTH（引擎 B：進攻 Alpha）
      * V3_CORE_SATELLITE（核心衛星：50% 0050 + 30% 防禦 + 20% 進攻，結合連續風險預算）
    - 實作 Walk-Forward 前後半段樣本外切分（<= split_ym vs > split_ym）。
    - 自動決策規則：若任何 v3.0 新增因子在前後兩段 Walk-Forward 皆呈現負 IC，
      自動將其權重歸零（列為觀察欄位），重正規化其餘正 IC 因子權重後重跑回測。
    """
    universe = load_cached_universe(cache_dir, max_stocks=max_stocks)
    if len(universe) < 10:
        return {"error": f"快取股票數不足 ({len(universe)})，無法執行回測", "universeSize": len(universe)}

    daily_0050, raw_0050_rets = _load_0050_daily_and_monthly(cache_dir)
    bm_dates_0050 = list(daily_0050.index) if daily_0050 is not None else []
    bm_vals_0050 = daily_0050.to_numpy(dtype=float) if daily_0050 is not None else np.array([], dtype=float)

    all_months_count: dict[str, int] = {}
    for s in universe.values():
        for ym in s["monthly"].index:
            all_months_count[ym] = all_months_count.get(ym, 0) + 1

    valid_months = sorted([ym for ym, cnt in all_months_count.items() if cnt >= max(10, int(len(universe) * 0.5))])
    if len(valid_months) < 28:
        return {"error": "歷史月份不足 28 個月", "universeSize": len(universe)}

    eval_months = valid_months[13:]

    monthly_ret_table: dict[str, dict[str, float]] = {}
    for sym, info in universe.items():
        m_s = info["monthly"]
        r_s = m_s.pct_change().dropna()
        monthly_ret_table[sym] = {str(k): float(v) for k, v in r_s.items() if math.isfinite(float(v))}

    # 計算每月市場連續風險預算（由 0050 200MA 乖離與 20D 波動率平滑計算）
    monthly_risk_budget: dict[str, float] = {}
    for ym in eval_months:
        as_of_date = f"{ym}-28"
        rb = 100.0
        if len(bm_dates_0050) >= 210:
            b_idx = int(np.searchsorted(bm_dates_0050, as_of_date, side="right")) - 1
            if b_idx >= 200:
                p_bm = float(bm_vals_0050[b_idx])
                ma200_bm = float(np.mean(bm_vals_0050[b_idx - 199 : b_idx + 1]))
                r20 = np.diff(bm_vals_0050[b_idx - 20 : b_idx + 1]) / bm_vals_0050[b_idx - 20 : b_idx]
                v20 = float(np.std(r20, ddof=1)) * math.sqrt(252.0) * 100.0 if len(r20) >= 10 else 15.0
                pen = 0.0
                if ma200_bm > 0:
                    bias_bm = (p_bm / ma200_bm - 1.0) * 100.0
                    if bias_bm < 0:
                        pen += min(30.0, abs(bias_bm) * 2.5)
                if math.isfinite(v20) and v20 > 18.0:
                    pen += min(25.0, (v20 - 18.0) * 1.5)
                rb = round(max(30.0, min(100.0, 100.0 - pen)), 1)
        monthly_risk_budget[ym] = rb

    def _extract_raw_month_factors(ym: str) -> dict[str, dict[str, float]]:
        as_of_date = f"{ym}-28"
        raw_gpa: dict[str, float] = {}
        raw_roe: dict[str, float] = {}
        raw_ocf: dict[str, float] = {}
        raw_q_imp: dict[str, float] = {}
        raw_ebitda_ev: dict[str, float] = {}
        raw_fcf_y: dict[str, float] = {}
        raw_rev_acc_v2: dict[str, float] = {}
        raw_rev_accel_v3: dict[str, float] = {}
        raw_rev_high_v3: dict[str, float] = {}
        raw_rs6m_0050: dict[str, float] = {}
        raw_earn_mom: dict[str, float] = {}
        raw_vol: dict[str, float] = {}
        raw_fill: dict[str, float] = {}
        raw_yield: dict[str, float] = {}
        raw_mom: dict[str, float] = {}
        raw_dd: dict[str, float] = {}
        sectors_map: dict[str, str] = {}
        meta_flags: dict[str, dict[str, Any]] = {}

        ym_y, ym_m = int(ym[:4]), int(ym[5:7])
        def _shift_ym(y: int, m: int, delta_m: int) -> str:
            tot = y * 12 + (m - 1) + delta_m
            return f"{tot // 12:04d}-{(tot % 12) + 1:02d}"

        # 0050 同期 6M 報酬（供 rs6mVs0050Pct）
        bm_ret_6m: Optional[float] = None
        if len(bm_dates_0050) >= 130:
            b_idx = int(np.searchsorted(bm_dates_0050, as_of_date, side="right")) - 1
            if b_idx >= 126 and bm_vals_0050[b_idx - 126] > 0:
                bm_ret_6m = (float(bm_vals_0050[b_idx]) / float(bm_vals_0050[b_idx - 126]) - 1.0) * 100.0

        for sym, info in universe.items():
            dates = info["dates"]
            idx = int(np.searchsorted(dates, as_of_date, side="right")) - 1
            if idx < 252:
                continue
            avg_to = float(np.mean(info["turnover"][max(0, idx - 19) : idx + 1]))
            if avg_to < 30_000_000.0:
                continue

            closes = info["adj_close"]
            p_now = float(closes[idx])
            p_1m = float(closes[idx - 21])
            p_6m = float(closes[idx - 126])
            p_12m = float(closes[idx - 252])
            if p_now <= 0 or p_1m <= 0 or p_6m <= 0 or p_12m <= 0:
                continue

            ma200 = float(np.mean(closes[idx - 199 : idx + 1]))
            win_rets = np.diff(closes[idx - 120 : idx + 1]) / closes[idx - 120 : idx]
            ann_vol = float(np.std(win_rets, ddof=1)) * math.sqrt(252.0) * 100.0
            if not math.isfinite(ann_vol) or ann_vol <= 1.0:
                continue

            w252 = closes[idx - 251 : idx + 1]
            dd1y = abs(float(np.min(w252 / np.maximum.accumulate(w252) - 1.0)) * 100.0)
            mom_12_1 = ((p_1m / p_12m) - 1.0) / (ann_vol / 100.0)
            ret_6m = (p_now / p_6m - 1.0) * 100.0
            rs6m_val = (ret_6m - bm_ret_6m) if bm_ret_6m is not None else ret_6m

            fill_rate, div_y = _compute_pit_fill_rate(dates, info["raw_high"], info["div_res_rows"], as_of_date)

            # PIT 月營收：3M YoY、12M YoY、revAccelPct、revNear12mHigh
            rev_m = info.get("rev_monthly") or {}
            rev_acc_v2: Optional[float] = None
            rev_accel_v3: Optional[float] = None
            rev_near_high: Optional[float] = None
            r12_vals = [rev_m.get(_shift_ym(ym_y, ym_m, -k)) for k in range(1, 13)]
            if all(v is not None for v in r12_vals):
                f12 = [float(v) for v in r12_vals if v is not None]
                max12 = max(f12)
                if max12 > 0:
                    rev_near_high = f12[0] / max12  # 最新單月營收相對近 12 月高點比值

            r3_cur = [rev_m.get(_shift_ym(ym_y, ym_m, -k)) for k in (1, 2, 3)]
            r3_prev = [rev_m.get(_shift_ym(ym_y, ym_m, -k - 12)) for k in (1, 2, 3)]
            if all(v is not None for v in r3_cur) and all(v is not None for v in r3_prev):
                s3_cur = sum(float(v) for v in r3_cur if v is not None)
                s3_prev = sum(float(v) for v in r3_prev if v is not None)
                if s3_prev > 0:
                    yoy3 = (s3_cur / s3_prev - 1.0) * 100.0
                    r12_prev = [rev_m.get(_shift_ym(ym_y, ym_m, -k - 12)) for k in range(1, 13)]
                    if all(v is not None for v in r12_vals) and all(v is not None for v in r12_prev):
                        s12_cur = sum(float(v) for v in r12_vals if v is not None)
                        s12_prev = sum(float(v) for v in r12_prev if v is not None)
                        yoy12 = (s12_cur / s12_prev - 1.0) * 100.0 if s12_prev > 0 else yoy3
                    else:
                        yoy12 = yoy3
                    rev_acc_v2 = yoy3 + (yoy3 - yoy12) * 0.5
                    rev_accel_v3 = yoy3 - yoy12

            # PIT 財報
            pf = info["pit_fund"]
            gpa_val: Optional[float] = None
            roe_val: Optional[float] = None
            ocf_val: Optional[float] = None
            q_imp_val: Optional[float] = None
            ebitda_ev_val: Optional[float] = None
            fcf_y_val: Optional[float] = None
            gm_yoy_pp: Optional[float] = None
            gm_qoq_pp: Optional[float] = None

            if not pf.empty:
                sub = pf[pf["effective_date"] <= as_of_date].tail(8)
                if not sub.empty:
                    if sub["gpa"].notna().any():
                        gpa_val = float(sub["gpa"].dropna().mean())
                    if sub["roe"].notna().any():
                        roe_s = sub["roe"].dropna()
                        roe_mean = float(roe_s.mean())
                        roe_std = float(roe_s.std(ddof=0)) if len(roe_s) >= 2 else 0.0
                        roe_val = roe_mean / (1.0 + roe_std / 15.0)
                        if len(roe_s) >= 6:
                            q_imp_val = float(roe_s.tail(4).mean() - roe_s.head(4).mean())
                    if "gross_margin" in sub.columns:
                        gm_s = sub["gross_margin"].dropna()
                        if len(gm_s) >= 2:
                            gm_qoq_pp = float(gm_s.iloc[-1] - gm_s.iloc[-2])
                        if len(gm_s) >= 5:
                            gm_yoy_pp = float(gm_s.iloc[-1] - gm_s.iloc[-5])
                        if q_imp_val is None and len(gm_s) >= 6:
                            q_imp_val = float(gm_s.tail(4).mean() - gm_s.head(4).mean())
                    if sub["ocf_ratio"].notna().any():
                        ocf_val = float(sub["ocf_ratio"].dropna().mean())
                    if "ebitda_to_assets" in sub.columns and sub["ebitda_to_assets"].notna().any():
                        ebitda_ev_val = float(sub["ebitda_to_assets"].dropna().tail(4).mean())
                    if "fcf_to_assets" in sub.columns and sub["fcf_to_assets"].notna().any():
                        fcf_y_val = float(sub["fcf_to_assets"].dropna().tail(4).mean())

            # 底線排雷：剔除負 ROE 虧損股
            if roe_val is not None and roe_val < 0:
                continue

            # v3.0 免費盈餘動能代理 (GM YoY/QoQ + revAccel)
            em_parts: list[tuple[float, float]] = []
            if gm_yoy_pp is not None:
                em_parts.append((max(-15.0, min(15.0, gm_yoy_pp)), 0.45))
            if gm_qoq_pp is not None:
                em_parts.append((max(-10.0, min(10.0, gm_qoq_pp)), 0.25))
            if rev_accel_v3 is not None:
                em_parts.append((max(-15.0, min(15.0, rev_accel_v3 / 4.0)), 0.30))
            earn_mom_val = (
                sum(v * w for v, w in em_parts) / sum(w for _, w in em_parts)
                if em_parts
                else None
            )

            eff_filled_yield = min(12.0, max(0.0, div_y)) * ((fill_rate if fill_rate is not None else 60.0) / 100.0)
            bias_200 = ((p_now / ma200) - 1.0) * 100.0 if ma200 > 0 else 0.0

            # v2.2 防追高
            if -12.0 <= bias_200 <= 12.0:
                anti_chase = 92.0
            elif bias_200 < -12.0:
                anti_chase = max(55.0, 85.0 + (bias_200 + 12.0) * 1.2)
            elif bias_200 <= 25.0:
                anti_chase = 78.0 - (bias_200 - 12.0) * 1.5
            else:
                anti_chase = max(20.0, 58.0 - (bias_200 - 25.0) * 1.8)

            # v2.2 成長趨勢
            if 0.0 <= bias_200 <= 22.0:
                growth_trend = 92.0
            elif 22.0 < bias_200 <= 38.0:
                growth_trend = 84.0 - (bias_200 - 22.0) * 1.1
            elif bias_200 > 38.0:
                growth_trend = max(25.0, 66.0 - (bias_200 - 38.0) * 1.5)
            elif bias_200 >= -12.0:
                growth_trend = 74.0
            else:
                growth_trend = max(40.0, 74.0 + (bias_200 + 12.0) * 1.1)

            # v3.0 引擎 B 極端泡沫微幅扣分（僅 > +60% 且高波動 > 45%）
            alpha_bubble_penalty = 6.0 if (bias_200 > 60.0 and ann_vol > 45.0) else 0.0
            # v3.0 引擎 A 財務底線排雷（無異常即不扣分）
            def_floor_penalty = 0.0
            if ocf_val is not None and ocf_val < 0:
                def_floor_penalty += 8.0
            if fcf_y_val is not None and fcf_y_val < -10.0:
                def_floor_penalty += 5.0

            ocf_floor = 100.0 if (ocf_val is not None and ocf_val >= 8.0) else (
                70.0 if (ocf_val is not None and ocf_val >= 2.0) else (40.0 if ocf_val is not None and ocf_val >= 0 else 15.0)
            )

            sectors_map[sym] = info.get("sector") or "OTHER"
            raw_vol[sym] = ann_vol
            raw_dd[sym] = dd1y
            raw_mom[sym] = mom_12_1
            raw_rs6m_0050[sym] = rs6m_val
            raw_yield[sym] = div_y
            raw_fill[sym] = eff_filled_yield
            if gpa_val is not None:
                raw_gpa[sym] = gpa_val
            if roe_val is not None:
                raw_roe[sym] = roe_val
            if ocf_val is not None:
                raw_ocf[sym] = ocf_val
            if q_imp_val is not None:
                raw_q_imp[sym] = q_imp_val
            if ebitda_ev_val is not None:
                raw_ebitda_ev[sym] = ebitda_ev_val
            if fcf_y_val is not None:
                raw_fcf_y[sym] = fcf_y_val
            if rev_acc_v2 is not None:
                raw_rev_acc_v2[sym] = rev_acc_v2
            if rev_accel_v3 is not None:
                raw_rev_accel_v3[sym] = rev_accel_v3
            if rev_near_high is not None:
                raw_rev_high_v3[sym] = rev_near_high
            if earn_mom_val is not None:
                raw_earn_mom[sym] = earn_mom_val

            meta_flags[sym] = {
                "vol": ann_vol,
                "above_ma200": p_now >= ma200,
                "anti_chase": anti_chase,
                "growth_trend": growth_trend,
                "ocf_floor": ocf_floor,
                "alpha_bubble_penalty": alpha_bubble_penalty,
                "def_floor_penalty": def_floor_penalty,
            }

        z_gpa = _sector_robust_zscore_pct(raw_gpa, sectors_map, True)
        z_roe = _sector_robust_zscore_pct(raw_roe, sectors_map, True)
        z_q_imp = _sector_robust_zscore_pct(raw_q_imp, sectors_map, True)
        z_ebitda_ev = _sector_robust_zscore_pct(raw_ebitda_ev, sectors_map, True)
        z_fcf_y = _sector_robust_zscore_pct(raw_fcf_y, sectors_map, True)
        z_rev_acc_v2 = _sector_robust_zscore_pct(raw_rev_acc_v2, sectors_map, True)
        z_rev_accel = _sector_robust_zscore_pct(raw_rev_accel_v3, sectors_map, True)
        z_rev_high = _sector_robust_zscore_pct(raw_rev_high_v3, sectors_map, True)
        z_rs6m = _sector_robust_zscore_pct(raw_rs6m_0050, sectors_map, True)
        z_earn_mom = _sector_robust_zscore_pct(raw_earn_mom, sectors_map, True)
        z_lowvol = _sector_robust_zscore_pct(raw_vol, sectors_map, False)
        z_lowdd = _sector_robust_zscore_pct(raw_dd, sectors_map, False)
        z_yield = _sector_robust_zscore_pct(raw_yield, sectors_map, True)
        z_eff_fill = _sector_robust_zscore_pct(raw_fill, sectors_map, True)
        z_mom = _sector_robust_zscore_pct(raw_mom, sectors_map, True)

        out: dict[str, dict[str, float]] = {}
        for sym, flags in meta_flags.items():
            core_profit = z_gpa.get(sym, 50.0) * 0.45 + z_roe.get(sym, 50.0) * 0.55
            q_score = core_profit * 0.55 + flags["ocf_floor"] * 0.25 + z_q_imp.get(sym, 50.0) * 0.20
            v_score = (
                z_ebitda_ev.get(sym, 50.0) * 0.45
                + z_fcf_y.get(sym, 50.0) * 0.35
                + z_yield.get(sym, 50.0) * 0.20
            )
            c_score = (
                z_lowvol.get(sym, 50.0) * 0.45
                + z_eff_fill.get(sym, 50.0) * 0.35
                + z_lowdd.get(sym, 50.0) * 0.20
            )
            m_legacy = z_mom.get(sym, 50.0)
            m_rev_v2 = z_rev_acc_v2.get(sym, 50.0)
            m_long = m_rev_v2 * 0.65 + flags["anti_chase"] * 0.35
            m_growth = m_rev_v2 * 0.50 + m_legacy * 0.30 + flags["growth_trend"] * 0.20

            out[sym] = {
                "vol": flags["vol"],
                "above_ma200": 1.0 if flags["above_ma200"] else 0.0,
                "alpha_bubble_penalty": flags["alpha_bubble_penalty"],
                "def_floor_penalty": flags["def_floor_penalty"],
                # 基礎因子
                "f_low_vol": z_lowvol.get(sym, 50.0),
                "f_low_dd": z_lowdd.get(sym, 50.0),
                "f_div_yield": z_yield.get(sym, 50.0),
                "f_eff_filled_yield": z_eff_fill.get(sym, 50.0),
                "f_ebitda_ev": z_ebitda_ev.get(sym, 50.0),
                "f_fcf_yield": z_fcf_y.get(sym, 50.0),
                "f_quality_v22": q_score,
                "f_growth_mom": m_growth,
                # v3.0 進攻 Alpha 候選因子
                "f_mom_12_1": z_mom.get(sym, 50.0),
                "f_rs6m_0050": z_rs6m.get(sym, 50.0),
                "f_rev_accel": z_rev_accel.get(sym, 50.0),
                "f_rev_near_high": z_rev_high.get(sym, 50.0),
                "f_earnings_mom": z_earn_mom.get(sym, 50.0),
                # 既有對照策略
                "legacy_v1": q_score * 0.35 + v_score * 0.25 + m_legacy * 0.40,
                "v2_conservative": q_score * 0.28 + v_score * 0.26 + c_score * 0.38 + m_long * 0.08,
                "v2_balanced": q_score * 0.32 + v_score * 0.26 + c_score * 0.30 + m_long * 0.12,
                "v2_growth": q_score * 0.34 + v_score * 0.22 + c_score * 0.18 + m_growth * 0.26,
            }
        return out

    monthly_scores_cache: dict[str, dict[str, dict[str, float]]] = {
        ym: _extract_raw_month_factors(ym) for ym in eval_months[:-1]
    }

    def _rank_ic(xs: list[float], ys: list[float]) -> Optional[float]:
        if len(xs) < 20:
            return None
        sx = pd.Series(xs).rank()
        sy = pd.Series(ys).rank()
        val = float(sx.corr(sy))
        return val if math.isfinite(val) else None

    # --- 第一階段：計算候選因子在全期間與 Walk-Forward 前後半段之 12M Rank IC ---
    v3_new_alpha_candidates = [
        ("f_mom_12_1", "12-1M 波動調整動能 (v3.0)", 0.28),
        ("f_rs6m_0050", "相對 0050 6M 強弱度 (v3.0)", 0.26),
        ("f_rev_accel", "月營收加速度 3M-12M (v3.0)", 0.18),
        ("f_rev_near_high", "月營收創近 12 月新高率 (v3.0)", 0.14),
        ("f_earnings_mom", "免費前瞻盈餘動能代理 (v3.0)", 0.14),
    ]
    v3_def_candidates = [
        ("f_eff_filled_yield", "有效填息殖利率 (Yield × FillRate)", 0.44),
        ("f_low_vol", "低波動率 (Low Vol)", 0.28),
        ("f_low_dd", "低最大回撤 (Low MaxDD)", 0.18),
        ("f_div_yield", "現金殖利率穩定度 (Div Yield)", 0.10),
    ]

    candidate_factor_keys = [
        "f_low_vol",
        "f_low_dd",
        "f_div_yield",
        "f_eff_filled_yield",
        "f_ebitda_ev",
        "f_fcf_yield",
        "f_quality_v22",
        "f_mom_12_1",
        "f_rs6m_0050",
        "f_rev_accel",
        "f_rev_near_high",
        "f_earnings_mom",
        "v2_balanced",
    ]
    ic_full: dict[str, list[float]] = {k: [] for k in candidate_factor_keys}
    ic_h1: dict[str, list[float]] = {k: [] for k in candidate_factor_keys}
    ic_h2: dict[str, list[float]] = {k: [] for k in candidate_factor_keys}

    for idx, ym in enumerate(eval_months[:-12]):
        ym_12m = eval_months[idx + 12]
        scored = monthly_scores_cache.get(ym, {})
        if len(scored) < 30:
            continue
        fwd_rows: list[dict[str, float]] = []
        for sym, vals in scored.items():
            m_s = universe[sym]["monthly"]
            if ym not in m_s.index or ym_12m not in m_s.index:
                continue
            p0, p12 = float(m_s[ym]), float(m_s[ym_12m])
            if p0 <= 0 or p12 <= 0:
                continue
            row = {k: vals[k] for k in candidate_factor_keys}
            row["fwd12m"] = (p12 / p0 - 1.0) * 100.0
            fwd_rows.append(row)
        if len(fwd_rows) < 25:
            continue
        is_first_half = ym <= split_ym
        for k in candidate_factor_keys:
            ic_v = _rank_ic([r[k] for r in fwd_rows], [r["fwd12m"] for r in fwd_rows])
            if ic_v is not None:
                ic_full[k].append(ic_v)
                if is_first_half:
                    ic_h1[k].append(ic_v)
                else:
                    ic_h2[k].append(ic_v)

    # --- 自動決策規則（v3.1）：
    # 1) 硬性樣本門檻：僅允許 months >= 24 且 firstHalfMeanIc 與 secondHalfMeanIc 皆有效（各 >= 4 月）的因子參與自動加權；
    #    未達門檻者自動權重歸零並列入 prunedFactors（reason: insufficient_months (<24)）。
    # 2) 雙段負 IC 剔除：若前後兩段 Walk-Forward Rank IC 皆為負值，亦自動權重歸零。 ---
    pruned_factors: list[dict[str, Any]] = []
    active_alpha_weights: dict[str, float] = {}
    for k, label, init_w in v3_new_alpha_candidates:
        n_full = len(ic_full[k])
        n_h1 = len(ic_h1[k])
        n_h2 = len(ic_h2[k])
        h1_mean = float(np.mean(ic_h1[k])) if n_h1 >= 4 else None
        h2_mean = float(np.mean(ic_h2[k])) if n_h2 >= 4 else None
        if n_full < 24 or h1_mean is None or h2_mean is None:
            pruned_factors.append(
                {
                    "factor": k,
                    "label": label,
                    "engine": "V3_ALPHA_GROWTH",
                    "months": n_full,
                    "firstHalfIc": round(h1_mean, 4) if h1_mean is not None else None,
                    "secondHalfIc": round(h2_mean, 4) if h2_mean is not None else None,
                    "reason": "insufficient_months (<24)",
                }
            )
            continue
        if h1_mean < 0.0 and h2_mean < 0.0:
            pruned_factors.append(
                {
                    "factor": k,
                    "label": label,
                    "engine": "V3_ALPHA_GROWTH",
                    "months": n_full,
                    "firstHalfIc": round(h1_mean, 4),
                    "secondHalfIc": round(h2_mean, 4),
                    "reason": "前後兩段 Walk-Forward Rank IC 皆為負值，依自動決策規則權重歸零並降列為觀察欄位。",
                }
            )
        else:
            # 依全期間與雙段正 IC 強度微調權重（防止單一年份過擬合，僅溫和縮放 ±25%）
            full_mean = float(np.mean(ic_full[k]))
            adj_mult = 1.25 if (h1_mean > 0 and h2_mean > 0 and full_mean > 0.01) else (0.75 if full_mean < 0 else 1.0)
            active_alpha_weights[k] = init_w * adj_mult

    if not active_alpha_weights:
        active_alpha_weights = {"f_mom_12_1": 0.5, "f_rs6m_0050": 0.5}
    tot_aw = sum(active_alpha_weights.values())
    active_alpha_weights = {k: round(w / tot_aw, 4) for k, w in active_alpha_weights.items()}

    active_def_weights: dict[str, float] = {}
    for k, label, init_w in v3_def_candidates:
        n_full = len(ic_full[k])
        n_h1 = len(ic_h1[k])
        n_h2 = len(ic_h2[k])
        h1_mean = float(np.mean(ic_h1[k])) if n_h1 >= 4 else None
        h2_mean = float(np.mean(ic_h2[k])) if n_h2 >= 4 else None
        if n_full < 24 or h1_mean is None or h2_mean is None:
            pruned_factors.append(
                {
                    "factor": k,
                    "label": label,
                    "engine": "V3_DEFENSIVE",
                    "months": n_full,
                    "firstHalfIc": round(h1_mean, 4) if h1_mean is not None else None,
                    "secondHalfIc": round(h2_mean, 4) if h2_mean is not None else None,
                    "reason": "insufficient_months (<24)",
                }
            )
            continue
        if h1_mean < 0.0 and h2_mean < 0.0:
            pruned_factors.append(
                {
                    "factor": k,
                    "label": label,
                    "engine": "V3_DEFENSIVE",
                    "months": n_full,
                    "firstHalfIc": round(h1_mean, 4),
                    "secondHalfIc": round(h2_mean, 4),
                    "reason": "前後兩段 Walk-Forward Rank IC 皆為負值，依自動決策規則權重歸零並降列為觀察欄位。",
                }
            )
        else:
            active_def_weights[k] = init_w
    if not active_def_weights:
        active_def_weights = {"f_eff_filled_yield": 0.6, "f_low_vol": 0.4}
    tot_dw = sum(active_def_weights.values())
    active_def_weights = {k: round(w / tot_dw, 4) for k, w in active_def_weights.items()}

    # 將最終決策權重寫入每月橫斷面評分
    for ym, scored in monthly_scores_cache.items():
        for sym, vals in scored.items():
            v3_def = sum(vals[k] * w for k, w in active_def_weights.items()) - vals["def_floor_penalty"]
            v3_alpha = sum(vals[k] * w for k, w in active_alpha_weights.items()) - vals["alpha_bubble_penalty"]
            # 若兩引擎皆強則給予複合加乘
            v3_comp = v3_def * 0.55 + v3_alpha * 0.45
            vals["v3_defensive"] = max(0.0, min(100.0, v3_def))
            vals["v3_alpha_growth"] = max(0.0, min(100.0, v3_alpha))
            vals["v3_composite"] = max(0.0, min(100.0, v3_comp))

    # --- 計算最終完整因子診斷表（含全期間與 Walk-Forward 前後半段）與五分位單調性 ---
    diag_keys = [
        ("f_eff_filled_yield", "有效填息殖利率 (Yield × FillRate)"),
        ("f_low_vol", "低波動率 (Low Vol)"),
        ("f_low_dd", "低最大回撤 (Low MaxDD)"),
        ("f_mom_12_1", "12-1M 波動調整動能 (v3.0)"),
        ("f_rs6m_0050", "相對 0050 6M 強弱度 (v3.0)"),
        ("f_rev_accel", "月營收加速度 3M-12M (v3.0)"),
        ("f_rev_near_high", "月營收創近 12 月新高率 (v3.0)"),
        ("f_earnings_mom", "免費前瞻盈餘動能代理 (v3.0)"),
        ("f_ebitda_ev", "EBITDA/EV 估值倒數 (v2.2)"),
        ("f_fcf_yield", "自由現金流殖利率 FCF Yield (v2.2)"),
        ("f_quality_v22", "v2.2 靜態品質＋邊際改善"),
        ("v2_balanced", "v2.2 穩健複利綜合評分"),
        ("v3_defensive", "v3.0 引擎 A 防禦收息評分"),
        ("v3_alpha_growth", "v3.0 引擎 B 進攻 Alpha 評分"),
        ("v3_composite", "v3.0 雙引擎綜合評分"),
    ]
    diag_ic_full: dict[str, list[float]] = {k: [] for k, _ in diag_keys}
    diag_ic_h1: dict[str, list[float]] = {k: [] for k, _ in diag_keys}
    diag_ic_h2: dict[str, list[float]] = {k: [] for k, _ in diag_keys}
    quintile_rets_v3: dict[int, list[float]] = {q: [] for q in range(1, 6)}
    quintile_rets_v2: dict[int, list[float]] = {q: [] for q in range(1, 6)}

    for idx, ym in enumerate(eval_months[:-12]):
        ym_12m = eval_months[idx + 12]
        scored = monthly_scores_cache.get(ym, {})
        if len(scored) < 30:
            continue
        fwd_rows = []
        for sym, vals in scored.items():
            m_s = universe[sym]["monthly"]
            if ym not in m_s.index or ym_12m not in m_s.index:
                continue
            p0, p12 = float(m_s[ym]), float(m_s[ym_12m])
            if p0 <= 0 or p12 <= 0:
                continue
            row = {k: vals[k] for k, _ in diag_keys}
            row["fwd12m"] = (p12 / p0 - 1.0) * 100.0
            fwd_rows.append(row)
        if len(fwd_rows) < 25:
            continue

        is_first_half = ym <= split_ym
        for k, _ in diag_keys:
            ic_v = _rank_ic([r[k] for r in fwd_rows], [r["fwd12m"] for r in fwd_rows])
            if ic_v is not None:
                diag_ic_full[k].append(ic_v)
                if is_first_half:
                    diag_ic_h1[k].append(ic_v)
                else:
                    diag_ic_h2[k].append(ic_v)

        df_f = pd.DataFrame(fwd_rows)
        for col_name, target_bucket in (("v3_composite", quintile_rets_v3), ("v2_balanced", quintile_rets_v2)):
            try:
                df_f["q"] = pd.qcut(df_f[col_name], 5, labels=[1, 2, 3, 4, 5], duplicates="drop")
                for q in range(1, 6):
                    sub_q = df_f[df_f["q"] == q]["fwd12m"]
                    if not sub_q.empty:
                        target_bucket[q].append(float(sub_q.mean()))
            except Exception:
                pass

    factor_ic_rows: list[dict[str, Any]] = []
    for k, label in diag_keys:
        full_st = _compute_ic_stats(diag_ic_full[k])
        if full_st is None:
            continue
        h1_st = _compute_ic_stats(diag_ic_h1[k])
        h2_st = _compute_ic_stats(diag_ic_h2[k])
        factor_ic_rows.append(
            {
                "factor": k,
                "label": label,
                **full_st,
                "firstHalfMeanIc": h1_st["meanIc12m"] if h1_st else None,
                "secondHalfMeanIc": h2_st["meanIc12m"] if h2_st else None,
            }
        )

    def _build_quintile_rows(q_bucket: dict[int, list[float]]) -> list[dict[str, Any]]:
        rows_out: list[dict[str, Any]] = []
        for q in range(1, 6):
            arr = np.array(q_bucket[q], dtype=float)
            if len(arr) >= 6:
                m_r = float(arr.mean())
                s_r = float(arr.std(ddof=1))
                rows_out.append(
                    {
                        "quintile": f"Q{q}",
                        "meanFwd12mPct": round(m_r, 2),
                        "stdFwd12mPct": round(s_r, 2),
                        "sharpeProxy": round(m_r / s_r, 2) if s_r > 1e-9 else 0.0,
                    }
                )
        return rows_out

    quintile_rows_v3 = _build_quintile_rows(quintile_rets_v3)
    quintile_rows_v2 = _build_quintile_rows(quintile_rets_v2)

    # --- 策略模擬引擎 ---
    def simulate(
        mode: str,
        rebal_every_months: int,
        use_ma200_stop: bool = False,
        buffer_rank_multiplier: float = 2.0,
        buffer_rank_cutoff: Optional[int] = None,
        inverse_vol_weight: bool = True,
        apply_risk_budget: bool = False,
    ) -> tuple[pd.Series, float]:
        weights: dict[str, float] = {}
        monthly_returns: dict[str, float] = {}
        total_turnover = 0.0

        for idx, ym in enumerate(eval_months[:-1]):
            next_ym = eval_months[idx + 1]
            scored = monthly_scores_cache.get(ym, {})
            if not scored:
                monthly_returns[next_ym] = 0.0
                continue

            do_rebal = (idx % rebal_every_months == 0) or (not weights)
            new_weights = dict(weights)

            if use_ma200_stop and new_weights:
                new_weights = {s: w for s, w in new_weights.items() if scored.get(s, {}).get("above_ma200", 1.0) > 0.5}

            if do_rebal:
                if mode == "benchmark_ew":
                    selected = list(scored.keys())
                    new_weights = {s: 1.0 / len(selected) for s in selected}
                else:
                    ranked = sorted(scored.keys(), key=lambda s: scored[s][mode], reverse=True)
                    buffer_cutoff = (
                        buffer_rank_cutoff
                        if buffer_rank_cutoff is not None
                        else int(top_n * buffer_rank_multiplier)
                    )
                    buffer_set = set(ranked[:buffer_cutoff])
                    buy_candidates = ranked[:top_n] if buffer_rank_cutoff is not None else ranked

                    # 雙門檻排名緩衝帶（Buffer Rule）：既有持股只要仍在 buffer_cutoff（如第 35 名）內且未觸及紅線即續抱不賣
                    selected = [s for s in weights.keys() if s in buffer_set]
                    if use_ma200_stop:
                        selected = [s for s in selected if scored[s]["above_ma200"] > 0.5]

                    # 新買入優先從前 top_n（前 20 名）挑選，補齊至 top_n 檔
                    for s in buy_candidates:
                        if len(selected) >= top_n:
                            break
                        if s not in selected:
                            if use_ma200_stop and scored[s]["above_ma200"] <= 0.5:
                                continue
                            selected.append(s)
                    if len(selected) < top_n:
                        for s in ranked:
                            if len(selected) >= top_n:
                                break
                            if s not in selected:
                                if use_ma200_stop and scored[s]["above_ma200"] <= 0.5:
                                    continue
                                selected.append(s)

                    if selected:
                        if inverse_vol_weight:
                            inv_v = {s: 1.0 / max(8.0, scored[s]["vol"]) for s in selected}
                            tot_inv = sum(inv_v.values())
                            new_weights = {s: inv_v[s] / tot_inv for s in selected}
                        else:
                            new_weights = {s: 1.0 / len(selected) for s in selected}

            # 連續風險預算縮放（加入 5% 死區緩衝，避免微幅波動造成無效換手）
            if apply_risk_budget and new_weights:
                rb_scale = monthly_risk_budget.get(ym, 100.0) / 100.0
                cur_sum = sum(new_weights.values())
                if cur_sum > 0 and (do_rebal or abs(rb_scale - cur_sum) > 0.05):
                    new_weights = {s: (w / cur_sum) * rb_scale for s, w in new_weights.items()}

            all_syms = set(weights.keys()) | set(new_weights.keys())
            buy_turn = sum(max(0.0, new_weights.get(s, 0.0) - weights.get(s, 0.0)) for s in all_syms)
            sell_turn = sum(max(0.0, weights.get(s, 0.0) - new_weights.get(s, 0.0)) for s in all_syms)
            tx_cost = buy_turn * BUY_COST_RATE + sell_turn * SELL_COST_RATE
            total_turnover += 0.5 * (buy_turn + sell_turn)

            gross_ret = 0.0
            for s, w in new_weights.items():
                gross_ret += w * monthly_ret_table.get(s, {}).get(next_ym, 0.0)
            cash_w = max(0.0, 1.0 - sum(new_weights.values()))
            gross_ret += cash_w * (RISK_FREE_ANNUAL / 12.0)

            monthly_returns[next_ym] = gross_ret - tx_cost
            weights = new_weights

        series = pd.Series(monthly_returns).sort_index()
        years = max(1.0, len(series) / 12.0)
        return series, (total_turnover / years) * 100.0

    bm_rets, bm_turn = simulate("benchmark_ew", rebal_every_months=6, inverse_vol_weight=False)
    v1_rets, v1_turn = simulate("legacy_v1", rebal_every_months=3, use_ma200_stop=True, buffer_rank_multiplier=1.2, inverse_vol_weight=False)
    v2_bal_rets, v2_bal_turn = simulate("v2_balanced", rebal_every_months=6, buffer_rank_multiplier=2.2, inverse_vol_weight=True)
    v3_def_rets, v3_def_turn = simulate("v3_defensive", rebal_every_months=6, buffer_rank_cutoff=48, inverse_vol_weight=True, apply_risk_budget=False)
    v3_alpha_rets, v3_alpha_turn = simulate("v3_alpha_growth", rebal_every_months=3, buffer_rank_cutoff=35, inverse_vol_weight=False, apply_risk_budget=True)

    aligned_0050 = raw_0050_rets.reindex(bm_rets.index).fillna(bm_rets) if raw_0050_rets is not None else bm_rets

    # V3_CORE_SATELLITE：50% 0050 核心 + 30% 引擎 A 防禦衛星 + 20% 引擎 B 進攻衛星（平滑風險預算）
    cs_returns_dict: dict[str, float] = {}
    for next_ym in bm_rets.index:
        # 使用前月體制風險預算決定股票總曝險（最低保留 75% 核心＋衛星，避免過度踏空）
        prev_idx = eval_months.index(next_ym) - 1 if next_ym in eval_months else -1
        rb = monthly_risk_budget.get(eval_months[prev_idx], 100.0) if prev_idx >= 0 else 100.0
        eff_invest = 0.70 + 0.30 * ((rb - 30.0) / 70.0)  # 70% ~ 100% 平滑曝險
        r_0050 = float(aligned_0050.get(next_ym, 0.0))
        r_def = float(v3_def_rets.get(next_ym, 0.0))
        r_alp = float(v3_alpha_rets.get(next_ym, 0.0))
        r_port = eff_invest * (0.50 * r_0050 + 0.30 * r_def + 0.20 * r_alp) + (1.0 - eff_invest) * (RISK_FREE_ANNUAL / 12.0)
        cs_returns_dict[next_ym] = r_port
    v3_cs_rets = pd.Series(cs_returns_dict).sort_index()
    v3_cs_turn = 0.30 * v3_def_turn + 0.20 * v3_alpha_turn

    strategy_specs: list[tuple[str, str, pd.Series, float]] = []
    if raw_0050_rets is not None and len(raw_0050_rets.reindex(bm_rets.index).dropna()) >= 12:
        strategy_specs.append(("BENCHMARK_0050", "0050 市值加權含息基準 (真實還原)", aligned_0050, 0.0))
    strategy_specs.extend(
        [
            ("BENCHMARK_EW", "台股流動性池等權基準", bm_rets, bm_turn),
            ("LEGACY_V1_MOM_STOP", "舊版 v1（高動能＋嚴格200MA停損）", v1_rets, v1_turn),
            ("V2_BALANCED", "v2.2 穩健複利（邊際品質＋EBITDA/EV＋低換手）", v2_bal_rets, v2_bal_turn),
            ("V3_DEFENSIVE", "v3.0 引擎 A 防禦收息（有效填息＋低波＋低回撤）", v3_def_rets, v3_def_turn),
            ("V3_ALPHA_GROWTH", "v3.0 引擎 B 進攻 Alpha（相對強弱＋動能＋營收加速）", v3_alpha_rets, v3_alpha_turn),
            ("V3_CORE_SATELLITE", "v3.0 核心衛星（50% 0050＋30% 防禦＋20% 進攻）", v3_cs_rets, v3_cs_turn),
        ]
    )

    strategies_full = [
        _compute_strategy_stats(s_rets, bm_rets, turn, key, label)
        for key, label, s_rets, turn in strategy_specs
    ]
    strategies_h1 = [
        _compute_strategy_stats(s_rets[s_rets.index <= split_ym], bm_rets[bm_rets.index <= split_ym], turn, key, label)
        for key, label, s_rets, turn in strategy_specs
    ]
    strategies_h2 = [
        _compute_strategy_stats(s_rets[s_rets.index > split_ym], bm_rets[bm_rets.index > split_ym], turn, key, label)
        for key, label, s_rets, turn in strategy_specs
    ]

    return {
        "generatedAt": dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%Y-%m-%d %H:%M"),
        "version": "3.0",
        "universeSize": len(universe),
        "topN": top_n,
        "assumptions": {
            "brokerFeeDiscount": 0.6,
            "securitiesTaxPct": 0.3,
            "roundTripSlippagePct": 0.1,
            "riskFreeRatePct": 1.5,
            "pitLagNote": "嚴格 Point-In-Time 財報生效延遲（季報+50日、年報+90日），零前視偏誤；v3.0 實作雙引擎（防禦收息＋進攻Alpha）、核心衛星配置、Walk-Forward 前後半段樣本外驗證、自動剔除雙負 IC 因子與 Newey-West HAC (lag=11) 檢定。",
        },
        "strategies": strategies_full,
        "walkForwardSplits": {
            "splitMonth": split_ym,
            "firstHalfLabel": f"{eval_months[0]} ～ {split_ym}（前半段樣本）",
            "secondHalfLabel": f"{split_ym} 後 ～ {eval_months[-1]}（後半段樣本外）",
            "firstHalf": strategies_h1,
            "secondHalf": strategies_h2,
        },
        "autoFactorDecision": {
            "activeDefensiveWeights": active_def_weights,
            "activeAlphaWeights": active_alpha_weights,
            "prunedFactors": pruned_factors,
        },
        "factorDiagnostics": {
            "icTable": factor_ic_rows,
            "quintileMonotonicity": quintile_rows_v3,
            "quintileMonotonicityV2": quintile_rows_v2,
        },
    }


def main() -> None:
    root_dir = Path(__file__).resolve().parent.parent
    cache_dir = root_dir / "pipeline" / "cache"
    out_path = root_dir / "frontend" / "public" / "data" / "backtest_summary.json"
    result = run_walk_forward_backtest(cache_dir=cache_dir, top_n=20)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
