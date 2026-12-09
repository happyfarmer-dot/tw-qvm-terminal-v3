import { getBaseGradeFromScore } from './ratingAndRegime';
import { getRiskProfilePolicy } from './riskProfile';
import type {
  EtfBreakdown,
  EtfMetrics,
  EtfRatingResult,
  Grade,
  MarketRegime,
  RiskProfile,
  StageZeroRedFlag,
  StageZeroResult,
} from './types';

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * ETF 專屬階段零防雷閘門：
 * 1. 清算／下市風險：基金規模 (AUM) < 5 億元
 * 2. 流動性風險：20 日均成交金額 < 500 萬元
 * 3. 溢價追高熔斷：市價溢價 > 3.0%（禁止追價）
 * 4. 高息陷阱警訊：高股息 ETF 3Y 含息年化報酬為負且低於 -5%（嚴重賺股息賠價差）
 */
export function evaluateEtfStageZero(
  metrics: EtfMetrics,
  avgDailyTurnover20dTWD: number | null
): StageZeroResult {
  const redFlags: StageZeroRedFlag[] = [];
  const pendingManualChecks: string[] = [];

  if (metrics.aumBillionTwd === null) {
    pendingManualChecks.push('基金規模 (AUM) 待更新');
  } else if (metrics.aumBillionTwd < 5) {
    redFlags.push({
      code: 'ETF_LOW_AUM',
      title: 'ETF 規模過小（清算下市風險）',
      detail: `目前規模僅 ${metrics.aumBillionTwd.toFixed(1)} 億元（低於 5 億元安全紅線）。`,
    });
  }

  if (avgDailyTurnover20dTWD === null) {
    pendingManualChecks.push('近 20 日均成交金額待同步');
  } else if (avgDailyTurnover20dTWD < 5_000_000) {
    redFlags.push({
      code: 'ETF_LOW_LIQUIDITY',
      title: 'ETF 流動性不足 (< NT$ 500 萬)',
      detail: `近 20 日均成交金額僅 NT$ ${(avgDailyTurnover20dTWD / 1e6).toFixed(2)} 百萬，買賣滑價過大。`,
    });
  }

  if (isFiniteNum(metrics.premiumDiscountPct) && metrics.premiumDiscountPct > 3.0) {
    redFlags.push({
      code: 'ETF_HIGH_PREMIUM',
      title: '市價嚴重溢價 (> +3.0%)',
      detail: `目前溢價達 +${metrics.premiumDiscountPct.toFixed(2)}%，禁止追高以免溢價收斂虧損。`,
    });
  }

  if (
    metrics.etfProfile === 'etf_high_dividend' &&
    isFiniteNum(metrics.totalReturnCagr3yPct) &&
    metrics.totalReturnCagr3yPct < -5.0
  ) {
    redFlags.push({
      code: 'ETF_DIVIDEND_TRAP',
      title: '高股息陷阱（含息總報酬嚴重為負）',
      detail: `近 3 年含息年化總報酬僅 ${metrics.totalReturnCagr3yPct.toFixed(1)}%，嚴重賺股息賠價差。`,
    });
  }

  const passed = redFlags.length === 0;
  return {
    passed,
    gradeOverride: passed ? null : 'F',
    redFlags,
    pendingManualChecks,
  };
}

/**
 * 台股三軌 ETF 專屬量化評分引擎：
 * - etf_market_factor（市值／低波因子型）
 * - etf_high_dividend（高股息型）
 * - etf_bond（長短天期美債／投資級公司債型）
 *
 * 依系統風險屬性 (CONSERVATIVE / BALANCED / GROWTH) 動態加權：
 * E1 結構與成本效率 (0-100) + E2 含息複利與風險調整報酬 (0-100) + E3 現金流、填息與買點位階 (0-100)
 */
export function evaluateEtfRating(params: {
  metrics: EtfMetrics;
  avgDailyTurnover20dTWD: number | null;
  regime: MarketRegime;
  riskProfile?: RiskProfile;
}): EtfRatingResult {
  const { metrics, avgDailyTurnover20dTWD, regime, riskProfile = 'BALANCED' } = params;
  const policy = getRiskProfilePolicy(riskProfile);
  const weights = policy.etfWeights[metrics.etfProfile];
  const stageZero = evaluateEtfStageZero(metrics, avgDailyTurnover20dTWD);

  const firstTranchePct =
    regime === 'DEFENSIVE' ? policy.firstTrancheDefensivePct : policy.firstTrancheNormalPct;

  // --- v2.2 動態有效權重歸一化輔助函式（不對 null 欄位塞固定中間分） ---
  let totalPossibleWeight = 0;
  let totalAvailableWeight = 0;

  const combineAvailable = (
    parts: { weight: number; score: number | null }[],
    pillarWeight: number
  ): number => {
    totalPossibleWeight += pillarWeight;
    let availW = 0;
    let weightedSum = 0;
    for (const p of parts) {
      if (p.score !== null && Number.isFinite(p.score)) {
        availW += p.weight;
        weightedSum += p.score * p.weight;
      }
    }
    const pillarTotalW = parts.reduce((acc, p) => acc + p.weight, 0);
    if (pillarTotalW > 0) {
      totalAvailableWeight += pillarWeight * (availW / pillarTotalW);
    }
    if (availW <= 0) return 50;
    return clamp(weightedSum / availW, 0, 100);
  };

  // --- E1: 結構與成本效率 (0 - 100) ---
  let terScore: number | null = null;
  if (isFiniteNum(metrics.expenseRatioPct)) {
    const ter = metrics.expenseRatioPct;
    if (metrics.etfProfile === 'etf_bond') {
      terScore = ter <= 0.18 ? 98 : ter <= 0.25 ? 88 : ter <= 0.32 ? 75 : ter <= 0.45 ? 55 : 30;
    } else if (metrics.etfProfile === 'etf_market_factor') {
      terScore = ter <= 0.25 ? 98 : ter <= 0.35 ? 88 : ter <= 0.45 ? 76 : ter <= 0.60 ? 58 : 35;
    } else {
      terScore = ter <= 0.40 ? 92 : ter <= 0.48 ? 80 : ter <= 0.65 ? 64 : 40;
    }
  }
  let aumScore: number | null = null;
  if (isFiniteNum(metrics.aumBillionTwd)) {
    const aum = metrics.aumBillionTwd;
    aumScore = aum >= 100 ? 98 : aum >= 30 ? 88 : aum >= 15 ? 76 : aum >= 8 ? 62 : 35;
  }
  let premScore: number | null = null;
  if (isFiniteNum(metrics.premiumDiscountPct)) {
    const p = metrics.premiumDiscountPct;
    premScore = p <= 0 ? 96 : p <= 0.5 ? 86 : p <= 1.2 ? 70 : p <= 2.0 ? 50 : 20;
  }
  const structureScorePct = Number(
    combineAvailable(
      [
        { weight: 0.45, score: terScore },
        { weight: 0.35, score: aumScore },
        { weight: 0.2, score: premScore },
      ],
      weights.wStructure
    ).toFixed(1)
  );

  // --- E2: 含息複利與風險調整報酬 (0 - 100) ---
  const refCagr = metrics.totalReturnCagr3yPct ?? metrics.totalReturnCagr1yPct;
  let cagrScore: number | null = null;
  if (isFiniteNum(refCagr)) {
    if (metrics.etfProfile === 'etf_bond') {
      cagrScore = refCagr >= 6 ? 92 : refCagr >= 3.5 ? 80 : refCagr >= 1 ? 66 : refCagr >= -2 ? 52 : 34;
    } else {
      cagrScore = refCagr >= 16 ? 98 : refCagr >= 11 ? 88 : refCagr >= 7 ? 74 : refCagr >= 3 ? 58 : 30;
    }
  }

  let riskAdjScore: number | null = null;
  if (isFiniteNum(metrics.sortino3y)) {
    const s = metrics.sortino3y;
    riskAdjScore = s >= 1.6 ? 98 : s >= 1.1 ? 86 : s >= 0.7 ? 72 : s >= 0.3 ? 55 : 32;
  } else if (isFiniteNum(metrics.sharpe3y)) {
    const sh = metrics.sharpe3y;
    riskAdjScore = sh >= 1.1 ? 94 : sh >= 0.7 ? 80 : sh >= 0.3 ? 64 : 38;
  }

  let mddScore: number | null = null;
  if (isFiniteNum(metrics.maxDrawdown3yPct)) {
    const dd = metrics.maxDrawdown3yPct;
    if (metrics.etfProfile === 'etf_bond') {
      mddScore = dd <= 8 ? 96 : dd <= 15 ? 82 : dd <= 22 ? 66 : 45;
    } else {
      mddScore = dd <= 12 ? 98 : dd <= 18 ? 86 : dd <= 25 ? 72 : dd <= 32 ? 56 : 34;
    }
  }
  let yieldTrapPenalty = 0;
  if (metrics.etfProfile === 'etf_high_dividend' && metrics.totalReturnExceedsYield === false) {
    yieldTrapPenalty = 15;
  }
  const rawCompounding = combineAvailable(
    [
      { weight: 0.4, score: cagrScore },
      { weight: 0.35, score: riskAdjScore },
      { weight: 0.25, score: mddScore },
    ],
    weights.wCompounding
  );
  const compoundingScorePct = Number(clamp(rawCompounding - yieldTrapPenalty, 0, 100).toFixed(1));

  // --- E3: 現金流、填息力與買點位階 (0 - 100) ---
  let fillScore: number | null = null;
  if (isFiniteNum(metrics.fillRate5yPct)) {
    const fr = metrics.fillRate5yPct;
    const daysBonus =
      isFiniteNum(metrics.avgFillDays5y) && metrics.avgFillDays5y <= 25
        ? 8
        : isFiniteNum(metrics.avgFillDays5y) && metrics.avgFillDays5y <= 60
          ? 3
          : -4;
    fillScore = clamp(fr * 0.92 + daysBonus, 15, 100);
  }

  let yieldOrRateScore: number | null = null;
  if (isFiniteNum(metrics.trailingYieldPct)) {
    const y = metrics.trailingYieldPct;
    if (metrics.etfProfile === 'etf_bond') {
      const spread = metrics.yieldSpreadVsTnxPct ?? 0;
      const baseY = y >= 5.5 ? 95 : y >= 4.5 ? 86 : y >= 3.8 ? 76 : 58;
      const spreadBonus = spread >= 0.8 ? 10 : spread >= 0 ? 4 : -4;
      const creditBonus =
        metrics.creditRating && (metrics.creditRating.startsWith('AA') || metrics.creditRating.startsWith('A'))
          ? 6
          : 0;
      yieldOrRateScore = clamp(baseY + spreadBonus + creditBonus, 20, 100);
    } else if (metrics.etfProfile === 'etf_high_dividend') {
      yieldOrRateScore = y >= 5.5 && y <= 9.5 ? 92 : y >= 4.0 && y < 5.5 ? 76 : y > 9.5 ? 72 : 48;
    } else {
      yieldOrRateScore = y >= 3.5 ? 84 : y >= 2.2 ? 76 : 65;
    }
  }

  let valuationTimingScore: number | null = null;
  if (isFiniteNum(metrics.biasFromMa200Pct)) {
    const b = metrics.biasFromMa200Pct;
    if (b >= -12 && b <= 3) {
      valuationTimingScore = 95;
    } else if (b < -12) {
      valuationTimingScore = 90;
    } else if (b <= 12) {
      valuationTimingScore = 76;
    } else if (b <= 22) {
      valuationTimingScore = 58;
    } else {
      valuationTimingScore = 40;
    }
  }

  const e3Parts =
    metrics.etfProfile === 'etf_bond'
      ? [
          { weight: 0.55, score: yieldOrRateScore },
          { weight: 0.3, score: valuationTimingScore },
          { weight: 0.15, score: fillScore },
        ]
      : metrics.etfProfile === 'etf_high_dividend'
        ? [
            { weight: 0.45, score: fillScore },
            { weight: 0.35, score: yieldOrRateScore },
            { weight: 0.2, score: valuationTimingScore },
          ]
        : [
            { weight: 0.45, score: valuationTimingScore },
            { weight: 0.35, score: fillScore },
            { weight: 0.2, score: yieldOrRateScore },
          ];

  const cashflowValScorePct = Number(combineAvailable(e3Parts, weights.wCashflowVal).toFixed(1));
  const dataCompletenessPct = Number(
    (totalPossibleWeight > 0 ? (totalAvailableWeight / totalPossibleWeight) * 100 : 0).toFixed(1)
  );

  const breakdown: EtfBreakdown = {
    structureScorePct,
    compoundingScorePct,
    cashflowValScorePct,
    weights,
  };

  const rawScore =
    (structureScorePct * weights.wStructure +
      compoundingScorePct * weights.wCompounding +
      cashflowValScorePct * weights.wCashflowVal) /
    100;
  const finalScore = Number(clamp(rawScore, 0, 100).toFixed(2));

  if (!stageZero.passed) {
    return {
      profile: metrics.etfProfile,
      riskProfile,
      regime,
      breakdown,
      finalScore,
      baseGrade: 'F',
      finalGrade: 'F',
      antiBiasDowngraded: false,
      antiBiasReasons: [],
      leftSideAccumulateSignal: false,
      accumulationHint: '觸發 ETF 階段零防雷紅線，暫停建倉。',
      firstTranchePct: 0,
      stageZero,
      dataCompletenessPct,
      lowCompletenessCapped: false,
    };
  }

  const baseGrade = getBaseGradeFromScore(finalScore);
  let finalGrade: Grade = baseGrade;
  const antiBiasReasons: string[] = [];
  let lowCompletenessCapped = false;

  if (baseGrade === 'A') {
    if (structureScorePct < 50 || compoundingScorePct < 45 || cashflowValScorePct < 45) {
      finalGrade = 'B';
      antiBiasReasons.push('觸發 ETF 防偏科降級：單一維度低於安全門檻，由 A 級調降為 B 級。');
    }
  }
  if (dataCompletenessPct < 50 && finalGrade === 'A') {
    finalGrade = 'B';
    lowCompletenessCapped = true;
    antiBiasReasons.push(
      `資料完整度僅 ${dataCompletenessPct.toFixed(0)}% (< 50%)，待補件暫評，最高評級鎖定為 B 級。`
    );
  }
  if (
    metrics.etfProfile === 'etf_high_dividend' &&
    metrics.totalReturnExceedsYield === false &&
    (finalGrade === 'A' || finalGrade === 'B')
  ) {
    finalGrade = 'C';
    antiBiasReasons.push('高股息防左手換右手熔斷：含息總報酬低於配息率，強制鎖定 C 級以防賺息賠價差。');
  }

  const leftSideAccumulateSignal =
    (isFiniteNum(metrics.biasFromMa200Pct) && metrics.biasFromMa200Pct <= 2) ||
    (metrics.etfProfile === 'etf_bond' && (metrics.trailingYieldPct ?? 0) >= 4.5);

  const accumulationHint = leftSideAccumulateSignal
    ? `左側黃金加碼區：目前位階具安全邊際，建議依「${policy.shortLabel}」目標配置分批進場（首筆 ${Math.round(
        firstTranchePct * 100
      )}%），免設短線停損。`
    : `常態複利配置：建議以定期定額或逢回檔靠近季線／年線分批承接，長期複利滾存息收。`;

  return {
    profile: metrics.etfProfile,
    riskProfile,
    regime,
    breakdown,
    finalScore,
    baseGrade,
    finalGrade,
    antiBiasDowngraded: finalGrade !== baseGrade,
    antiBiasReasons,
    leftSideAccumulateSignal,
    accumulationHint,
    firstTranchePct,
    stageZero,
    dataCompletenessPct,
    lowCompletenessCapped,
  };
}
