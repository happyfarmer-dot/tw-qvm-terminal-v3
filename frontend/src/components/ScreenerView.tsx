import React, { useMemo, useRef, useState } from 'react';
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileUp,
  Filter,
  Plus,
  RotateCcw,
  Search,
  Square,
  Stethoscope,
} from 'lucide-react';
import { evaluateCyclicalRating } from '../engine/cyclicalScoring';
import { evaluateFinancialRating } from '../engine/financialScoring';
import { rankBatchWithZScore } from '../engine/scoringBatchZ';
import type { BatchRankedStock, EnginePositioning, Grade, ValuationProfile } from '../engine/types';
import {
  generateTwCsvTemplate,
  parseTwCsvUniverse,
} from '../services/staticDataService';
import { useTwQuantStore } from '../store/useTwQuantStore';
import { formatTwd, GradeBadge } from './GradeBadge';

function getShortProfileTag(prof: ValuationProfile): { label: string; color: string } | null {
  switch (prof) {
    case 'cyclical_heavy_asset':
      return { label: '重資產循環', color: 'text-fuchsia-300' };
    case 'cyclical_inventory_order':
      return { label: '存貨訂單循環', color: 'text-fuchsia-300' };
    case 'financial_bank':
      return { label: '金融銀行型', color: 'text-emerald-300' };
    case 'financial_life_fhc':
      return { label: '壽險雙引擎', color: 'text-emerald-300' };
    case 'etf_market_factor':
      return { label: '市值／因子ETF', color: 'text-cyan-300' };
    case 'etf_high_dividend':
      return { label: '高股息ETF', color: 'text-amber-300' };
    case 'etf_bond':
      return { label: '債券ETF (0%稅)', color: 'text-sky-300' };
    default:
      return null;
  }
}

function getEffectiveYield(item: BatchRankedStock): number {
  return item.stock.etfMetrics?.trailingYieldPct ?? item.stock.dividendYieldPct ?? 0;
}

function getEffectiveFillRate(item: BatchRankedStock): number | null {
  return item.stock.etfMetrics?.fillRate5yPct ?? item.stock.compoundingMetrics?.fillRate5yPct ?? null;
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const ScreenerView: React.FC = () => {
  const {
    regime,
    riskBudgetPct,
    riskProfile,
    universe,
    selectedSizingIds,
    upsertUniverseStocks,
    toggleSizingSelection,
    loadCandidateIntoScorecard,
    addHolding,
    setActiveTab,
  } = useTwQuantStore();

  const [profileFilter, setProfileFilter] = useState<
    | 'ALL'
    | 'standard'
    | 'cyclical'
    | 'financial'
    | 'etf_all'
    | 'etf_market_factor'
    | 'etf_high_dividend'
    | 'etf_bond'
  >('ALL');
  const [engineFilter, setEngineFilter] = useState<'ALL' | EnginePositioning>('ALL');
  const [gradeFilter, setGradeFilter] = useState<Grade | 'ALL'>('ALL');
  const [sectorFilter, setSectorFilter] = useState<string>('ALL');
  const [stageZeroFilter, setStageZeroFilter] = useState<'ALL' | 'PASS' | 'FAIL'>('ALL');
  const [minYieldFilter, setMinYieldFilter] = useState<number>(0);
  const [minFillRateFilter, setMinFillRateFilter] = useState<number>(0);
  const [maxVolFilter, setMaxVolFilter] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sorting, setSorting] = useState<SortingState>([{ id: 'finalScore', desc: true }]);
  const [statusMsg, setStatusMsg] = useState<{ ok: string[]; errors: string[] } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const ranked = useMemo(
    () => rankBatchWithZScore(universe, regime, riskProfile, riskBudgetPct),
    [universe, regime, riskProfile, riskBudgetPct]
  );

  const sectors = useMemo(
    () => Array.from(new Set(universe.map((s) => s.sector))).sort(),
    [universe]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ranked.filter((item) => {
      const prof = item.stock.recommendedProfile;
      if (profileFilter === 'standard' && prof !== 'standard') return false;
      if (
        profileFilter === 'cyclical' &&
        prof !== 'cyclical_heavy_asset' &&
        prof !== 'cyclical_inventory_order'
      ) {
        return false;
      }
      if (
        profileFilter === 'financial' &&
        prof !== 'financial_bank' &&
        prof !== 'financial_life_fhc'
      ) {
        return false;
      }
      if (
        profileFilter === 'etf_all' &&
        prof !== 'etf_market_factor' &&
        prof !== 'etf_high_dividend' &&
        prof !== 'etf_bond'
      ) {
        return false;
      }
      if (profileFilter === 'etf_market_factor' && prof !== 'etf_market_factor') return false;
      if (profileFilter === 'etf_high_dividend' && prof !== 'etf_high_dividend') return false;
      if (profileFilter === 'etf_bond' && prof !== 'etf_bond') return false;

      if (engineFilter !== 'ALL' && item.enginePositioning !== engineFilter) return false;
      if (gradeFilter !== 'ALL' && item.rating.finalGrade !== gradeFilter) return false;
      if (sectorFilter !== 'ALL' && item.stock.sector !== sectorFilter) return false;
      if (stageZeroFilter === 'PASS' && !item.stageZero.passed) return false;
      if (stageZeroFilter === 'FAIL' && item.stageZero.passed) return false;

      if (minYieldFilter > 0 && getEffectiveYield(item) < minYieldFilter) return false;
      if (minFillRateFilter > 0) {
        const fr = getEffectiveFillRate(item);
        if (fr === null || fr < minFillRateFilter) return false;
      }
      if (maxVolFilter > 0 && item.stock.annualizedVolPct > maxVolFilter) return false;

      if (
        q &&
        !item.stock.symbol.toLowerCase().includes(q) &&
        !item.stock.name.toLowerCase().includes(q) &&
        !item.stock.sector.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [
    ranked,
    profileFilter,
    engineFilter,
    gradeFilter,
    sectorFilter,
    stageZeroFilter,
    minYieldFilter,
    minFillRateFilter,
    maxVolFilter,
    searchQuery,
  ]);

  const resetAllFilters = () => {
    setProfileFilter('ALL');
    setEngineFilter('ALL');
    setGradeFilter('ALL');
    setSectorFilter('ALL');
    setStageZeroFilter('ALL');
    setMinYieldFilter(0);
    setMinFillRateFilter(0);
    setMaxVolFilter(0);
    setSearchQuery('');
    setSorting([{ id: 'finalScore', desc: true }]);
  };

  const applyPreset = (preset: 'CORE_A' | 'HIGH_YIELD_FILL' | 'LOW_VOL_DEFENSE' | 'ETF_ALL') => {
    resetAllFilters();
    if (preset === 'CORE_A') {
      setGradeFilter('A');
      setStageZeroFilter('PASS');
    } else if (preset === 'HIGH_YIELD_FILL') {
      setStageZeroFilter('PASS');
      setMinYieldFilter(4);
      setMinFillRateFilter(80);
      setSorting([{ id: 'yield', desc: true }]);
    } else if (preset === 'LOW_VOL_DEFENSE') {
      setStageZeroFilter('PASS');
      setMaxVolFilter(20);
      setSorting([{ id: 'finalScore', desc: true }]);
    } else if (preset === 'ETF_ALL') {
      setProfileFilter('etf_all');
      setSorting([{ id: 'finalScore', desc: true }]);
    }
  };

  const handleDownloadCsvTemplate = () => {
    const csv = generateTwCsvTemplate();
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tw_qvm_universe_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadCsv = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = parseTwCsvUniverse(String(reader.result ?? ''));
      if (res.stocks.length > 0) upsertUniverseStocks(res.stocks);
      setStatusMsg({
        ok: res.stocks.length > 0 ? [`成功匯入 ${res.stocks.length} 檔台股`] : [],
        errors: res.errors,
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleAddHolding = (item: BatchRankedStock) => {
    const prof = item.stock.recommendedProfile;
    const isCyc = prof === 'cyclical_heavy_asset' || prof === 'cyclical_inventory_order';
    const isFin = prof === 'financial_bank' || prof === 'financial_life_fhc';
    const cycRating = isCyc
      ? evaluateCyclicalRating({
          profile: prof,
          regime,
          stageZero: item.stageZero,
          metrics: item.stock.cyclicalMetrics,
          price: item.stock.price,
          ma120: item.stock.ma120,
          ma200: item.stock.ma200,
          rev3mCumYoYPct: item.stock.rev3mCumYoYPct,
          rev12mCumYoYPct: item.stock.rev12mCumYoYPct,
        })
      : undefined;
    const finRating =
      isFin && item.stock.financialMetrics
        ? evaluateFinancialRating({
            profile: prof,
            regime,
            commonStageZeroInput: item.stock.stageZeroInput,
            metrics: item.stock.financialMetrics,
            price: item.stock.price,
            ma200: item.stock.ma200,
          })
        : undefined;

    addHolding({
      id: `HOLD-TW-${item.stock.symbol}-${Date.now()}`,
      symbol: item.stock.symbol,
      name: item.stock.name,
      sector: item.stock.sector,
      valuationProfile: prof,
      shares: 1000,
      costPrice: item.stock.price,
      currentPrice: item.stock.price,
      highestPriceSinceEntry: item.stock.price,
      atr20: item.stock.atr20,
      ma60: item.stock.ma50,
      ma120: item.stock.ma120,
      ma200: item.stock.ma200,
      daysBelow200Ma: item.stock.daysBelow200Ma,
      moatPermanentlyBroken: false,
      stopDrawdownThresholdPct: 15,
      currentRating: item.rating,
      currentBreakdown: item.breakdown,
      cyclicalMetrics: item.stock.cyclicalMetrics,
      cyclicalRating: cycRating,
      financialMetrics: item.stock.financialMetrics,
      financialRating: finRating,
    });
    setActiveTab('portfolio');
  };

  const columns = useMemo<ColumnDef<BatchRankedStock>[]>(
    () => [
      {
        id: 'select',
        header: () => <span>配倉</span>,
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          const isSel = selectedSizingIds.includes(item.stock.id);
          return (
            <button
              disabled={!item.stageZero.passed}
              className="disabled:opacity-30"
              onClick={(e) => {
                e.stopPropagation();
                if (item.stageZero.passed) toggleSizingSelection(item.stock.id);
              }}
              title={item.stageZero.passed ? '勾選加入部位資金試算' : '未通過防雷閘門，禁止配倉'}
            >
              {isSel ? (
                <CheckSquare className="w-4 h-4 text-cyan-400" />
              ) : (
                <Square className="w-4 h-4 text-slate-500" />
              )}
            </button>
          );
        },
      },
      {
        id: 'symbol',
        accessorFn: (row) => row.stock.symbol,
        header: '代號 / 名稱',
        cell: ({ row }) => {
          const item = row.original;
          const isExp = expandedId === item.stock.id;
          return (
            <div
              className="flex items-center gap-1.5"
              onClick={(e) => {
                e.stopPropagation();
                setExpandedId(isExp ? null : item.stock.id);
              }}
            >
              {isExp ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
              <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-800 text-slate-300 shrink-0">
                {item.stock.marketType === 'tpex' ? '上櫃' : '上市'}
              </span>
              <span className="font-mono font-bold text-slate-100">{item.stock.symbol}</span>
              <span className="text-slate-300 truncate max-w-[120px]">{item.stock.name}</span>
            </div>
          );
        },
      },
      {
        id: 'sector',
        accessorFn: (row) => row.stock.sector,
        header: '產業 / 引擎定位',
        cell: ({ row }) => {
          const item = row.original;
          const tag = getShortProfileTag(item.stock.recommendedProfile);
          const trackLabel = tag ? tag.label : '標準品質股';
          const engLabel =
            item.enginePositioning === 'DEFENSIVE_INCOME'
              ? { text: '防禦收息', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' }
              : item.enginePositioning === 'ALPHA_GROWTH'
                ? { text: '進攻Alpha', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' }
                : item.enginePositioning === 'CORE_ETF'
                  ? { text: '市值核心', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' }
                  : { text: '雙引擎平衡', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' };
          return (
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-300">{item.stock.sector}</span>
                <span className={`px-1.5 py-0.2 rounded border text-[10px] font-semibold ${engLabel.cls}`}>
                  {engLabel.text}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[10px]">
                <span className={tag ? tag.color : 'text-cyan-300'}>{trackLabel}</span>
                <span className="font-mono text-slate-400">
                  #{item.trackRank}/{item.trackTotal}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        id: 'price',
        accessorFn: (row) => row.stock.price,
        header: '現價',
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="font-mono tabular-nums text-slate-200">
            {formatTwd(row.original.stock.price)}
          </span>
        ),
      },
      {
        id: 'yield',
        accessorFn: (row) => getEffectiveYield(row),
        header: '殖利率',
        meta: { align: 'right' },
        cell: ({ row }) => {
          const y = getEffectiveYield(row.original);
          return (
            <span
              className={`font-mono tabular-nums ${
                y >= 5 ? 'text-amber-300 font-semibold' : 'text-slate-300'
              }`}
            >
              {y > 0 ? `${y.toFixed(2)}%` : '-'}
            </span>
          );
        },
      },
      {
        id: 'fillRate',
        accessorFn: (row) => getEffectiveFillRate(row) ?? -1,
        header: '5Y填息',
        meta: { align: 'right' },
        cell: ({ row }) => {
          const fr = getEffectiveFillRate(row.original);
          if (fr === null) return <span className="text-slate-500 font-mono">-</span>;
          return (
            <span
              className={`font-mono tabular-nums ${
                fr >= 80 ? 'text-emerald-300' : fr < 50 ? 'text-rose-300' : 'text-slate-300'
              }`}
            >
              {fr.toFixed(0)}%
            </span>
          );
        },
      },
      {
        id: 'vol',
        accessorFn: (row) => row.stock.annualizedVolPct,
        header: '波動 σ',
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="font-mono tabular-nums text-slate-300">
            {row.original.stock.annualizedVolPct.toFixed(1)}%
          </span>
        ),
      },
      {
        id: 'sQ',
        accessorFn: (row) => row.breakdown.sQ,
        header: 'Q/E1',
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="font-mono tabular-nums text-emerald-300">
            {row.original.breakdown.sQ.toFixed(1)}
          </span>
        ),
      },
      {
        id: 'sV',
        accessorFn: (row) => row.breakdown.sV,
        header: 'V/E2',
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="font-mono tabular-nums text-cyan-300">
            {row.original.breakdown.sV.toFixed(1)}
          </span>
        ),
      },
      {
        id: 'sM',
        accessorFn: (row) => row.breakdown.sM,
        header: 'M/E3',
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="font-mono tabular-nums text-violet-300">
            {row.original.breakdown.sM.toFixed(1)}
          </span>
        ),
      },
      {
        id: 'finalScore',
        accessorFn: (row) => row.rating.finalScore,
        header: '總分',
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="font-mono tabular-nums font-bold text-slate-100">
            {row.original.rating.finalScore.toFixed(1)}
          </span>
        ),
      },
      {
        id: 'grade',
        accessorFn: (row) => row.rating.finalGrade,
        header: '評級',
        meta: { align: 'center' },
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="inline-flex items-center gap-1">
              <GradeBadge grade={item.rating.finalGrade} />
              {item.rating.antiBiasDowngraded && (
                <span title={item.rating.antiBiasReasons.join('；')}>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        enableSorting: false,
        meta: { align: 'right' },
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div
              className="inline-flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => loadCandidateIntoScorecard(item.stock, item.stock.recommendedProfile)}
                className="px-2.5 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 font-semibold flex items-center gap-1"
              >
                <Stethoscope className="w-3 h-3" />
                健檢書
              </button>
              <button
                onClick={() => handleAddHolding(item)}
                className="px-2 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 flex items-center gap-1"
              >
                <Plus className="w-3 h-3" />
                持倉
              </button>
            </div>
          );
        },
      },
    ],
    [selectedSizingIds, expandedId]
  );

  const table = useReactTable({
    data: filtered,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: {
      pagination: { pageSize: 50 },
    },
  });

  const handleExportFilteredCsv = () => {
    const sortedRows = table.getSortedRowModel().rows.map((r) => r.original);
    const headers = [
      '代號',
      '名稱',
      '市場',
      '產業',
      '推薦模型',
      '現價(TWD)',
      '殖利率(%)',
      '5Y填息率(%)',
      '年化波動(%)',
      'Q/E1',
      'V/E2',
      'M/E3',
      '即時總分',
      '評級',
      '階段零防雷',
    ];
    const lines = [
      headers.join(','),
      ...sortedRows.map((item) => {
        const y = getEffectiveYield(item);
        const fr = getEffectiveFillRate(item);
        return [
          item.stock.symbol,
          item.stock.name,
          item.stock.marketType === 'tpex' ? '上櫃' : '上市',
          item.stock.sector,
          item.stock.recommendedProfile,
          item.stock.price.toFixed(2),
          y > 0 ? y.toFixed(2) : '',
          fr !== null ? fr.toFixed(0) : '',
          item.stock.annualizedVolPct.toFixed(1),
          item.breakdown.sQ.toFixed(1),
          item.breakdown.sV.toFixed(1),
          item.breakdown.sM.toFixed(1),
          item.rating.finalScore.toFixed(1),
          item.rating.finalGrade,
          item.stageZero.passed ? '通過' : '未過',
        ]
          .map(escapeCsvCell)
          .join(',');
      }),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tw-qvm-screener-${riskProfile.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-100">
            台股＋ETF 全清單篩選比較（TanStack 高速排序引擎）
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            點擊任意欄位標題可升降冪排序；支援複合條件篩選（殖利率 × 5Y填息率 × 波動率）與一鍵匯出 Excel/CSV
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <details className="relative">
            <summary className="list-none cursor-pointer select-none px-2.5 py-1.5 rounded-lg bg-elevated hover:opacity-90 border border-subtle text-secondary hover:text-primary text-xs font-medium flex items-center gap-1.5 transition">
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>CSV 匯入／匯出 ▾</span>
            </summary>
            <div className="absolute right-0 mt-1.5 z-30 w-52 rounded-xl bg-surface border border-subtle shadow-xl p-1.5 space-y-1 text-xs">
              <button
                type="button"
                onClick={handleExportFilteredCsv}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-elevated text-left text-primary flex items-center gap-2 transition"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>匯出篩選結果 ({filtered.length})</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCsvTemplate}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-elevated text-left text-secondary hover:text-primary flex items-center gap-2 transition"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>下載匯入範本</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-elevated text-left text-secondary hover:text-primary flex items-center gap-2 transition"
              >
                <FileUp className="w-3.5 h-3.5 shrink-0" />
                <span>匯入 CSV</span>
              </button>
            </div>
          </details>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleUploadCsv}
            className="hidden"
          />
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-xl bg-slate-900 border border-slate-700 text-xs space-y-1">
          {statusMsg.ok.map((m, i) => (
            <div key={i} className="text-emerald-300">
              ✓ {m}
            </div>
          ))}
          {statusMsg.errors.map((e, i) => (
            <div key={i} className="text-rose-300">
              ✗ {e}
            </div>
          ))}
        </div>
      )}

      {/* Compound Filter Bar + Presets */}
      <div className="p-3.5 rounded-xl bg-[#0f172a] border border-slate-800 space-y-3 text-xs">
        {/* Preset Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-400 font-semibold flex items-center gap-1 mr-1">
              <Filter className="w-3.5 h-3.5 text-cyan-400" />
              快捷複合條件：
            </span>
            <button
              onClick={() => applyPreset('CORE_A')}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 font-semibold transition"
            >
              🔥 A級核心複利
            </button>
            <button
              onClick={() => {
                resetAllFilters();
                setEngineFilter('DEFENSIVE_INCOME');
                setStageZeroFilter('PASS');
              }}
              className={`px-2.5 py-1 rounded-lg border font-semibold transition ${
                engineFilter === 'DEFENSIVE_INCOME'
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                  : 'bg-slate-900 border-slate-700 text-emerald-300 hover:bg-emerald-500/15'
              }`}
            >
              🛡️ 引擎 A 防禦收息
            </button>
            <button
              onClick={() => {
                resetAllFilters();
                setEngineFilter('ALPHA_GROWTH');
                setStageZeroFilter('PASS');
              }}
              className={`px-2.5 py-1 rounded-lg border font-semibold transition ${
                engineFilter === 'ALPHA_GROWTH'
                  ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                  : 'bg-slate-900 border-slate-700 text-amber-300 hover:bg-amber-500/15'
              }`}
            >
              ⚡ 引擎 B 進攻 Alpha
            </button>
            <button
              onClick={() => applyPreset('HIGH_YIELD_FILL')}
              className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 font-semibold transition"
            >
              💰 高息真填息 (≥4%＋填息≥80%)
            </button>
            <button
              onClick={() => applyPreset('LOW_VOL_DEFENSE')}
              className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-200 font-semibold transition"
            >
              🛡️ 低波防禦 (σ≤20%)
            </button>
            <button
              onClick={() => applyPreset('ETF_ALL')}
              className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 font-semibold transition"
            >
              📦 全部原型 ETF
            </button>
          </div>
          <button
            onClick={resetAllFilters}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            重設全部
          </button>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="text"
              placeholder="搜尋代號、名稱或產業..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 rounded bg-slate-950 border border-slate-700 text-slate-100"
            />
          </div>
          <select
            value={profileFilter}
            onChange={(e) => setProfileFilter(e.target.value as typeof profileFilter)}
            className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700"
          >
            <option value="ALL">全部模型 (普通股 + 三大類 ETF)</option>
            <option value="etf_all">全部 ETF（市值/高息/債券）</option>
            <option value="etf_market_factor">ETF－市值／低波因子型</option>
            <option value="etf_high_dividend">ETF－高股息現金流型</option>
            <option value="etf_bond">ETF－美債／投資級債券型</option>
            <option value="standard">個股－標準品質型 (QVM)</option>
            <option value="cyclical">個股－強景氣循環 (Cyclical-QVM)</option>
            <option value="financial">個股－銀行與金控 (Fin-QVM)</option>
          </select>
          <select
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value as Grade | 'ALL')}
            className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700"
          >
            <option value="ALL">全部評級</option>
            <option value="A">僅 A 級</option>
            <option value="B">僅 B 級</option>
            <option value="C">僅 C 級</option>
            <option value="D">僅 D 級</option>
            <option value="F">僅 F 級</option>
          </select>
          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700 max-w-[160px]"
          >
            <option value="ALL">全部產業</option>
            {sectors.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={stageZeroFilter}
            onChange={(e) => setStageZeroFilter(e.target.value as 'ALL' | 'PASS' | 'FAIL')}
            className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700"
          >
            <option value="ALL">防雷：全部</option>
            <option value="PASS">僅通過防雷</option>
            <option value="FAIL">僅觸發紅燈</option>
          </select>
          <select
            value={minYieldFilter}
            onChange={(e) => setMinYieldFilter(Number(e.target.value))}
            className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700"
          >
            <option value={0}>殖利率：不限</option>
            <option value={3}>殖利率 ≥ 3%</option>
            <option value={4}>殖利率 ≥ 4%</option>
            <option value={5}>殖利率 ≥ 5%</option>
            <option value={6}>殖利率 ≥ 6%</option>
          </select>
          <select
            value={minFillRateFilter}
            onChange={(e) => setMinFillRateFilter(Number(e.target.value))}
            className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700"
          >
            <option value={0}>5Y填息率：不限</option>
            <option value={60}>5Y填息 ≥ 60%</option>
            <option value={80}>5Y填息 ≥ 80%</option>
            <option value={100}>5Y填息 100%</option>
          </select>
          <select
            value={maxVolFilter}
            onChange={(e) => setMaxVolFilter(Number(e.target.value))}
            className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-700"
          >
            <option value={0}>波動率：不限</option>
            <option value={15}>波動 σ ≤ 15%</option>
            <option value={20}>波動 σ ≤ 20%</option>
            <option value={30}>波動 σ ≤ 30%</option>
          </select>
        </div>
      </div>

      {/* TanStack Table */}
      <div className="rounded-xl bg-[#0f172a] border border-slate-800 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="border-b border-slate-800 bg-slate-900/70 text-slate-400">
                {hg.headers.map((header) => {
                  const align = (header.column.columnDef.meta as { align?: string } | undefined)?.align;
                  const canSort = header.column.getCanSort();
                  const sortDir = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                      className={`py-2.5 px-2.5 whitespace-nowrap select-none ${
                        align === 'right'
                          ? 'text-right'
                          : align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      } ${canSort ? 'cursor-pointer hover:text-cyan-300 transition' : ''}`}
                    >
                      <span className="inline-flex items-center gap-1">
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {canSort &&
                          (sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-cyan-400" />
                          ) : sortDir === 'desc' ? (
                            <ArrowDown className="w-3 h-3 text-cyan-400" />
                          ) : (
                            <ArrowUpDown className="w-3 h-3 text-slate-600" />
                          ))}
                      </span>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="py-10 text-center text-slate-400">
                  沒有符合目前複合篩選條件的標的，請放寬門檻或點擊上方「重設全部」。
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => {
                const item = row.original;
                const isExp = expandedId === item.stock.id;
                return (
                  <React.Fragment key={row.id}>
                    <tr
                      className={`hover:bg-slate-800/40 cursor-pointer ${
                        !item.stageZero.passed ? 'bg-rose-950/15' : ''
                      }`}
                      onClick={() =>
                        loadCandidateIntoScorecard(item.stock, item.stock.recommendedProfile)
                      }
                    >
                      {row.getVisibleCells().map((cell) => {
                        const align = (
                          cell.column.columnDef.meta as { align?: string } | undefined
                        )?.align;
                        return (
                          <td
                            key={cell.id}
                            className={`py-2.5 px-2.5 whitespace-nowrap ${
                              align === 'right'
                                ? 'text-right'
                                : align === 'center'
                                  ? 'text-center'
                                  : 'text-left'
                            }`}
                          >
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </td>
                        );
                      })}
                    </tr>

                    {isExp && (
                      <tr className="bg-slate-950/75">
                        <td colSpan={columns.length} className="p-4 space-y-2.5">
                          {item.stock.notes && (
                            <div className="text-slate-300">
                              <strong>解析說明：</strong>
                              {item.stock.notes}
                            </div>
                          )}
                          {!item.stageZero.passed ? (
                            <div className="p-3 rounded bg-rose-500/10 border border-rose-500/40 text-rose-200 space-y-1">
                              {item.stageZero.redFlags.map((f) => (
                                <div key={f.code}>
                                  • <strong>{f.title}</strong>：{f.detail}
                                </div>
                              ))}
                            </div>
                          ) : item.stock.etfMetrics ? (
                            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px] font-mono tabular-nums">
                              <div className="p-2 rounded bg-slate-900 border border-slate-800">
                                <div className="text-slate-400">3Y含息年化</div>
                                <div className="text-emerald-300">
                                  {item.stock.etfMetrics.totalReturnCagr3yPct != null
                                    ? `${item.stock.etfMetrics.totalReturnCagr3yPct.toFixed(2)}%`
                                    : '-'}
                                </div>
                              </div>
                              <div className="p-2 rounded bg-slate-900 border border-slate-800">
                                <div className="text-slate-400">費用率 / 稅率</div>
                                <div>
                                  {item.stock.etfMetrics.expenseRatioPct ?? '-'}% /{' '}
                                  {item.stock.etfMetrics.taxRatePct}%
                                </div>
                              </div>
                              <div className="p-2 rounded bg-slate-900 border border-slate-800">
                                <div className="text-slate-400">3Y MaxDD</div>
                                <div className="text-rose-300">
                                  {item.stock.etfMetrics.maxDrawdown3yPct != null
                                    ? `-${item.stock.etfMetrics.maxDrawdown3yPct.toFixed(1)}%`
                                    : '-'}
                                </div>
                              </div>
                              <div className="p-2 rounded bg-slate-900 border border-slate-800">
                                <div className="text-slate-400">3Y Sortino</div>
                                <div>
                                  {item.stock.etfMetrics.sortino3y != null
                                    ? item.stock.etfMetrics.sortino3y.toFixed(2)
                                    : '-'}
                                </div>
                              </div>
                              <div className="p-2 rounded bg-slate-900 border border-slate-800">
                                <div className="text-slate-400">200MA 乖離</div>
                                <div>
                                  {item.stock.etfMetrics.biasFromMa200Pct != null
                                    ? `${item.stock.etfMetrics.biasFromMa200Pct.toFixed(1)}%`
                                    : '-'}
                                </div>
                              </div>
                              <div className="p-2 rounded bg-slate-900 border border-slate-800">
                                <div className="text-slate-400">左側配置提示</div>
                                <div className="text-cyan-300 truncate">
                                  {item.etfRating?.accumulationHint ?? '免停損長抱'}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px] font-mono tabular-nums">
                              <div className="p-2 rounded bg-slate-900 border border-slate-800">
                                <div className="text-slate-400">ROIC (百分位)</div>
                                <div>
                                  {item.stock.roicPct.toFixed(1)}% (
                                  {item.subScoresPct.roic.toFixed(0)}分)
                                </div>
                              </div>
                              <div className="p-2 rounded bg-slate-900 border border-slate-800">
                                <div className="text-slate-400">EV/EBITDA</div>
                                <div>
                                  {item.stock.evToEbitda.toFixed(1)}x (
                                  {item.subScoresPct.evMultiple.toFixed(0)}分)
                                </div>
                              </div>
                              <div className="p-2 rounded bg-slate-900 border border-slate-800">
                                <div className="text-slate-400">P/B 5-7Y位階</div>
                                <div>{item.stock.cyclicalMetrics.pbPercentile5to7Y ?? '-'}%</div>
                              </div>
                              <div className="p-2 rounded bg-slate-900 border border-slate-800">
                                <div className="text-slate-400">3M累計營收YoY</div>
                                <div>{item.stock.rev3mCumYoYPct.toFixed(1)}%</div>
                              </div>
                              <div className="p-2 rounded bg-slate-900 border border-slate-800">
                                <div className="text-slate-400">60D法人籌碼</div>
                                <div>{item.stock.institutionalFlow?.instFlowTrend ?? '-'}</div>
                              </div>
                              <div className="p-2 rounded bg-slate-900 border border-slate-800">
                                <div className="text-slate-400">毛利率 QoQ</div>
                                <div>{item.stock.cyclicalMetrics.grossMarginQoQ ?? '-'}%</div>
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-slate-400">
        <div className="font-mono tabular-nums">
          符合條件共 <strong className="text-slate-200">{filtered.length}</strong> 檔（全資料庫{' '}
          {universe.length} 檔）｜第{' '}
          <strong className="text-cyan-300">{table.getState().pagination.pageIndex + 1}</strong> /{' '}
          {Math.max(1, table.getPageCount())} 頁
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={table.getState().pagination.pageSize}
            onChange={(e) => table.setPageSize(Number(e.target.value))}
            className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200"
          >
            <option value={25}>每頁 25 檔</option>
            <option value={50}>每頁 50 檔</option>
            <option value={100}>每頁 100 檔</option>
            <option value={1000}>顯示全部</option>
          </select>
          <button
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
            className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 disabled:opacity-40 flex items-center gap-1"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            上一頁
          </button>
          <button
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
            className="px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 disabled:opacity-40 flex items-center gap-1"
          >
            下一頁
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
