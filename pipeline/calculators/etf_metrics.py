from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Optional

import pandas as pd

from pipeline.calculators.compounding_metrics import compute_compounding_metrics


def _safe_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


def load_etf_watchlist_json(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        etfs = raw.get("etfs", []) if isinstance(raw, dict) else []
        return [e for e in etfs if isinstance(e, dict) and e.get("symbol")]
    except Exception:
        return []


EXCLUDED_ETF_SUFFIXES = ("L", "R", "U", "C", "K")
EXCLUDED_ETF_NAME_KEYWORDS = ("正2", "反1", "反2", "槓桿", "反向", "期", "原油", "黃金", "白銀", "黃豆", "銅", "美元指數")
HIGH_DIV_ETF_KEYWORDS = ("高股息", "高息", "優息", "股利", "息收", "配息", "填息", "存股", "收益")
BOND_ETF_KEYWORDS = ("債", "美債", "公債", "公司債", "金融債", "電信債", "投等")


def is_eligible_long_term_etf(symbol: str, name: str = "") -> bool:
    """
    篩選適合長期複利與現金流配置的台灣原型 ETF：
    - 代號須為 00 開頭（4–6 碼，如 0050、006208、00679B、00981A）
    - 排除槓桿 (L/正2)、反向 (R/反1)、期貨商品 (U/期)、外幣重複級別 (C/K)
    """
    s = (symbol or "").strip().upper()
    if not s.startswith("00") or len(s) < 4 or len(s) > 6:
        return False
    if s[-1] in EXCLUDED_ETF_SUFFIXES:
        return False
    if any(bad in (name or "") for bad in EXCLUDED_ETF_NAME_KEYWORDS):
        return False
    return True


def classify_discovered_etf(symbol: str, name: str, market_type: str) -> dict[str, Any]:
    s = symbol.strip().upper()
    nm = (name or s).strip()
    is_bond = s.endswith("B") or any(kw in nm for kw in BOND_ETF_KEYWORDS)
    is_high_div = (not is_bond) and any(kw in nm for kw in HIGH_DIV_ETF_KEYWORDS)

    if is_bond:
        etf_profile = "etf_bond"
        sector = "短天期美債ETF" if ("0-1" in nm or "1-3" in nm or "短" in nm) else (
            "長天期美債ETF" if ("美債" in nm or "公債" in nm) else "投資級公司債ETF"
        )
        default_ter = 0.25
        tax_rate = 0.0
    elif is_high_div:
        etf_profile = "etf_high_dividend"
        sector = "高股息ETF"
        default_ter = 0.45
        tax_rate = 0.1
    else:
        etf_profile = "etf_market_factor"
        sector = "主動式ETF" if s.endswith("A") else (
            "低波因子ETF" if "低波" in nm else "市值／主題型ETF"
        )
        default_ter = 0.40
        tax_rate = 0.1

    yf_suffix = ".TWO" if market_type == "tpex" else ".TW"
    return {
        "symbol": s,
        "name": nm,
        "marketType": "tpex" if market_type == "tpex" else "twse",
        "etfProfile": etf_profile,
        "sector": sector,
        "issuer": "台灣掛牌投信",
        "benchmarkName": f"{nm} 追蹤指數",
        "expenseRatioPct": default_ter,
        "aumBillionTwd": 20.0,  # 動態探索 ETF 預設規模基準（已通過流動性門檻）
        "distributionFreq": "monthly" if "月" in nm else "quarterly",
        "taxRatePct": tax_rate,
        "yfinanceTicker": f"{s}{yf_suffix}",
        "autoDiscovered": True,
    }


def discover_dynamic_etf_universe(
    *,
    curated_etfs: list[dict[str, Any]],
    twse_tpex: Any,
    min_turnover_twd: float = 5_000_000.0,
    max_total_etfs: int = 160,
) -> list[dict[str, Any]]:
    """
    零額度全市場台股 ETF 動態探索漏斗：
    1. 保留全部 etf_watchlist.json 核心精選 ETF（具備精確費用率、AUM 與信評資料）並置於最高優先序。
    2. 掃描 TWSE + TPEx 當日全市場快照中的所有 00* 原型 ETF（自動排除正2/反1/期貨/外幣重複級別）。
    3. 保留當日成交金額 >= 500 萬元（或已有快取）之全台灣流動性 ETF，依成交金額排序取至 max_total_etfs（預設 160 檔，幾乎涵蓋全台灣所有主流原型股票與債券 ETF）。
    """
    by_sym: dict[str, dict[str, Any]] = {}
    ordered: list[dict[str, Any]] = []
    for item in curated_etfs:
        s = str(item.get("symbol") or "").strip().upper()
        if s and s not in by_sym:
            by_sym[s] = dict(item)
            ordered.append(by_sym[s])

    twse_syms = set(getattr(twse_tpex, "_twse_day_all", {}).keys())
    tpex_syms = set(getattr(twse_tpex, "_tpex_quotes", {}).keys())
    all_syms = twse_syms | tpex_syms
    if not all_syms:
        return ordered

    discovered: list[tuple[float, dict[str, Any]]] = []
    for sym in all_syms:
        s = str(sym).strip().upper()
        if s in by_sym or not s.startswith("00"):
            continue
        snap = twse_tpex.get_snapshot(s)
        quote = snap.get("dailyQuote") or {}
        name = str(snap.get("name") or "")
        if not is_eligible_long_term_etf(s, name):
            continue
        turnover = float(quote.get("trading_money") or 0.0)
        if turnover < min_turnover_twd:
            continue
        mkt = str(snap.get("marketType") or ("tpex" if s in tpex_syms and s not in twse_syms else "twse"))
        meta = classify_discovered_etf(s, name, mkt)
        discovered.append((turnover, meta))

    discovered.sort(key=lambda x: x[0], reverse=True)
    slots = max(0, max_total_etfs - len(ordered))
    for _, meta in discovered[:slots]:
        ordered.append(meta)
    return ordered


def compute_etf_metrics(
    *,
    meta: dict[str, Any],
    adj_df: pd.DataFrame,
    div_res_rows: list[dict[str, Any]],
    dividend_rows: list[dict[str, Any]],
    tech: dict[str, Any],
    us_macro: Optional[dict[str, Any]] = None,
    premium_discount_pct: Optional[float] = None,
) -> dict[str, Any]:
    """
    計算台股 ETF 三軌專屬結構與績效指標（市值/因子、高股息、債券）：
    - 結構與成本：expenseRatioPct, aumBillionTwd, distributionFreq, taxRatePct, premiumDiscountPct
    - 現金流與填息：trailingYieldPct, fillRate5yPct, avgFillDays5y, dividendCagr5yPct, totalReturnExceedsYield
    - 風險調整報酬：totalReturnCagr1yPct/3yPct/5yPct, sharpe3y, sortino3y, calmar3y, maxDrawdown3yPct
    - 債券專屬：durationYears, creditRating, yieldSpreadVsTnxPct, bondRatePositionLabel
    """
    comp = compute_compounding_metrics(
        adj_df=adj_df,
        div_res_rows=div_res_rows,
        dividend_rows=dividend_rows,
    )

    latest_price = _safe_float(tech.get("price"))
    # 近 12 個月累計現金股利計算
    trailing_12m_div = 0.0
    latest_date = str(tech.get("reportDate") or "")[:10]
    cutoff_date = ""
    if len(latest_date) == 10 and latest_date[:4].isdigit():
        cutoff_date = f"{int(latest_date[:4]) - 1}{latest_date[4:]}"

    seen_dates: set[str] = set()
    for row in dividend_rows or []:
        d = str(row.get("CashExDividendTradingDate") or row.get("date") or "")[:10]
        if cutoff_date and d and d < cutoff_date:
            continue
        amt = (_safe_float(row.get("CashEarningsDistribution")) or 0.0) + (
            _safe_float(row.get("CashStatutorySurplus")) or 0.0
        )
        if amt > 0:
            trailing_12m_div += amt
            seen_dates.add(d)

    if trailing_12m_div <= 0 and div_res_rows:
        for row in div_res_rows:
            d = str(row.get("date") or "")[:10]
            if cutoff_date and d and d < cutoff_date:
                continue
            amt = _safe_float(row.get("stock_and_cache_dividend")) or 0.0
            if amt > 0 and d not in seen_dates:
                trailing_12m_div += amt
                seen_dates.add(d)

    trailing_yield_pct: Optional[float] = None
    if latest_price and latest_price > 0 and trailing_12m_div > 0:
        trailing_yield_pct = round((trailing_12m_div / latest_price) * 100.0, 2)

    # 檢查是否「賺股息賠價差」（3Y 含息年化報酬 >= 殖利率 或 1Y 含息年化報酬 >= 殖利率）
    cagr3 = comp.get("totalReturnCagr3yPct")
    cagr1 = comp.get("totalReturnCagr1yPct")
    ref_cagr = cagr3 if cagr3 is not None else cagr1
    total_return_exceeds_yield: Optional[bool] = None
    if ref_cagr is not None and trailing_yield_pct is not None:
        total_return_exceeds_yield = bool(ref_cagr >= trailing_yield_pct * 0.85)

    # 美債 10Y 殖利率利差與利率位階（債券 ETF 關鍵定錨）
    tnx = _safe_float((us_macro or {}).get("tnxYieldPct"))
    yield_spread_vs_tnx: Optional[float] = None
    if trailing_yield_pct is not None and tnx is not None:
        yield_spread_vs_tnx = round(trailing_yield_pct - tnx, 2)

    etf_profile = str(meta.get("etfProfile") or "etf_market_factor")
    bond_rate_label: Optional[str] = None
    if etf_profile == "etf_bond" and tnx is not None:
        if tnx >= 4.5:
            bond_rate_label = f"美債 10Y 殖利率 {tnx:.2f}% 處於高檔鎖息區（債券左側甜美區）"
        elif tnx >= 3.8:
            bond_rate_label = f"美債 10Y 殖利率 {tnx:.2f}% 處於中性合理息收區"
        else:
            bond_rate_label = f"美債 10Y 殖利率 {tnx:.2f}% 偏低（留意債價追高風險）"

    return {
        "etfProfile": etf_profile,
        "issuer": str(meta.get("issuer") or ""),
        "benchmarkName": str(meta.get("benchmarkName") or ""),
        "expenseRatioPct": _safe_float(meta.get("expenseRatioPct")),
        "aumBillionTwd": _safe_float(meta.get("aumBillionTwd")),
        "distributionFreq": str(meta.get("distributionFreq") or "quarterly"),
        "taxRatePct": _safe_float(meta.get("taxRatePct")) if meta.get("taxRatePct") is not None else 0.1,
        "premiumDiscountPct": _safe_float(premium_discount_pct),
        "trailingYieldPct": trailing_yield_pct,
        "trailing12mCashDiv": round(trailing_12m_div, 3) if trailing_12m_div > 0 else None,
        "totalReturnExceedsYield": total_return_exceeds_yield,
        "fillRate5yPct": comp.get("fillRate5yPct"),
        "avgFillDays5y": comp.get("avgFillDays5y"),
        "dividendCagr5yPct": comp.get("dividendCagr5yPct"),
        "consecutiveCashDivYears": comp.get("consecutiveCashDivYears"),
        "totalReturnCagr1yPct": comp.get("totalReturnCagr1yPct"),
        "totalReturnCagr3yPct": comp.get("totalReturnCagr3yPct"),
        "totalReturnCagr5yPct": comp.get("totalReturnCagr5yPct"),
        "maxDrawdown3yPct": comp.get("maxDrawdown3yPct"),
        "sharpe3y": comp.get("sharpe3y"),
        "sortino3y": comp.get("sortino3y"),
        "calmar3y": comp.get("calmar3y"),
        "biasFromMa200Pct": _safe_float(tech.get("trendVsMa200Pct")),
        "durationYears": _safe_float(meta.get("durationYears")),
        "creditRating": meta.get("creditRating"),
        "yieldSpreadVsTnxPct": yield_spread_vs_tnx,
        "bondRatePositionLabel": bond_rate_label,
        "compoundingSnapshot": comp,
    }
