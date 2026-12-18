import React from 'react';
import {
  BookMarked,
  Box,
  Download,
  FolderCode,
  ShieldAlert,
  Swords,
  Wrench,
} from 'lucide-react';
import type { WorkspaceTab } from '../types/mod';
import { LANGUAGE_OPTIONS, useI18n, type TranslationKey } from '../lib/i18n';

interface TopBarProps {
  onSelectHome: () => void;
  onExportZip: () => void;
}

interface WorkspaceTabsProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  issueCount: number;
  libraryCount?: number;
}

const NAV_ITEMS: {
  id: WorkspaceTab;
  labelKey: TranslationKey;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'weapons', labelKey: 'nav.weapons', Icon: Swords },
  { id: 'converter', labelKey: 'nav.converter', Icon: Wrench },
  { id: 'model3d', labelKey: 'nav.model3d', Icon: Box },
  { id: 'library', labelKey: 'nav.library', Icon: BookMarked },
  { id: 'diagnostics', labelKey: 'nav.diagnostics', Icon: ShieldAlert },
  { id: 'files', labelKey: 'nav.files', Icon: FolderCode },
];

export const TopBar: React.FC<TopBarProps> = ({
  onSelectHome,
  onExportZip,
}) => {
  const { lang, setLang, t } = useI18n();

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-[#242936] bg-[#0C0E12]/95 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1600px] items-center justify-between gap-6 px-4 sm:px-6">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectHome();
          }}
          className="font-display text-lg font-semibold tracking-tight text-[#ECEFF4] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47] rounded"
        >
          Shadow Forge
        </a>

        <div className="flex items-center gap-3 shrink-0">
          <div
            className="inline-flex items-center rounded-md border border-[#242936] bg-[#12151C] p-0.5"
            role="group"
            aria-label={t('topbar.langLabel')}
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLang(opt.id)}
                title={opt.label}
                className={`rounded px-2 py-1 text-[11px] font-mono font-medium transition-colors whitespace-nowrap shrink-0 ${
                  lang === opt.id
                    ? 'bg-[#E05A47] text-white'
                    : 'text-[#8C96A8] hover:text-[#ECEFF4]'
                }`}
              >
                {opt.short}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onExportZip}
            className="inline-flex items-center gap-2 rounded-md bg-[#E05A47] px-3.5 sm:px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EB6B59] active:translate-y-px whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0C0E12]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t('topbar.exportZip')}
          </button>
        </div>
      </div>
    </header>
  );
};

export const WorkspaceTabs: React.FC<WorkspaceTabsProps> = ({
  activeTab,
  onSelectTab,
  issueCount,
  libraryCount = 0,
}) => {
  const { t } = useI18n();

  return (
    <div className="border-b border-[#242936] bg-[#101319]">
      <nav
        className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-1.5 px-4 sm:px-6 py-2"
        aria-label="Navegação principal"
      >
        {NAV_ITEMS.map(({ id, labelKey, Icon }) => {
          const active = activeTab === id;
          const count =
            id === 'diagnostics' && issueCount > 0
              ? issueCount
              : id === 'library' && libraryCount > 0
                ? libraryCount
                : null;

          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`relative inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs sm:text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A47] ${
                active
                  ? 'bg-[#1A1F2B] text-[#ECEFF4] border border-[#2E3545] shadow-sm'
                  : 'border border-transparent text-[#8C96A8] hover:text-[#ECEFF4] hover:bg-[#161A23]'
              }`}
            >
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${
                  active ? 'text-[#E05A47]' : 'text-[#738096]'
                }`}
                aria-hidden="true"
              />
              <span>{t(labelKey)}</span>
              {count !== null && (
                <span
                  className={`font-mono tabular-nums text-[11px] ${
                    id === 'diagnostics'
                      ? 'text-[#E05A47]'
                      : active
                        ? 'text-[#B3BDCE]'
                        : 'text-[#6B7588]'
                  }`}
                >
                  ({count})
                </span>
              )}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2 -bottom-[9px] h-0.5 rounded-full bg-[#E05A47]"
                />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
