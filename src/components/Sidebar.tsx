import React, { useMemo, useRef, useState } from 'react';
import { FileCode2, FolderOpen, PackageOpen, Plus, Search, Trash2, X } from 'lucide-react';
import type { ModConfig, WeaponItem } from '../types/mod';
import { useI18n } from '../lib/i18n';

interface SidebarProps {
  config: ModConfig;
  weapons: WeaponItem[];
  selectedWeaponId: string | null;
  weaponIssueCounts: Record<string, number>;
  onUpdateConfig: (patch: Partial<ModConfig>) => void;
  onSelectWeapon: (id: string) => void;
  onAddNewWeapon: () => void;
  onDeleteWeapon: (id: string) => void;
  onImportZip: (file: File) => void;
  onImportFolder: (files: FileList) => void;
  onImportStandaloneXml: (file: File) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  config,
  weapons,
  selectedWeaponId,
  weaponIssueCounts,
  onUpdateConfig,
  onSelectWeapon,
  onAddNewWeapon,
  onDeleteWeapon,
  onImportZip,
  onImportFolder,
  onImportStandaloneXml,
}) => {
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const xmlInputRef = useRef<HTMLInputElement>(null);
  const [weaponSearch, setWeaponSearch] = useState('');
  const { t } = useI18n();

  const filteredWeapons = useMemo(() => {
    const q = weaponSearch.trim().toLowerCase();
    if (!q) return weapons;
    return weapons.filter(
      (w) =>
        w.name.toLowerCase().includes(q) ||
        w.id.toLowerCase().includes(q) ||
        w.subtype.toLowerCase().includes(q) ||
        w.xmlPath.toLowerCase().includes(q)
    );
  }, [weapons, weaponSearch]);

  return (
    <aside className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-[#242936] bg-[#12151C] flex flex-col">
      <div className="p-5 border-b border-[#242936] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-[#ECEFF4]">{t('sidebar.title')}</h2>
          <button
            type="button"
            onClick={onAddNewWeapon}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#1D222D] border border-[#2E3545] px-2.5 py-1.5 text-xs font-medium text-[#ECEFF4] hover:border-[#424C61] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {t('sidebar.newWeapon')}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => zipInputRef.current?.click()}
            className="flex flex-col items-center justify-center gap-1 rounded-md border border-[#242936] bg-[#0C0E12] px-2 py-2 text-[11px] font-medium text-[#B3BDCE] hover:border-[#3A4356] hover:text-white transition-colors"
            title={t('sidebar.zipTitle')}
          >
            <PackageOpen className="h-3.5 w-3.5 text-[#8C96A8]" aria-hidden="true" />
            <span>{t('sidebar.zip')}</span>
          </button>
          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            className="flex flex-col items-center justify-center gap-1 rounded-md border border-[#242936] bg-[#0C0E12] px-2 py-2 text-[11px] font-medium text-[#B3BDCE] hover:border-[#3A4356] hover:text-white transition-colors"
            title={t('sidebar.folderTitle')}
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#8C96A8]" aria-hidden="true" />
            <span>{t('sidebar.folder')}</span>
          </button>
          <button
            type="button"
            onClick={() => xmlInputRef.current?.click()}
            className="flex flex-col items-center justify-center gap-1 rounded-md border border-[#242936] bg-[#0C0E12] px-2 py-2 text-[11px] font-medium text-[#B3BDCE] hover:border-[#3A4356] hover:text-white transition-colors"
            title={t('sidebar.xmlTitle')}
          >
            <FileCode2 className="h-3.5 w-3.5 text-[#8C96A8]" aria-hidden="true" />
            <span>{t('sidebar.xml')}</span>
          </button>
        </div>

        <input
          ref={zipInputRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportZip(f);
            e.target.value = '';
          }}
        />
        <input
          ref={folderInputRef}
          type="file"
          webkitdirectory=""
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) onImportFolder(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={xmlInputRef}
          type="file"
          accept=".xml,text/xml"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportStandaloneXml(f);
            e.target.value = '';
          }}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1.5 min-h-[180px]">
        {weapons.length > 0 && (
          <div className="relative pb-1.5">
            <Search
              className="pointer-events-none absolute left-2.5 top-[13px] h-3.5 w-3.5 -translate-y-1/2 text-[#667085]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={weaponSearch}
              onChange={(e) => setWeaponSearch(e.target.value)}
              placeholder={`${t('sidebar.searchPlaceholder')} (${weapons.length})...`}
              className="w-full rounded-md border border-[#242936] bg-[#0C0E12] pl-7 pr-7 py-1.5 text-xs text-[#ECEFF4] placeholder-[#667085] focus:border-[#E05A47] focus:outline-none"
            />
            {weaponSearch && (
              <button
                type="button"
                onClick={() => setWeaponSearch('')}
                aria-label={t('sidebar.clearSearch')}
                className="absolute right-2 top-[13px] -translate-y-1/2 text-[#8C96A8] hover:text-[#ECEFF4]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {weapons.length === 0 ? (
          <div className="rounded-md border border-dashed border-[#2A303E] p-4 text-center">
            <p className="text-xs text-[#8C96A8] leading-relaxed">
              {t('sidebar.empty')}
            </p>
          </div>
        ) : filteredWeapons.length === 0 ? (
          <div className="rounded-md border border-dashed border-[#2A303E] p-3 text-center text-xs text-[#8C96A8]">
            {t('sidebar.noMatch')}
          </div>
        ) : (
          filteredWeapons.map((w) => {
            const selected = w.id === selectedWeaponId;
            const issues = weaponIssueCounts[w.id] || 0;
            return (
              <div
                key={w.id}
                className={`group flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 transition-colors ${
                  selected
                    ? 'border-[#E05A47]/60 bg-[#1B1E28]'
                    : 'border-transparent hover:border-[#252B38] hover:bg-[#171B24]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectWeapon(w.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-none"
                >
                  {w.iconDataUrl ? (
                    <img
                      src={w.iconDataUrl}
                      alt={w.name}
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 shrink-0 rounded border border-[#2A303E] bg-[#0C0E12] object-contain"
                    />
                  ) : (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-[#2A303E] bg-[#0C0E12] font-mono text-[10px] font-medium text-[#8C96A8]">
                      XML
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-[#ECEFF4]">{w.name}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#8C96A8] tabular-nums truncate">
                      <span>{w.subtype}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t('sidebar.lvlPrefix')}{w.level}</span>
                      {issues > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#F59E0B] font-medium">
                            {t(issues > 1 ? 'sidebar.alertMany' : 'sidebar.alertOne', { n: issues })}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteWeapon(w.id)}
                  aria-label={t('sidebar.removeWeapon', { name: w.name })}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded p-1.5 text-[#8C96A8] hover:bg-[#2A2024] hover:text-[#EF4444] transition-all"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="p-5 border-t border-[#242936] space-y-3 bg-[#101319]">
        <h3 className="text-xs font-semibold text-[#B3BDCE]">{t('sidebar.packIdentity')}</h3>
        <div className="space-y-2.5">
          <div>
            <label htmlFor="sb-mod-id" className="block text-[11px] font-medium text-[#8C96A8] mb-1">
              {t('sidebar.modId')}
            </label>
            <input
              id="sb-mod-id"
              type="text"
              value={config.id}
              onChange={(e) => onUpdateConfig({ id: e.target.value })}
              className="w-full rounded-md border border-[#262C3A] bg-[#0C0E12] px-2.5 py-1.5 font-mono text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label htmlFor="sb-mod-name" className="block text-[11px] font-medium text-[#8C96A8] mb-1">
                {t('sidebar.name')}
              </label>
              <input
                id="sb-mod-name"
                type="text"
                value={config.name}
                onChange={(e) => onUpdateConfig({ name: e.target.value })}
                className="w-full rounded-md border border-[#262C3A] bg-[#0C0E12] px-2.5 py-1.5 text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="sb-mod-ver" className="block text-[11px] font-medium text-[#8C96A8] mb-1">
                {t('sidebar.version')}
              </label>
              <input
                id="sb-mod-ver"
                type="text"
                value={config.version}
                onChange={(e) => onUpdateConfig({ version: e.target.value })}
                className="w-full rounded-md border border-[#262C3A] bg-[#0C0E12] px-2.5 py-1.5 font-mono text-xs text-[#ECEFF4] tabular-nums focus:border-[#E05A47] focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-[#242936]">
          <a
            href="/shadow_forge_portable.html"
            download="shadow_forge_project_eclipse.html"
            className="flex w-full items-center justify-center gap-2 rounded-md border border-[#2E3545] bg-[#181C25] px-3 py-2 text-xs font-medium text-[#ECEFF4] hover:border-[#465068] transition-colors"
          >
            {t('sidebar.downloadHtml')}
          </a>
        </div>
      </div>
    </aside>
  );
};
