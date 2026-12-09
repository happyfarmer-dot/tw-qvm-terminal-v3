from __future__ import annotations

import math
from typing import Any, Optional

import pandas as pd


def compute_continuous_risk_budget_pct(
    *,
    index_close: Optional[float],
    ma200: Optional[float],
    annualized_vol_20d_pct: Optional[float],
    vix_close: Optional[float],
) -> float:
    """
    v3.0 連續風險預算計算器（30% - 100%）：
    綜合 TAIEX 200MA 乖離、近 20 日年化波動率與美股 VIX 平滑遞減，取代一刀切二元切換。
    """
    penalty = 0.0
    if index_close is not None and ma200 is not None and ma200 > 0:
        bias_pct = ((float(index_close) / float(ma200)) - 1.0) * 100.0
        if bias_pct < 0:
            penalty += min(30.0, abs(bias_pct) * 2.5)
    if annualized_vol_20d_pct is not None and float(annualized_vol_20d_pct) > 18.0:
        penalty += min(25.0, (float(annualized_vol_20d_pct) - 18.0) * 1.5)
    if vix_close is not None and float(vix_close) > 18.0:
        penalty += min(20.0, (float(vix_close) - 18.0) * 1.25)
    return round(max(30.0, min(100.0, 100.0 - penalty)), 1)


def detect_taiex_regime(
    price_rows: list[dict[str, Any]],
    us_macro: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """
    台美雙重市場體制判定器（v3.0 升級連續風險預算）：
    保留 NORMAL / DEFENSIVE 顯示標籤，並於底層平滑計算 riskBudgetPct (30%–100%)：
    1. 台股加權指數轉弱：(收盤 < 200MA) 且 (近 20 日最大回撤 > 10% 或 20 日年化波動率 > 25%)
    2. 美股總經風險升溫：(S&P 500 < 200MA) 且 (VIX ≥ 25)
    """
    reasons: list[str] = []

    us_defensive = False
    vix_val: Optional[float] = None
    if us_macro:
        sp = us_macro.get("sp500") or {}
        sp_close = sp.get("close")
        sp_ma200 = sp.get("ma200")
        vix = us_macro.get("vixClose")
        if vix is not None:
            vix_val = float(vix)
        sp_below = sp_close is not None and sp_ma200 is not None and float(sp_close) < float(sp_ma200)
        vix_high = vix_val is not None and vix_val >= 25.0
        if sp_below:
            reasons.append(f"美股 S&P 500 ({float(sp_close):,.0f}) 低於 200MA ({float(sp_ma200):,.0f})")
        if vix_high and vix_val is not None:
            reasons.append(f"美股恐慌指數 VIX 達 {vix_val:.1f}（≥ 25 警戒線）")
        us_defensive = sp_below and vix_high

    if not price_rows:
        tw_reasons = ["大盤指數資料缺失"]
        rb = compute_continuous_risk_budget_pct(
            index_close=None, ma200=None, annualized_vol_20d_pct=None, vix_close=vix_val
        )
        return {
            "regime": "DEFENSIVE" if us_defensive else "NORMAL",
            "riskBudgetPct": rb,
            "indexSymbol": "TAIEX",
            "indexClose": None,
            "ma200": None,
            "drawdown20dPct": None,
            "annualizedVol20dPct": None,
            "reasons": (reasons + tw_reasons) if us_defensive else ["大盤指數資料缺失，預設維持常態模式"],
            "usMacro": us_macro,
        }

    df = pd.DataFrame(price_rows).copy()
    if "close" not in df.columns:
        rb = compute_continuous_risk_budget_pct(
            index_close=None, ma200=None, annualized_vol_20d_pct=None, vix_close=vix_val
        )
        return {
            "regime": "DEFENSIVE" if us_defensive else "NORMAL",
            "riskBudgetPct": rb,
            "indexSymbol": "TAIEX",
            "indexClose": None,
            "ma200": None,
            "drawdown20dPct": None,
            "annualizedVol20dPct": None,
            "reasons": (reasons + ["大盤指數欄位缺失"]) if us_defensive else ["大盤指數欄位缺失，預設維持常態模式"],
            "usMacro": us_macro,
        }

    df["close"] = pd.to_numeric(df["close"], errors="coerce")
    df = df[df["close"].notna() & (df["close"] > 0)].copy()
    if "date" in df.columns:
        df = df.sort_values("date").drop_duplicates(subset=["date"], keep="last")

    # 單日跳空異常值防呆檢查（單日漲跌幅絕對值 > 12% 視為異常資料點，排除於波動率／回撤計算外）
    raw_close = df["close"].astype(float).reset_index(drop=True)
    clean_values: list[float] = []
    outlier_count = 0
    for val in raw_close:
        if clean_values:
            prev = clean_values[-1]
            if prev > 0 and abs(val / prev - 1.0) > 0.12:
                outlier_count += 1
                continue
        clean_values.append(float(val))

    if outlier_count > 0:
        reasons.append(f"偵測並排除 {outlier_count} 筆大盤單日跳空異常資料點 (> ±12%)")

    close = pd.Series(clean_values, dtype=float)
    if len(close) < 20:
        rb = compute_continuous_risk_budget_pct(
            index_close=round(float(close.iloc[-1]), 2) if len(close) else None,
            ma200=None,
            annualized_vol_20d_pct=None,
            vix_close=vix_val,
        )
        return {
            "regime": "DEFENSIVE" if us_defensive else "NORMAL",
            "riskBudgetPct": rb,
            "indexSymbol": "TAIEX",
            "indexClose": round(float(close.iloc[-1]), 2) if len(close) else None,
            "ma200": None,
            "drawdown20dPct": None,
            "annualizedVol20dPct": None,
            "reasons": reasons if us_defensive else (reasons + ["大盤歷史交易日不足 20 天"]),
            "usMacro": us_macro,
        }

    latest_close = round(float(close.iloc[-1]), 2)
    ma200 = round(float(close.tail(200).mean()), 2) if len(close) >= 200 else None

    # 近 20 個交易日最大回撤 (%)
    win20 = close.tail(20)
    rolling_peak = win20.cummax()
    drawdowns = (rolling_peak - win20) / rolling_peak * 100.0
    max_dd_20d = round(float(drawdowns.max()), 2)

    # 近 20 日年化波動率 (%)
    rets20 = close.tail(21).pct_change().dropna()
    rets20 = rets20[rets20.abs() <= 0.12]
    vol_20d = (
        round(float(rets20.std(ddof=1)) * math.sqrt(252) * 100.0, 2)
        if len(rets20) >= 10
        else None
    )

    below_ma200 = ma200 is not None and latest_close < ma200
    deep_dd = max_dd_20d > 10.0
    high_vol = vol_20d is not None and vol_20d > 25.0

    if below_ma200 and ma200 is not None:
        reasons.append(f"加權指數 ({latest_close:,.0f}) 低於 200MA ({ma200:,.0f})")
    if deep_dd:
        reasons.append(f"近 20 日最大回撤 {max_dd_20d:.2f}% (> 10%)")
    if high_vol and vol_20d is not None:
        reasons.append(f"近 20 日年化波動率 {vol_20d:.2f}% (> 25%)")

    tw_defensive = below_ma200 and (deep_dd or high_vol)
    regime = "DEFENSIVE" if (tw_defensive or us_defensive) else "NORMAL"
    risk_budget_pct = compute_continuous_risk_budget_pct(
        index_close=latest_close,
        ma200=ma200,
        annualized_vol_20d_pct=vol_20d,
        vix_close=vix_val,
    )
    if regime == "NORMAL" and not reasons:
        if us_macro:
            reasons.append(f"台美大盤皆位於安全區間，連續風險預算 {risk_budget_pct:.0f}%")
        else:
            reasons.append(f"大盤位於安全區間，連續風險預算 {risk_budget_pct:.0f}%")

    return {
        "regime": regime,
        "riskBudgetPct": risk_budget_pct,
        "indexSymbol": "TAIEX",
        "indexClose": latest_close,
        "ma200": ma200,
        "drawdown20dPct": max_dd_20d,
        "annualizedVol20dPct": vol_20d,
        "reasons": reasons,
        "usMacro": us_macro,
    }
