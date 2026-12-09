from __future__ import annotations

from pathlib import Path
import pandas as pd

from pipeline.calculators.compounding_metrics import compute_compounding_metrics
from pipeline.calculators.etf_metrics import compute_etf_metrics, load_etf_watchlist_json
from pipeline.calculators.institutional_flow import compute_institutional_flow_metrics


def test_fill_dividend_rate_and_capital_reserve_flag() -> None:
    dates = pd.date_range("2022-01-03", periods=800, freq="B")
    prices = [100.0 + i * 0.05 for i in range(len(dates))]
    df = pd.DataFrame(
        {
            "date": [d.strftime("%Y-%m-%d") for d in dates],
            "close": prices,
            "max": [p + 1.0 for p in prices],
            "adj_close": prices,
        }
    )
    ex_date = dates[200].strftime("%Y-%m-%d")
    div_res = [
        {
            "date": ex_date,
            "before_price": prices[199],
            "after_price": prices[199] - 5.0,
            "stock_and_cache_dividend": 5.0,
            "stock_or_cache_dividend": "息",
        }
    ]
    dividend_rows = [
        {
            "CashExDividendTradingDate": "2022-07-01",
            "CashEarningsDistribution": 4.0,
            "CashStatutorySurplus": 0.0,
        },
        {
            "CashExDividendTradingDate": "2023-07-01",
            "CashEarningsDistribution": 1.0,
            "CashStatutorySurplus": 4.0,  # 80% 資本公積配息 -> 配老本警訊
        },
    ]

    comp = compute_compounding_metrics(
        adj_df=df,
        div_res_rows=div_res,
        dividend_rows=dividend_rows,
    )
    assert comp["fillRate5yPct"] == 100.0
    assert comp["avgFillDays5y"] is not None and comp["avgFillDays5y"] > 0
    assert comp["capitalReserveDivFlag"] is True
    assert comp["totalReturnCagr3yPct"] is not None and comp["totalReturnCagr3yPct"] > 0
    assert comp["maxDrawdown3yPct"] is not None


def test_institutional_flow_and_margin_warning() -> None:
    inst_rows = []
    margin_rows = []
    for i in range(25):
        d = f"2026-11-{i + 1:02d}"
        inst_rows.append({"date": d, "name": "Foreign_Investor", "buy": 100_000, "sell": 500_000})
        inst_rows.append({"date": d, "name": "Investment_Trust", "buy": 50_000, "sell": 100_000})
        margin_rows.append({"date": d, "MarginPurchaseTodayBalance": 10_000 + i * 200})

    res = compute_institutional_flow_metrics(inst_rows, margin_rows, lookback_days=25)
    assert res["instFlowTrend"] == "DISTRIBUTING"
    assert res["marginWarningFlag"] is True
    assert res["totalInstNet60dLots"] < 0


def test_etf_watchlist_and_bond_etf_metrics() -> None:
    root = Path(__file__).resolve().parents[1]
    etfs = load_etf_watchlist_json(root / "etf_watchlist.json")
    assert len(etfs) >= 20
    profiles = {e["etfProfile"] for e in etfs}
    assert profiles == {"etf_market_factor", "etf_high_dividend", "etf_bond"}

    bond_meta = next(e for e in etfs if e["symbol"] == "00679B")
    dates = pd.date_range("2023-01-03", periods=760, freq="B")
    df = pd.DataFrame(
        {
            "date": [d.strftime("%Y-%m-%d") for d in dates],
            "close": [30.0] * len(dates),
            "max": [30.5] * len(dates),
            "adj_close": [30.0 * (1.0 + 0.045 * (i / 252.0)) for i in range(len(dates))],
        }
    )
    div_res = [
        {
            "date": dates[-60].strftime("%Y-%m-%d"),
            "before_price": 30.0,
            "after_price": 29.6,
            "stock_and_cache_dividend": 1.5,
            "stock_or_cache_dividend": "息",
        }
    ]
    etf_m = compute_etf_metrics(
        meta=bond_meta,
        adj_df=df,
        div_res_rows=div_res,
        dividend_rows=[],
        tech={"price": 30.0, "reportDate": dates[-1].strftime("%Y-%m-%d"), "trendVsMa200Pct": -2.5},
        us_macro={"tnxYieldPct": 4.65},
    )
    assert etf_m["taxRatePct"] == 0.0
    assert etf_m["trailingYieldPct"] == 5.0
    assert etf_m["yieldSpreadVsTnxPct"] == 0.35
    assert etf_m["bondRatePositionLabel"] is not None and "高檔鎖息區" in etf_m["bondRatePositionLabel"]


def test_industry_differentiation_profile_classification() -> None:
    from pipeline.calculators.cyclical_metrics import recommend_valuation_profile

    # AI 伺服器／電腦及週邊設備業不得因「設備」二字誤分到半導體設備循環模型
    assert recommend_valuation_profile("電腦及週邊設備業", "2382", "廣達") == "standard"
    assert recommend_valuation_profile("25", "6669", "緯穎") == "standard"
    # 通信網路業（矽光子／光通訊）不得因公司全名含「光電」誤分到面板重資產模型
    assert recommend_valuation_profile("通信網路業", "3081", "聯亞光電工業股份有限公司") == "standard"
    # 建材營造業採完工入帳＋預收房地款（合約負債），應歸入 cyclical_inventory_order
    assert recommend_valuation_profile("建材營造業", "2548", "華固") == "cyclical_inventory_order"
    assert recommend_valuation_profile("14", "2542", "興富發") == "cyclical_inventory_order"
    # 面板光電業／航運業仍歸重資產循環
    assert recommend_valuation_profile("26", "2409", "友達") == "cyclical_heavy_asset"
    assert recommend_valuation_profile("15", "2603", "長榮") == "cyclical_heavy_asset"
    # 銀行與壽險金控分軌
    assert recommend_valuation_profile("17", "2886", "兆豐金") == "financial_bank"
    assert recommend_valuation_profile("17", "2881", "富邦金") == "financial_life_fhc"


def test_dynamic_etf_discovery_and_filtering() -> None:
    from pipeline.calculators.etf_metrics import (
        classify_discovered_etf,
        discover_dynamic_etf_universe,
        is_eligible_long_term_etf,
    )

    # 槓桿 / 反向 / 期貨 / 外幣級別必須自動排除
    assert is_eligible_long_term_etf("00631L", "元大台灣50正2") is False
    assert is_eligible_long_term_etf("00632R", "元大台灣50反1") is False
    assert is_eligible_long_term_etf("00642U", "期元大S&P石油") is False
    assert is_eligible_long_term_etf("00635U", "期元大S&P黃金") is False
    assert is_eligible_long_term_etf("00662K", "富邦NASDAQ美元") is False

    # 原型市值 / 高息 / 債券 / 主動原型 ETF 應納入
    assert is_eligible_long_term_etf("0052", "富邦科技") is True
    assert is_eligible_long_term_etf("00830", "國泰費城半導體") is True
    assert is_eligible_long_term_etf("00679B", "元大美債20年") is True
    assert is_eligible_long_term_etf("00981A", "主動統一台股增長") is True

    # 自動三軌分類驗證
    m_bond = classify_discovered_etf("00772B", "中信高評級公司債", "tpex")
    assert m_bond["etfProfile"] == "etf_bond" and m_bond["taxRatePct"] == 0.0
    m_hd = classify_discovered_etf("00927", "群益半導體收益", "twse")
    assert m_hd["etfProfile"] == "etf_high_dividend" and m_hd["taxRatePct"] == 0.1
    m_mkt = classify_discovered_etf("0052", "富邦科技", "twse")
    assert m_mkt["etfProfile"] == "etf_market_factor" and m_mkt["taxRatePct"] == 0.1

    # 動態合併清單應保留精選 ETF 並依成交額納入新 ETF
    curated = [
        {
            "symbol": "0050",
            "name": "元大台灣50",
            "etfProfile": "etf_market_factor",
            "sector": "市值型ETF",
            "expenseRatioPct": 0.15,
            "aumBillionTwd": 450.0,
            "taxRatePct": 0.1,
        }
    ]

    class _FakeTwseTpex:
        _twse_day_all = {
            "0050": {"name": "元大台灣50", "trading_money": 5_000_000_000.0},
            "0052": {"name": "富邦科技", "trading_money": 900_000_000.0},
            "00631L": {"name": "元大台灣50正2", "trading_money": 2_000_000_000.0},
            "00999": {"name": "超冷門ETF", "trading_money": 100_000.0},
        }
        _tpex_quotes = {
            "00772B": {"name": "中信高評級公司債", "trading_money": 300_000_000.0},
        }

        def get_snapshot(self, sym: str) -> dict:
            if sym in self._twse_day_all:
                q = self._twse_day_all[sym]
                return {"name": q["name"], "marketType": "twse", "dailyQuote": q}
            q = self._tpex_quotes[sym]
            return {"name": q["name"], "marketType": "tpex", "dailyQuote": q}

    merged = discover_dynamic_etf_universe(
        curated_etfs=curated,
        twse_tpex=_FakeTwseTpex(),
        min_turnover_twd=5_000_000.0,
        max_total_etfs=50,
    )
    syms = [e["symbol"] for e in merged]
    assert "0050" in syms
    assert "0052" in syms
    assert "00772B" in syms
    assert "00631L" not in syms  # 槓桿排除
    assert "00999" not in syms  # 低流動性排除


def test_compact_price_history_extraction_and_split_alignment() -> None:
    from pipeline.calculators.adj_price import extract_compact_price_history

    dates = pd.date_range("2024-01-02", periods=300, freq="B")
    # 模擬 1 拆 4 後最新價 50 元，adj_close 平滑遞增至 200
    adj_vals = [150.0 + i * 0.167 for i in range(len(dates))]
    close_vals = [v if i < 200 else v * 0.25 for i, v in enumerate(adj_vals)]
    df = pd.DataFrame(
        {
            "date": [d.strftime("%Y-%m-%d") for d in dates],
            "close": close_vals,
            "adj_close": adj_vals,
        }
    )
    pts = extract_compact_price_history(df, step_days=5, max_points=120)
    assert len(pts) >= 50
    # 最後一點必須精確對齊最新收盤價，且起點也平滑縮放至同尺標（無 4 倍斷層）
    assert abs(pts[-1]["close"] - close_vals[-1]) < 0.05
    assert pts[0]["close"] < close_vals[-1] * 1.2
    assert pts[-1]["ma200"] is not None and pts[-1]["ma200"] > 0


def test_taiex_jump_outlier_guard() -> None:
    from pipeline.calculators.regime_detector import detect_taiex_regime

    dates = pd.date_range("2025-01-02", periods=220, freq="B")
    rows = [{"date": d.strftime("%Y-%m-%d"), "close": 23000.0 + i * 5.0} for i, d in enumerate(dates)]
    # 注入一筆 +40% 單日異常跳空資料點
    rows[210]["close"] = 38886.28
    res = detect_taiex_regime(rows)
    assert res["regime"] == "NORMAL"
    assert res["annualizedVol20dPct"] is not None and res["annualizedVol20dPct"] < 15.0
    assert any("異常資料點" in r for r in res["reasons"])


def test_newey_west_tstat_and_robust_zscore() -> None:
    import numpy as np
    from pipeline.backtest_engine import _newey_west_tstat, _zscore_pct

    # 高度正自相關序列（模擬重疊 12M IC）：Newey-West t-stat 必須明顯小於未修正 t-stat
    t = np.linspace(0, 4, 60)
    ac_series = 0.06 + 0.04 * np.sin(t)
    raw_t = float(ac_series.mean() / (ac_series.std(ddof=1) / np.sqrt(len(ac_series))))
    nw_t = _newey_west_tstat(ac_series, max_lag=11)
    assert 0 < nw_t < raw_t

    # Robust Z-Score 抗單一極端值干擾
    scores = _zscore_pct({"A": 10.0, "B": 12.0, "C": 14.0, "D": 16.0, "OUTLIER": 9999.0}, higher_is_better=True)
    assert scores["D"] > scores["C"] > scores["B"] > scores["A"]
    assert 40.0 <= scores["C"] <= 60.0


def test_twse_etf_nav_normalization() -> None:
    from pipeline.providers.twse_tpex_client import TwseTpexClient

    payload = {
        "a1": [
            {
                "msgArray": [
                    {"a": "0050", "e": "50.50", "f": "50.00", "g": "1.00"},
                    {"a": "00679B", "e": "30.00", "f": "30.30", "g": ""},
                ]
            }
        ]
    }
    parsed = TwseTpexClient.normalize_etf_nav_payload(payload)
    assert parsed["0050"]["premiumDiscountPct"] == 1.0
    assert parsed["00679B"]["estimatedNav"] == 30.3
    assert parsed["00679B"]["premiumDiscountPct"] is not None and parsed["00679B"]["premiumDiscountPct"] < 0


def test_twse_altered_trading_full_cash_delivery() -> None:
    from pipeline.providers.twse_tpex_client import TwseTpexClient

    client = TwseTpexClient()
    client._twse_info = {
        "1213": {"name": "大飲", "sector": "食品工業", "marketType": "twse"},
        "2330": {"name": "台積電", "sector": "半導體業", "marketType": "twse"},
    }
    client._tpex_info = {
        "3293": {"name": "鈊象", "sector": "文化創意業", "marketType": "tpex"},
    }
    # 尚未載入端點時必須回傳 None（嚴格反靜默失真）
    assert client.get_snapshot("2330")["isFullCashDeliveryOrSuspended"] is None

    # 成功載入 TWT85U 後：命中 True、未命中 False、上櫃無端點維持 None
    client._twse_altered = TwseTpexClient.normalize_twse_altered_trading(
        [{"Code": "1213", "Name": "大飲"}, {"Code": "2314", "Name": "台揚"}]
    )
    client._twse_altered_loaded = True
    assert client.get_snapshot("1213")["isFullCashDeliveryOrSuspended"] is True
    assert client.get_snapshot("2330")["isFullCashDeliveryOrSuspended"] is False
    assert client.get_snapshot("3293")["isFullCashDeliveryOrSuspended"] is None





