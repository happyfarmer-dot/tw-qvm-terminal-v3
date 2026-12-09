import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Download,
  Menu,
  Moon,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { evaluateRegimeSuggestion } from '../engine/ratingAndRegime';
import { getRiskProfilePolicy, getStockWeightsForRiskAndRegime } from '../engine/riskProfile';
import type { RiskProfile } from '../engine/types';
import { exportTwBackupJson, parseTwBackupJson } from '../services/storage';
import { useTwQuantStore } from '../store/useTwQuantStore';
import { MethodologyManualModal } from './MethodologyManualModal';

export const TopControlBar: React.FC<{ onToggleSidebar: () => void }> = ({ onToggleSidebar }) => {
  const {
    theme,
    toggleTheme,
    manifest,
    dataLoading,
    regime,
    riskBudgetPct,
    riskProfile,
    benchmark,
    universe,
    loadStaticData,
    setRegime,
    setRiskProfile,
    loadCandidateIntoScorecard,
    getPersistedSnapshot,
    loadSnapshot,
    resetPersonalData,
  } = useTwQuantStore();

  const [showRegimePanel, setShowRegimePanel] = useState(false);
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [riskNotice, setRiskNotice] = useState<RiskProfile | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const riskTimerRef = useRef<number | null>(null);

  const regimeEval = evaluateRegimeSuggestion(benchmark, regime);
  const policy = getRiskProfilePolicy(riskProfile);
  const stockW4 = getStockWeightsForRiskAndRegime(riskProfile, regime);

  const handleSelectRiskProfile = (next: RiskProfile) => {
    setRiskProfile(next);
    setRiskNotice(next);
    if (riskTimerRef.current) window.clearTimeout(riskTimerRef.current);
    riskTimerRef.current = window.setTimeout(() => setRiskNotice(null), 6500);
  };

  useEffect(() => {
    return () => {
      if (riskTimerRef.current) window.clearTimeout(riskTimerRef.current);
    };
  }, []);

  // 按 "/" 快捷鍵聚焦全域搜尋框
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setSearchFocused(false);
        setShowToolsMenu(false);
        setShowRegimePanel(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const searchResults = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return [];
    return universe
      .filter(
        (s) =>
          s.symbol.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.sector.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [universe, searchTerm]);

  const handleExportBackup = () => {
    const json = exportTwBackupJson(getPersistedSnapshot());
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tw-qvm-personal-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setShowToolsMenu(false);
    setFeedback('已匯出個人帳本與監理覆寫 JSON');
    setTimeout(() => setFeedback(null), 3000);
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseTwBackupJson(String(reader.result ?? ''));
      if (parsed) {
        loadSnapshot(parsed);
        setFeedback('個人帳本與監理覆寫還原成功');
      } else {
        setFeedback('JSON 格式錯誤');
      }
      setTimeout(() => setFeedback(null), 3000);
    };
    reader.readAsText(file);
    e.target.value = '';
    setShowToolsMenu(false);
  };

  const taiexCloseText =
    manifest?.regime.indexClose != null
      ? manifest.regime.indexClose.toLocaleString('en-US', { maximumFractionDigits: 0 })
      : '—';

  const riskOptions: { id: RiskProfile; label: string }[] = [
    { id: 'CONSERVATIVE', label: '防禦收息' },
    { id: 'BALANCED', label: '雙引擎平衡' },
    { id: 'GROWTH', label: '進攻 Alpha' },
  ];

  return (
    <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur border-b border-subtle no-print">
      <div className="h-14 px-3 sm:px-5 flex items-center justify-between gap-3">
        {/* Left: Sidebar toggle + Global Instant Search */}
        <div className="flex items-center gap-2.5 flex-1 min-w-0 max-w-md">
          <button
            onClick={onToggleSidebar}
            className="hidden md:inline-flex p-1.5 rounded-lg bg-elevated hover:opacity-85 text-secondary border border-subtle transition shrink-0"
            title="收合／展開側邊欄"
          >
            <Menu className="w-4 h-4" />
          </button>

          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchTerm}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="搜尋代號或名稱 (按 / 快速聚焦)..."
              className="w-full h-9 pl-8 pr-8 text-xs rounded-lg bg-elevated border border-subtle text-primary placeholder:text-muted focus:outline-none focus:border-brand transition"
            />
            <span className="hidden sm:inline-flex items-center justify-center absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-xs font-mono text-muted border border-subtle rounded">
              /
            </span>

            {searchFocused && searchResults.length > 0 && (
              <div className="absolute left-0 right-0 top-10 z-40 rounded-xl bg-surface border border-subtle shadow-xl overflow-hidden divide-y divide-slate-800/40">
                {searchResults.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      loadCandidateIntoScorecard(s, s.recommendedProfile);
                      setSearchTerm('');
                      setSearchFocused(false);
                    }}
                    className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs hover:bg-elevated transition"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold text-primary">{s.symbol}</span>
                      <span className="text-primary truncate">{s.name}</span>
                      <span className="text-muted truncate hidden sm:inline">{s.sector}</span>
                    </div>
                    <span className="font-mono tabular-nums text-secondary shrink-0">
                      NT$ {s.price.toFixed(s.price < 50 ? 2 : 1)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Center: Risk Profile 3-Way Segmented Control */}
        <div
          className="hidden lg:inline-flex items-center rounded-lg bg-elevated p-0.5 border border-subtle shrink-0"
          title={`${policy.label}｜連續風險預算 ${riskBudgetPct.toFixed(0)}%`}
        >
          {riskOptions.map((opt) => {
            const active = riskProfile === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => handleSelectRiskProfile(opt.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition whitespace-nowrap ${
                  active ? 'shadow-sm' : 'text-secondary hover:text-primary'
                }`}
                style={
                  active
                    ? {
                        backgroundColor: 'var(--accent-brand-soft)',
                        color: 'var(--accent-brand)',
                      }
                    : undefined
                }
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Right: Regime Lamp + Theme Toggle + Tools Popover */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => {
              setShowRegimePanel((v) => !v);
              setShowToolsMenu(false);
            }}
            className="h-9 px-2.5 rounded-lg border border-subtle bg-elevated hover:opacity-90 text-xs font-medium flex items-center gap-1.5 transition whitespace-nowrap"
            title={`展開大盤體制與連續風險預算面板（當前預算 ${riskBudgetPct.toFixed(0)}%）`}
          >
            {regime === 'DEFENSIVE' ? (
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--semantic-warn)' }} />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--semantic-safe)' }} />
            )}
            <span
              className="font-semibold"
              style={{ color: regime === 'DEFENSIVE' ? 'var(--semantic-warn)' : 'var(--semantic-safe)' }}
            >
              {regime === 'DEFENSIVE' ? '避險' : '正常'}
            </span>
            <span className="font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded bg-surface border border-subtle text-primary">
              預算 {riskBudgetPct.toFixed(0)}%
            </span>
            <span className="hidden xl:inline text-muted">｜</span>
            <span className="hidden xl:inline font-mono tabular-nums text-secondary">
              TAIEX {taiexCloseText}
            </span>
          </button>

          {/* Standalone Manual Button */}
          <button
            onClick={() => {
              setShowManual(true);
              setShowToolsMenu(false);
              setShowRegimePanel(false);
            }}
            className="h-9 px-2.5 rounded-lg border border-subtle bg-elevated hover:opacity-90 flex items-center gap-1.5 text-xs font-medium text-primary transition whitespace-nowrap"
            title="開啟 TW-QVM v3.0 評分方法論說明書"
            aria-label="開啟評分方法論說明書"
          >
            <BookOpen className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-brand)' }} />
            <span className="hidden sm:inline">說明書</span>
          </button>

          {/* Dark / Light Theme Toggle */}
          <button
            onClick={toggleTheme}
            className="h-9 w-9 rounded-lg border border-subtle bg-elevated hover:opacity-90 flex items-center justify-center text-secondary hover:text-primary transition"
            title={theme === 'dark' ? '切換日間白底報表' : '切換深色終端'}
            aria-label={theme === 'dark' ? '切換日間白底報表' : '切換深色終端'}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4" style={{ color: 'var(--accent-brand)' }} />
            ) : (
              <Moon className="w-4 h-4" style={{ color: 'var(--accent-brand)' }} />
            )}
          </button>

          {/* Tools Menu Popover */}
          <div className="relative">
            <button
              onClick={() => {
                setShowToolsMenu((v) => !v);
                setShowRegimePanel(false);
              }}
              className="h-9 px-2.5 rounded-lg border border-subtle bg-elevated hover:opacity-90 text-secondary hover:text-primary flex items-center gap-1 text-xs font-medium transition"
              title="工具選單（重載數據、備份還原）"
            >
              <MoreHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">工具</span>
            </button>

            {showToolsMenu && (
              <div className="absolute right-0 top-11 z-40 w-56 rounded-xl bg-surface border border-subtle shadow-xl p-1.5 space-y-0.5 text-xs">
                <button
                  onClick={() => {
                    setShowManual(true);
                    setShowToolsMenu(false);
                  }}
                  className="w-full px-3 py-2 rounded-lg hover:bg-elevated text-primary flex items-center gap-2 text-left font-semibold"
                >
                  <BookOpen className="w-3.5 h-3.5" style={{ color: 'var(--accent-brand)' }} />
                  評分系統說明書
                </button>
                <button
                  onClick={() => {
                    void loadStaticData();
                    setShowToolsMenu(false);
                  }}
                  disabled={dataLoading}
                  className="w-full px-3 py-2 rounded-lg hover:bg-elevated text-secondary hover:text-primary flex items-center gap-2 text-left"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
                  重新載入最新數據 ({universe.length} 檔)
                </button>
                <div className="my-1 border-t border-subtle" />
                <button
                  onClick={handleExportBackup}
                  className="w-full px-3 py-2 rounded-lg hover:bg-elevated text-secondary hover:text-primary flex items-center gap-2 text-left"
                >
                  <Download className="w-3.5 h-3.5" />
                  匯出個人備份 JSON
                </button>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full px-3 py-2 rounded-lg hover:bg-elevated text-secondary hover:text-primary flex items-center gap-2 text-left"
                >
                  <Upload className="w-3.5 h-3.5" />
                  匯入還原 JSON
                </button>
                <button
                  onClick={() => {
                    resetPersonalData();
                    setShowToolsMenu(false);
                  }}
                  className="w-full px-3 py-2 rounded-lg hover:bg-elevated flex items-center gap-2 text-left"
                  style={{ color: 'var(--semantic-danger)' }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  重設本機個人資料
                </button>
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportBackup}
            className="hidden"
          />
        </div>
      </div>

      {/* Mobile / Tablet Risk Profile Bar */}
      <div className="lg:hidden px-3 pb-2 flex items-center justify-center">
        <div className="inline-flex items-center rounded-lg bg-elevated p-0.5 border border-subtle w-full max-w-sm">
          {riskOptions.map((opt) => {
            const active = riskProfile === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => handleSelectRiskProfile(opt.id)}
                className="flex-1 py-1 text-xs font-semibold rounded-md transition"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--accent-brand-soft)',
                        color: 'var(--accent-brand)',
                      }
                    : { color: 'var(--text-secondary)' }
                }
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Regime & Weights Drawer */}
      {showRegimePanel && (
        <div className="px-4 sm:px-5 py-3 border-t border-subtle bg-elevated text-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
              <span className="font-semibold text-primary">
                四因子即時權重：Q{stockW4.wQ} / V{stockW4.wV} / C{stockW4.wC} / M{stockW4.wM}
              </span>
              {manifest?.regime.ma200 && (
                <span className="text-secondary">
                  200MA：{manifest.regime.ma200.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                </span>
              )}
              {manifest?.regime.annualizedVol20dPct != null && (
                <span className="text-secondary">
                  20D 波動：{manifest.regime.annualizedVol20dPct.toFixed(1)}%
                </span>
              )}
            </div>
            <div className="inline-flex rounded-lg bg-surface p-0.5 border border-subtle">
              <button
                onClick={() => setRegime('NORMAL')}
                className="px-2.5 py-1 rounded-md font-semibold transition"
                style={
                  regime === 'NORMAL'
                    ? { backgroundColor: 'var(--accent-brand-soft)', color: 'var(--accent-brand)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                正常行情（一般）
              </button>
              <button
                onClick={() => setRegime('DEFENSIVE')}
                className="px-2.5 py-1 rounded-md font-semibold transition"
                style={
                  regime === 'DEFENSIVE'
                    ? { backgroundColor: 'var(--accent-brand-soft)', color: 'var(--accent-brand)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                大盤轉弱（避險）
              </button>
            </div>
          </div>
          {regimeEval.reasons.length > 0 && (
            <div className="text-secondary">
              判定依據：{regimeEval.reasons.join('・')}
            </div>
          )}
        </div>
      )}

      {feedback && (
        <div
          className="px-4 py-1.5 text-xs font-medium border-t border-subtle"
          style={{ backgroundColor: 'var(--accent-brand-soft)', color: 'var(--accent-brand)' }}
        >
          {feedback}
        </div>
      )}

      <MethodologyManualModal open={showManual} onClose={() => setShowManual(false)} />

      {riskNotice &&
        (() => {
          const p = getRiskProfilePolicy(riskNotice);
          const w = getStockWeightsForRiskAndRegime(riskNotice, regime);
          const alloc = p.targetAllocation;
          return createPortal(
            <div className="fixed bottom-16 md:bottom-5 right-3 left-3 sm:left-auto sm:w-96 z-[95] pointer-events-auto">
              <div
                className="rounded-xl bg-surface border shadow-2xl p-3.5 space-y-2 text-xs text-primary"
                style={{ borderColor: 'var(--accent-brand)' }}
                role="status"
                aria-live="polite"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span
                      className="inline-block font-semibold px-1.5 py-0.5 rounded mr-1.5"
                      style={{
                        backgroundColor: 'var(--accent-brand-soft)',
                        color: 'var(--accent-brand)',
                      }}
                    >
                      已切換屬性
                    </span>
                    <span className="font-bold text-primary">{p.shortLabel}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRiskNotice(null)}
                    aria-label="關閉提示"
                    className="p-0.5 rounded text-muted hover:text-primary transition"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-1 text-secondary leading-relaxed">
                  <div className="font-mono tabular-nums">
                    • 四因子權重：<strong className="text-primary">Q{w.wQ} / V{w.wV} / C{w.wC} / M{w.wM}</strong>
                  </div>
                  <div className="font-mono tabular-nums">
                    • 四大桶預算：<strong className="text-primary">債{alloc.bondEtfPct}%｜市{alloc.marketFactorEtfPct}%｜息{alloc.highDivEtfPct}%｜股{alloc.individualStockPct}%</strong>
                  </div>
                  <div>
                    • 出場紀律：<strong className="text-primary">ETF 免技術停損</strong>；個股{' '}
                    {p.stockTechnicalStopEnabled
                      ? `P0–P4 雙重防線（P2 < ${p.p2EliminationScore}）`
                      : `僅基本面 P0/P1（P2 < ${p.p2EliminationScore}）`}
                  </div>
                </div>
              </div>
            </div>,
            document.body
          );
        })()}
    </header>
  );
};
