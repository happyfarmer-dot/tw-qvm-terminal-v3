export type Market = 'TW';
export type MarketRegime = 'NORMAL' | 'DEFENSIVE';
export type RiskProfile = 'CONSERVATIVE' | 'BALANCED' | 'GROWTH';
export type AssetClass = 'stock' | 'etf';
export type ValuationProfile =
  | 'standard'
  | 'cyclical_heavy_asset'
  | 'cyclical_inventory_order'
  | 'financial_bank'
  | 'financial_life_fhc'
  | 'etf_market_factor'
  | 'etf_high_dividend'
  | 'etf_bond';
export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';
export type ExitPriority = 'P0' | 'P1-F' | 'P1-C' | 'P1' | 'P2' | 'P3' | 'P4' | 'HOLD';
export type EnginePositioning = 'DEFENSIVE_INCOME' | 'ALPHA_GROWTH' | 'CORE_ETF' | 'BALANCED';

export interface RegimeWeights {
  wQ: number;
  wV: number;
  wM: number;
}

export interface CyclicalRegimeWeights {
  wCQ: number;
  wCV: number;
  wCM: number;
}

export interface BenchmarkRegimeInput {
  indexClose: number;
  ma200: number;
  drawdown20dPct: number;
  annualizedVol20dPct: number;
  vixClose?: number | null;
}

export interface RegimeEvaluation {
  suggestedRegime: MarketRegime;
  riskBudgetPct: number; // v3.0 連續風險預算 30% - 100%
  shouldPromptSwitch: boolean;
  reasons: string[];
  weights: RegimeWeights;
  firstTranchePct: number;
}

export interface StageZeroInput {
  price: number | null;
  isManufacturing: boolean;
  beneishMScore: number | null;
  altmanZScore: number | null;
  altmanZDoublePrime: number | null;
  cumulative3yOCF: number | null;
  cumulative5yOCF?: number | null;
  latestCurrentRatio?: number | null;
  latestNetDebtToEquityPct?: number | null;
  hasAuditOrGovernanceRedFlag: boolean | null;
  isFullCashDeliveryOrSuspended: boolean | null;
  directorPledgeRatio: number | null;
  directorInsufficientHoldingMonths: number | null;
  avgDailyTurnover20dTWD: number | null;
  isDispositionStock: boolean | null;
  shareDilution3yPct: number | null;
  isRoicDeclining: boolean | null;
  consecutive2qArOrInvBloat: boolean | null;
}

export interface StageZeroRedFlag {
  code: string;
  title: string;
  detail: string;
}

export interface StageZeroResult {
  passed: boolean;
  gradeOverride: 'F' | null;
  redFlags: StageZeroRedFlag[];
  pendingManualChecks: string[];
}

export interface PiotroskiChecks {
  positiveRoa: boolean;
  roaImproving: boolean;
  positiveOcf: boolean;
  ocfGreaterThanNetIncome: boolean;
  lowerLongTermDebtRatio: boolean;
  higherCurrentRatio: boolean;
  noShareDilution: boolean;
  higherGrossMargin: boolean;
  higherAssetTurnover: boolean;
}

export interface ManualScorecardInput {
  q1RoicScore: number; // 0 - 12
  q2GpaScore: number; // 0 - 10
  q3OcfNiScore: number; // 0 - 10
  piotroskiChecks: PiotroskiChecks; // maps 0 - 9 -> 0 - 8
  v1EvMultipleScore: number; // 0 - 15
  v2FcfEvScore: number; // 0 - 12
  v3DivAndPeScore: number; // 0 - 8
  m1PriceMomScore: number; // 0 - 10
  m2FundMomScore: number; // 0 - 10
  m3TrendFilterScore: number; // 0 - 5
}

export interface DimensionBreakdown {
  sQ: number; // 0 - 40
  sV: number; // 0 - 35
  sM: number; // 0 - 25
  piotroskiRaw?: number;
  q4Mapped?: number;
}

export interface RatingResult {
  finalScore: number; // 0 - 100
  baseGrade: Grade;
  finalGrade: Grade;
  antiBiasDowngraded: boolean;
  antiBiasReasons: string[];
  qRatioPct: number;
  vRatioPct: number;
  mRatioPct: number;
  regime: MarketRegime;
  weights: RegimeWeights;
  firstTranchePct: number;
  stageZero: StageZeroResult;
}

export interface PbBand {
  min: number | null;
  p20: number | null;
  p50: number | null;
  p80: number | null;
  max: number | null;
}

export interface DioQuarterPoint {
  quarter: string;
  dio: number | null;
}

export interface GmQuarterPoint {
  quarter: string;
  grossMarginPct: number | null;
}

export interface WorstYearLiquidity {
  year: string | null;
  currentRatio: number | null;
  netDebtToEquityPct: number | null;
}

export interface CyclicalMetrics {
  currentPB: number | null;
  pbPercentile5to7Y: number | null;
  pbBand: PbBand;
  avgOpMargin5to7Y: number | null;
  normalizedEBIT: number | null;
  normalizedEvToEbit: number | null;
  avgRoic5to7Y: number | null;
  roeZScoreVs5to7Y: number | null;
  assetGrowthYoY: number | null;
  capexToDepreciation: number | null;
  worstYearLiquidity: WorstYearLiquidity;
  latestDio: number | null;
  dioQoqChange: number | null;
  consecutiveDioRiseQuarters: number | null;
  dioQuarterlySeries: DioQuarterPoint[];
  contractLiabilitiesYoY: number | null;
  contractLiabilitiesToRev: number | null;
  grossMarginLatest: number | null;
  grossMarginQoQ: number | null;
  grossMargin5yPercentile: number | null;
  grossMarginQuarterlySeries: GmQuarterPoint[];
  biasFromMa200Pct: number | null;
  historyYearsAvailable: number;
  capitalReductionSuspected: boolean;
}

export interface CyclicalBreakdown {
  cq1AvgRoic: number; // 0 - 10
  cq2TroughLiquidity: number; // 0 - 10
  cq3AssetDiscipline: number; // 0 - 10
  sCQ: number; // 0 - 30
  cv1PbRiver: number; // heavy_asset 0-20 / inventory_order 0-15
  cv2NormEvEbit: number; // heavy_asset 0-12 / inventory_order 0-17
  cv3RoeOverheat: number; // 0 - 8
  sCV: number; // 0 - 40
  cm1InvOrderInflection: number; // 0 - 12
  cm2GmSecondDeriv: number; // 0 - 8
  cm3TrendAndBias: number; // 0 - 10
  sCM: number; // 0 - 30
}

export interface CyclicalRatingResult {
  profile: 'cyclical_heavy_asset' | 'cyclical_inventory_order';
  breakdown: CyclicalBreakdown;
  finalScore: number;
  baseGrade: Grade;
  finalGrade: Grade;
  cqRatioPct: number;
  cvRatioPct: number;
  cmRatioPct: number;
  antiBiasDowngraded: boolean;
  antiBiasReasons: string[];
  isPeakCircuitBreakerTriggered: boolean;
  peakCircuitBreakerReasons: string[];
  regime: MarketRegime;
  weights: CyclicalRegimeWeights;
  firstTranchePct: number;
  stageZero: StageZeroResult;
}

export interface FinancialSectorMetrics {
  avgRoe5Y: number | null;
  roeStdDev5Y: number | null;
  minAnnualRoe5Y: number | null;
  currentTtmRoe: number | null;
  currentPB: number | null;
  pbPercentile5to7Y: number | null;
  pbBand: PbBand;
  defaultKe: number;
  avgPayoutRatio5Y: number | null;
  sustainableGrowthG: number | null;
  justifiedPB: number | null;
  pbValuationRatio: number | null;
  cashDividendYieldPct: number | null;
  consecutiveCashDivYears: number | null;
  latestPayoutRatioPct: number | null;
  usesCapitalReserveForDividend: boolean | null;
  netRevenue3mYoY: number | null;
  netRevenue12mYoY: number | null;
  biasFromMa200Pct: number | null;
  volAdjustedMomentum12_1M: number | null;
  // MOPS 監理覆寫欄位
  asOfQuarter: string | null;
  isDsib: boolean | null;
  fhcCarPct: number | null;
  bankBisPct: number | null;
  bankCet1Pct: number | null;
  doubleLeverageRatioPct: number | null;
  nplRatioPct: number | null;
  nplConsecutiveRiseQuarters: number | null;
  nplCoverageRatioPct: number | null;
  lifeSolvencyRatioPct: number | null;
  lifeSolvencyRegime: 'RBC' | 'TW-ICS' | null;
  ociRestrictsDividend: boolean | null;
  recentDilutiveOfferingPct: number | null;
}

export interface FinancialRegimeWeights {
  wFQ: number;
  wFV: number;
  wFM: number;
}

export interface FinancialBreakdown {
  fq1CapitalBuffer: number; // 0 - 12
  fq2AssetQuality: number; // bank 0-12 / life 0-8
  fq3RoeAndDlr: number; // bank 0-8 / life 0-12
  fq4DividendReal: number; // 0 - 8
  sFQ: number; // 0 - 40
  fv1JustifiedPb: number; // 0 - 18
  fv2PbRiver: number; // 0 - 12
  fv3YieldSpread: number; // 0 - 10
  sFV: number; // 0 - 40
  fm1NetRevMom: number; // 0 - 10
  fm2TrendAndBias: number; // 0 - 10
  sFM: number; // 0 - 20
}

export interface FinancialStageZeroResult extends StageZeroResult {
  hasUnverifiedRegulatoryFields: boolean;
}

export interface FinancialRatingResult {
  profile: 'financial_bank' | 'financial_life_fhc';
  breakdown: FinancialBreakdown;
  finalScore: number;
  baseGrade: Grade;
  finalGrade: Grade;
  fqRatioPct: number;
  fvRatioPct: number;
  fmRatioPct: number;
  antiBiasDowngraded: boolean;
  antiBiasReasons: string[];
  isFinancialTrapCircuitBreakerTriggered: boolean;
  financialTrapReasons: string[];
  hasUnverifiedRegulatoryFields: boolean;
  effectiveKePct: number;
  effectivePayoutPct: number | null;
  recalculatedJustifiedPB: number | null;
  recalculatedPbValuationRatio: number | null;
  regime: MarketRegime;
  weights: FinancialRegimeWeights;
  firstTranchePct: number;
  stageZero: FinancialStageZeroResult;
  dataCompletenessPct?: number;
  lowCompletenessCapped?: boolean;
}

export interface DataQuality {
  completenessPct: number;
  missingFields: string[];
  manualVerificationRequired: string[];
  warnings: string[];
  fromCache: boolean;
  fetchedAt: string;
}

export interface HealthExecutiveSummary {
  reportDate: string;
  totalScore: number;
  grade: Grade;
  profileLabel: string;
  verdictBadge: string;
  oneLineDiagnosis: string;
  suitableFor: string;
}

export interface HealthSafetyItem {
  itemName: string;
  displayValue: string;
  status: 'pass' | 'warn' | 'fail' | 'unknown';
  plainExplanation: string;
}

export interface HealthDimensionMetric {
  label: string;
  valueText: string;
  benchmarkText: string;
  status: '優秀' | '穩健' | '偏貴' | '警訊' | '待確認';
  comment: string;
}

export interface HealthDimension {
  key: 'quality' | 'value' | 'momentum';
  title: string;
  scorePct: number;
  gradeText: string;
  summaryComment: string;
  metrics: HealthDimensionMetric[];
}

export interface HealthBuyStrategy {
  canBuyNow: boolean;
  firstTranchePct: number;
  entryZoneText: string;
  secondTrancheCondition: string;
}

export interface HealthSellDefenseStrategy {
  stopLossPrice: number | null;
  ma200Price: number | null;
  trailingStopPrice: number | null;
  fundamentalExitRule: string;
}

export interface HealthActionPlan {
  stance: 'BUY' | 'HOLD_OR_WATCH' | 'AVOID_OR_SELL';
  stanceLabel: string;
  buyStrategy: HealthBuyStrategy;
  sellAndDefenseStrategy: HealthSellDefenseStrategy;
}

export interface HealthQuarterlyChartPoint {
  quarter: string;
  revenueYi: number | null;
  grossMarginPct: number | null;
  dio: number | null;
}

export interface HealthPeRiverPrices {
  ttmEps: number | null;
  p20Pe: number | null;
  p50Pe: number | null;
  p80Pe: number | null;
  cheapPrice: number | null;
  fairPrice: number | null;
  expensivePrice: number | null;
  currentStatusLabel?: string | null;
}

export interface HealthValuationBandSummary {
  metricLabel: string;
  currentValue: number | null;
  percentile5to7Y: number | null;
  minVal: number | null;
  p20Val: number | null;
  p50Val: number | null;
  p80Val: number | null;
  maxVal: number | null;
  positionComment: string;
  peRiver?: HealthPeRiverPrices | null;
}

export interface HealthChartSeries {
  quarterlyTrend: HealthQuarterlyChartPoint[];
  valuationBand: HealthValuationBandSummary;
}

export interface UsIndexStats {
  close: number | null;
  ma200: number | null;
  belowMa200: boolean | null;
  drawdown20dPct: number | null;
  return20dPct: number | null;
  date: string | null;
}

export interface UsMacroData {
  asOfDate: string | null;
  fetchedAtTaipei: string | null;
  fromCache: boolean;
  sp500: UsIndexStats;
  soxx: UsIndexStats;
  vixClose: number | null;
  vixDate: string | null;
  tnxYieldPct: number | null;
  tnxDate: string | null;
  statusNote: string | null;
}

export interface HealthUsMacroContext {
  isTechRelated: boolean;
  soxxClose: number | null;
  soxxMa200: number | null;
  soxxReturn20dPct: number | null;
  soxxBelowMa200: boolean | null;
  soxxStatusLabel: string | null;
  soxxWarning: string | null;
  tnxYieldPct: number | null;
  fcfBenchmarkPct: number | null;
  asOfDate: string | null;
}

export interface HealthReport {
  executiveSummary: HealthExecutiveSummary;
  safetyCheckup: HealthSafetyItem[];
  dimensions: HealthDimension[];
  actionPlan: HealthActionPlan;
  chartSeries: HealthChartSeries;
  usMacroContext?: HealthUsMacroContext | null;
}

export interface CompoundingMetrics {
  fillRate5yPct: number | null;
  avgFillDays5y: number | null;
  filledEvents5y: number;
  totalEvents5y: number;
  dividendCagr5yPct: number | null;
  consecutiveCashDivYears: number;
  capitalReserveDivFlag: boolean | null;
  latestAnnualCashDiv: number | null;
  totalReturnCagr1yPct: number | null;
  totalReturnCagr3yPct: number | null;
  totalReturnCagr5yPct: number | null;
  maxDrawdown3yPct: number | null;
  maxDrawdown5yPct: number | null;
  sharpe3y: number | null;
  sortino3y: number | null;
  calmar3y: number | null;
  downsideVol120dPct: number | null;
  roicStability5y: number | null;
  fcfPositiveYears5y: number | null;
}

export interface InstitutionalFlowMetrics {
  asOfDate: string | null;
  foreignNet60dLots: number | null;
  trustNet60dLots: number | null;
  dealerNet60dLots: number | null;
  totalInstNet60dLots: number | null;
  trustConsecutiveBuyDays: number;
  trustFlowToTurnover20d?: number | null;
  trustFlowToTurnover60d?: number | null;
  foreignFlowToTurnover60d?: number | null;
  majorHolder400LotsPctChange4w?: number | null;
  instFlowTrend: 'ACCUMULATING' | 'NEUTRAL' | 'DISTRIBUTING' | 'UNKNOWN';
  marginChange20dPct: number | null;
  marginWarningFlag: boolean | null;
  summaryNote: string;
}

export interface EtfMetrics {
  etfProfile: 'etf_market_factor' | 'etf_high_dividend' | 'etf_bond';
  issuer: string;
  benchmarkName: string;
  expenseRatioPct: number | null;
  aumBillionTwd: number | null;
  distributionFreq: string;
  taxRatePct: number;
  premiumDiscountPct: number | null;
  trailingYieldPct: number | null;
  trailing12mCashDiv: number | null;
  totalReturnExceedsYield: boolean | null;
  fillRate5yPct: number | null;
  avgFillDays5y: number | null;
  dividendCagr5yPct: number | null;
  consecutiveCashDivYears: number | null;
  totalReturnCagr1yPct: number | null;
  totalReturnCagr3yPct: number | null;
  totalReturnCagr5yPct: number | null;
  maxDrawdown3yPct: number | null;
  sharpe3y: number | null;
  sortino3y: number | null;
  calmar3y: number | null;
  biasFromMa200Pct: number | null;
  durationYears: number | null;
  creditRating: string | null;
  yieldSpreadVsTnxPct: number | null;
  bondRatePositionLabel: string | null;
}

export interface EtfBreakdown {
  structureScorePct: number;
  compoundingScorePct: number;
  cashflowValScorePct: number;
  weights: {
    wStructure: number;
    wCompounding: number;
    wCashflowVal: number;
  };
}

export interface EtfRatingResult {
  profile: 'etf_market_factor' | 'etf_high_dividend' | 'etf_bond';
  riskProfile: RiskProfile;
  regime: MarketRegime;
  breakdown: EtfBreakdown;
  finalScore: number;
  baseGrade: Grade;
  finalGrade: Grade;
  antiBiasDowngraded: boolean;
  antiBiasReasons: string[];
  leftSideAccumulateSignal: boolean;
  accumulationHint: string;
  firstTranchePct: number;
  stageZero: StageZeroResult;
  dataCompletenessPct?: number;
  lowCompletenessCapped?: boolean;
}

export interface BacktestStrategyRow {
  strategy: string;
  label: string;
  months: number;
  startMonth?: string;
  endMonth?: string;
  totalReturnPct?: number;
  cagrPct?: number;
  annualizedVolPct?: number;
  sharpe?: number;
  sortino?: number;
  maxDrawdownPct?: number;
  calmar?: number;
  rolling1yWinRatePct?: number | null;
  rolling1yBeatBenchmarkPct?: number | null;
  rolling3yWinRatePct?: number | null;
  rolling3yBeatBenchmarkPct?: number | null;
  annualTurnoverPct?: number;
  finalNav?: number;
}

export interface FactorIcRow {
  factor: string;
  label: string;
  months: number;
  meanIc12m: number;
  icir12m: number;
  tStat12m: number;
  tStat12mNw?: number;
  positiveIcPct: number;
  firstHalfMeanIc?: number | null;
  secondHalfMeanIc?: number | null;
}

export interface QuintileMonotonicityRow {
  quintile: string;
  meanFwd12mPct: number;
  stdFwd12mPct: number;
  sharpeProxy: number;
}

export interface PrunedFactorDecision {
  factor: string;
  label: string;
  engine: string;
  firstHalfIc: number;
  secondHalfIc: number;
  reason: string;
}

export interface BacktestSummaryData {
  generatedAt: string;
  version?: string;
  universeSize: number;
  topN: number;
  assumptions: {
    brokerFeeDiscount: number;
    securitiesTaxPct: number;
    roundTripSlippagePct: number;
    riskFreeRatePct: number;
    pitLagNote: string;
  };
  strategies: BacktestStrategyRow[];
  walkForwardSplits?: {
    splitMonth: string;
    firstHalfLabel: string;
    secondHalfLabel: string;
    firstHalf: BacktestStrategyRow[];
    secondHalf: BacktestStrategyRow[];
  };
  autoFactorDecision?: {
    activeDefensiveWeights: Record<string, number>;
    activeAlphaWeights: Record<string, number>;
    prunedFactors: PrunedFactorDecision[];
  };
  factorDiagnostics?: {
    icTable: FactorIcRow[];
    quintileMonotonicity: QuintileMonotonicityRow[];
    quintileMonotonicityV2?: QuintileMonotonicityRow[];
  };
}

export interface TwStockCandidate {
  id: string;
  symbol: string;
  name: string;
  assetClass?: AssetClass;
  marketType: 'twse' | 'tpex';
  sector: string;
  recommendedProfile: ValuationProfile;
  price: number;
  annualizedVolPct: number;
  atr20: number;
  ma50: number;
  ma120: number;
  ma200: number;
  daysBelow200Ma: number;
  // Standard QVM raw metrics
  roicPct: number;
  gpaPct: number;
  ocfToNiPct: number;
  piotroskiRaw: number;
  evToEbitda: number;
  fcfYieldPct: number;
  trailingPe: number;
  forwardPe: number | null;
  dividendYieldPct: number;
  consecutive5yDividend: boolean;
  mom12m1mSharpe: number;
  rev3mCumYoYPct: number;
  rev12mCumYoYPct: number;
  revAccelPct?: number | null;
  revNear12mHigh?: boolean | null;
  rs3mVs0050Pct?: number | null;
  rs6mVs0050Pct?: number | null;
  rs12mVs0050Pct?: number | null;
  earningsMomentumProxy?: number | null;
  trendSlopeScore: number;
  stageZeroInput: StageZeroInput;
  cyclicalMetrics: CyclicalMetrics;
  financialMetrics?: FinancialSectorMetrics;
  compoundingMetrics?: CompoundingMetrics;
  institutionalFlow?: InstitutionalFlowMetrics;
  etfMetrics?: EtfMetrics;
  priceHistory?: PriceHistoryPoint[];
  dataQuality?: DataQuality;
  healthReport?: HealthReport;
  notes?: string;
}

export interface PriceHistoryPoint {
  time: string;
  close: number;
  ma200: number | null;
}

export type RankingTrack =
  | 'standard'
  | 'cyclical'
  | 'financial'
  | 'etf_market_factor'
  | 'etf_high_dividend'
  | 'etf_bond';

export interface BatchRankedStock {
  stock: TwStockCandidate;
  stageZero: StageZeroResult;
  rating: RatingResult;
  etfRating?: EtfRatingResult;
  breakdown: DimensionBreakdown;
  compoundingScorePct?: number;
  defensiveScorePct?: number;
  alphaGrowthScorePct?: number;
  enginePositioning?: EnginePositioning;
  riskProfile?: RiskProfile;
  sectorSampleCount: number;
  fallbackToMarketPool: boolean;
  subScoresPct: {
    roic: number;
    gpa: number;
    ocfNi: number;
    piotroski: number;
    evMultiple: number;
    fcfYield: number;
    pe: number;
    divYield: number;
    priceMom: number;
    fundMom: number;
    trend: number;
    fillRate?: number;
    lowVol?: number;
    rs6mVs0050?: number;
    revAccel?: number;
    trustFlow?: number;
    earningsMom?: number;
  };
  track: RankingTrack;
  trackRank: number;
  trackTotal: number;
  marketRank: number;
}

export interface EntryPlan {
  allowEntry: boolean;
  actionTitle: string;
  firstTranchePct: number;
  secondTranchePct: number;
  secondTrancheChecklist: string[];
  twSpecificNotes: string[];
  blockedReasons: string[];
  defensiveLeftSideEntryAllowed?: boolean;
  defensiveLeftSideMessage?: string;
}

export interface HoldingPosition {
  id: string;
  symbol: string;
  name: string;
  sector: string;
  valuationProfile: ValuationProfile;
  shares: number;
  costPrice: number;
  currentPrice: number;
  highestPriceSinceEntry: number;
  atr20: number;
  ma60: number;
  ma120: number;
  ma200: number;
  daysBelow200Ma: number;
  moatPermanentlyBroken: boolean;
  stopDrawdownThresholdPct: number;
  currentRating: RatingResult;
  currentBreakdown: DimensionBreakdown;
  cyclicalMetrics?: CyclicalMetrics;
  cyclicalRating?: CyclicalRatingResult;
  financialMetrics?: FinancialSectorMetrics;
  financialRating?: FinancialRatingResult;
}

export interface ExitDecision {
  holdingId: string;
  symbol: string;
  name: string;
  primaryPriority: ExitPriority;
  actionLabel: string;
  actionDetail: string;
  recommendedSellShares: number;
  recommendedSellPct: number;
  estimatedProceeds: number;
  estimatedFrictionCost: number;
  frictionCostRatePct: number;
  trailingStopPrice?: number;
  portfolioLossImpactPct: number;
  positionWeightPct: number;
  triggeredSignals: {
    priority: ExitPriority;
    title: string;
    detail: string;
  }[];
  bufferProtected: boolean;
}

export interface TwFrictionConfig {
  feeDiscount: number; // e.g., 0.6 (6折) or 0.28 (2.8折)
  applyMinFee20: boolean;
  slippageRoundTripPct: number; // default 0.15%
}

export interface SizingCandidate {
  id: string;
  symbol: string;
  name: string;
  sector: string;
  valuationProfile?: ValuationProfile;
  enginePositioning?: EnginePositioning;
  price: number;
  annualizedVolPct: number;
  finalScore: number;
  grade: Grade;
}

export interface SizingConfig {
  totalActiveCapital: number;
  portfolioMode: 'SATELLITE' | 'FULL';
  minWeightPct: number;
  maxWeightPct: number;
  sectorCapPct: number;
  applySectorScaling: boolean;
  sizingMode?: 'BUCKETED' | 'UNIFIED' | 'CORE_SATELLITE';
  redistributeSectorExcess?: boolean;
  riskProfile?: RiskProfile;
  // v3.0 Core-Satellite 自訂比例與連續風險預算
  core0050Pct?: number; // 預設 50%
  defensiveSatellitePct?: number; // 預設 30%
  alphaSatellitePct?: number; // 預設 20%
  riskBudgetPct?: number; // 30 - 100%
  applyRiskBudgetCashBuffer?: boolean;
}

export interface SizedAllocation {
  candidate: SizingCandidate;
  rawInverseVolWeightPct: number;
  constrainedWeightPct: number;
  finalWeightPct: number;
  allocatedAmount: number;
  suggestedShares: number;
  twLots: number;
  twOddShares: number;
  isCappedAtMax: boolean;
  isFlooredAtMin: boolean;
  sectorScaledDown: boolean;
  sleeveLabel?: '0050 市值核心' | '引擎 A 防禦衛星' | '引擎 B 進攻衛星';
}

export interface SectorExposure {
  sector: string;
  unscaledWeightPct: number;
  finalWeightPct: number;
  exceedsCap: boolean;
  capPct: number;
}

export interface PortfolioSizingResult {
  allocations: SizedAllocation[];
  sectorExposures: SectorExposure[];
  totalWeightPct: number;
  totalAllocatedAmount: number;
  cashReservePct: number;
  riskBudgetCashBufferPct?: number;
  warnings: string[];
}
