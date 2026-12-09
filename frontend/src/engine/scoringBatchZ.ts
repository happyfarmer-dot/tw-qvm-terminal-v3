import { evaluateCyclicalRating } from './cyclicalScoring';
import { evaluateEtfRating } from './etfScoring';
import { evaluateFinancialRating } from './financialScoring';
import { evaluateRating, getBaseGradeFromScore } from './ratingAndRegime';
import {
  getDualEngineBlendForRiskProfile,
  getRiskProfilePolicy,
} from './riskProfile';
import { evaluateStageZero } from './stageZero';
import type {
  BatchRankedStock,
  DimensionBreakdown,
  EnginePositioning,
  Grade,
  MarketRegime,
  RankingTrack,
  RatingResult,
  RiskProfile,
  StageZeroResult,
  TwStockCandidate,
  ValuationProfile,
} from './types';

export function resolveRankingTrack(profile: ValuationProfile): RankingTrack {
  if (profile === 'etf_market_factor') return 'etf_market_factor';
  if (profile === 'etf_high_dividend') return 'etf_high_dividend';
  if (profile === 'etf_bond') return 'etf_bond';
  if (profile === 'financial_bank' || profile === 'financial_life_fhc') return 'financial';
  if (profile === 'cyclical_heavy_asset' || profile === 'cyclical_inventory_order') return 'cyclical';
  return 'standard';
}

function isEtfProfile(profile: ValuationProfile): boolean {
  return (
    profile === 'etf_market_factor' ||
    profile === 'etf_high_dividend' ||
    profile === 'etf_bond'
  );
}

function isFinancialProfile(
  profile: ValuationProfile
): profile is 'financial_bank' | 'financial_life_fhc' {
  return profile === 'financial_bank' || profile === 'financial_life_fhc';
}

function isCyclicalProfile(
  profile: ValuationProfile
): profile is 'cyclical_heavy_asset' | 'cyclical_inventory_order' {
  return profile === 'cyclical_heavy_asset' || profile === 'cyclical_inventory_order';
}

export function normCdf(z: number): number {
  if (!Number.isFinite(z)) return 0.5;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

function medianOf(values: number[]): number {
  const valid = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
}

function meanAndStd(values: number[]): { mean: number; std: number } {
  const valid = values.filter(Number.isFinite);
  if (valid.length === 0) return { mean: 0, std: 0 };
  const mean = valid.reduce((acc, v) => acc + v, 0) / valid.length;
  if (valid.length < 2) return { mean, std: 0 };
  const variance =
    valid.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / valid.length;
  return { mean, std: Math.sqrt(variance) };
}

/**
 * v2.2 Robust Z-Score（中位數 Median + 中位數絕對偏差 MAD）：
 * 徹底消除單一極端異常值拉歪同產業分佈的問題；若 MAD = 0 則安全退回 Std。
 */
export function computeWinsorizedZScores(
  values: number[],
  higherIsBetter: boolean
): number[] {
  if (values.length === 0) return [];
  const oriented = values.map((v) => {
    const safe = Number.isFinite(v) ? v : 0;
    return higherIsBetter ? safe : -safe;
  });

  const med = medianOf(oriented);
  const absDevs = oriented.map((v) => Math.abs(v - med));
  const mad = medianOf(absDevs);
  const robustScale = 1.4826 * mad;

  let center = med;
  let scale = robustScale;
  if (scale < 1e-9) {
    const { mean, std } = meanAndStd(oriented);
    if (std < 1e-9) return oriented.map(() => 50);
    center = mean;
    scale = std;
  }

  return oriented.map((v) => {
    const rawZ = (v - center) / scale;
    const clippedZ = Math.max(-3, Math.min(3, rawZ));
    return Number((normCdf(clippedZ) * 100).toFixed(2));
  });
}

type BatchSubKeys =
  | 'roicPct'
  | 'gpaPct'
  | 'ocfToNiPct'
  | 'piotroskiRaw'
  | 'evToEbitda'
  | 'fcfYieldPct'
  | 'effectivePe'
  | 'dividendYieldPct'
  | 'mom12m1mSharpe'
  | 'revMomSpread'
  | 'trendSlopeScore'
  | 'fillRateProxy'
  | 'lowVolProxy'
  | 'lowDdProxy'
  | 'rs6mVs0050'
  | 'revAccel'
  | 'trustFlow'
  | 'earningsMom';

/**
 * v2.1 統計校準（修正原始填息率與低波/高息負相關偏差）：
 * 有效填息殖利率 = clamp(殖利率, 0, 12%) × (5年填息率 / 100) × (配老本懲罰 0.65)
 * 避免 0.5% 極低配息高波動股靠單日雜訊拿到 100% 填息假高分。
 */
export function computeEffectiveFilledYield(stock: TwStockCandidate): number {
  const rawYield = Math.max(0, Math.min(12, Number.isFinite(stock.dividendYieldPct) ? stock.dividendYieldPct : 0));
  const fr = stock.compoundingMetrics?.fillRate5yPct;
  const fillRatio =
    typeof fr === 'number' && Number.isFinite(fr)
      ? Math.max(0, Math.min(1, fr / 100))
      : stock.consecutive5yDividend
        ? 0.72
        : 0.45;
  const capResMultiplier = stock.compoundingMetrics?.capitalReserveDivFlag === true ? 0.65 : 1.0;
  return Number((rawYield * fillRatio * capResMultiplier).toFixed(3));
}

/**
 * v2.1 統計校準（修正 OCF 線性排序懲罰擴張期護城河龍頭）：
 * OCF/NI 採「飽和門檻效用」——達 90% 即證明盈餘含金量滿分 (100)，不因資本支出擴張而扣分。
 */
export function computeOcfThresholdScorePct(ocfToNiPct: number): number {
  if (!Number.isFinite(ocfToNiPct)) return 50;
  if (ocfToNiPct >= 90) return 100;
  if (ocfToNiPct >= 60) return Number((50 + ((ocfToNiPct - 60) / 30) * 50).toFixed(1));
  if (ocfToNiPct >= 0) return Number((15 + (ocfToNiPct / 60) * 35).toFixed(1));
  return 0;
}

/**
 * v3.0 動能評分：
 * - GROWTH（引擎 B）：解除嚴格防追高枷鎖，僅在乖離 > +60% 且高波動時微幅扣分。
 * - CONSERVATIVE / BALANCED：維持防追高紀律。
 */
export function computeLongHorizonMomentumPct(params: {
  revMomSubPct: number;
  priceMomSubPct: number;
  trendSlopeScore: number;
  mom12m1mSharpe: number;
  riskProfile: RiskProfile;
}): number {
  const { revMomSubPct, priceMomSubPct, trendSlopeScore, mom12m1mSharpe, riskProfile } = params;
  const bias = Number.isFinite(trendSlopeScore) ? trendSlopeScore : 0;

  if (riskProfile === 'GROWTH') {
    const bubblePenalty = bias > 60 ? Math.min(18, (bias - 60) * 0.4) : 0;
    return Number(
      Math.max(0, Math.min(100, revMomSubPct * 0.45 + priceMomSubPct * 0.55 - bubblePenalty)).toFixed(1)
    );
  }

  let antiChaseScore = 75;
  if (bias >= -12 && bias <= 12) {
    antiChaseScore = 92;
  } else if (bias < -12) {
    antiChaseScore = Math.max(55, 85 + (bias + 12) * 1.2);
  } else if (bias <= 25) {
    antiChaseScore = 78 - (bias - 12) * 1.5;
  } else {
    antiChaseScore = Math.max(20, 58 - (bias - 25) * 1.8);
  }
  if (Number.isFinite(mom12m1mSharpe) && mom12m1mSharpe > 2.2) {
    antiChaseScore = Math.max(15, antiChaseScore - 15);
  }

  return Number(
    Math.max(0, Math.min(100, revMomSubPct * 0.65 + antiChaseScore * 0.35)).toFixed(1)
  );
}

function extractMetric(stock: TwStockCandidate, key: BatchSubKeys): number {
  switch (key) {
    case 'effectivePe': {
      const pe = stock.forwardPe ?? stock.trailingPe;
      if (!Number.isFinite(pe) || pe <= 0) return -0.05;
      return Math.min(0.5, 1 / pe);
    }
    case 'evToEbitda': {
      if (!Number.isFinite(stock.evToEbitda) || stock.evToEbitda <= 0) return -0.05;
      return Math.min(0.5, 1 / stock.evToEbitda);
    }
    case 'revMomSpread':
      return stock.rev3mCumYoYPct + (stock.rev3mCumYoYPct - stock.rev12mCumYoYPct) * 0.5;
    case 'fillRateProxy':
      return computeEffectiveFilledYield(stock);
    case 'lowVolProxy': {
      const dvol = stock.compoundingMetrics?.downsideVol120dPct ?? stock.annualizedVolPct;
      return Number.isFinite(dvol) && dvol > 0 ? dvol : 30;
    }
    case 'lowDdProxy': {
      const dd = stock.compoundingMetrics?.maxDrawdown3yPct ?? stock.annualizedVolPct * 1.1;
      return Number.isFinite(dd) && dd > 0 ? dd : 30;
    }
    case 'rs6mVs0050': {
      if (typeof stock.rs6mVs0050Pct === 'number' && Number.isFinite(stock.rs6mVs0050Pct)) {
        return stock.rs6mVs0050Pct;
      }
      return Number.isFinite(stock.trendSlopeScore) ? stock.trendSlopeScore : 0;
    }
    case 'revAccel': {
      const accel =
        typeof stock.revAccelPct === 'number' && Number.isFinite(stock.revAccelPct)
          ? stock.revAccelPct
          : stock.rev3mCumYoYPct - stock.rev12mCumYoYPct;
      const highBonus = stock.revNear12mHigh === true ? 8 : 0;
      return accel + highBonus;
    }
    case 'trustFlow': {
      const tf20 = stock.institutionalFlow?.trustFlowToTurnover20d;
      const tf60 = stock.institutionalFlow?.trustFlowToTurnover60d;
      if (typeof tf20 === 'number' && Number.isFinite(tf20)) {
        return typeof tf60 === 'number' && Number.isFinite(tf60) ? tf20 * 0.6 + tf60 * 0.4 : tf20;
      }
      if (typeof tf60 === 'number' && Number.isFinite(tf60)) return tf60;
      return 0;
    }
    case 'earningsMom': {
      if (typeof stock.earningsMomentumProxy === 'number' && Number.isFinite(stock.earningsMomentumProxy)) {
        return stock.earningsMomentumProxy;
      }
      const gmQoq = stock.cyclicalMetrics?.grossMarginQoQ ?? 0;
      return Number.isFinite(gmQoq) ? gmQoq : 0;
    }
    default:
      return stock[key];
  }
}

const DIRECTIONS: Record<BatchSubKeys, boolean> = {
  roicPct: true,
  gpaPct: true,
  ocfToNiPct: true,
  piotroskiRaw: true,
  evToEbitda: true,
  fcfYieldPct: true,
  effectivePe: true,
  dividendYieldPct: true,
  mom12m1mSharpe: true,
  revMomSpread: true,
  trendSlopeScore: true,
  fillRateProxy: true,
  lowVolProxy: false,
  lowDdProxy: false,
  rs6mVs0050: true,
  revAccel: true,
  trustFlow: true,
  earningsMom: true,
};

function computePeerSubScores(
  target: TwStockCandidate,
  peerGroup: TwStockCandidate[]
): Record<BatchSubKeys, number> {
  let idx = peerGroup.findIndex((s) => s.id === target.id);
  const evalPool = idx >= 0 ? peerGroup : [...peerGroup, target];
  if (idx < 0) idx = evalPool.length - 1;
  const res = {} as Record<BatchSubKeys, number>;
  (Object.keys(DIRECTIONS) as BatchSubKeys[]).forEach((key) => {
    const arr = evalPool.map((s) => extractMetric(s, key));
    const scores = computeWinsorizedZScores(arr, DIRECTIONS[key]);
    res[key] = idx >= 0 ? scores[idx] : 50;
  });
  return res;
}

/**
 * 階段一（模式 B）：台股跨產業分軌＋三大類 ETF 統一批次排名引擎
 * - 若未指定 riskProfile，維持經典 QVM (40/35/25 vs 50/40/10) 計算以確保完全相容既有測試。
 * - 若指定 riskProfile (CONSERVATIVE / BALANCED / GROWTH)，嚴格執行「不同行業套用不同專屬評估模型」：
 *   1) 三大類 ETF -> evaluateEtfRating()（費用率/規模/折溢價 + 3Y含息Sortino + 填息與TNX利差）
 *   2) 銀行與壽險金控 -> evaluateFinancialRating()（5Y ROE穩定度 + Gordon Justified P/B + 監理防雷，絕不誤用 EV/EBITDA）
 *   3) 重資產循環股／半導體設備／營建業 -> evaluateCyclicalRating()（5-7Y P/B河流 + 常態化EV/EBIT + 過熱熔斷 + 合約負債/DIO）
 *   4) 標準品質／科技／電信／民生消費／生技 -> 同產業 Winsorized Z-Score 四因子複利評分（Q + V + 填息低波C + M + 籌碼微調）
 */
export function rankBatchWithZScore(
  candidates: TwStockCandidate[],
  regime: MarketRegime,
  riskProfile?: RiskProfile,
  riskBudgetPct: number = 100
): BatchRankedStock[] {
  const stockCandidates = candidates.filter((c) => {
    if (isEtfProfile(c.recommendedProfile)) return false;
    if (riskProfile && isFinancialProfile(c.recommendedProfile) && c.financialMetrics) return false;
    if (riskProfile && isCyclicalProfile(c.recommendedProfile)) return false;
    return true;
  });
  const stageZeroMap = new Map<string, StageZeroResult>();
  const passedStocks: TwStockCandidate[] = [];

  for (const c of stockCandidates) {
    const sz = evaluateStageZero(c.stageZeroInput, c.recommendedProfile);
    stageZeroMap.set(c.id, sz);
    if (sz.passed) passedStocks.push(c);
  }

  const sectorGroups = new Map<string, TwStockCandidate[]>();
  for (const s of passedStocks) {
    const list = sectorGroups.get(s.sector) ?? [];
    list.push(s);
    sectorGroups.set(s.sector, list);
  }

  const ranked: BatchRankedStock[] = candidates.map((stock) => {
    // 1. ETF 專屬三軌評分分流
    if (isEtfProfile(stock.recommendedProfile) && stock.etfMetrics) {
      const etfRating = evaluateEtfRating({
        metrics: stock.etfMetrics,
        avgDailyTurnover20dTWD: stock.stageZeroInput.avgDailyTurnover20dTWD,
        regime,
        riskProfile: riskProfile ?? 'BALANCED',
      });
      const b = etfRating.breakdown;
      const mappedBreakdown: DimensionBreakdown = {
        sQ: Number(((b.structureScorePct / 100) * 40).toFixed(2)),
        sV: Number(((b.cashflowValScorePct / 100) * 35).toFixed(2)),
        sM: Number(((b.compoundingScorePct / 100) * 25).toFixed(2)),
      };
      const compatRating: RatingResult = {
        finalScore: etfRating.finalScore,
        baseGrade: etfRating.baseGrade,
        finalGrade: etfRating.finalGrade,
        antiBiasDowngraded: etfRating.antiBiasDowngraded,
        antiBiasReasons: etfRating.antiBiasReasons,
        qRatioPct: b.structureScorePct,
        vRatioPct: b.cashflowValScorePct,
        mRatioPct: b.compoundingScorePct,
        regime,
        weights: {
          wQ: b.weights.wStructure,
          wV: b.weights.wCashflowVal,
          wM: b.weights.wCompounding,
        },
        firstTranchePct: etfRating.firstTranchePct,
        stageZero: etfRating.stageZero,
      };
      const etfEnginePos: EnginePositioning =
        stock.recommendedProfile === 'etf_market_factor' ? 'CORE_ETF' : 'DEFENSIVE_INCOME';
      return {
        stock,
        stageZero: etfRating.stageZero,
        rating: compatRating,
        etfRating,
        breakdown: mappedBreakdown,
        compoundingScorePct: b.compoundingScorePct,
        defensiveScorePct: etfEnginePos === 'DEFENSIVE_INCOME' ? etfRating.finalScore : b.cashflowValScorePct,
        alphaGrowthScorePct: b.compoundingScorePct,
        enginePositioning: etfEnginePos,
        riskProfile: riskProfile ?? 'BALANCED',
        sectorSampleCount: 1,
        fallbackToMarketPool: false,
        subScoresPct: {
          roic: b.structureScorePct,
          gpa: b.structureScorePct,
          ocfNi: b.compoundingScorePct,
          piotroski: b.compoundingScorePct,
          evMultiple: b.cashflowValScorePct,
          fcfYield: b.cashflowValScorePct,
          pe: b.cashflowValScorePct,
          divYield: b.cashflowValScorePct,
          priceMom: b.compoundingScorePct,
          fundMom: b.compoundingScorePct,
          trend: b.cashflowValScorePct,
          fillRate: stock.etfMetrics.fillRate5yPct ?? b.cashflowValScorePct,
          lowVol: b.compoundingScorePct,
        },
        track: resolveRankingTrack(stock.recommendedProfile),
        trackRank: 0,
        trackTotal: 0,
        marketRank: 0,
      };
    }

    // 2. 金融／金控專屬分軌（Fin-QVM）
    if (riskProfile && isFinancialProfile(stock.recommendedProfile) && stock.financialMetrics) {
      const finRating = evaluateFinancialRating({
        profile: stock.recommendedProfile,
        regime,
        commonStageZeroInput: stock.stageZeroInput,
        metrics: stock.financialMetrics,
        price: stock.price,
        ma200: stock.ma200,
      });
      const fillPct = stock.compoundingMetrics?.fillRate5yPct ?? 65;
      const policy = getRiskProfilePolicy(riskProfile);
      const fillAdj = riskProfile === 'CONSERVATIVE' ? ((fillPct - 65) / 35) * 4 : ((fillPct - 65) / 35) * 2;
      const adjustedScore = finRating.stageZero.passed
        ? Number(Math.max(0, Math.min(100, finRating.finalScore + fillAdj)).toFixed(2))
        : finRating.finalScore;
      const mappedBreakdown: DimensionBreakdown = {
        sQ: Number(((finRating.fqRatioPct / 100) * 40).toFixed(2)),
        sV: Number(((finRating.fvRatioPct / 100) * 35).toFixed(2)),
        sM: Number(((finRating.fmRatioPct / 100) * 25).toFixed(2)),
      };
      const compatRating: RatingResult = {
        finalScore: adjustedScore,
        baseGrade: finRating.baseGrade,
        finalGrade: finRating.finalGrade,
        antiBiasDowngraded: finRating.antiBiasDowngraded,
        antiBiasReasons: [
          ...finRating.antiBiasReasons,
          ...finRating.financialTrapReasons,
        ],
        qRatioPct: finRating.fqRatioPct,
        vRatioPct: finRating.fvRatioPct,
        mRatioPct: finRating.fmRatioPct,
        regime,
        weights: {
          wQ: finRating.weights.wFQ,
          wV: finRating.weights.wFV,
          wM: finRating.weights.wFM,
        },
        firstTranchePct:
          regime === 'DEFENSIVE' ? policy.firstTrancheDefensivePct : policy.firstTrancheNormalPct,
        stageZero: finRating.stageZero,
      };
      return {
        stock,
        stageZero: finRating.stageZero,
        rating: compatRating,
        breakdown: mappedBreakdown,
        compoundingScorePct: Number(Math.max(0, Math.min(100, fillPct)).toFixed(1)),
        defensiveScorePct: adjustedScore,
        alphaGrowthScorePct: finRating.fmRatioPct,
        enginePositioning: 'DEFENSIVE_INCOME',
        riskProfile,
        sectorSampleCount: 1,
        fallbackToMarketPool: false,
        subScoresPct: {
          roic: finRating.fqRatioPct,
          gpa: finRating.fqRatioPct,
          ocfNi: finRating.fqRatioPct,
          piotroski: finRating.fqRatioPct,
          evMultiple: finRating.fvRatioPct,
          fcfYield: finRating.fvRatioPct,
          pe: finRating.fvRatioPct,
          divYield: finRating.fvRatioPct,
          priceMom: finRating.fmRatioPct,
          fundMom: finRating.fmRatioPct,
          trend: finRating.fmRatioPct,
          fillRate: fillPct,
          lowVol: finRating.fqRatioPct,
        },
        track: 'financial',
        trackRank: 0,
        trackTotal: 0,
        marketRank: 0,
      };
    }

    // 3. 強景氣循環／半導體設備／營建業專屬分軌（Cyclical-QVM）
    if (riskProfile && isCyclicalProfile(stock.recommendedProfile)) {
      const cycSz = evaluateStageZero(stock.stageZeroInput, stock.recommendedProfile);
      const cycRating = evaluateCyclicalRating({
        profile: stock.recommendedProfile,
        regime,
        stageZero: cycSz,
        metrics: stock.cyclicalMetrics,
        price: stock.price,
        ma120: stock.ma120,
        ma200: stock.ma200,
        rev3mCumYoYPct: stock.rev3mCumYoYPct,
        rev12mCumYoYPct: stock.rev12mCumYoYPct,
      });
      const fillPct = stock.compoundingMetrics?.fillRate5yPct ?? 60;
      const policy = getRiskProfilePolicy(riskProfile);
      const mappedBreakdown: DimensionBreakdown = {
        sQ: Number(((cycRating.cqRatioPct / 100) * 40).toFixed(2)),
        sV: Number(((cycRating.cvRatioPct / 100) * 35).toFixed(2)),
        sM: Number(((cycRating.cmRatioPct / 100) * 25).toFixed(2)),
      };
      const compatRating: RatingResult = {
        finalScore: cycRating.finalScore,
        baseGrade: cycRating.baseGrade,
        finalGrade: cycRating.finalGrade,
        antiBiasDowngraded: cycRating.antiBiasDowngraded || cycRating.isPeakCircuitBreakerTriggered,
        antiBiasReasons: [
          ...cycRating.peakCircuitBreakerReasons,
          ...cycRating.antiBiasReasons,
        ],
        qRatioPct: cycRating.cqRatioPct,
        vRatioPct: cycRating.cvRatioPct,
        mRatioPct: cycRating.cmRatioPct,
        regime,
        weights: {
          wQ: cycRating.weights.wCQ,
          wV: cycRating.weights.wCV,
          wM: cycRating.weights.wCM,
        },
        firstTranchePct:
          regime === 'DEFENSIVE' ? policy.firstTrancheDefensivePct : policy.firstTrancheNormalPct,
        stageZero: cycSz,
      };
      const cycPos: EnginePositioning =
        cycRating.cmRatioPct >= cycRating.cvRatioPct + 8 ? 'ALPHA_GROWTH' : 'BALANCED';
      return {
        stock,
        stageZero: cycSz,
        rating: compatRating,
        breakdown: mappedBreakdown,
        compoundingScorePct: Number(Math.max(0, Math.min(100, fillPct)).toFixed(1)),
        defensiveScorePct: cycRating.cvRatioPct,
        alphaGrowthScorePct: cycRating.cmRatioPct,
        enginePositioning: cycPos,
        riskProfile,
        sectorSampleCount: 1,
        fallbackToMarketPool: false,
        subScoresPct: {
          roic: cycRating.cqRatioPct,
          gpa: cycRating.cqRatioPct,
          ocfNi: cycRating.cqRatioPct,
          piotroski: cycRating.cqRatioPct,
          evMultiple: cycRating.cvRatioPct,
          fcfYield: cycRating.cvRatioPct,
          pe: cycRating.cvRatioPct,
          divYield: cycRating.cvRatioPct,
          priceMom: cycRating.cmRatioPct,
          fundMom: cycRating.cmRatioPct,
          trend: cycRating.cmRatioPct,
          fillRate: fillPct,
          lowVol: cycRating.cqRatioPct,
        },
        track: 'cyclical',
        trackRank: 0,
        trackTotal: 0,
        marketRank: 0,
      };
    }

    // 4. 標準普通股：同產業 Robust Z-Score + v3.0 雙引擎評分（引擎 A 防禦收息 ＋ 引擎 B 進攻 Alpha）
    const stageZero =
      stageZeroMap.get(stock.id) ?? evaluateStageZero(stock.stageZeroInput, stock.recommendedProfile);

    const sectorPeers = sectorGroups.get(stock.sector) ?? [];
    const fallbackToMarketPool = sectorPeers.length < 8;
    const peerPool = fallbackToMarketPool ? passedStocks : sectorPeers;
    const sub = computePeerSubScores(stock, peerPool);

    const sQ = Number(
      (
        (sub.roicPct / 100) * 12 +
        (sub.gpaPct / 100) * 10 +
        (sub.ocfToNiPct / 100) * 10 +
        (sub.piotroskiRaw / 100) * 8
      ).toFixed(2)
    );
    const sV = Number(
      (
        (sub.evToEbitda / 100) * 15 +
        (sub.fcfYieldPct / 100) * 12 +
        (sub.effectivePe / 100) * 4 +
        (sub.dividendYieldPct / 100) * 4
      ).toFixed(2)
    );
    const sM = Number(
      (
        (sub.mom12m1mSharpe / 100) * 10 +
        (sub.revMomSpread / 100) * 10 +
        (sub.trendSlopeScore / 100) * 5
      ).toFixed(2)
    );

    const breakdown: DimensionBreakdown = {
      sQ,
      sV,
      sM,
      piotroskiRaw: stock.piotroskiRaw,
    };

    // v3.0 引擎 A（防禦收息 Defensive Income）：
    // 有效填息殖利率 44% + 低波動 28% + 低回撤 18% + 配息穩定 10%
    // 靜態品質與 FCF 改為底線排雷過濾器（無財務異常即不扣分）
    let defFloorPenalty = 0;
    if (Number.isFinite(stock.ocfToNiPct) && stock.ocfToNiPct < 0) defFloorPenalty += 8;
    if (Number.isFinite(stock.fcfYieldPct) && stock.fcfYieldPct < -10) defFloorPenalty += 5;
    if (Number.isFinite(stock.roicPct) && stock.roicPct < 0) defFloorPenalty += 8;
    const defensiveScorePct = Number(
      Math.max(
        0,
        Math.min(
          100,
          sub.fillRateProxy * 0.44 +
            sub.lowVolProxy * 0.28 +
            sub.lowDdProxy * 0.18 +
            sub.dividendYieldPct * 0.1 -
            defFloorPenalty
        )
      ).toFixed(1)
    );

    // v3.0 引擎 B（進攻 Alpha Growth）：
    // 解除低估值與嚴格防追高枷鎖；主力配置於 RS 6M vs 0050、12-1M 動能、營收加速、正規化投信流與盈餘動能
    // 缺值自動重正規化；估值僅作極端泡沫護欄，乖離 > +60% 且高波動微幅扣分
    const hasTrustFlow =
      stock.institutionalFlow?.trustFlowToTurnover20d != null ||
      stock.institutionalFlow?.trustFlowToTurnover60d != null;
    const alphaTerms: { val: number; w: number }[] = [
      { val: sub.rs6mVs0050, w: 0.26 },
      { val: sub.mom12m1mSharpe, w: 0.22 },
      { val: sub.revAccel, w: 0.2 },
      { val: sub.earningsMom, w: 0.14 },
    ];
    if (hasTrustFlow) {
      alphaTerms.push({ val: sub.trustFlow, w: 0.18 });
    }
    const alphaWeightSum = alphaTerms.reduce((acc, t) => acc + t.w, 0);
    const rawAlpha =
      alphaWeightSum > 0
        ? alphaTerms.reduce((acc, t) => acc + t.val * (t.w / alphaWeightSum), 0)
        : 50;
    const effectivePeVal = stock.forwardPe ?? stock.trailingPe;
    const extremeBubblePenalty =
      (stock.trendSlopeScore > 60 && stock.annualizedVolPct > 45 ? 6 : 0) +
      (Number.isFinite(effectivePeVal) && effectivePeVal > 120 ? 4 : 0);
    const alphaGrowthScorePct = Number(
      Math.max(0, Math.min(100, rawAlpha - extremeBubblePenalty)).toFixed(1)
    );

    const enginePositioning: EnginePositioning =
      defensiveScorePct >= alphaGrowthScorePct + 6
        ? 'DEFENSIVE_INCOME'
        : alphaGrowthScorePct >= defensiveScorePct + 6
          ? 'ALPHA_GROWTH'
          : 'BALANCED';

    // 保留第 4 維度 C 顯示（對應引擎 A 防禦複利得分）
    const compoundingScorePct = defensiveScorePct;

    let rating = evaluateRating({ breakdown, regime, stageZero });

    if (riskProfile) {
      const policy = getRiskProfilePolicy(riskProfile);
      const blend = getDualEngineBlendForRiskProfile(riskProfile, riskBudgetPct);
      let chipsAdj = 0;
      if (stock.institutionalFlow?.instFlowTrend === 'ACCUMULATING') chipsAdj = 1.5;
      else if (stock.institutionalFlow?.instFlowTrend === 'DISTRIBUTING') chipsAdj = -1.5;
      if (stock.institutionalFlow?.marginWarningFlag === true) chipsAdj -= 2.5;

      const coreProfitPct = sub.roicPct * 0.55 + sub.gpaPct * 0.45;
      const ocfFloorPct = computeOcfThresholdScorePct(stock.ocfToNiPct);
      const qPct = Number((coreProfitPct * 0.65 + ocfFloorPct * 0.35).toFixed(1));
      const vPct = Number(((sV / 35) * 100).toFixed(1));
      const mPct = alphaGrowthScorePct;

      const scoreV3 = Number(
        Math.max(
          0,
          Math.min(
            100,
            defensiveScorePct * blend.wDefensive + alphaGrowthScorePct * blend.wAlpha + chipsAdj
          )
        ).toFixed(2)
      );

      const baseGrade: Grade = stageZero.passed ? getBaseGradeFromScore(scoreV3) : 'F';
      let finalGrade: Grade = baseGrade;
      const antiBiasReasons: string[] = [];

      // 僅對財務底線異常或進攻引擎無動能觸發防偏科
      if (stageZero.passed && baseGrade === 'A') {
        if (riskProfile === 'GROWTH' && alphaGrowthScorePct < 55) {
          finalGrade = 'B';
          antiBiasReasons.push('進攻引擎得分未達 55 分門檻，由 A 級降為 B 級。');
        } else if (riskProfile === 'CONSERVATIVE' && defensiveScorePct < 55) {
          finalGrade = 'B';
          antiBiasReasons.push('防禦收息引擎得分未達 55 分門檻，由 A 級降為 B 級。');
        }
      }
      if (stageZero.passed && finalGrade === 'B' && defFloorPenalty >= 13) {
        finalGrade = 'C';
        antiBiasReasons.push('觸發財務底線排雷警告（負 OCF/FCF 異常），降為 C 級。');
      }

      rating = {
        ...rating,
        finalScore: scoreV3,
        baseGrade,
        finalGrade,
        qRatioPct: qPct,
        vRatioPct: vPct,
        mRatioPct: mPct,
        antiBiasDowngraded: finalGrade !== baseGrade,
        antiBiasReasons,
        firstTranchePct:
          regime === 'DEFENSIVE' ? policy.firstTrancheDefensivePct : policy.firstTrancheNormalPct,
      };
    }

    return {
      stock,
      stageZero,
      rating,
      breakdown,
      compoundingScorePct,
      defensiveScorePct,
      alphaGrowthScorePct,
      enginePositioning,
      riskProfile,
      sectorSampleCount: sectorPeers.length,
      fallbackToMarketPool,
      subScoresPct: {
        roic: sub.roicPct,
        gpa: sub.gpaPct,
        ocfNi: sub.ocfToNiPct,
        piotroski: sub.piotroskiRaw,
        evMultiple: sub.evToEbitda,
        fcfYield: sub.fcfYieldPct,
        pe: sub.effectivePe,
        divYield: sub.dividendYieldPct,
        priceMom: sub.mom12m1mSharpe,
        fundMom: sub.revMomSpread,
        trend: sub.trendSlopeScore,
        fillRate: sub.fillRateProxy,
        lowVol: sub.lowVolProxy,
        rs6mVs0050: sub.rs6mVs0050,
        revAccel: sub.revAccel,
        trustFlow: sub.trustFlow,
        earningsMom: sub.earningsMom,
      },
      track: resolveRankingTrack(stock.recommendedProfile),
      trackRank: 0,
      trackTotal: 0,
      marketRank: 0,
    };
  });

  const gradeOrder: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, F: 4 };
  ranked.sort((a, b) => {
    const gDiff = gradeOrder[a.rating.finalGrade] - gradeOrder[b.rating.finalGrade];
    if (gDiff !== 0) return gDiff;
    return b.rating.finalScore - a.rating.finalScore;
  });

  // 分軌獨立排名：不拿不同評分尺度的分數跨軌道混排
  const trackGroups = new Map<RankingTrack, BatchRankedStock[]>();
  for (const item of ranked) {
    const list = trackGroups.get(item.track) ?? [];
    list.push(item);
    trackGroups.set(item.track, list);
  }
  trackGroups.forEach((items) => {
    const total = items.length;
    items.forEach((item, idx) => {
      item.trackRank = idx + 1;
      item.trackTotal = total;
    });
  });

  ranked.forEach((item, i) => {
    item.marketRank = i + 1;
  });
  return ranked;
}
