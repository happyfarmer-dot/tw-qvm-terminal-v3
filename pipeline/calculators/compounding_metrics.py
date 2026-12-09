from __future__ import annotations

import math
from typing import Any, Optional

import numpy as np
import pandas as pd


def _safe_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


def _compute_cagr(start_val: float, end_val: float, years: float) -> Optional[float]:
    if start_val <= 0 or end_val <= 0 or years <= 0:
        return None
    ratio = end_val / start_val
    if ratio <= 0:
        return None
    val = (ratio ** (1.0 / years) - 1.0) * 100.0
    return round(val, 2) if math.isfinite(val) else None


def _compute_max_drawdown_pct(series: pd.Series) -> Optional[float]:
    clean = pd.to_numeric(series, errors="coerce").dropna()
    if len(clean) < 10:
        return None
    running_max = clean.cummax()
    dd = (clean / running_max - 1.0) * 100.0
    min_dd = float(dd.min())
    return round(abs(min_dd), 2) if math.isfinite(min_dd) else None


def compute_fill_dividend_metrics(
    price_df: pd.DataFrame,
    div_res_rows: list[dict[str, Any]],
    dividend_rows: list[dict[str, Any]],
    max_fill_window_days: int = 252,
) -> dict[str, Any]:
    """
    計算台股專屬「真實填息與股利複利」指標：
    - fillRate5yPct：近 5 年除息事件中，於 252 個交易日內最高價回到除息前收盤價 (before_price) 的比例 (%)
    - avgFillDays5y：成功填息事件的平均填息交易天數
    - filledEvents5y / totalEvents5y：樣本數透明揭露（避免單一年度誤判）
    - dividendCagr5yPct：近 5 年（或可用年度）年度現金股利年複合成長率 (%)
    - consecutiveCashDivYears：連續配發現金股利年數
    - capitalReserveDivFlag：最新一期是否以資本公積/法定盈餘公積發放超過 50% 現金股利（配老本警訊）
    """
    empty: dict[str, Any] = {
        "fillRate5yPct": None,
        "avgFillDays5y": None,
        "filledEvents5y": 0,
        "totalEvents5y": 0,
        "dividendCagr5yPct": None,
        "consecutiveCashDivYears": 0,
        "capitalReserveDivFlag": None,
        "latestAnnualCashDiv": None,
    }

    # 1. 年度現金股利彙整與資本公積配息檢核
    annual_cash: dict[int, float] = {}
    latest_cap_res_flag: Optional[bool] = None
    latest_div_date = ""

    for row in dividend_rows or []:
        date_str = str(row.get("CashExDividendTradingDate") or row.get("date") or "")[:10]
        if len(date_str) < 4 or not date_str[:4].isdigit():
            continue
        yr = int(date_str[:4])
        cash_earn = _safe_float(row.get("CashEarningsDistribution")) or 0.0
        cash_surplus = _safe_float(row.get("CashStatutorySurplus")) or 0.0
        total_cash = cash_earn + cash_surplus
        if total_cash > 0:
            annual_cash[yr] = annual_cash.get(yr, 0.0) + total_cash
            if date_str >= latest_div_date:
                latest_div_date = date_str
                latest_cap_res_flag = (cash_surplus / total_cash) > 0.5

    # 若 dividend_rows 缺失但 div_res_rows 有資料（例如 ETF 僅有除息結果表）
    if not annual_cash and div_res_rows:
        for row in div_res_rows:
            date_str = str(row.get("date") or "")[:10]
            if len(date_str) < 4 or not date_str[:4].isdigit():
                continue
            yr = int(date_str[:4])
            div_amt = _safe_float(row.get("stock_and_cache_dividend")) or 0.0
            kind = str(row.get("stock_or_cache_dividend") or "息")
            if div_amt > 0 and ("息" in kind or kind == ""):
                annual_cash[yr] = annual_cash.get(yr, 0.0) + div_amt

    if annual_cash:
        sorted_yrs = sorted(annual_cash.keys())
        latest_yr = sorted_yrs[-1]
        empty["latestAnnualCashDiv"] = round(annual_cash[latest_yr], 3)

        # 連續配息年數（自最新配息年度往前計數）
        consec = 0
        cursor = latest_yr
        while cursor in annual_cash and annual_cash[cursor] > 0:
            consec += 1
            cursor -= 1
        empty["consecutiveCashDivYears"] = consec

        # 股利 CAGR（取 2–5 年區間，避開未完整年度）
        if len(sorted_yrs) >= 2:
            lookback_yrs = sorted_yrs[-6:] if len(sorted_yrs) >= 6 else sorted_yrs
            start_yr = lookback_yrs[0]
            end_yr = lookback_yrs[-1]
            span = end_yr - start_yr
            if span >= 1 and annual_cash[start_yr] > 0 and annual_cash[end_yr] > 0:
                cagr = _compute_cagr(annual_cash[start_yr], annual_cash[end_yr], float(span))
                if cagr is not None:
                    # 防止極端低基期膨脹，限制合理顯示範圍
                    empty["dividendCagr5yPct"] = round(max(-50.0, min(80.0, cagr)), 2)

    empty["capitalReserveDivFlag"] = latest_cap_res_flag

    # 2. 逐筆除息事件填息率與填息天數計算
    if price_df.empty or "date" not in price_df.columns or not div_res_rows:
        return empty

    df = price_df.copy()
    df["date_str"] = df["date"].astype(str).str.slice(0, 10)
    df = df.sort_values("date_str").reset_index(drop=True)
    dates = df["date_str"].tolist()
    highs = pd.to_numeric(df["max"] if "max" in df.columns else df["close"], errors="coerce").to_numpy()
    closes = pd.to_numeric(df["close"], errors="coerce").to_numpy()

    if not dates:
        return empty

    latest_price_date = dates[-1]
    latest_year = int(latest_price_date[:4]) if latest_price_date[:4].isdigit() else 2026
    cutoff_year = latest_year - 5

    # 篩選近 5 年含現金除息事件（且排除最近 15 個交易日內尚未有足夠觀察期的新事件）
    filled_days_list: list[int] = []
    total_events = 0
    filled_events = 0

    for row in div_res_rows:
        ev_date = str(row.get("date") or "")[:10]
        if len(ev_date) < 10 or not ev_date[:4].isdigit():
            continue
        ev_yr = int(ev_date[:4])
        if ev_yr < cutoff_year:
            continue

        div_amt = _safe_float(row.get("stock_and_cache_dividend")) or 0.0
        before_price = _safe_float(row.get("before_price"))
        if div_amt <= 0 or before_price is None or before_price <= 0:
            continue

        # 找到除息當日（含）之後的交易日索引
        start_idx = int(np.searchsorted(dates, ev_date, side="left"))
        if start_idx >= len(dates):
            continue
        # 若事件剛發生不到 10 個交易日且尚未填息，不納入分母避免低估填息率
        remaining_days = len(dates) - start_idx
        end_idx = min(len(dates), start_idx + max_fill_window_days)

        window_highs = highs[start_idx:end_idx]
        window_closes = closes[start_idx:end_idx]
        # 以日內最高價（若缺失則用收盤價）觸及除息前收盤價即算填息
        effective_highs = np.where(np.isfinite(window_highs), window_highs, window_closes)
        hit_indices = np.where(effective_highs >= before_price - 1e-6)[0]

        if len(hit_indices) > 0:
            total_events += 1
            filled_events += 1
            filled_days_list.append(int(hit_indices[0]) + 1)
        elif remaining_days >= 15:
            total_events += 1

    if total_events > 0:
        empty["totalEvents5y"] = total_events
        empty["filledEvents5y"] = filled_events
        empty["fillRate5yPct"] = round((filled_events / total_events) * 100.0, 1)
        if filled_days_list:
            empty["avgFillDays5y"] = round(float(np.mean(filled_days_list)), 1)

    return empty


def compute_compounding_metrics(
    *,
    adj_df: pd.DataFrame,
    div_res_rows: list[dict[str, Any]],
    dividend_rows: list[dict[str, Any]],
    annual_roic_series: Optional[list[float]] = None,
    annual_fcf_series: Optional[list[float]] = None,
    risk_free_rate_pct: float = 1.5,
) -> dict[str, Any]:
    """
    計算 1–3 年以上長期複利與下檔保護核心指標：
    - 真實填息與股利複利：fillRate5yPct, avgFillDays5y, dividendCagr5yPct, consecutiveCashDivYears, capitalReserveDivFlag
    - 含息長期複利報酬：totalReturnCagr1yPct, totalReturnCagr3yPct, totalReturnCagr5yPct
    - 下檔風險與風險調整報酬：maxDrawdown3yPct, maxDrawdown5yPct, sharpe3y, sortino3y, calmar3y, downsideVol120dPct
    - 護城河穩定度：roicStability5y, fcfPositiveYears5y
    """
    fill_info = compute_fill_dividend_metrics(adj_df, div_res_rows, dividend_rows)

    res: dict[str, Any] = {
        **fill_info,
        "totalReturnCagr1yPct": None,
        "totalReturnCagr3yPct": None,
        "totalReturnCagr5yPct": None,
        "maxDrawdown3yPct": None,
        "maxDrawdown5yPct": None,
        "sharpe3y": None,
        "sortino3y": None,
        "calmar3y": None,
        "downsideVol120dPct": None,
        "roicStability5y": None,
        "fcfPositiveYears5y": None,
    }

    if not adj_df.empty and "adj_close" in adj_df.columns:
        close = pd.to_numeric(adj_df["adj_close"], errors="coerce").dropna()
        n = len(close)
        if n >= 240:
            res["totalReturnCagr1yPct"] = _compute_cagr(float(close.iloc[-240]), float(close.iloc[-1]), 1.0)
        if n >= 720:
            res["totalReturnCagr3yPct"] = _compute_cagr(float(close.iloc[-720]), float(close.iloc[-1]), 3.0)
        elif n >= 480:
            years = n / 252.0
            res["totalReturnCagr3yPct"] = _compute_cagr(float(close.iloc[0]), float(close.iloc[-1]), years)

        if n >= 1200:
            res["totalReturnCagr5yPct"] = _compute_cagr(float(close.iloc[-1200]), float(close.iloc[-1]), 5.0)

        w3y = close.tail(min(n, 756))
        w5y = close.tail(min(n, 1260))
        res["maxDrawdown3yPct"] = _compute_max_drawdown_pct(w3y)
        res["maxDrawdown5yPct"] = _compute_max_drawdown_pct(w5y)

        # 3Y Sharpe / Sortino / Calmar (以 252 交易日年化)
        rets_3y = w3y.pct_change().dropna()
        if len(rets_3y) >= 120:
            ann_ret = float(rets_3y.mean()) * 252.0
            ann_vol = float(rets_3y.std(ddof=1)) * math.sqrt(252.0)
            rf = risk_free_rate_pct / 100.0
            if math.isfinite(ann_vol) and ann_vol > 1e-6:
                res["sharpe3y"] = round((ann_ret - rf) / ann_vol, 2)

            neg_rets = rets_3y[rets_3y < 0]
            if len(neg_rets) >= 10:
                down_dev = float(np.sqrt(np.mean(np.square(neg_rets)))) * math.sqrt(252.0)
                if math.isfinite(down_dev) and down_dev > 1e-6:
                    res["sortino3y"] = round((ann_ret - rf) / down_dev, 2)

            cagr3 = res["totalReturnCagr3yPct"]
            mdd3 = res["maxDrawdown3yPct"]
            if cagr3 is not None and mdd3 is not None and mdd3 > 0.5:
                res["calmar3y"] = round(cagr3 / mdd3, 2)

        # 120D 下檔波動率 (%)
        rets_120 = close.tail(min(n, 121)).pct_change().dropna()
        neg_120 = rets_120[rets_120 < 0]
        if len(neg_120) >= 8:
            dvol = float(np.sqrt(np.mean(np.square(neg_120)))) * math.sqrt(252.0) * 100.0
            if math.isfinite(dvol):
                res["downsideVol120dPct"] = round(dvol, 2)

    # 護城河 5 年穩定度（ROIC 均值與變異懲罰）
    if annual_roic_series:
        clean_roic = [float(x) for x in annual_roic_series if _safe_float(x) is not None]
        if clean_roic:
            mean_r = float(np.mean(clean_roic))
            std_r = float(np.std(clean_roic, ddof=0)) if len(clean_roic) >= 2 else 0.0
            # Stability index: 高均值 + 低波動得分高（例如均值 18%, 標準差 2% -> 18 / (1 + 2/10) = 15.0）
            stability = mean_r / (1.0 + std_r / 10.0)
            res["roicStability5y"] = round(stability, 2)

    if annual_fcf_series:
        clean_fcf = [float(x) for x in annual_fcf_series[-5:] if _safe_float(x) is not None]
        if clean_fcf:
            res["fcfPositiveYears5y"] = sum(1 for x in clean_fcf if x > 0)

    return res
