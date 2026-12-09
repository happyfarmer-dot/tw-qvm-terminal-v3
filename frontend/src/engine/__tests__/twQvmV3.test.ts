import { describe, expect, it } from 'vitest';
import { calculatePortfolioSizing } from '../portfolioSizing';
import { computeContinuousRiskBudgetPct, evaluateRegimeSuggestion } from '../ratingAndRegime';
import { rankBatchWithZScore } from '../scoringBatchZ';
import { MOCK_TW_STOCKS } from './fixtures/testTwStocks';

describe('TW-QVM v3.0 Dual-Engine, Continuous Risk Budget & Core-Satellite', () => {
  it('computes smooth continuous riskBudgetPct between 30% and 100%', () => {
    const calm = computeContinuousRiskBudgetPct({
      indexClose: 23500,
      ma200: 22000,
      drawdown20dPct: 2.0,
      annualizedVol20dPct: 14.0,
      vixClose: 15.0,
    });
    const caution = computeContinuousRiskBudgetPct({
      indexClose: 21400,
      ma200: 22000,
      drawdown20dPct: 7.0,
      annualizedVol20dPct: 22.0,
      vixClose: 22.0,
    });
    const panic = computeContinuousRiskBudgetPct({
      indexClose: 17500,
      ma200: 22000,
      drawdown20dPct: 18.0,
      annualizedVol20dPct: 40.0,
      vixClose: 40.0,
    });

    expect(calm).toBe(100);
    expect(caution).toBeGreaterThan(30);
    expect(caution).toBeLessThan(100);
    expect(panic).toBe(30);

    const regEval = evaluateRegimeSuggestion(
      { indexClose: 21400, ma200: 22000, drawdown20dPct: 7, annualizedVol20dPct: 22, vixClose: 22 },
      'NORMAL'
    );
    expect(regEval.riskBudgetPct).toBe(caution);
  });

  it('assigns dual-engine scores and engine positioning (Defensive Income vs Alpha Growth)', () => {
    const base = MOCK_TW_STOCKS.filter((s) => s.recommendedProfile === 'standard');
    const enriched = base.map((s, idx) => {
      if (idx === 0) {
        // Strong Engine B Alpha Growth stock
        return {
          ...s,
          dividendYieldPct: 1.2,
          annualizedVolPct: 36,
          mom12m1mSharpe: 2.1,
          rs6mVs0050Pct: 28.5,
          revAccelPct: 22.0,
          revNear12mHigh: true,
          earningsMomentumProxy: 9.5,
          trendSlopeScore: 24,
          institutionalFlow: {
            asOfDate: '2026-12-08',
            foreignNet60dLots: 5000,
            trustNet60dLots: 3000,
            dealerNet60dLots: 100,
            totalInstNet60dLots: 8100,
            trustConsecutiveBuyDays: 5,
            trustFlowToTurnover20d: 4.5,
            trustFlowToTurnover60d: 3.2,
            foreignFlowToTurnover60d: 2.1,
            instFlowTrend: 'ACCUMULATING' as const,
            marginChange20dPct: 2.0,
            marginWarningFlag: false,
            summaryNote: '',
          },
        };
      }
      if (idx === 1) {
        // Strong Engine A Defensive Income stock
        return {
          ...s,
          dividendYieldPct: 6.2,
          annualizedVolPct: 12.5,
          mom12m1mSharpe: 0.1,
          rs6mVs0050Pct: -8.0,
          revAccelPct: -2.0,
          earningsMomentumProxy: 0.2,
          compoundingMetrics: {
            fillRate5yPct: 100,
            avgFillDays5y: 25,
            filledEvents5y: 5,
            totalEvents5y: 5,
            dividendCagr5yPct: 5,
            consecutiveCashDivYears: 10,
            capitalReserveDivFlag: false,
            latestAnnualCashDiv: 5,
            totalReturnCagr1yPct: 12,
            totalReturnCagr3yPct: 11,
            totalReturnCagr5yPct: 10,
            maxDrawdown3yPct: 11,
            maxDrawdown5yPct: 14,
            sharpe3y: 1.1,
            sortino3y: 1.3,
            calmar3y: 1.0,
            downsideVol120dPct: 9.5,
            roicStability5y: 1.5,
            fcfPositiveYears5y: 5,
          },
        };
      }
      return s;
    });

    const rankedGrowth = rankBatchWithZScore(enriched, 'NORMAL', 'GROWTH', 100);
    const rankedDef = rankBatchWithZScore(enriched, 'NORMAL', 'CONSERVATIVE', 100);

    const alphaStockInGrowth = rankedGrowth.find((r) => r.stock.id === enriched[0].id)!;
    const defStockInDef = rankedDef.find((r) => r.stock.id === enriched[1].id)!;

    expect(alphaStockInGrowth.enginePositioning).toBe('ALPHA_GROWTH');
    expect(alphaStockInGrowth.alphaGrowthScorePct).toBeGreaterThan(
      alphaStockInGrowth.defensiveScorePct ?? 0
    );
    expect(defStockInDef.enginePositioning).toBe('DEFENSIVE_INCOME');
    expect(defStockInDef.defensiveScorePct).toBeGreaterThan(
      defStockInDef.alphaGrowthScorePct ?? 0
    );
  });

  it('allocates Core-Satellite 50/30/20 sleeves and applies riskBudgetPct cash buffer', () => {
    const candidates = [
      {
        id: 'TW-0050',
        symbol: '0050',
        name: '元大台灣50',
        sector: '市值型ETF',
        valuationProfile: 'etf_market_factor' as const,
        enginePositioning: 'CORE_ETF' as const,
        price: 195,
        annualizedVolPct: 20,
        finalScore: 85,
        grade: 'A' as const,
      },
      {
        id: 'TW-2412',
        symbol: '2412',
        name: '中華電',
        sector: '通信網路業',
        valuationProfile: 'standard' as const,
        enginePositioning: 'DEFENSIVE_INCOME' as const,
        price: 125,
        annualizedVolPct: 11,
        finalScore: 82,
        grade: 'A' as const,
      },
      {
        id: 'TW-2345',
        symbol: '2345',
        name: '智邦',
        sector: '半導體業',
        valuationProfile: 'standard' as const,
        enginePositioning: 'ALPHA_GROWTH' as const,
        price: 680,
        annualizedVolPct: 38,
        finalScore: 84,
        grade: 'A' as const,
      },
    ];

    const resFull = calculatePortfolioSizing(candidates, {
      totalActiveCapital: 1_000_000,
      portfolioMode: 'SATELLITE',
      minWeightPct: 4,
      maxWeightPct: 60,
      sectorCapPct: 35,
      applySectorScaling: true,
      sizingMode: 'CORE_SATELLITE',
      core0050Pct: 50,
      defensiveSatellitePct: 30,
      alphaSatellitePct: 20,
      riskBudgetPct: 100,
      applyRiskBudgetCashBuffer: true,
    });

    const w0050 = resFull.allocations.find((a) => a.candidate.symbol === '0050')!.finalWeightPct;
    const wDef = resFull.allocations.find((a) => a.candidate.symbol === '2412')!.finalWeightPct;
    const wAlpha = resFull.allocations.find((a) => a.candidate.symbol === '2345')!.finalWeightPct;

    expect(w0050).toBeCloseTo(50, 1);
    expect(wDef).toBeCloseTo(30, 1);
    expect(wAlpha).toBeCloseTo(20, 1);
    expect(resFull.cashReservePct).toBeCloseTo(0, 1);

    // Low riskBudgetPct (30%) -> 30% cash buffer (70% invested)
    const resDefensive = calculatePortfolioSizing(candidates, {
      totalActiveCapital: 1_000_000,
      portfolioMode: 'SATELLITE',
      minWeightPct: 4,
      maxWeightPct: 60,
      sectorCapPct: 35,
      applySectorScaling: true,
      sizingMode: 'CORE_SATELLITE',
      core0050Pct: 50,
      defensiveSatellitePct: 30,
      alphaSatellitePct: 20,
      riskBudgetPct: 30,
      applyRiskBudgetCashBuffer: true,
    });

    expect(resDefensive.totalWeightPct).toBeCloseTo(70, 1);
    expect(resDefensive.cashReservePct).toBeCloseTo(30, 1);
    expect(resDefensive.riskBudgetCashBufferPct).toBeCloseTo(30, 1);
  });
});
