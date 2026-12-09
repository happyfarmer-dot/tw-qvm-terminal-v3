import { describe, expect, it } from 'vitest';
import { evaluateEtfRating, evaluateEtfStageZero } from '../etfScoring';
import { evaluateAssetClassMix } from '../portfolioSizing';
import { getRiskProfilePolicy, getStockWeightsForRiskAndRegime } from '../riskProfile';
import {
  computeEffectiveFilledYield,
  computeLongHorizonMomentumPct,
  computeOcfThresholdScorePct,
  rankBatchWithZScore,
} from '../scoringBatchZ';
import { adviseHoldingExit, calculateTwFrictionCost, getTwSecuritiesTaxRate } from '../tradeAdvisor';
import type { EtfMetrics, HoldingPosition, TwStockCandidate } from '../types';
import { MOCK_TW_STOCKS } from './fixtures/testTwStocks';

function makeSampleEtf(overrides: Partial<EtfMetrics> = {}): EtfMetrics {
  return {
    etfProfile: 'etf_market_factor',
    issuer: '元大投信',
    benchmarkName: '臺灣50指數',
    expenseRatioPct: 0.25,
    aumBillionTwd: 460,
    distributionFreq: 'semiannual',
    taxRatePct: 0.1,
    premiumDiscountPct: 0.1,
    trailingYieldPct: 3.4,
    trailing12mCashDiv: 5.8,
    totalReturnExceedsYield: true,
    fillRate5yPct: 100,
    avgFillDays5y: 18,
    dividendCagr5yPct: 9.2,
    consecutiveCashDivYears: 10,
    totalReturnCagr1yPct: 22.0,
    totalReturnCagr3yPct: 16.5,
    totalReturnCagr5yPct: 14.8,
    maxDrawdown3yPct: 14.2,
    sharpe3y: 1.15,
    sortino3y: 1.65,
    calmar3y: 1.16,
    biasFromMa200Pct: 1.5,
    durationYears: null,
    creditRating: null,
    yieldSpreadVsTnxPct: null,
    bondRatePositionLabel: null,
    ...overrides,
  };
}

describe('TW-QVM v2: Risk Profiles, ETF 3-Track Scoring, Tax Rates & Exit Discipline', () => {
  it('applies exact Taiwan securities tax by asset class (0.3% stock / 0.1% equity ETF / 0% bond ETF)', () => {
    expect(getTwSecuritiesTaxRate('standard')).toBe(0.003);
    expect(getTwSecuritiesTaxRate('etf_market_factor')).toBe(0.001);
    expect(getTwSecuritiesTaxRate('etf_high_dividend')).toBe(0.001);
    expect(getTwSecuritiesTaxRate('etf_bond')).toBe(0);

    const stockCost = calculateTwFrictionCost(1_000_000, { feeDiscount: 0.6 }, 'standard');
    const eqEtfCost = calculateTwFrictionCost(1_000_000, { feeDiscount: 0.6 }, 'etf_market_factor');
    const bondEtfCost = calculateTwFrictionCost(1_000_000, { feeDiscount: 0.6 }, 'etf_bond');

    expect(stockCost.securitiesTax).toBe(3000);
    expect(eqEtfCost.securitiesTax).toBe(1000);
    expect(bondEtfCost.securitiesTax).toBe(0);
    expect(bondEtfCost.securitiesTaxRatePct).toBe(0);
  });

  it('scores high-quality Market ETF as A-grade and blocks high-premium or tiny-AUM ETFs in Stage Zero', () => {
    const good0050 = evaluateEtfRating({
      metrics: makeSampleEtf(),
      avgDailyTurnover20dTWD: 2_500_000_000,
      regime: 'NORMAL',
      riskProfile: 'BALANCED',
    });
    expect(good0050.stageZero.passed).toBe(true);
    expect(good0050.finalGrade).toBe('A');
    expect(good0050.leftSideAccumulateSignal).toBe(true);

    const highPremium = evaluateEtfStageZero(
      makeSampleEtf({ premiumDiscountPct: 3.8 }),
      100_000_000
    );
    expect(highPremium.passed).toBe(false);
    expect(highPremium.redFlags.some((f) => f.code === 'ETF_HIGH_PREMIUM')).toBe(true);

    const tinyAum = evaluateEtfStageZero(makeSampleEtf({ aumBillionTwd: 3.2 }), 50_000_000);
    expect(tinyAum.passed).toBe(false);
    expect(tinyAum.redFlags.some((f) => f.code === 'ETF_LOW_AUM')).toBe(true);
  });

  it('caps high-dividend yield-trap ETF (total return below yield) at C-grade', () => {
    const trapEtf = evaluateEtfRating({
      metrics: makeSampleEtf({
        etfProfile: 'etf_high_dividend',
        trailingYieldPct: 9.8,
        totalReturnCagr3yPct: 4.0,
        totalReturnExceedsYield: false,
        fillRate5yPct: 60,
      }),
      avgDailyTurnover20dTWD: 800_000_000,
      regime: 'NORMAL',
      riskProfile: 'CONSERVATIVE',
    });
    expect(trapEtf.finalGrade).toBe('C');
    expect(trapEtf.antiBiasReasons.length).toBeGreaterThan(0);
  });

  it('enforces Risk Profile exit rules: ETFs never stop out on 200MA break; CONSERVATIVE skips P1 stock whipsaw', () => {
    const baseHolding: HoldingPosition = {
      id: 'H-TEST',
      symbol: '0050',
      name: '元大台灣50',
      sector: '市值型ETF',
      valuationProfile: 'etf_market_factor',
      shares: 2000,
      costPrice: 180,
      currentPrice: 145,
      highestPriceSinceEntry: 190,
      atr20: 4,
      ma60: 165,
      ma120: 170,
      ma200: 172,
      daysBelow200Ma: 12,
      moatPermanentlyBroken: false,
      stopDrawdownThresholdPct: 15,
      currentRating: {
        finalScore: 84,
        baseGrade: 'A',
        finalGrade: 'A',
        antiBiasDowngraded: false,
        antiBiasReasons: [],
        qRatioPct: 88,
        vRatioPct: 82,
        mRatioPct: 80,
        regime: 'DEFENSIVE',
        weights: { wQ: 25, wV: 27, wM: 48 },
        firstTranchePct: 0.3,
        stageZero: { passed: true, gradeOverride: null, redFlags: [], pendingManualChecks: [] },
      },
      currentBreakdown: { sQ: 35, sV: 29, sM: 20 },
    };

    const etfExit = adviseHoldingExit({
      holding: baseHolding,
      totalActivePortfolioValue: 1_500_000,
      riskProfile: 'BALANCED',
    });
    expect(etfExit.primaryPriority).toBe('HOLD');
    expect(etfExit.actionLabel).toContain('免停損');

    const stockHolding: HoldingPosition = {
      ...baseHolding,
      symbol: '2330',
      name: '台積電',
      sector: '半導體業',
      valuationProfile: 'standard',
    };

    const consStockExit = adviseHoldingExit({
      holding: stockHolding,
      totalActivePortfolioValue: 5_000_000,
      riskProfile: 'CONSERVATIVE',
    });
    expect(consStockExit.primaryPriority).toBe('HOLD');

    const growthStockExit = adviseHoldingExit({
      holding: stockHolding,
      totalActivePortfolioValue: 5_000_000,
      riskProfile: 'GROWTH',
    });
    expect(growthStockExit.primaryPriority).toBe('P1');
  });

  it('ranks stocks and ETFs together under RiskProfile weights and evaluates Core-Satellite asset mix', () => {
    const etfCandidate: TwStockCandidate = {
      ...MOCK_TW_STOCKS[0],
      id: 'TW-00679B',
      symbol: '00679B',
      name: '元大美債20年',
      assetClass: 'etf',
      sector: '長天期美債ETF',
      recommendedProfile: 'etf_bond',
      etfMetrics: makeSampleEtf({
        etfProfile: 'etf_bond',
        expenseRatioPct: 0.17,
        aumBillionTwd: 310,
        taxRatePct: 0,
        trailingYieldPct: 5.1,
        yieldSpreadVsTnxPct: 0.6,
        creditRating: 'AA+',
        totalReturnCagr3yPct: 4.5,
        maxDrawdown3yPct: 11.0,
        biasFromMa200Pct: -2.0,
      }),
    };

    const ranked = rankBatchWithZScore([...MOCK_TW_STOCKS, etfCandidate], 'NORMAL', 'CONSERVATIVE');
    const bondRow = ranked.find((r) => r.stock.symbol === '00679B');
    expect(bondRow).toBeDefined();
    expect(bondRow?.etfRating?.profile).toBe('etf_bond');
    expect(bondRow?.rating.finalScore).toBeGreaterThanOrEqual(75);

    const wCons = getStockWeightsForRiskAndRegime('CONSERVATIVE', 'NORMAL');
    const wGrowth = getStockWeightsForRiskAndRegime('GROWTH', 'NORMAL');
    expect(wCons.wC).toBeGreaterThan(wGrowth.wC);
    expect(wGrowth.wM).toBeGreaterThan(wCons.wM);

    const policy = getRiskProfilePolicy('CONSERVATIVE');
    const mix = evaluateAssetClassMix(
      [
        { valuationProfile: 'etf_bond', weightPct: 40 },
        { valuationProfile: 'etf_market_factor', weightPct: 20 },
        { valuationProfile: 'etf_high_dividend', weightPct: 20 },
        { valuationProfile: 'standard', weightPct: 20 },
      ],
      policy.targetAllocation
    );
    expect(mix.every((m) => m.status === 'OK')).toBe(true);
  });

  it('routes financial and cyclical stocks to dedicated Fin-QVM and Cyclical-QVM models inside rankBatchWithZScore', () => {
    const finStock = MOCK_TW_STOCKS.find((s) => s.recommendedProfile === 'financial_bank');
    const cycStock = MOCK_TW_STOCKS.find((s) => s.recommendedProfile === 'cyclical_heavy_asset');
    const ranked = rankBatchWithZScore(MOCK_TW_STOCKS, 'NORMAL', 'BALANCED');

    if (finStock && finStock.financialMetrics) {
      const finRow = ranked.find((r) => r.stock.id === finStock.id);
      expect(finRow?.rating.weights).toEqual({ wQ: 40, wV: 40, wM: 20 });
    }
    if (cycStock) {
      const cycRow = ranked.find((r) => r.stock.id === cycStock.id);
      expect(cycRow?.rating.weights).toEqual({ wQ: 30, wV: 40, wM: 30 });
    }
  });

  it('applies v2.1 statistical calibrations: EffectiveFilledYield, saturated OCF threshold, and anti-chasing penalty', () => {
    const tinyYieldHighBeta: TwStockCandidate = {
      ...MOCK_TW_STOCKS[0],
      dividendYieldPct: 0.5,
      compoundingMetrics: {
        fillRate5yPct: 100,
        avgFillDays5y: 1,
        filledEvents5y: 5,
        totalEvents5y: 5,
        dividendCagr5yPct: 0,
        consecutiveCashDivYears: 5,
        capitalReserveDivFlag: false,
        latestAnnualCashDiv: 0.5,
        totalReturnCagr1yPct: 10,
        totalReturnCagr3yPct: 10,
        totalReturnCagr5yPct: 10,
        maxDrawdown3yPct: 30,
        maxDrawdown5yPct: 35,
        sharpe3y: 0.5,
        sortino3y: 0.7,
        calmar3y: 0.3,
        downsideVol120dPct: 25,
        roicStability5y: 10,
        fcfPositiveYears5y: 4,
      },
    };
    const realHighYield: TwStockCandidate = {
      ...tinyYieldHighBeta,
      dividendYieldPct: 6.0,
      compoundingMetrics: { ...tinyYieldHighBeta.compoundingMetrics!, fillRate5yPct: 95 },
    };
    const capReserveTrap: TwStockCandidate = {
      ...realHighYield,
      compoundingMetrics: {
        ...realHighYield.compoundingMetrics!,
        capitalReserveDivFlag: true,
      },
    };

    expect(computeEffectiveFilledYield(realHighYield)).toBeGreaterThan(
      computeEffectiveFilledYield(tinyYieldHighBeta) * 5
    );
    expect(computeEffectiveFilledYield(capReserveTrap)).toBeLessThan(
      computeEffectiveFilledYield(realHighYield)
    );

    // OCF 飽和門檻：95% 與 250% 皆達 100 滿分（不懲罰擴產期資本支出龍頭）
    expect(computeOcfThresholdScorePct(95)).toBe(100);
    expect(computeOcfThresholdScorePct(250)).toBe(100);
    expect(computeOcfThresholdScorePct(45)).toBeLessThan(50);

    // 長抱防追高保護：溫和位階 (+5%) 分數高於過度正乖離 (+40% + 高動能)
    const calmScore = computeLongHorizonMomentumPct({
      revMomSubPct: 75,
      priceMomSubPct: 50,
      trendSlopeScore: 5,
      mom12m1mSharpe: 0.8,
      riskProfile: 'BALANCED',
    });
    const overheatedScore = computeLongHorizonMomentumPct({
      revMomSubPct: 75,
      priceMomSubPct: 95,
      trendSlopeScore: 40,
      mom12m1mSharpe: 2.6,
      riskProfile: 'BALANCED',
    });
    expect(calmScore).toBeGreaterThan(overheatedScore);
  });

  it('v2.2: resists extreme outliers via Median/MAD Z-Score, isolates trackRank, and caps low-completeness ETFs at B', () => {
    // 1. Robust Z-Score 抗極端值干擾（無 999 寫死扭曲）
    const ranked = rankBatchWithZScore(MOCK_TW_STOCKS, 'NORMAL', 'BALANCED');
    const stdRows = ranked.filter((r) => r.track === 'standard');
    expect(stdRows.length).toBeGreaterThan(0);
    expect(stdRows[0].trackRank).toBe(1);
    expect(stdRows[0].trackTotal).toBe(stdRows.length);

    // 2. 缺失欄位動態權重歸一化＋低完整度 (< 50%) 最高鎖定 B 級
    const sparseEtf = makeSampleEtf({
      etfProfile: 'etf_market_factor',
      expenseRatioPct: 0.15,
      aumBillionTwd: 200,
      premiumDiscountPct: null,
      totalReturnCagr3yPct: null,
      totalReturnCagr1yPct: null,
      sortino3y: null,
      sharpe3y: null,
      maxDrawdown3yPct: null,
      fillRate5yPct: null,
      trailingYieldPct: null,
      biasFromMa200Pct: null,
    });
    const sparseRes = evaluateEtfRating({
      metrics: sparseEtf,
      avgDailyTurnover20dTWD: 500_000_000,
      regime: 'NORMAL',
      riskProfile: 'BALANCED',
    });
    expect(sparseRes.dataCompletenessPct).toBeLessThan(50);
    expect(sparseRes.finalGrade).not.toBe('A');
  });
});

