import React from 'react';
import { Download } from 'lucide-react';
import type { WorkspaceTab } from '../types/mod';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onExportZip: () => void;
  issueCount: number;
  libraryCount?: number;
}

const NAV_ITEMS: { id: WorkspaceTab; label: string }[] = [
  { id: 'weapons', label: 'Armas & Loja' },
  { id: 'model3d', label: 'Modelo 3D' },
  { id: 'library', label: 'Biblioteca' },
  { id: 'diagnostics', label: 'Diagnóstico' },
  { id: 'files', label: 'Arquivos' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  onExportZip,
  issueCount,
  libraryCount = 0,
}) => {
  return (
    <header className="sticky top-0 z-30 h-16 border-b border-[#242936] bg-[#0C0E12]/95 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1600px] items-center justify-between gap-8 px-6">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('weapons');
          }}
          className="font-display text-lg font-semibold tracking-tight text-[#ECEFF4] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47] rounded"
        >
          Shadow Forge
        </a>

        <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Navegação principal">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            const suffix =
              item.id === 'diagnostics' && issueCount > 0
                ? ` (${issueCount})`
                : item.id === 'library' && libraryCount > 0
                  ? ` (${libraryCount})`
                  : '';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47] rounded ${
                  active ? 'text-[#ECEFF4]' : 'text-[#8C96A8] hover:text-[#ECEFF4]'
                }`}
              >
                {item.label}
                {suffix}
                {active && (
                  <span className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-[#E05A47]" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={onExportZip}
            className="inline-flex items-center gap-2 rounded-md bg-[#E05A47] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EB6B59] active:translate-y-px whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0C0E12]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Exportar Mod (.zip)
          </button>
        </div>
      </div>
    </header>
  );
};
