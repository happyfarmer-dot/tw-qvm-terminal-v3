import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  TrendingUp,
} from 'lucide-react';
import { getRiskProfilePolicy } from '../engine/riskProfile';
import { rankBatchWithZScore } from '../engine/scoringBatchZ';
import { adviseHoldingExit, getNextTwPitReviewDate } from '../engine/tradeAdvisor';
import type { EnginePositioning, RankingTrack } from '../engine/types';
import { useTwQuantStore } from '../store/useTwQuantStore';
import { formatTwd, GradeBadge } from './GradeBadge';

function getEngineBadgeMeta(pos?: EnginePositioning): { label: string; color: string; bg: string } {
  switch (pos) {
    case 'DEFENSIVE_INCOME':
      return { label: '引擎 A・防禦收息', color: '#34d399', bg: 'rgba(16,185,129,0.14)' };
    case 'ALPHA_GROWTH':
      return { label: '引擎 B・進攻 Alpha', color: '#f59e0b', bg: 'rgba(245,158,11,0.14)' };
    case 'CORE_ETF':
      return { label: '市值核心 ETF', color: '#38bdf8', bg: 'rgba(56,189,248,0.14)' };
    default:
      return { label: '雙引擎平衡', color: '#a78bfa', bg: 'rgba(167,139,250,0.14)' };
  }
}

type TrackSortKey =
  | 'score_desc'
  | 'score_asc'
  | 'def_desc'
  | 'alpha_desc'
  | 'price_asc'
  | 'price_desc'
  | 'yield_desc'
  | 'q_desc'
  | 'v_desc'
  | 'c_desc'
  | 'm_desc'
  | 'e1_desc'
  | 'e2_desc'
  | 'e3_desc';

const STOCK_SORT_OPTIONS: { value: TrackSortKey; label: string }[] = [
  { value: 'score_desc', label: '總分：高 → 低' },
  { value: 'def_desc', label: '引擎 A 防禦分：高 → 低' },
  { value: 'alpha_desc', label: '引擎 B 進攻分：高 → 低' },
  { value: 'score_asc', label: '總分：低 → 高' },
  { value: 'price_asc', label: '股價：低 → 高' },
  { value: 'price_desc', label: '股價：高 → 低' },
  { value: 'q_desc', label: 'Q 品質：高 → 低' },
  { value: 'v_desc', label: 'V 估值：高 → 低' },
  { value: 'c_desc', label: 'C 複利：高 → 低' },
  { value: 'm_desc', label: 'M 動能：高 → 低' },
  { value: 'yield_desc', label: '殖利率：高 → 低' },
];

const ETF_SORT_OPTIONS: { value: TrackSortKey; label: string }[] = [
  { value: 'score_desc', label: '總分：高 → 低' },
  { value: 'score_asc', label: '總分：低 → 高' },
  { value: 'price_asc', label: '市價：低 → 高' },
  { value: 'price_desc', label: '市價：高 → 低' },
  { value: 'e1_desc', label: 'E1 結構成本：高 → 低' },
  { value: 'e2_desc', label: 'E2 含息複利：高 → 低' },
  { value: 'e3_desc', label: 'E3 現金流／位階：高 → 低' },
  { value: 'yield_desc', label: '殖利率：高 → 低' },
];

const isEtfTrack = (track: RankingTrack): boolean =>
  track === 'etf_market_factor' || track === 'etf_high_dividend' || track === 'etf_bond';

const TRACK_TABS: { id: RankingTrack; label: string }[] = [
  { id: 'standard', label: '標準品質股' },
  { id: 'etf_market_factor', label: '市值／因子 ETF' },
  { id: 'etf_high_dividend', label: '高股息 ETF' },
  { id: 'etf_bond', label: '債券 ETF' },
  { id: 'cyclical', label: '景氣循環股' },
  { id: 'financial', label: '金融與金控' },
];

export const DashboardView: React.FC = () => {
  const {
    regime,
    riskBudgetPct,
    riskProfile,
    backtestSummary,
    universe,
    holdings,
    frictionConfig,
    setActiveTab,
    loadCandidateIntoScorecard,
  } = useTwQuantStore();

  const riskPolicy = getRiskProfilePolicy(riskProfile);
  const [activeTrack, setActiveTrack] = useState<RankingTrack>('standard');
  const [engineFilter, setEngineFilter] = useState<'ALL' | EnginePositioning>('ALL');
  const [sortBy, setSortBy] = useState<TrackSortKey>('score_desc');
  const [displayLimit, setDisplayLimit] = useState<number>(12);
  const [backtestExpanded, setBacktestExpanded] = useState(false);

  const activeSortOptions = isEtfTrack(activeTrack) ? ETF_SORT_OPTIONS : STOCK_SORT_OPTIONS;
  const effectiveSortBy: TrackSortKey = activeSortOptions.some((o) => o.value === sortBy)
    ? sortBy
    : 'score_desc';

  const handleSelectTrack = (nextTrack: RankingTrack) => {
    setActiveTrack(nextTrack);
    setEngineFilter('ALL');
    setDisplayLimit(12);
    const nextOptions = isEtfTrack(nextTrack) ? ETF_SORT_OPTIONS : STOCK_SORT_OPTIONS;
    if (!nextOptions.some((o) => o.value === sortBy)) {
      setSortBy('score_desc');
    }
  };

  const ranked = useMemo(
    () => rankBatchWithZScore(universe, regime, riskProfile, riskBudgetPct),
    [universe, regime, riskProfile, riskBudgetPct]
  );

  const trackCounts = useMemo(() => {
    const counts: Record<RankingTrack, number> = {
      standard: 0,
      cyclical: 0,
      financial: 0,
      etf_market_factor: 0,
      etf_high_dividend: 0,
      etf_bond: 0,
    };
    ranked.forEach((r) => {
      counts[r.track] = (counts[r.track] ?? 0) + 1;
    });
    return counts;
  }, [ranked]);

  const etfCount =
    trackCounts.etf_market_factor + trackCounts.etf_high_dividend + trackCounts.etf_bond;
  const stockCount = universe.length - etfCount;

  const sortedTrackItems = useMemo(() => {
    const items = ranked.filter(
      (r) =>
        r.track === activeTrack &&
        (engineFilter === 'ALL' || r.enginePositioning === engineFilter)
    );
    const getYield = (r: (typeof items)[number]) =>
      r.stock.etfMetrics?.trailingYieldPct ??
      r.stock.financialMetrics?.cashDividendYieldPct ??
      r.stock.dividendYieldPct ??
      -1;

    return [...items].sort((a, b) => {
      switch (effectiveSortBy) {
        case 'score_asc':
          return a.rating.finalScore - b.rating.finalScore;
        case 'def_desc':
          return (b.defensiveScorePct ?? 0) - (a.defensiveScorePct ?? 0);
        case 'alpha_desc':
          return (b.alphaGrowthScorePct ?? 0) - (a.alphaGrowthScorePct ?? 0);
        case 'price_asc':
          return a.stock.price - b.stock.price;
        case 'price_desc':
          return b.stock.price - a.stock.price;
        case 'yield_desc':
          return getYield(b) - getYield(a);
        case 'q_desc':
          return b.rating.qRatioPct - a.rating.qRatioPct;
        case 'v_desc':
          return b.rating.vRatioPct - a.rating.vRatioPct;
        case 'c_desc':
          return (b.compoundingScorePct ?? 0) - (a.compoundingScorePct ?? 0);
        case 'm_desc':
          return b.rating.mRatioPct - a.rating.mRatioPct;
        case 'e1_desc':
          return (
            (b.etfRating?.breakdown.structureScorePct ?? 0) -
            (a.etfRating?.breakdown.structureScorePct ?? 0)
          );
        case 'e2_desc':
          return (
            (b.etfRating?.breakdown.compoundingScorePct ?? 0) -
            (a.etfRating?.breakdown.compoundingScorePct ?? 0)
          );
        case 'e3_desc':
          return (
            (b.etfRating?.breakdown.cashflowValScorePct ?? 0) -
            (a.etfRating?.breakdown.cashflowValScorePct ?? 0)
          );
        case 'score_desc':
        default:
          return b.rating.finalScore - a.rating.finalScore;
      }
    });
  }, [ranked, activeTrack, engineFilter, effectiveSortBy]);

  const trackCards = useMemo(
    () => (displayLimit === 0 ? sortedTrackItems : sortedTrackItems.slice(0, displayLimit)),
    [sortedTrackItems, displayLimit]
  );

  const aCandidates = useMemo(
    () => ranked.filter((r) => r.rating.finalGrade === 'A'),
    [ranked]
  );

  const totalHoldingVal = useMemo(
    () => holdings.reduce((acc, h) => acc + h.currentPrice * h.shares, 0),
    [holdings]
  );

  const alertHoldingCount = useMemo(() => {
    if (holdings.length === 0) return 0;
    const lowest = holdings.reduce((m, h) => Math.min(m, h.currentRating.finalScore), 100);
    const bestA = aCandidates.find((a) => !holdings.some((h) => h.symbol === a.stock.symbol));
    return holdings
      .map((h) =>
        adviseHoldingExit({
          holding: h,
          totalActivePortfolioValue: totalHoldingVal,
          isFullInvested: true,
          isLowestScoringHolding: h.currentRating.finalScore === lowest,
          bestNewACandidate: bestA
            ? { symbol: bestA.stock.symbol, name: bestA.stock.name, finalScore: bestA.rating.finalScore }
            : null,
          frictionConfig,
          riskProfile,
        })
      )
      .filter((d) => d.primaryPriority !== 'HOLD').length;
  }, [holdings, totalHoldingVal, aCandidates, frictionConfig, riskProfile]);

  const pit = getNextTwPitReviewDate();

  const activeStratRow = backtestSummary?.strategies.find(
    (row) =>
      (riskProfile === 'CONSERVATIVE' && row.strategy === 'V3_DEFENSIVE') ||
      (riskProfile === 'BALANCED' && row.strategy === 'V3_CORE_SATELLITE') ||
      (riskProfile === 'GROWTH' && row.strategy === 'V3_ALPHA_GROWTH')
  ) ?? backtestSummary?.strategies.find((row) => row.strategy === 'V2_BALANCED');
  const bm0050Row = backtestSummary?.strategies.find((row) => row.strategy === 'BENCHMARK_0050');
  const compositeIc =
    backtestSummary?.factorDiagnostics?.icTable.find((x) => x.factor === 'v3_composite') ??
    backtestSummary?.factorDiagnostics?.icTable.find((x) => x.factor === 'v2_balanced');

  return (
    <div className="space-y-5">
      {/* 1. 頂部精簡狀態條 */}
      <div className="px-4 py-2.5 rounded-xl bg-surface border border-subtle flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-secondary">
          <span className="font-semibold text-primary">
            {riskPolicy.shortLabel}
          </span>
          <span className="font-mono tabular-nums">
            普通股 <strong className="text-primary">{stockCount}</strong> 檔 ＋ ETF{' '}
            <strong className="text-primary">{etfCount}</strong> 檔
          </span>
          <span>
            體制：
            <strong
              style={{
                color: regime === 'DEFENSIVE' ? 'var(--semantic-warn)' : 'var(--semantic-safe)',
              }}
            >
              {regime === 'DEFENSIVE' ? '大盤轉弱避險（首倉 30%）' : '大盤正常（首倉 50%）'}
            </strong>
          </span>
          <span className="hidden sm:inline">{pit.label}</span>
        </div>

        <div className="flex items-center gap-3">
          {alertHoldingCount > 0 && (
            <button
              onClick={() => setActiveTab('portfolio')}
              className="px-2.5 py-1 rounded-md border text-xs font-semibold flex items-center gap-1.5 transition"
              style={{
                borderColor: 'var(--semantic-warn)',
                color: 'var(--semantic-warn)',
              }}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              持倉預警 {alertHoldingCount} 檔
            </button>
          )}
          <button
            onClick={() => setActiveTab('screener')}
            className="text-xs font-semibold flex items-center gap-1 transition hover:opacity-80"
            style={{ color: 'var(--accent-brand)' }}
          >
            全清單篩選
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 2. 第一屏主體：分軌精選決策區 */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-base sm:text-lg font-bold text-primary tracking-tight">
              分軌精選決策清單
            </h1>
            <p className="text-xs text-secondary mt-0.5">
              各軌道採專屬模型獨立計分與排名，點擊任一卡片開啟《深度健檢報告書》
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isEtfTrack(activeTrack) && (
              <label className="inline-flex items-center gap-1.5 text-xs text-secondary">
                <span>引擎定位</span>
                <select
                  value={engineFilter}
                  onChange={(e) => setEngineFilter(e.target.value as 'ALL' | EnginePositioning)}
                  aria-label="篩選引擎定位"
                  className="h-8 px-2.5 rounded-lg bg-surface border border-subtle text-primary text-xs font-medium focus:outline-none focus:border-brand transition"
                >
                  <option value="ALL">全部引擎</option>
                  <option value="DEFENSIVE_INCOME">引擎 A・防禦收息</option>
                  <option value="ALPHA_GROWTH">引擎 B・進攻 Alpha</option>
                  <option value="BALANCED">雙引擎平衡</option>
                </select>
              </label>
            )}
            <label className="inline-flex items-center gap-1.5 text-xs text-secondary">
              <ArrowUpDown className="w-3.5 h-3.5 text-muted shrink-0" />
              <span>排序</span>
              <select
                value={effectiveSortBy}
                onChange={(e) => setSortBy(e.target.value as TrackSortKey)}
                aria-label="選擇此類別排序方式"
                className="h-8 px-2.5 rounded-lg bg-surface border border-subtle text-primary text-xs font-medium focus:outline-none focus:border-brand transition"
              >
                {activeSortOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-secondary">
              <span>顯示</span>
              <select
                value={displayLimit}
                onChange={(e) => setDisplayLimit(Number(e.target.value))}
                aria-label="選擇顯示筆數"
                className="h-8 px-2 rounded-lg bg-surface border border-subtle text-primary text-xs font-mono focus:outline-none focus:border-brand transition"
              >
                <option value={12}>12 檔</option>
                <option value={24}>24 檔</option>
                <option value={48}>48 檔</option>
                <option value={0}>全部 ({sortedTrackItems.length})</option>
              </select>
            </label>
          </div>
        </div>

        {/* 資產分軌頁籤 */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-subtle pb-2.5">
          {TRACK_TABS.map((tab) => {
            const active = activeTrack === tab.id;
            const cnt = trackCounts[tab.id];
            return (
              <button
                key={tab.id}
                onClick={() => handleSelectTrack(tab.id)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold transition border flex items-center gap-1.5"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--accent-brand-soft)',
                        borderColor: 'var(--accent-brand)',
                        color: 'var(--accent-brand)',
                      }
                    : {
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }
                }
              >
                <span>{tab.label}</span>
                <span className="font-mono tabular-nums opacity-80">{cnt}</span>
              </button>
            );
          })}
        </div>

        {/* 3x2 瘦身精選卡片 */}
        {trackCards.length === 0 ? (
          <div className="p-8 rounded-xl bg-surface border border-subtle text-center text-xs text-secondary">
            此軌道目前尚無符合條件之標的，請切換其他軌道或等待排程更新。
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {trackCards.map((item) => {
              const { stock, rating, etfRating } = item;
              const isEtf = Boolean(etfRating);
              const engBadge = getEngineBadgeMeta(item.enginePositioning);
              const bars = isEtf
                ? [
                    { label: 'E1', val: etfRating!.breakdown.structureScorePct },
                    { label: 'E2', val: etfRating!.breakdown.compoundingScorePct },
                    { label: 'E3', val: etfRating!.breakdown.cashflowValScorePct },
                  ]
                : [
                    { label: '防禦', val: item.defensiveScorePct ?? item.compoundingScorePct ?? 50 },
                    { label: '進攻', val: item.alphaGrowthScorePct ?? rating.mRatioPct },
                    { label: 'Q', val: rating.qRatioPct },
                    { label: 'V', val: rating.vRatioPct },
                  ];

              const summaryText = isEtf
                ? `${stock.sector}｜${
                    stock.etfMetrics?.totalReturnCagr3yPct != null
                      ? `3Y含息年化 ${stock.etfMetrics.totalReturnCagr3yPct.toFixed(1)}%`
                      : '含息報酬追蹤中'
                  }${
                    stock.etfMetrics?.trailingYieldPct != null
                      ? `・殖利率 ${stock.etfMetrics.trailingYieldPct.toFixed(2)}%`
                      : ''
                  }${
                    stock.etfMetrics?.taxRatePct === 0 ? '・免證交稅 0%' : '・證交稅 0.1%'
                  }`
                : stock.healthReport?.executiveSummary.oneLineDiagnosis ??
                  `${stock.sector}｜殖利率 ${stock.dividendYieldPct.toFixed(2)}%${
                    stock.rs6mVs0050Pct != null
                      ? `・6M相對0050 ${stock.rs6mVs0050Pct >= 0 ? '+' : ''}${stock.rs6mVs0050Pct.toFixed(1)}%`
                      : ''
                  }${
                    stock.revAccelPct != null
                      ? `・營收加速 ${stock.revAccelPct >= 0 ? '+' : ''}${stock.revAccelPct.toFixed(1)}%`
                      : ''
                  }`;

              return (
                <div
                  key={stock.id}
                  onClick={() => loadCandidateIntoScorecard(stock, stock.recommendedProfile)}
                  className="group p-4 rounded-xl bg-surface hover:bg-elevated border border-subtle cursor-pointer transition flex flex-col justify-between gap-3.5"
                >
                  {/* Layer A: 代號、名稱、引擎定位標籤、軌內排名、評級 */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-base text-primary tabular-nums">
                          {stock.symbol}
                        </span>
                        <span className="font-semibold text-sm text-primary truncate">
                          {stock.name}
                        </span>
                        <span
                          className="text-[10px] font-semibold px-1.5 py-0.5 rounded whitespace-nowrap"
                          style={{ color: engBadge.color, backgroundColor: engBadge.bg }}
                        >
                          {engBadge.label}
                        </span>
                      </div>
                      <div className="text-xs text-muted font-mono tabular-nums mt-0.5">
                        #{item.trackRank} / {item.trackTotal}・{stock.sector}
                      </div>
                    </div>
                    <GradeBadge grade={rating.finalGrade} />
                  </div>

                  {/* Layer B: 大字等寬收盤價與總分 */}
                  <div className="flex items-baseline justify-between border-y border-subtle py-2.5">
                    <div>
                      <div className="text-xs text-muted">收盤價</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-primary">
                        {formatTwd(stock.price)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-muted">即時總分</div>
                      <div
                        className="text-lg font-bold font-mono tabular-nums"
                        style={{ color: 'var(--accent-brand)' }}
                      >
                        {rating.finalScore.toFixed(1)}
                      </div>
                    </div>
                  </div>

                  {/* Layer C: 精簡維度水平進度條 */}
                  <div className="space-y-1.5">
                    {bars.map((b) => (
                      <div key={b.label} className="flex items-center gap-2 text-xs font-mono tabular-nums">
                        <span className="w-8 text-muted shrink-0">{b.label}</span>
                        <div className="flex-1 h-1.5 rounded-full bg-elevated overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(4, Math.min(100, b.val))}%`,
                              backgroundColor:
                                b.val >= 70
                                  ? 'var(--semantic-safe)'
                                  : b.val >= 45
                                    ? 'var(--accent-brand)'
                                    : 'var(--semantic-warn)',
                            }}
                          />
                        </div>
                        <span className="w-8 text-right text-secondary">{b.val.toFixed(0)}</span>
                      </div>
                    ))}
                  </div>

                  {/* Layer D: 最多兩行關鍵數據／白話診斷 */}
                  <p className="text-xs text-secondary line-clamp-2 leading-relaxed">
                    {summaryText}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {displayLimit > 0 && sortedTrackItems.length > trackCards.length && (
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setDisplayLimit((prev) => prev + 12)}
              className="px-4 py-2 rounded-lg bg-surface hover:bg-elevated border border-subtle text-xs font-semibold text-primary transition"
            >
              顯示更多（目前 {trackCards.length} / {sortedTrackItems.length} 檔）
            </button>
            <button
              type="button"
              onClick={() => setDisplayLimit(0)}
              className="px-3 py-2 rounded-lg bg-elevated hover:opacity-90 border border-subtle text-xs text-secondary hover:text-primary transition"
            >
              展開全部
            </button>
          </div>
        )}
      </section>

      {/* 3. 底部可收合區塊：v3.0 73 個月 Walk-Forward 回測實證面板 */}
      {backtestSummary && backtestSummary.strategies.length > 0 && (
        <section className="rounded-xl bg-surface border border-subtle overflow-hidden">
          <button
            type="button"
            onClick={() => setBacktestExpanded((v) => !v)}
            className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-elevated transition"
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="font-bold text-primary flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4" style={{ color: 'var(--accent-brand)' }} />
                TW-QVM v3.0 73 個月 Walk-Forward 實證回測（{backtestSummary.universeSize} 檔）
              </span>
              {activeStratRow && (
                <span className="font-mono tabular-nums text-secondary">
                  {riskPolicy.shortLabel}：CAGR{' '}
                  <strong className="text-primary">{activeStratRow.cagrPct?.toFixed(2)}%</strong>・Sharpe{' '}
                  <strong className="text-primary">{activeStratRow.sharpe?.toFixed(2)}</strong>・MaxDD{' '}
                  <strong style={{ color: 'var(--semantic-danger)' }}>
                    -{activeStratRow.maxDrawdownPct?.toFixed(1)}%
                  </strong>
                </span>
              )}
              {bm0050Row && (
                <span className="font-mono tabular-nums text-muted">
                  vs 0050 基準：CAGR {bm0050Row.cagrPct?.toFixed(2)}%・Sharpe{' '}
                  {bm0050Row.sharpe?.toFixed(2)}・MaxDD -{bm0050Row.maxDrawdownPct?.toFixed(1)}%
                </span>
              )}
            </div>
            <span className="text-xs font-semibold text-secondary flex items-center gap-1 shrink-0">
              {backtestExpanded ? '收合完整報表' : '展開 v3.0 雙引擎與 Walk-Forward 檢定'}
              {backtestExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          {backtestExpanded && (
            <div className="px-4 pb-4 pt-2 border-t border-subtle space-y-3">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-subtle text-muted">
                      <th className="py-2 pr-3">策略模式（全期間）</th>
                      <th className="py-2 px-2 text-right">年化報酬</th>
                      <th className="py-2 px-2 text-right">波動率</th>
                      <th className="py-2 px-2 text-right">最大回撤</th>
                      <th className="py-2 px-2 text-right">Sharpe</th>
                      <th className="py-2 px-2 text-right">Sortino</th>
                      <th className="py-2 px-2 text-right">Calmar</th>
                      <th className="py-2 pl-2 text-right">年換手率</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/40">
                    {backtestSummary.strategies.map((row) => {
                      const isActive = row.strategy === activeStratRow?.strategy;
                      return (
                        <tr
                          key={row.strategy}
                          style={
                            isActive
                              ? { backgroundColor: 'var(--accent-brand-soft)' }
                              : undefined
                          }
                        >
                          <td className="py-2 pr-3 font-medium text-primary">{row.label}</td>
                          <td className="py-2 px-2 text-right font-mono text-primary">
                            {row.cagrPct?.toFixed(2)}%
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-secondary">
                            {row.annualizedVolPct?.toFixed(1)}%
                          </td>
                          <td
                            className="py-2 px-2 text-right font-mono"
                            style={{ color: 'var(--semantic-danger)' }}
                          >
                            -{row.maxDrawdownPct?.toFixed(1)}%
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-primary">
                            {row.sharpe?.toFixed(2)}
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-secondary">
                            {row.sortino?.toFixed(2)}
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-secondary">
                            {row.calmar?.toFixed(2)}
                          </td>
                          <td className="py-2 pl-2 text-right font-mono text-secondary">
                            {row.annualTurnoverPct?.toFixed(0)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {backtestSummary.factorDiagnostics && (
                <div className="pt-2 border-t border-subtle flex flex-wrap items-center justify-between gap-2 text-xs text-secondary">
                  <span>
                    v3.0 五分位 Sharpe 代理：
                    <strong className="ml-1 font-mono text-primary">
                      {backtestSummary.factorDiagnostics.quintileMonotonicity
                        .map((q) => `${q.quintile} ${q.sharpeProxy.toFixed(2)}`)
                        .join(' → ')}
                    </strong>
                  </span>
                  {compositeIc && (
                    <span className="font-mono text-primary">
                      v3.0 綜合 12M IC：{compositeIc.meanIc12m.toFixed(4)}（Newey-West t=
                      {(compositeIc.tStat12mNw ?? compositeIc.tStat12m).toFixed(2)}）
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
