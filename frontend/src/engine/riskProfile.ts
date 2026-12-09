import type { MarketRegime, RiskProfile } from './types';

export interface StockFourFactorWeights {
  wQ: number; // 護城河品質 Quality
  wV: number; // 估值安全邊際 Value
  wC: number; // 長期複利與填息低波 Compounding & Cashflow
  wM: number; // 基本面與趨勢動能 Momentum
}

export interface EtfThreePillarWeights {
  wStructure: number; // E1 結構與成本效率 (費用率/規模/流動性/折溢價)
  wCompounding: number; // E2 含息複利與風險調整報酬 (CAGR/Sortino/Calmar/MaxDD)
  wCashflowVal: number; // E3 現金流、填息力與買點位階 (填息率/殖利率利差/200MA左傾)
}

export interface TargetAssetAllocation {
  bondEtfPct: number;
  marketFactorEtfPct: number;
  highDivEtfPct: number;
  individualStockPct: number;
  singleStockMaxPct: number;
  sectorCapPct: number;
}

export interface RiskProfilePolicy {
  profile: RiskProfile;
  label: string;
  shortLabel: string;
  subtitle: string;
  stockWeightsNormal: StockFourFactorWeights;
  stockWeightsDefensive: StockFourFactorWeights;
  etfWeights: Record<'etf_market_factor' | 'etf_high_dividend' | 'etf_bond', EtfThreePillarWeights>;
  targetAllocation: TargetAssetAllocation;
  etfTechnicalStopEnabled: boolean;
  stockTechnicalStopEnabled: boolean;
  p2EliminationScore: number;
  p2QualityFloorPct: number;
  p4SwapSpreadThreshold: number;
  firstTrancheNormalPct: number;
  firstTrancheDefensivePct: number;
  exitPhilosophyNote: string;
}

export const RISK_PROFILE_POLICIES: Record<RiskProfile, RiskProfilePolicy> = {
  CONSERVATIVE: {
    profile: 'CONSERVATIVE',
    label: '防禦收息（引擎 A・有效填息＋低波＋股債防禦）',
    shortLabel: '防禦收息',
    subtitle: 'v3.0 引擎 A（Defensive Income）：以有效填息殖利率（Yield×FillRate）、低波動與低回撤為核心，靜態品質與 FCF 僅作財務底線排雷。',
    stockWeightsNormal: { wQ: 15, wV: 15, wC: 65, wM: 5 },
    stockWeightsDefensive: { wQ: 18, wV: 15, wC: 65, wM: 2 },
    etfWeights: {
      etf_market_factor: { wStructure: 30, wCompounding: 40, wCashflowVal: 30 },
      etf_high_dividend: { wStructure: 25, wCompounding: 30, wCashflowVal: 45 },
      etf_bond: { wStructure: 30, wCompounding: 25, wCashflowVal: 45 },
    },
    targetAllocation: {
      bondEtfPct: 40,
      marketFactorEtfPct: 20,
      highDivEtfPct: 20,
      individualStockPct: 20,
      singleStockMaxPct: 8,
      sectorCapPct: 22,
    },
    etfTechnicalStopEnabled: false,
    stockTechnicalStopEnabled: false,
    p2EliminationScore: 55,
    p2QualityFloorPct: 35,
    p4SwapSpreadThreshold: 25,
    firstTrancheNormalPct: 0.35,
    firstTrancheDefensivePct: 0.25,
    exitPhilosophyNote:
      '防禦收息模式（引擎 A）：ETF 絕不設短線技術停損，僅依股債再平衡調整；個股僅於觸發 P0 地雷、P1-F/P1-C 結構危機或評分低於 55 分時淘汰。',
  },
  BALANCED: {
    profile: 'BALANCED',
    label: '核心衛星（雙引擎平衡・50% 0050＋30% 防禦＋20% 進攻）',
    shortLabel: '雙引擎平衡',
    subtitle: 'v3.0 預設推薦：融合引擎 A 防禦收息與引擎 B 進攻 Alpha，並結合連續風險預算（30%–100%）動態微調現金緩衝。',
    stockWeightsNormal: { wQ: 20, wV: 15, wC: 38, wM: 27 },
    stockWeightsDefensive: { wQ: 24, wV: 16, wC: 45, wM: 15 },
    etfWeights: {
      etf_market_factor: { wStructure: 25, wCompounding: 48, wCashflowVal: 27 },
      etf_high_dividend: { wStructure: 22, wCompounding: 36, wCashflowVal: 42 },
      etf_bond: { wStructure: 25, wCompounding: 30, wCashflowVal: 45 },
    },
    targetAllocation: {
      bondEtfPct: 20,
      marketFactorEtfPct: 30,
      highDivEtfPct: 15,
      individualStockPct: 35,
      singleStockMaxPct: 12,
      sectorCapPct: 28,
    },
    etfTechnicalStopEnabled: false,
    stockTechnicalStopEnabled: true,
    p2EliminationScore: 60,
    p2QualityFloorPct: 38,
    p4SwapSpreadThreshold: 22,
    firstTrancheNormalPct: 0.45,
    firstTrancheDefensivePct: 0.3,
    exitPhilosophyNote:
      '雙引擎平衡模式：ETF 不設技術停損、重挫反而啟動左側加碼；個股結合防禦底線與成長動能追蹤，並依連續風險預算動態調節曝險。',
  },
  GROWTH: {
    profile: 'GROWTH',
    label: '進攻 Alpha（引擎 B・相對強弱＋營收加速＋法人籌碼）',
    shortLabel: '進攻 Alpha',
    subtitle: 'v3.0 引擎 B（Alpha Growth）：解除低估值與嚴格防追高枷鎖，聚焦相對 0050 強弱度、12-1M 動能、營收加速、投信正規化買超與盈餘動能。',
    stockWeightsNormal: { wQ: 12, wV: 8, wC: 10, wM: 70 },
    stockWeightsDefensive: { wQ: 20, wV: 12, wC: 23, wM: 45 },
    etfWeights: {
      etf_market_factor: { wStructure: 20, wCompounding: 55, wCashflowVal: 25 },
      etf_high_dividend: { wStructure: 20, wCompounding: 45, wCashflowVal: 35 },
      etf_bond: { wStructure: 25, wCompounding: 30, wCashflowVal: 45 },
    },
    targetAllocation: {
      bondEtfPct: 10,
      marketFactorEtfPct: 25,
      highDivEtfPct: 10,
      individualStockPct: 55,
      singleStockMaxPct: 15,
      sectorCapPct: 30,
    },
    etfTechnicalStopEnabled: false,
    stockTechnicalStopEnabled: true,
    p2EliminationScore: 65,
    p2QualityFloorPct: 40,
    p4SwapSpreadThreshold: 20,
    firstTrancheNormalPct: 0.5,
    firstTrancheDefensivePct: 0.3,
    exitPhilosophyNote:
      '進攻 Alpha 模式（引擎 B）：保留完整 P0–P4 結構防禦與 200MA 停損紀律，積極捕捉主升段超額報酬並以極端乖離（> +60% 且高波動）作為泡沫護欄。',
  },
};

export function getRiskProfilePolicy(profile: RiskProfile = 'BALANCED'): RiskProfilePolicy {
  return RISK_PROFILE_POLICIES[profile] ?? RISK_PROFILE_POLICIES.BALANCED;
}

export function getStockWeightsForRiskAndRegime(
  riskProfile: RiskProfile,
  regime: MarketRegime
): StockFourFactorWeights {
  const policy = getRiskProfilePolicy(riskProfile);
  return regime === 'DEFENSIVE' ? policy.stockWeightsDefensive : policy.stockWeightsNormal;
}

export function getDualEngineBlendForRiskProfile(
  riskProfile: RiskProfile,
  riskBudgetPct: number = 100
): { wDefensive: number; wAlpha: number } {
  const rbNorm = Math.max(0, Math.min(1, (riskBudgetPct - 30) / 70));
  if (riskProfile === 'CONSERVATIVE') {
    return { wDefensive: 0.85 + 0.1 * (1 - rbNorm), wAlpha: 0.15 - 0.1 * (1 - rbNorm) };
  }
  if (riskProfile === 'GROWTH') {
    // 風險預算下降時平滑向防禦端微調（最多讓渡 25% 給防禦引擎）
    const wAlpha = 0.65 + 0.25 * rbNorm;
    return { wDefensive: Number((1 - wAlpha).toFixed(3)), wAlpha: Number(wAlpha.toFixed(3)) };
  }
  // BALANCED：正常行情 55% 防禦 / 45% 進攻，避險時平滑轉向 75% 防禦 / 25% 進攻
  const wAlpha = 0.25 + 0.2 * rbNorm;
  return { wDefensive: Number((1 - wAlpha).toFixed(3)), wAlpha: Number(wAlpha.toFixed(3)) };
}
