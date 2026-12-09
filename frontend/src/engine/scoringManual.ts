import type { DimensionBreakdown, ManualScorecardInput, PiotroskiChecks } from './types';

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function calculatePiotroskiScore(checks: PiotroskiChecks): {
  rawScore: number;
  mappedQ4Score: number;
} {
  const rawScore = [
    checks.positiveRoa,
    checks.roaImproving,
    checks.positiveOcf,
    checks.ocfGreaterThanNetIncome,
    checks.lowerLongTermDebtRatio,
    checks.higherCurrentRatio,
    checks.noShareDilution,
    checks.higherGrossMargin,
    checks.higherAssetTurnover,
  ].filter(Boolean).length;

  let mappedQ4Score = 0;
  if (rawScore >= 8) {
    mappedQ4Score = 8;
  } else if (rawScore === 7) {
    mappedQ4Score = 6;
  } else if (rawScore === 6) {
    mappedQ4Score = 5;
  } else if (rawScore >= 4) {
    mappedQ4Score = 2;
  } else if (rawScore >= 2) {
    mappedQ4Score = 1;
  } else {
    mappedQ4Score = 0;
  }

  return { rawScore, mappedQ4Score };
}

export function scoreManualCard(input: ManualScorecardInput): DimensionBreakdown {
  const { rawScore, mappedQ4Score } = calculatePiotroskiScore(input.piotroskiChecks);

  const q1 = clamp(input.q1RoicScore, 0, 12);
  const q2 = clamp(input.q2GpaScore, 0, 10);
  const q3 = clamp(input.q3OcfNiScore, 0, 10);
  const sQ = Number(clamp(q1 + q2 + q3 + mappedQ4Score, 0, 40).toFixed(2));

  const v1 = clamp(input.v1EvMultipleScore, 0, 15);
  const v2 = clamp(input.v2FcfEvScore, 0, 12);
  const v3 = clamp(input.v3DivAndPeScore, 0, 8);
  const sV = Number(clamp(v1 + v2 + v3, 0, 35).toFixed(2));

  const m1 = clamp(input.m1PriceMomScore, 0, 10);
  const m2 = clamp(input.m2FundMomScore, 0, 10);
  const m3 = clamp(input.m3TrendFilterScore, 0, 5);
  const sM = Number(clamp(m1 + m2 + m3, 0, 25).toFixed(2));

  return {
    sQ,
    sV,
    sM,
    piotroskiRaw: rawScore,
    q4Mapped: mappedQ4Score,
  };
}

export const TW_QVM_V3_METHODOLOGY_SPEC = {
  version: '3.0',
  evolution: [
    'v1.0：基礎 QVM 評分＋200MA 嚴格停損（年換手 200%、MaxDD 38%）',
    'v2.2：六大資產分軌獨立排名、同產業 Robust Median/MAD Z-Score、TWT85U 全額交割排雷、Newey-West HAC 檢定',
    'v3.0：雙引擎架構（引擎 A 防禦收息＋引擎 B 進攻 Alpha）、連續風險預算 (30%–100%)、Core-Satellite (50/30/20) 倉位配置、Walk-Forward 樣本外自動因子檢定、前端 447 KB 輕量拆包懶載入',
  ],
  engines: {
    defensive: {
      name: '引擎 A：防禦收息 (Defensive Income)',
      formula: '有效填息殖利率 44% + 低波動 28% + 低最大回撤 18% + 穩定配息 10%（靜態品質與 FCF 改為財務底線排雷）',
    },
    alphaGrowth: {
      name: '引擎 B：進攻 Alpha (Alpha Growth)',
      formula: '6M 相對 0050 強弱度 26% + 12-1M 動能 22% + 營收加速度 20% + 投信正規化籌碼流 18% + 免費盈餘動能代理 14%（僅極端乖離 >+60% 且高波動微幅扣分）',
    },
  },
  coreSatelliteDefault: {
    core0050Pct: 50,
    defensiveSatellitePct: 30,
    alphaSatellitePct: 20,
  },
} as const;
