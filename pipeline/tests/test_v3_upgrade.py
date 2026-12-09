from __future__ import annotations

import pandas as pd

from pipeline.calculators.financial_ratios import (
    compute_earnings_momentum_proxy,
    compute_monthly_revenue_momentum,
)
from pipeline.calculators.institutional_flow import compute_institutional_flow_metrics
from pipeline.calculators.regime_detector import (
    compute_continuous_risk_budget_pct,
    detect_taiex_regime,
)
from pipeline.calculators.technical_metrics import compute_technical_metrics
from pipeline.providers.twse_tpex_client import TwseTpexClient


def test_v3_normalized_institutional_flow_and_margin() -> None:
    inst_rows = []
    margin_rows = []
    for i in range(25):
        d = f"2026-11-{i + 1:02d}"
        inst_rows.append({"date": d, "name": "Investment_Trust", "buy": 200_000, "sell": 50_000})
        inst_rows.append({"date": d, "name": "Foreign_Investor", "buy": 300_000, "sell": 100_000})
        margin_rows.append({"date": d, "MarginPurchaseTodayBalance": 5000 + i * 20})

    res = compute_institutional_flow_metrics(
        inst_rows=inst_rows,
        margin_rows=margin_rows,
        latest_price=100.0,
        avg_daily_turnover_20d_twd=500_000_000.0,
        major_holder_change_4w=1.25,
    )
    assert res["trustFlowToTurnover20d"] is not None and res["trustFlowToTurnover20d"] > 0
    assert res["trustFlowToTurnover60d"] is not None and res["trustFlowToTurnover60d"] > 0
    assert res["foreignFlowToTurnover60d"] is not None and res["foreignFlowToTurnover60d"] > 0
    assert res["majorHolder400LotsPctChange4w"] == 1.25
    assert res["marginChange20dPct"] is not None and res["marginWarningFlag"] is False


def test_v3_margin_and_tdcc_normalizers() -> None:
    m = TwseTpexClient.normalize_margin_rows(
        [{"股票代號": "2330", "融資今日餘額": "12,345", "日期": "1151208"}]
    )
    assert "2330" in m
    assert m["2330"]["MarginPurchaseTodayBalance"] == 12345.0
    assert m["2330"]["date"] == "2026-12-08"

    tdcc = TwseTpexClient.normalize_tdcc_400_rows(
        [
            {"證券代號": "2330", "持股分級": "12", "占集保庫存數比例%": "10.5"},
            {"證券代號": "2330", "持股分級": "15", "占集保庫存數比例%": "55.2"},
            {"證券代號": "2330", "持股分級": "1", "占集保庫存數比例%": "2.0"},
        ]
    )
    assert tdcc["2330"] == 65.7


def test_v3_rev_accel_near_high_and_earnings_momentum() -> None:
    rev_rows = []
    # 24 months of accelerating revenue
    for i in range(24):
        yr = 2025 + (i // 12)
        mo = (i % 12) + 1
        base = 1000.0 if yr == 2025 else (1100.0 if mo <= 9 else 1500.0)
        rev_rows.append({"revenue_year": yr, "revenue_month": mo, "revenue": base})

    yoy3, yoy12, near_high = compute_monthly_revenue_momentum(rev_rows)
    assert yoy3 is not None and yoy12 is not None
    assert yoy3 > yoy12
    assert near_high is True

    income_rows = [
        {"date": "2025-09-30", "type": "Revenue", "value": 1000},
        {"date": "2025-09-30", "type": "GrossProfit", "value": 300},
        {"date": "2025-12-31", "type": "Revenue", "value": 1000},
        {"date": "2025-12-31", "type": "GrossProfit", "value": 320},
        {"date": "2026-03-31", "type": "Revenue", "value": 1000},
        {"date": "2026-03-31", "type": "GrossProfit", "value": 330},
        {"date": "2026-06-30", "type": "Revenue", "value": 1000},
        {"date": "2026-06-30", "type": "GrossProfit", "value": 340},
        {"date": "2026-09-30", "type": "Revenue", "value": 1000},
        {"date": "2026-09-30", "type": "GrossProfit", "value": 380},
    ]
    em = compute_earnings_momentum_proxy(income_rows, round(yoy3 - yoy12, 2))
    assert em is not None and em > 0


def test_v3_rs_vs_0050_and_continuous_risk_budget() -> None:
    dates = pd.date_range("2025-01-02", periods=270, freq="B")
    date_strs = [d.strftime("%Y-%m-%d") for d in dates]
    bm_series = pd.Series([100.0 * (1.0003 ** i) for i in range(len(dates))], index=date_strs)
    st_prices = [100.0 * (1.0012 ** i) for i in range(len(dates))]
    df = pd.DataFrame(
        {
            "date": date_strs,
            "close": st_prices,
            "max": [p + 1 for p in st_prices],
            "min": [p - 1 for p in st_prices],
            "adj_close": st_prices,
            "adj_max": [p + 1 for p in st_prices],
            "adj_min": [p - 1 for p in st_prices],
            "Trading_money": [500_000_000.0] * len(dates),
        }
    )
    tech = compute_technical_metrics(df, benchmark_0050_series=bm_series)
    assert tech["rs3mVs0050Pct"] is not None and tech["rs3mVs0050Pct"] > 0
    assert tech["rs6mVs0050Pct"] is not None and tech["rs6mVs0050Pct"] > 0
    assert tech["rs12mVs0050Pct"] is not None and tech["rs12mVs0050Pct"] > 0

    rb_calm = compute_continuous_risk_budget_pct(
        index_close=23500, ma200=22000, annualized_vol_20d_pct=14.0, vix_close=15.0
    )
    rb_mild = compute_continuous_risk_budget_pct(
        index_close=21500, ma200=22000, annualized_vol_20d_pct=22.0, vix_close=22.0
    )
    rb_panic = compute_continuous_risk_budget_pct(
        index_close=18000, ma200=22000, annualized_vol_20d_pct=38.0, vix_close=38.0
    )
    assert rb_calm == 100.0
    assert 30.0 < rb_mild < 100.0
    assert rb_panic == 30.0

    reg = detect_taiex_regime(
        [{"date": d, "close": 23000.0 + i * 2.0} for i, d in enumerate(date_strs[:220])]
    )
    assert reg["regime"] == "NORMAL"
    assert reg["riskBudgetPct"] == 100.0
