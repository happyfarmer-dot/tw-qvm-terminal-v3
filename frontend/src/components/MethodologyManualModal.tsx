import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Calculator,
  Compass,
  Layers,
  ShieldAlert,
  Sliders,
  X,
} from 'lucide-react';
import { RISK_PROFILE_POLICIES } from '../engine/riskProfile';
import { useTwQuantStore } from '../store/useTwQuantStore';

type ChapterId = 'ch1' | 'ch2' | 'ch3' | 'ch4' | 'ch5' | 'ch6';

const CHAPTERS: { id: ChapterId; num: string; shortTitle: string; fullTitle: string; icon: React.ReactNode }[] = [
  {
    id: 'ch1',
    num: '01',
    shortTitle: '核心哲學與五階段',
    fullTitle: '第一章：核心投資哲學與五階段運作流程',
    icon: <Compass className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'ch2',
    num: '02',
    shortTitle: 'Stage 0 防雷閘門',
    fullTitle: '第二章：Stage 0 防雷閘門（分資產紅線總表）',
    icon: <ShieldAlert className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'ch3',
    num: '03',
    shortTitle: '雙引擎與分軌公式',
    fullTitle: '第三章：TW-QVM v3.0 雙引擎（防禦＋進攻）與分軌公式',
    icon: <Layers className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'ch4',
    num: '04',
    shortTitle: '連續風險預算與配置',
    fullTitle: '第四章：連續風險預算 (30%–100%) 與核心衛星配置 (50/30/20)',
    icon: <Sliders className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'ch5',
    num: '05',
    shortTitle: '白話實算範例',
    fullTitle: '第五章：白話實算範例（2330 台積電 & 2886 兆豐金）',
    icon: <Calculator className="w-4 h-4 shrink-0" />,
  },
  {
    id: 'ch6',
    num: '06',
    shortTitle: 'Walk-Forward 實證',
    fullTitle: '第六章：TW-QVM v3.0 Walk-Forward 樣本外實證與演進',
    icon: <BarChart3 className="w-4 h-4 shrink-0" />,
  },
];

export interface MethodologyManualModalProps {
  open: boolean;
  onClose: () => void;
}

export const MethodologyManualModal: React.FC<MethodologyManualModalProps> = ({ open, onClose }) => {
  const { backtestSummary, riskProfile } = useTwQuantStore();
  const [chapter, setChapter] = useState<ChapterId>('ch1');

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const activeChapter = CHAPTERS.find((c) => c.id === chapter) ?? CHAPTERS[0];
  const strategies = backtestSummary?.strategies ?? [];
  const bench0050 = strategies.find((s) => s.strategy === 'BENCHMARK_0050');
  const qvmStrategy =
    strategies.find((s) => s.strategy === 'V3_CORE_SATELLITE') ??
    strategies.find((s) => s.strategy === 'V3_DEFENSIVE') ??
    strategies[0];

  const modalContent = (
    <div
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="TW-QVM v3.0 評分方法論說明書"
    >
      <div
        className="w-full max-w-6xl h-[92dvh] max-h-[92dvh] sm:h-auto sm:max-h-[88vh] bg-surface border border-subtle rounded-2xl shadow-2xl flex flex-col overflow-hidden text-primary"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="px-5 py-4 border-b border-subtle bg-elevated/60 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: 'var(--accent-brand-soft)',
                borderColor: 'var(--accent-brand)',
                color: 'var(--accent-brand)',
              }}
            >
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-primary tracking-tight">
                  TW-QVM v3.0 評分方法論說明書
                </h2>
                <span
                  className="text-xs font-mono px-2 py-0.5 rounded border"
                  style={{
                    backgroundColor: 'var(--accent-brand-soft)',
                    borderColor: 'var(--accent-brand)',
                    color: 'var(--accent-brand)',
                  }}
                >
                  v3.0 雙引擎核心衛星版
                </span>
              </div>
              <p className="text-xs text-secondary truncate">
                引擎 A 防禦收息 × 引擎 B 進攻 Alpha × 連續風險預算 (30–100%) × Core-Satellite (50/30/20)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉說明書"
            className="p-2 rounded-lg text-secondary hover:text-primary hover:bg-elevated border border-transparent hover:border-subtle transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* Mobile Chapter Tabs */}
        <nav
          aria-label="章節快速導覽"
          className="md:hidden flex items-center gap-1.5 px-3 py-2.5 border-b border-subtle bg-canvas/70 overflow-x-auto shrink-0"
        >
          {CHAPTERS.map((c) => {
            const active = c.id === chapter;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setChapter(c.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border ${
                  active
                    ? 'text-primary font-semibold'
                    : 'bg-surface border-subtle text-secondary hover:text-primary'
                }`}
                style={
                  active
                    ? {
                        backgroundColor: 'var(--accent-brand-soft)',
                        borderColor: 'var(--accent-brand)',
                        color: 'var(--accent-brand)',
                      }
                    : undefined
                }
              >
                {c.num}. {c.shortTitle}
              </button>
            );
          })}
        </nav>

        {/* Body: Desktop Sidebar TOC + Content */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <aside className="hidden md:flex md:w-64 shrink-0 flex-col border-r border-subtle bg-canvas/50 p-3 gap-1 overflow-y-auto">
            <div className="px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
              章節目錄
            </div>
            {CHAPTERS.map((c) => {
              const active = c.id === chapter;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setChapter(c.id)}
                  className={`relative w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-xs transition-colors ${
                    active
                      ? 'bg-elevated text-primary font-semibold'
                      : 'text-secondary hover:text-primary hover:bg-elevated/60'
                  }`}
                >
                  {active && (
                    <span
                      className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r"
                      style={{ backgroundColor: 'var(--accent-brand)' }}
                    />
                  )}
                  <span
                    className="font-mono text-xs shrink-0"
                    style={active ? { color: 'var(--accent-brand)' } : undefined}
                  >
                    {c.num}
                  </span>
                  <span className="truncate">{c.shortTitle}</span>
                </button>
              );
            })}

            <div className="mt-auto pt-3 border-t border-subtle px-2.5 text-xs text-muted leading-relaxed">
              完整 Markdown 白皮書同步收錄於專案 <code className="font-mono text-secondary">docs/SOFTWARE_MANUAL.md</code>。
            </div>
          </aside>

          {/* Main Chapter Content */}
          <main className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 text-sm leading-relaxed text-secondary">
            <div className="flex items-center gap-2.5 pb-3 border-b border-subtle">
              <span style={{ color: 'var(--accent-brand)' }}>{activeChapter.icon}</span>
              <h3 className="text-base sm:text-lg font-bold text-primary">{activeChapter.fullTitle}</h3>
            </div>

            {chapter === 'ch1' && (
              <div className="space-y-5">
                <section className="space-y-2.5">
                  <h4 className="text-sm font-bold text-primary">本系統要解決的三大散戶誤區</h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="p-4 rounded-xl bg-elevated/60 border border-subtle space-y-1.5">
                      <div className="text-xs font-mono font-semibold" style={{ color: 'var(--semantic-danger)' }}>
                        誤區 1｜線性加權掩蓋地雷
                      </div>
                      <p className="text-xs text-secondary leading-relaxed">
                        傳統評分把「高殖利率」跟「假帳／現金流枯竭」平均加總，讓高息地雷股拿高分。本系統先跑 Stage 0 一票否決，踩紅線直接判 <span className="font-mono font-bold text-primary">F</span> 級。
                      </p>
                    </div>
                    <div className="p-4 rounded-xl bg-elevated/60 border border-subtle space-y-1.5">
                      <div className="text-xs font-mono font-semibold" style={{ color: 'var(--semantic-warn)' }}>
                        誤區 2｜不同商業模式混用同一把尺
                      </div>
                      <p className="text-xs text-secondary leading-relaxed">
                        用本益比看景氣循環股會在高點套牢，用自由現金流看銀行股會全部誤殺。本系統切分六大軌道，各自用最對味的財務指標獨立計分與排名。
                      </p>
                    </div>
                    <div className="p-4 rounded-xl bg-elevated/60 border border-subtle space-y-1.5">
                      <div className="text-xs font-mono font-semibold" style={{ color: 'var(--accent-brand)' }}>
                        誤區 3｜短線緊停損套在複利資產
                      </div>
                      <p className="text-xs text-secondary leading-relaxed">
                        對 0050 或高股息 ETF 設 10% 停損只會反覆砍在阿呆谷。本系統採雙軌出場紀律：ETF 免設技術停損（重挫轉左側加碼），個股才依風險屬性執行 P0–P4 紀律。
                      </p>
                    </div>
                  </div>
                </section>

                <section className="space-y-2.5">
                  <h4 className="text-sm font-bold text-primary">五階段評分與決策流程</h4>
                  <div className="space-y-2.5">
                    {[
                      {
                        step: 'Stage 0',
                        title: '一票否決防雷閘門（反靜默失真）',
                        desc: '過不了紅線直接判 F 級，不進入買進名單；缺失欄位（null）絕不預設安全，一律保留為 null 並列入「待覆核清單」。',
                      },
                      {
                        step: 'Stage 1',
                        title: '六大資產分軌定價與獨立排名（trackRank）',
                        desc: '普通股分「標準品質／景氣循環／銀行與壽險金控」，ETF 分「市值因子／高股息／債券型」，共六大軌道各自獨立評分與排名，絕不跨軌混排。',
                      },
                      {
                        step: 'Stage 2',
                        title: '大盤體制與風險屬性動態加權',
                        desc: '依「台美雙重體制（常態／防禦）」與「保守收息／穩健複利／積極成長」動態調整權重，普通股再疊加限幅 -4 至 +2 分的法人長線籌碼微調。',
                      },
                      {
                        step: 'Stage 3',
                        title: '防偏科與防陷阱熔斷降級',
                        desc: '80 分以上 A、65 以上 B、50 以上 C、未達 50 D；但核心維度偏科、景氣過熱、高息左手換右手、或資料完整度低於 50% 時，強制鎖定評級上限。',
                      },
                      {
                        step: 'Stage 4',
                        title: '分桶反波動率配置與雙軌出場紀律',
                        desc: '先依風險屬性四大桶（債券／市值／高息／個股）分配預算，再於桶內執行反波動率（1/σ）整張與零股試算，並套用 ETF 左側加碼＋個股 P0–P4 出場紀律。',
                      },
                    ].map((item) => (
                      <div
                        key={item.step}
                        className="flex items-start gap-3 p-3.5 rounded-xl bg-elevated/40 border border-subtle"
                      >
                        <span
                          className="font-mono text-xs font-bold px-2 py-0.5 rounded shrink-0 mt-0.5"
                          style={{
                            backgroundColor: 'var(--accent-brand-soft)',
                            color: 'var(--accent-brand)',
                          }}
                        >
                          {item.step}
                        </span>
                        <div>
                          <div className="text-sm font-semibold text-primary">{item.title}</div>
                          <p className="text-xs text-secondary mt-0.5">{item.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {chapter === 'ch2' && (
              <div className="space-y-4">
                <p className="text-xs text-secondary">
                  任一紅線命中即直接判定 <span className="font-mono font-bold text-primary">F</span> 級並踢出買進清單；若欄位為 <code className="font-mono">null</code>（端點未回傳或尚待補填），系統嚴禁靜默視為安全，會記錄於待覆核提醒。
                </p>

                <div className="overflow-x-auto rounded-xl border border-subtle">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-elevated text-primary border-b border-subtle">
                        <th className="py-2.5 px-3 font-semibold w-36">資產類別</th>
                        <th className="py-2.5 px-3 font-semibold">一票否決紅線（命中即判 F 級）</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-subtle">
                      <tr className="bg-surface">
                        <td className="py-3 px-3 font-semibold text-primary align-top">一般普通股<br /><span className="font-normal text-muted">（標準品質／景氣循環）</span></td>
                        <td className="py-3 px-3 space-y-1.5">
                          <ul className="list-disc pl-4 space-y-1">
                            <li>財報操縱風險：Beneish M-Score <span className="font-mono text-primary">&gt; -1.78</span></li>
                            <li>破產預警：製造業 Altman Z <span className="font-mono text-primary">&lt; 1.81</span>（非製造業 Z&quot; <span className="font-mono text-primary">&lt; 1.10</span>）</li>
                            <li>現金流枯竭：累計營業現金流（OCF）為負（標準股看近 <span className="font-mono text-primary">3 年</span>，景氣循環股放寬至 <span className="font-mono text-primary">5 年</span>）</li>
                            <li>公司治理紅燈：董監設質比例 <span className="font-mono text-primary">&gt;= 70%</span></li>
                            <li>流動性與低價股：20 日均成交額 <span className="font-mono text-primary">&lt; 3,000 萬</span>、或收盤價 <span className="font-mono text-primary">&lt; 10 元</span></li>
                            <li>交易異常：處置股、或命中 <span className="font-mono text-primary">TWSE TWT85U</span> 全額交割／變更交易方法／停止買賣名單</li>
                            <li>股本稀釋與帳款異常：股本 3 年稀釋逾 <span className="font-mono text-primary">20%</span> 且 ROIC 下滑；或連兩季應收帳款／存貨增速高於營收增速 <span className="font-mono text-primary">20%</span> 以上</li>
                          </ul>
                        </td>
                      </tr>
                      <tr className="bg-surface">
                        <td className="py-3 px-3 font-semibold text-primary align-top">銀行與壽險金控<br /><span className="font-normal text-muted">（自動跳過不適用指標）</span></td>
                        <td className="py-3 px-3 space-y-1.5">
                          <p className="text-muted">自動跳過不適用於金融業的 Beneish M-Score、Altman Z 與一般企業 OCF，改檢核金管會監理紅線：</p>
                          <ul className="list-disc pl-4 space-y-1">
                            <li>金控資本適足率：CAR <span className="font-mono text-primary">&lt; 105%</span></li>
                            <li>銀行資本適足：BIS <span className="font-mono text-primary">&lt; 10.5%</span>、CET1 <span className="font-mono text-primary">&lt; 7.0%</span>（系統性重要銀行 D-SIBs 門檻 <span className="font-mono text-primary">9.5%</span>）</li>
                            <li>壽險資本適足：RBC <span className="font-mono text-primary">&lt; 200%</span> 或 TW-ICS <span className="font-mono text-primary">&lt; 100%</span></li>
                            <li>槓桿與授信品質：雙重槓桿比 DLR <span className="font-mono text-primary">&gt; 125%</span>、逾放比 NPL <span className="font-mono text-primary">&gt; 1.0%</span> 或呆帳覆蓋率 <span className="font-mono text-primary">&lt; 100%</span></li>
                          </ul>
                        </td>
                      </tr>
                      <tr className="bg-surface">
                        <td className="py-3 px-3 font-semibold text-primary align-top">三大類 ETF<br /><span className="font-normal text-muted">（市值／高息／債券）</span></td>
                        <td className="py-3 px-3 space-y-1.5">
                          <ul className="list-disc pl-4 space-y-1">
                            <li>清算風險：基金規模 AUM <span className="font-mono text-primary">&lt; 5 億</span></li>
                            <li>流動性不足：20 日均成交額 <span className="font-mono text-primary">&lt; 500 萬</span></li>
                            <li>大幅溢價追高：每日收盤市價相對淨值（NAV）溢價 <span className="font-mono text-primary">&gt; +3.0%</span></li>
                            <li>高息長期虧損：高股息 ETF 近 3 年含息年化總報酬 <span className="font-mono text-primary">&lt; -5%</span></li>
                          </ul>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {chapter === 'ch3' && (
              <div className="space-y-4">
                {/* 1. Standard */}
                <section className="p-4 rounded-xl bg-elevated/40 border border-subtle space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h4 className="text-sm font-bold text-primary">1. 標準普通股（同產業 Robust Z-Score 四因子）</h4>
                    <span className="font-mono text-xs text-muted">v2.2 統計升級</span>
                  </div>
                  <p className="text-xs leading-relaxed">
                    於同產業內（門檻 <span className="font-mono text-primary">&gt;= 8</span> 檔，不足 8 檔自動退回全市場池）採 <span className="font-semibold text-primary">Median / MAD Robust Z-Score</span> 標準化，避免單一極端值拉歪整組分數；並將 EV/EBITDA 與 P/E 改以<span className="font-semibold text-primary">估值倒數（EBITDA/EV、Earnings Yield）</span>計算，自然處理虧損股而徹底移除舊版硬寫死極端值。
                  </p>
                  <ul className="list-disc pl-4 text-xs space-y-1">
                    <li><strong className="text-primary">Q 品質護城河</strong>：ROIC、毛利資產比 GPA、基本面邊際改善、Piotroski F-Score，以及 OCF/NI <span className="font-mono text-primary">90%</span> 飽和門檻（保護高資本支出擴產龍頭不被誤殺）。</li>
                    <li><strong className="text-primary">V 估值安全邊際</strong>：EBITDA/EV、自由現金流殖利率 FCF Yield、盈餘殖利率 E/P、現金殖利率。</li>
                    <li><strong className="text-primary">C 長期複利與填息防禦</strong>：有效填息殖利率（若配息來源含資本公積，乘上 <span className="font-mono text-primary">0.65</span> 懲罰係數）、120 日下檔波動率、3 年 Sortino 加減分。</li>
                    <li><strong className="text-primary">M 長週期防追高動能</strong>：月營收 3M vs 12M 加速度＋200MA 防追高位階（積極成長模式適度放寬主升段正乖離）。</li>
                    <li><strong className="text-primary">法人籌碼微調</strong>：外資＋投信長線籌碼僅作輔助，總加減分嚴格鎖死於 <span className="font-mono text-primary">[-4, +2]</span> 分，不喧賓奪主。</li>
                  </ul>
                </section>

                {/* 2. Cyclical */}
                <section className="p-4 rounded-xl bg-elevated/40 border border-subtle space-y-2">
                  <h4 className="text-sm font-bold text-primary">2. 強景氣循環股（Cyclical-QVM）</h4>
                  <p className="text-xs leading-relaxed">
                    景氣循環股在獲利最高點往往出現極低 P/E，是價值投資最大套牢陷阱。本軌道放棄 P/E，改採三維度計分：
                  </p>
                  <ul className="list-disc pl-4 text-xs space-y-1">
                    <li><strong className="text-primary">CQ 跨週期體質（30 分）</strong>：跨景氣平均獲利力、淨負債控管與現金緩衝。</li>
                    <li><strong className="text-primary">CV 週期估值（40 分）</strong>：5–7 年 P/B 河流位階、Damodaran 常態化 EV/EBIT、ROE 過熱偏離檢查。</li>
                    <li><strong className="text-primary">CM 拐點動能（30 分）</strong>：存貨周轉天數 DIO、合約負債變化與毛利率二階導數。</li>
                    <li><strong className="text-primary">景氣過熱熔斷器</strong>：高 P/B 疊加產能暴增或存貨反轉時，評級強制鎖死於 <span className="font-mono text-primary">C</span> 級上限。</li>
                  </ul>
                </section>

                {/* 3. Financial */}
                <section className="p-4 rounded-xl bg-elevated/40 border border-subtle space-y-2">
                  <h4 className="text-sm font-bold text-primary">3. 銀行與壽險金控（Fin-QVM）</h4>
                  <ul className="list-disc pl-4 text-xs space-y-1">
                    <li><strong className="text-primary">FQ 體質與資產品質（40 分）</strong>：資本適足、逾放比、呆帳覆蓋率與獲利穩定度。</li>
                    <li><strong className="text-primary">FV 金融估值（40 分）</strong>：Gordon Growth 合理股價淨值比 <span className="font-mono text-primary">Justified P/B = (ROE - g) / (Ke - g)</span> 折價率、5–7 年 P/B 河流、現金殖利率。</li>
                    <li><strong className="text-primary">FM 獲利動能與趨勢（20 分）</strong>：累積 EPS 年增趨勢與技術位階，搭配 5 年填息微調與信用惡化熔斷器。</li>
                    <li><strong className="text-primary">v2.2 動態權重重分配與完整度保護</strong>：不再對 <code className="font-mono">null</code> 監理欄位塞固定中間分，改依有效欄位動態重算權重；當 <code className="font-mono">dataCompletenessPct &lt; 50%</code> 時鎖定最高評級上限，並提醒透過本機 MOPS 抽屜補填。</li>
                  </ul>
                </section>

                {/* 4. ETF */}
                <section className="p-4 rounded-xl bg-elevated/40 border border-subtle space-y-2">
                  <h4 className="text-sm font-bold text-primary">4. 三大類 ETF（E1–E3 三支柱）</h4>
                  <ul className="list-disc pl-4 text-xs space-y-1">
                    <li><strong className="text-primary">E1 結構與成本</strong>：內扣費用率 TER（45%）、基金規模 AUM（35%）、每日收盤折溢價與 0.1%/0% 證交稅優勢（20%）。</li>
                    <li><strong className="text-primary">E2 含息複利與下檔保護</strong>：3 年含息年化報酬（CAGR）、Sortino、最大回撤 MaxDD。高股息 ETF 若含息總報酬低於配息率 <span className="font-mono text-primary">85%</span>，即扣 15 分並鎖死 C 級，防堵「左手換右手」。</li>
                    <li><strong className="text-primary">E3 現金流、填息力與左側位階</strong>：股價跌近 200MA 反而拿高分，鼓勵長線左側分批布局；債券型 ETF 另比對美債 10Y 殖利率（TNX）利差與信用評等。</li>
                  </ul>
                </section>
              </div>
            )}

            {chapter === 'ch4' && (
              <div className="space-y-5">
                <section className="space-y-2">
                  <h4 className="text-sm font-bold text-primary">台美雙重體制判定（含 ±12% 跳空防呆）</h4>
                  <div className="p-4 rounded-xl bg-elevated/50 border border-subtle text-xs space-y-1.5">
                    <p>
                      系統每日同步檢核台灣加權指數（TAIEX）與美股標普 500（S&amp;P 500 + VIX），任一側觸發即切換為 <span className="font-semibold" style={{ color: 'var(--semantic-warn)' }}>防禦模式（DEFENSIVE）</span>，否則為 <span className="font-semibold" style={{ color: 'var(--semantic-safe)' }}>常態模式（NORMAL）</span>：
                    </p>
                    <ul className="list-disc pl-4 space-y-1">
                      <li><strong className="text-primary">台股觸發條件</strong>：TAIEX 收盤價 <span className="font-mono text-primary">&lt; 200MA</span>，且近 20 日回撤 <span className="font-mono text-primary">&gt; 10%</span> 或 20 日年化波動率 <span className="font-mono text-primary">&gt; 25%</span>。</li>
                      <li><strong className="text-primary">美股觸發條件</strong>：S&amp;P 500 <span className="font-mono text-primary">&lt; 200MA</span> 且 VIX <span className="font-mono text-primary">&gt;= 25</span>。</li>
                      <li><strong className="text-primary">v2.2 異常跳點防呆</strong>：單日漲跌幅絕對值超過 <span className="font-mono text-primary">12%</span> 的異常資料點會自動記錄警告並排除於波動率／回撤計算外，避免資料源跳點誤鎖防禦模式。</li>
                    </ul>
                  </div>
                </section>

                <section className="space-y-2">
                  <h4 className="text-sm font-bold text-primary">三種風險屬性：動態權重、四大桶預算與停損紀律</h4>
                  <div className="overflow-x-auto rounded-xl border border-subtle">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-elevated text-primary border-b border-subtle">
                          <th className="py-2.5 px-3 font-semibold">風險屬性</th>
                          <th className="py-2.5 px-3 font-semibold">常態 Q / V / C / M</th>
                          <th className="py-2.5 px-3 font-semibold">防禦 Q / V / C / M</th>
                          <th className="py-2.5 px-3 font-semibold">四大桶目標（債／市值／高息／個股）</th>
                          <th className="py-2.5 px-3 font-semibold">雙軌出場紀律</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-subtle font-mono">
                        {(['CONSERVATIVE', 'BALANCED', 'GROWTH'] as const).map((key) => {
                          const p = RISK_PROFILE_POLICIES[key];
                          const isCurrent = riskProfile === key;
                          return (
                            <tr
                              key={key}
                              className={isCurrent ? 'bg-elevated/70' : 'bg-surface'}
                            >
                              <td className="py-2.5 px-3 font-sans font-semibold text-primary">
                                {p.shortLabel}
                                {isCurrent && (
                                  <span
                                    className="ml-1.5 text-xs px-1.5 py-0.5 rounded"
                                    style={{
                                      backgroundColor: 'var(--accent-brand-soft)',
                                      color: 'var(--accent-brand)',
                                    }}
                                  >
                                    目前
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-secondary">
                                {p.stockWeightsNormal.wQ} / {p.stockWeightsNormal.wV} / {p.stockWeightsNormal.wC} / {p.stockWeightsNormal.wM}
                              </td>
                              <td className="py-2.5 px-3 text-secondary">
                                {p.stockWeightsDefensive.wQ} / {p.stockWeightsDefensive.wV} / {p.stockWeightsDefensive.wC} / {p.stockWeightsDefensive.wM}
                              </td>
                              <td className="py-2.5 px-3 text-secondary">
                                {p.targetAllocation.bondEtfPct}% / {p.targetAllocation.marketFactorEtfPct}% / {p.targetAllocation.highDivEtfPct}% / {p.targetAllocation.individualStockPct}%
                              </td>
                              <td className="py-2.5 px-3 font-sans text-secondary">
                                ETF 免技術停損；個股 {p.stockTechnicalStopEnabled ? `P0–P4 雙重確認（P2 < ${p.p2EliminationScore}）` : `僅基本面 P0/P1（P2 < ${p.p2EliminationScore}）`}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="space-y-2">
                  <h4 className="text-sm font-bold text-primary">防偏科降級規則</h4>
                  <p className="text-xs leading-relaxed">
                    總分達標（A ≥ 80、B ≥ 65、C ≥ 50、D &lt; 50）只是第一關。只要任一核心維度（如品質 Q 或估值 V）嚴重偏科、景氣循環過熱、高息 ETF 左手換右手、或資料完整度低於 50%，系統會自動觸發降級熔斷，鎖定最高評級上限，避免單一強項掩蓋致命短板。
                  </p>
                </section>
              </div>
            )}

            {chapter === 'ch5' && (
              <div className="space-y-4">
                <p className="text-xs text-muted">
                  註：以下以邏輯與代表性情境示範系統如何算分，實際分數與數值會隨每日收盤價與同業分布動態更新。
                </p>

                <div className="p-4 rounded-xl bg-elevated/40 border border-subtle space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h4 className="text-sm font-bold text-primary">範例 A｜標準品質股（以 2330 台積電為例）</h4>
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-surface border border-subtle text-primary">
                      好公司也要看價格
                    </span>
                  </div>
                  <ol className="list-decimal pl-4 text-xs space-y-1.5 leading-relaxed">
                    <li><strong className="text-primary">Stage 0 通過</strong>：無財報操縱、無破產風險、流動性充沛、非全額交割。</li>
                    <li><strong className="text-primary">Q 品質護城河拿高分</strong>：高 ROIC、高 Piotroski F-Score；即便資本支出龐大，OCF/NI 觸發 <span className="font-mono text-primary">90%</span> 飽和門檻拿滿分，不會因擴產被誤殺。</li>
                    <li><strong className="text-primary">C 複利防禦不被低殖利率拖垮</strong>：雖然現金殖利率偏低，但憑藉同業相對低波與優異 3 年 Sortino 比率，依然維持穩健得分。</li>
                    <li><strong className="text-primary">V 估值決定最終級距</strong>：當股價處於同業中等偏貴區間時，V 維度分數僅落在中段，總分自然停在 <span className="font-mono font-bold text-primary">B 級高段</span> 而非盲目給 A 級——清楚體現「好公司仍須等待合理價格」的安全邊際紀律。</li>
                  </ol>
                </div>

                <div className="p-4 rounded-xl bg-elevated/40 border border-subtle space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h4 className="text-sm font-bold text-primary">範例 B｜銀行金控股（以 2886 兆豐金為例）</h4>
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-surface border border-subtle text-primary">
                      用紀律阻止高檔追價
                    </span>
                  </div>
                  <ol className="list-decimal pl-4 text-xs space-y-1.5 leading-relaxed">
                    <li><strong className="text-primary">先檢核 MOPS 監理完整度</strong>：若部分監理欄位缺失，系統採動態權重重分配並標註 <code className="font-mono">dataCompletenessPct</code>，低於 50% 時鎖定評級上限。</li>
                    <li><strong className="text-primary">FQ 體質穩健</strong>：官股金控資本適足與資產品質優良，體質維度表現佳。</li>
                    <li><strong className="text-primary">FV 金融估值嚴格把關</strong>：透過 Gordon Growth 理論合理股價淨值比 <span className="font-mono text-primary">Justified P/B = (ROE - g)/(Ke - g)</span> 與 5–7 年 P/B 河流檢視——當股價漲到遠高於理論合理 P/B 且進入歷史前 15% 高檔區間時，估值維度會直接歸零並給出低評級。</li>
                    <li><strong className="text-primary">核心意涵</strong>：低評級並不是否定公司體質，而是用客觀數學阻止投資人在缺乏安全邊際的位置追高。</li>
                  </ol>
                </div>
              </div>
            )}

            {chapter === 'ch6' && (
              <div className="space-y-4">
                <div
                  className="p-4 rounded-xl border space-y-2"
                  style={{
                    backgroundColor: 'var(--accent-brand-soft)',
                    borderColor: 'var(--accent-brand)',
                  }}
                >
                  <div className="flex items-center gap-2 text-sm font-bold text-primary">
                    <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-brand)' }} />
                    誠實揭露：這不是保證打敗 0050 的印鈔機，而是「防踩雷與控回撤」的紀律系統
                  </div>
                  <p className="text-xs text-primary/90 leading-relaxed">
                    依據最新 <span className="font-mono">v2.2</span> 73 個月歷史回測（已納入 <span className="font-mono">BENCHMARK_0050</span> 市值加權還原基準與 Newey-West HAC <span className="font-mono">lag=11</span> 統計檢定）：在大型權值股領漲的多頭結構下，主動選股策略的絕對報酬可能落後 0050，且單因子經序列相關修正後並非永遠顯著超額報酬。
                  </p>
                </div>

                {bench0050 && qvmStrategy && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-4 rounded-xl bg-elevated/50 border border-subtle space-y-1.5">
                      <div className="text-xs text-muted">對照基準｜{bench0050.label}</div>
                      <div className="flex items-baseline justify-between font-mono text-xs">
                        <span>年化波動率</span>
                        <span className="text-sm font-bold text-primary">
                          {bench0050.annualizedVolPct != null ? `${bench0050.annualizedVolPct.toFixed(2)}%` : '—'}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between font-mono text-xs">
                        <span>最大回撤 MaxDD</span>
                        <span className="text-sm font-bold" style={{ color: 'var(--semantic-danger)' }}>
                          {bench0050.maxDrawdownPct != null ? `${bench0050.maxDrawdownPct.toFixed(2)}%` : '—'}
                        </span>
                      </div>
                    </div>
                    <div className="p-4 rounded-xl bg-elevated/50 border border-subtle space-y-1.5">
                      <div className="text-xs text-muted">多因子實證｜{qvmStrategy.label}</div>
                      <div className="flex items-baseline justify-between font-mono text-xs">
                        <span>年化波動率</span>
                        <span className="text-sm font-bold" style={{ color: 'var(--semantic-safe)' }}>
                          {qvmStrategy.annualizedVolPct != null ? `${qvmStrategy.annualizedVolPct.toFixed(2)}%` : '—'}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between font-mono text-xs">
                        <span>最大回撤 MaxDD</span>
                        <span className="text-sm font-bold" style={{ color: 'var(--semantic-safe)' }}>
                          {qvmStrategy.maxDrawdownPct != null ? `${qvmStrategy.maxDrawdownPct.toFixed(2)}%` : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <section className="space-y-2">
                  <h4 className="text-sm font-bold text-primary">TW-QVM v1 → v3.0 演進與實盤推薦架構</h4>
                  <ul className="list-disc pl-4 text-xs space-y-1.5 leading-relaxed">
                    <li><strong className="text-primary">v1 → v2.2 → v3.0 關鍵躍升</strong>：v1 因嚴格 200MA 停損造成 200% 高換手與 38% 回撤；v2.2 導入分軌排名與 Robust Z-Score 壓低波動至 14%，但受限於低估值與嚴格防追高而錯失主升段（CAGR 13.04%）；<strong className="text-primary">v3.0 拆分為雙引擎（引擎 A 防禦收息＋引擎 B 進攻 Alpha）</strong>，73 個月全期間綜合 12M Rank IC 由 0.0324 躍升至 <span className="font-mono text-primary">0.0494</span>（Newey-West t=1.40）。</li>
                    <li><strong className="text-primary">Core-Satellite 核心衛星實證（50% 0050＋30% 防禦＋20% 進攻）</strong>：全期間年化報酬 <span className="font-mono text-primary">21.39%</span>、波動 <span className="font-mono text-primary">19.83%</span>、最大回撤 <span className="font-mono text-primary">-24.85%</span>、Sharpe <span className="font-mono text-primary">1.00</span>（優於 0050 單壓之 Sharpe 0.99 / MaxDD -29.33% 及 v2.2 之 Sharpe 0.84）；後半段樣本外（2024–2026）CAGR 達 <span className="font-mono text-primary">32.58%</span>、Sharpe <span className="font-mono text-primary">1.28</span>、MaxDD 僅 <span className="font-mono text-primary">-18.62%</span>。</li>
                    <li><strong className="text-primary">100% 免費公開資料源＋連續風險預算</strong>：完全串接 TWSE/TPEx（含 `TWT85U` 全額交割、`MI_MARGN` 融資）、TDCC 集保、FinMind 免費端點與 `yfinance`，並以連續風險預算（30%–100%）自動計算現金緩衝。</li>
                  </ul>
                </section>
              </div>
            )}
          </main>
        </div>

        {/* Footer */}
        <footer className="px-5 py-3 border-t border-subtle bg-elevated/40 flex items-center justify-between gap-2 text-xs text-muted shrink-0">
          <span>按 ESC 或點擊外部即可關閉</span>
          <div className="flex items-center gap-2">
            {CHAPTERS.findIndex((c) => c.id === chapter) > 0 && (
              <button
                type="button"
                onClick={() => {
                  const idx = CHAPTERS.findIndex((c) => c.id === chapter);
                  if (idx > 0) setChapter(CHAPTERS[idx - 1].id);
                }}
                className="px-3 py-1.5 rounded-lg bg-surface border border-subtle text-secondary hover:text-primary transition-colors"
              >
                上一章
              </button>
            )}
            {CHAPTERS.findIndex((c) => c.id === chapter) < CHAPTERS.length - 1 && (
              <button
                type="button"
                onClick={() => {
                  const idx = CHAPTERS.findIndex((c) => c.id === chapter);
                  if (idx < CHAPTERS.length - 1) setChapter(CHAPTERS[idx + 1].id);
                }}
                className="px-3 py-1.5 rounded-lg font-semibold border transition-colors"
                style={{
                  backgroundColor: 'var(--accent-brand-soft)',
                  borderColor: 'var(--accent-brand)',
                  color: 'var(--accent-brand)',
                }}
              >
                下一章
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};
