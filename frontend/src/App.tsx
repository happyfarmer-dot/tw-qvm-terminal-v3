import React, { useEffect, useState } from 'react';
import {
  Activity,
  Briefcase,
  ClipboardCheck,
  Filter,
  LayoutDashboard,
  PieChart,
} from 'lucide-react';
import { DashboardView } from './components/DashboardView';
import { PortfolioView } from './components/PortfolioView';
import { ScreenerView } from './components/ScreenerView';
import { SizerView } from './components/SizerView';
import { StockHealthReportView } from './components/StockHealthReportView';
import { TopControlBar } from './components/TopControlBar';
import { useTwQuantStore, type NavTab } from './store/useTwQuantStore';

const NAV_ITEMS: { id: NavTab; label: string; shortLabel: string; icon: React.ReactNode }[] = [
  { id: 'dashboard', label: '選股總覽首頁', shortLabel: '總覽', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'scorecard', label: '個股深度健檢書', shortLabel: '健檢', icon: <ClipboardCheck className="w-4 h-4" /> },
  { id: 'screener', label: '台股分類搜尋池', shortLabel: '篩選', icon: <Filter className="w-4 h-4" /> },
  { id: 'portfolio', label: '持倉監控與出場', shortLabel: '持倉', icon: <Briefcase className="w-4 h-4" /> },
  { id: 'sizer', label: '資金與張數試算', shortLabel: '試算', icon: <PieChart className="w-4 h-4" /> },
];

export function App() {
  const { activeTab, setActiveTab, loadStaticData, manifest } = useTwQuantStore();
  const [sidebarOpen, setSidebarOpen] = useState(true);

  useEffect(() => {
    void loadStaticData();
  }, [loadStaticData]);

  return (
    <div className="min-h-screen bg-canvas text-primary flex overflow-x-hidden">
      <aside
        className={`hidden md:flex ${
          sidebarOpen ? 'w-56' : 'w-16'
        } shrink-0 bg-surface border-r border-subtle flex-col transition-all duration-200 no-print`}
      >
        <div className="h-14 px-4 border-b border-subtle flex items-center gap-2.5 overflow-hidden">
          <div
            className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 font-mono text-xs font-bold tracking-tighter border"
            style={{
              backgroundColor: 'var(--accent-brand-soft)',
              borderColor: 'var(--accent-brand)',
              color: 'var(--accent-brand)',
            }}
          >
            QV
          </div>
          {sidebarOpen && (
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight text-primary truncate">
                TW-QVM Desk
              </div>
              <div className="text-xs font-mono text-muted truncate">v2.2 Quant</div>
            </div>
          )}
        </div>

        <nav className="flex-1 p-2 space-y-1">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`relative w-full px-3 py-2.5 rounded-lg flex items-center gap-3 text-left transition ${
                  active
                    ? 'text-primary font-semibold'
                    : 'text-secondary hover:bg-elevated hover:text-primary'
                }`}
                style={
                  active
                    ? {
                        backgroundColor: 'var(--accent-brand-soft)',
                        color: 'var(--accent-brand)',
                      }
                    : undefined
                }
                title={item.label}
              >
                {active && (
                  <span
                    className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r"
                    style={{ backgroundColor: 'var(--accent-brand)' }}
                  />
                )}
                <span className="shrink-0">{item.icon}</span>
                {sidebarOpen && <span className="text-xs truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-subtle text-xs text-muted flex items-center gap-2">
          <Activity
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: 'var(--semantic-safe)' }}
          />
          {sidebarOpen && (
            <span className="truncate font-mono tabular-nums">
              {manifest?.updatedAtTaipei ?? '數據同步中'}
            </span>
          )}
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col pb-16 md:pb-0">
        <TopControlBar onToggleSidebar={() => setSidebarOpen((v) => !v)} />

        <main className="flex-1 p-3 sm:p-5 md:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && <DashboardView />}
          {activeTab === 'scorecard' && (
            <StockHealthReportView onBackToSearch={() => setActiveTab('dashboard')} />
          )}
          {activeTab === 'screener' && <ScreenerView />}
          {activeTab === 'portfolio' && <PortfolioView />}
          {activeTab === 'sizer' && <SizerView />}
        </main>

        {/* 手機版底部導覽列：固定短標籤不硬切 */}
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/95 backdrop-blur border-t border-subtle grid grid-cols-5 py-1.5 px-1 no-print">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className="flex flex-col items-center justify-center py-1 rounded-lg text-xs font-medium transition"
                style={{
                  color: active ? 'var(--accent-brand)' : 'var(--text-secondary)',
                }}
              >
                {item.icon}
                <span className="mt-0.5">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

export default App;
