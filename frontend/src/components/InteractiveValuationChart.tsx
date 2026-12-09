import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  ColorType,
  createChart,
  CrosshairMode,
  type IChartApi,
  LineSeries,
  LineStyle,
  type Time,
} from 'lightweight-charts';
import { Activity, RotateCcw } from 'lucide-react';
import type { TwStockCandidate } from '../engine/types';
import { useTwQuantStore } from '../store/useTwQuantStore';

export interface InteractiveValuationChartProps {
  stock: TwStockCandidate;
}

interface ChartPoint {
  time: string;
  close: number;
  ma200: number | null;
}

function buildFallbackPriceSeries(stock: TwStockCandidate): ChartPoint[] {
  // 若靜態資料尚未包含週線歷史（例如下一輪排程尚未完成前），以真實現價與 MA50/MA120/MA200 建構 12 個月參考走勢
  const now = new Date();
  const points: ChartPoint[] = [];
  const pNow = Math.max(1, stock.price);
  const p200 = stock.ma200 > 0 ? stock.ma200 : pNow;
  const p120 = stock.ma120 > 0 ? stock.ma120 : (pNow + p200) / 2;
  const p50 = stock.ma50 > 0 ? stock.ma50 : (pNow * 0.7 + p120 * 0.3);

  const anchors = [p200 * 0.96, p200, p120, p50, pNow];
  const totalWeeks = 48;
  for (let i = 0; i <= totalWeeks; i++) {
    const d = new Date(now.getTime() - (totalWeeks - i) * 7 * 86400 * 1000);
    const iso = d.toISOString().slice(0, 10);
    const progress = i / totalWeeks;
    const seg = progress * (anchors.length - 1);
    const idx = Math.min(anchors.length - 2, Math.floor(seg));
    const t = seg - idx;
    const close = Number((anchors[idx] * (1 - t) + anchors[idx + 1] * t).toFixed(2));
    const maVal = Number((p200 * (0.98 + 0.02 * progress)).toFixed(2));
    points.push({ time: iso, close, ma200: maVal });
  }
  return points;
}

export const InteractiveValuationChart: React.FC<InteractiveValuationChartProps> = ({ stock }) => {
  const { theme } = useTwQuantStore();
  const isLight = theme === 'light';
  const containerRef = useRef<HTMLDivElement>(null);
  const chartApiRef = useRef<IChartApi | null>(null);

  const [showMa200, setShowMa200] = useState(true);
  const [showRiverLines, setShowRiverLines] = useState(true);
  const [hoverInfo, setHoverInfo] = useState<{
    time: string;
    close: number;
    ma200: number | null;
  } | null>(null);

  const hasRealHistory = Boolean(stock.priceHistory && stock.priceHistory.length >= 10);
  const seriesData = useMemo<ChartPoint[]>(() => {
    if (hasRealHistory && stock.priceHistory) {
      // 確保時間遞增且無重複日期
      const seen = new Set<string>();
      const cleaned: ChartPoint[] = [];
      for (const pt of stock.priceHistory) {
        if (!pt.time || seen.has(pt.time) || !Number.isFinite(pt.close) || pt.close <= 0) continue;
        seen.add(pt.time);
        cleaned.push({ time: pt.time, close: pt.close, ma200: pt.ma200 });
      }
      if (cleaned.length >= 5) return cleaned;
    }
    return buildFallbackPriceSeries(stock);
  }, [hasRealHistory, stock]);

  const peRiver = stock.healthReport?.chartSeries?.valuationBand?.peRiver ?? null;
  const stopLossPrice = stock.healthReport?.actionPlan?.sellAndDefenseStrategy?.stopLossPrice ?? null;
  const isEtf =
    stock.recommendedProfile === 'etf_market_factor' ||
    stock.recommendedProfile === 'etf_high_dividend' ||
    stock.recommendedProfile === 'etf_bond';

  // 若無 PE 河流，嘗試以 P/B 河流反推參考三價位（適用金融股／景氣循環股）
  const riverLevels = useMemo(() => {
    if (peRiver && peRiver.cheapPrice && peRiver.fairPrice && peRiver.expensivePrice) {
      return {
        labelPrefix: 'P/E 河流',
        cheap: peRiver.cheapPrice,
        fair: peRiver.fairPrice,
        expensive: peRiver.expensivePrice,
      };
    }
    const pbCur = stock.financialMetrics?.currentPB ?? stock.cyclicalMetrics?.currentPB ?? null;
    const pbBand = stock.financialMetrics?.pbBand ?? stock.cyclicalMetrics?.pbBand ?? null;
    if (pbCur && pbCur > 0 && pbBand?.p20 && pbBand?.p50 && pbBand?.p80) {
      const bvps = stock.price / pbCur;
      return {
        labelPrefix: 'P/B 河流',
        cheap: Number((bvps * pbBand.p20).toFixed(2)),
        fair: Number((bvps * pbBand.p50).toFixed(2)),
        expensive: Number((bvps * pbBand.p80).toFixed(2)),
      };
    }
    return null;
  }, [peRiver, stock]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || seriesData.length === 0) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 310,
      layout: {
        background: { type: ColorType.Solid, color: isLight ? '#ffffff' : '#0c0e12' },
        textColor: isLight ? '#4b5563' : '#9ca3af',
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        fontSize: 12,
      },
      grid: {
        vertLines: { color: isLight ? '#e2e6ee' : 'rgba(37, 42, 54, 0.7)' },
        horzLines: { color: isLight ? '#e2e6ee' : 'rgba(37, 42, 54, 0.7)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: isLight ? '#9a6f26' : '#d4a853', width: 1, style: LineStyle.Dashed },
        horzLine: { color: isLight ? '#9a6f26' : '#d4a853', width: 1, style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor: isLight ? '#e2e6ee' : '#252a36',
        scaleMargins: { top: 0.12, bottom: 0.12 },
      },
      timeScale: {
        borderColor: isLight ? '#e2e6ee' : '#252a36',
        timeVisible: false,
      },
    });
    chartApiRef.current = chart;

    const areaSeries = chart.addSeries(AreaSeries, {
      lineColor: '#22d3ee',
      topColor: 'rgba(34, 211, 238, 0.28)',
      bottomColor: 'rgba(34, 211, 238, 0.02)',
      lineWidth: 2,
      priceLineVisible: true,
      lastValueVisible: false,
    });

    areaSeries.setData(
      seriesData.map((pt) => ({
        time: pt.time as Time,
        value: pt.close,
      }))
    );

    const maSeries = showMa200
      ? chart.addSeries(LineSeries, {
          color: '#f59e0b',
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
        })
      : null;

    if (maSeries) {
      const maPoints = seriesData
        .filter((pt) => pt.ma200 !== null && pt.ma200 > 0)
        .map((pt) => ({
          time: pt.time as Time,
          value: pt.ma200 as number,
        }));
      if (maPoints.length > 0) {
        maSeries.setData(maPoints);
      }
    }

    if (showRiverLines && riverLevels) {
      areaSeries.createPriceLine({
        price: riverLevels.expensive,
        color: '#fb7185',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: '',
      });
      areaSeries.createPriceLine({
        price: riverLevels.fair,
        color: '#94a3b8',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
        title: '',
      });
      areaSeries.createPriceLine({
        price: riverLevels.cheap,
        color: '#34d399',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: '',
      });
    }

    if (showRiverLines && !isEtf && stopLossPrice && stopLossPrice > 0) {
      areaSeries.createPriceLine({
        price: stopLossPrice,
        color: '#f43f5e',
        lineWidth: 1,
        lineStyle: LineStyle.LargeDashed,
        axisLabelVisible: false,
        title: '',
      });
    }

    chart.timeScale().fitContent();

    const byTime = new Map(seriesData.map((pt) => [pt.time, pt]));
    chart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== 'string') {
        setHoverInfo(null);
        return;
      }
      const match = byTime.get(param.time);
      if (match) {
        setHoverInfo(match);
      }
    });

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) chart.applyOptions({ width: w });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartApiRef.current = null;
    };
  }, [seriesData, showMa200, showRiverLines, riverLevels, stopLossPrice, isEtf, isLight]);

  const latestPt = hoverInfo ?? seriesData[seriesData.length - 1];

  return (
    <div className="rounded-xl bg-[#090f1d] border border-slate-800 p-3.5 sm:p-4 space-y-2.5 no-print">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="text-xs sm:text-sm font-bold text-slate-100 flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan-400" />
            TradingView 互動走勢圖：還原股價 × 200MA 年線 × 歷史估值河流帶
          </div>
          <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono tabular-nums">
            {latestPt && (
              <>
                <span>日期：{latestPt.time}</span>
                <span className="text-cyan-300 font-semibold">收盤：NT${latestPt.close.toFixed(2)}</span>
                {latestPt.ma200 !== null && (
                  <span className="text-amber-300">200MA：NT${latestPt.ma200.toFixed(2)}</span>
                )}
              </>
            )}
            {!hasRealHistory && (
              <span className="text-amber-300/90">
                （均線示意模式・下一次排程同步後自動升級為 2 年真實週線）
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            onClick={() => setShowMa200((v) => !v)}
            className={`px-2 py-1 rounded border font-semibold transition ${
              showMa200
                ? 'bg-amber-500/20 border-amber-500/45 text-amber-300'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            200MA 年線
          </button>
          {riverLevels && (
            <button
              onClick={() => setShowRiverLines((v) => !v)}
              className={`px-2 py-1 rounded border font-semibold transition ${
                showRiverLines
                  ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {riverLevels.labelPrefix}帶
            </button>
          )}
          <button
            onClick={() => chartApiRef.current?.timeScale().fitContent()}
            className="px-2 py-1 rounded border bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300 flex items-center gap-1"
            title="重置縮放至完整區間"
          >
            <RotateCcw className="w-3 h-3" />
            重置縮放
          </button>
        </div>
      </div>

      {/* 獨立圖例列（避免文字蓋住走勢圖） */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-300 px-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-0.5 bg-cyan-400 inline-block" />
          收盤價
        </span>
        {showMa200 && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-amber-400 inline-block" />
            200MA 年線
          </span>
        )}
        {showRiverLines && riverLevels && (
          <>
            <span className="inline-flex items-center gap-1.5 text-rose-300">
              <span className="w-3 border-t border-dashed border-rose-400 inline-block" />
              昂貴 {riverLevels.expensive}
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <span className="w-3 border-t border-dotted border-slate-400 inline-block" />
              合理 {riverLevels.fair}
            </span>
            <span className="inline-flex items-center gap-1.5 text-emerald-300">
              <span className="w-3 border-t border-dashed border-emerald-400 inline-block" />
              便宜 {riverLevels.cheap}
            </span>
          </>
        )}
        {showRiverLines && !isEtf && stopLossPrice && stopLossPrice > 0 && (
          <span className="inline-flex items-center gap-1.5 text-rose-400">
            <span className="w-3 border-t-2 border-dashed border-rose-500 inline-block" />
            參考停損 {stopLossPrice}
          </span>
        )}
      </div>

      <div ref={containerRef} className="w-full h-[310px] rounded-lg overflow-hidden" />

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <span>提示：滑鼠滾輪可縮放區間、拖曳可左右平移、游標懸停可檢視精確日期與價位。</span>
        {isEtf && (
          <span className="text-emerald-300 font-semibold">
            原型 ETF 採左側分批紀律（不設技術停損線）
          </span>
        )}
      </div>
    </div>
  );
};
