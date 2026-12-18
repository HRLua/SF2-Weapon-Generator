import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, ImagePlus } from 'lucide-react';
import type { ModConfig, WeaponItem } from '../types/mod';
import {
  fileToDataURL,
  generateModToml,
  generateSpriteAssetContent,
  generateWeaponsJson,
} from '../lib/zipUtils';

interface FilesPreviewPanelProps {
  config: ModConfig;
  weapons: WeaponItem[];
  selectedWeapon: WeaponItem | null;
  onUpdateConfig: (patch: Partial<ModConfig>) => void;
}

type FileTabKey = 'mod.toml' | 'weapons.json' | 'sprite.asset' | 'model.xml';

export const FilesPreviewPanel: React.FC<FilesPreviewPanelProps> = ({
  config,
  weapons,
  selectedWeapon,
  onUpdateConfig,
}) => {
  const [activeFile, setActiveFile] = useState<FileTabKey>('mod.toml');
  const [copied, setCopied] = useState(false);

  const fileContent = useMemo(() => {
    switch (activeFile) {
      case 'mod.toml':
        return generateModToml(config);
      case 'weapons.json':
        return generateWeaponsJson(config, weapons);
      case 'sprite.asset':
        return selectedWeapon
          ? generateSpriteAssetContent(selectedWeapon.id, config.assetTextureHasPngExt)
          : '// Selecione uma arma com ícone para visualizar o .asset';
      case 'model.xml':
        return selectedWeapon?.xmlContent || '<!-- Nenhum XML carregado para a arma selecionada -->';
    }
  }, [activeFile, config, weapons, selectedWeapon]);

  const fileName = useMemo(() => {
    switch (activeFile) {
      case 'mod.toml':
        return 'mod.toml';
      case 'weapons.json':
        return config.weaponJsonPath || 'weapons/weapons.json';
      case 'sprite.asset':
        return selectedWeapon ? `assets/sprites/${selectedWeapon.id}_icon.asset` : 'sprite.asset';
      case 'model.xml':
        return selectedWeapon ? selectedWeapon.xmlPath : 'model.xml';
    }
  }, [activeFile, config.weaponJsonPath, selectedWeapon]);

  const handleCopy = () => {
    navigator.clipboard?.writeText(fileContent).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  const handleDownloadFile = () => {
    const blob = new Blob([fileContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName.split('/').pop() || 'file.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleModIcon = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const url = await fileToDataURL(f);
    onUpdateConfig({ modIconBlob: f, modIconDataUrl: url });
    e.target.value = '';
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
      <div className="xl:col-span-5 space-y-6">
        <div className="border-b border-[#242936] pb-4">
          <h1 className="font-display text-2xl font-semibold text-[#ECEFF4]">Configurações &amp; Arquivos</h1>
          <p className="mt-1 text-sm text-[#8C96A8]">
            Ajuste dependências do <span className="font-mono text-[#B3BDCE]">mod.toml</span>, formato dos sprites e inspecione os arquivos exportados no ZIP.
          </p>
        </div>

        <div className="rounded-lg border border-[#242936] bg-[#12151C] p-6 space-y-4">
          <h2 className="font-display text-sm font-semibold text-[#ECEFF4]">Metadados do Mod</h2>

          <div>
            <label htmlFor="fp-authors" className="block text-xs font-medium text-[#B3BDCE] mb-1.5">
              Autor(es) (separados por vírgula)
            </label>
            <input
              id="fp-authors"
              type="text"
              value={config.authors}
              onChange={(e) => onUpdateConfig({ authors: e.target.value })}
              className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-2 text-sm text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="fp-readme" className="block text-xs font-medium text-[#B3BDCE] mb-1.5">
              README.md
            </label>
            <textarea
              id="fp-readme"
              rows={3}
              value={config.description}
              onChange={(e) => onUpdateConfig({ description: e.target.value })}
              className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-2 text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
            />
          </div>

          <div className="border-t border-[#242936] pt-4 space-y-3">
            <label className="flex items-start gap-2.5 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={config.includeCoreDependency}
                onChange={(e) => onUpdateConfig({ includeCoreDependency: e.target.checked })}
                className="mt-0.5 accent-[#E05A47]"
              />
              <span>
                Incluir <span className="font-mono text-[#ECEFF4]">[[dependencies]] id = "core"</span> no mod.toml (recomendado para armas que usam subtypes e Weapon-Node do jogo base)
              </span>
            </label>

            {config.includeCoreDependency && (
              <div>
                <label htmlFor="fp-core-ver" className="block text-[11px] text-[#8C96A8] mb-1">
                  Versão do core
                </label>
                <input
                  id="fp-core-ver"
                  type="text"
                  value={config.coreVersionRange}
                  onChange={(e) => onUpdateConfig({ coreVersionRange: e.target.value })}
                  className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-1.5 font-mono text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                />
              </div>
            )}

            <label className="flex items-start gap-2.5 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={config.assetTextureHasPngExt}
                onChange={(e) => onUpdateConfig({ assetTextureHasPngExt: e.target.checked })}
                className="mt-0.5 accent-[#E05A47]"
              />
              <span>
                Usar extensão <span className="font-mono text-[#ECEFF4]">.png</span> no campo <span className="font-mono">texture=</span> dos arquivos <span className="font-mono">.asset</span>
              </span>
            </label>
          </div>

          <div className="border-t border-[#242936] pt-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {config.modIconDataUrl ? (
                <img
                  src={config.modIconDataUrl}
                  alt="Ícone do mod"
                  referrerPolicy="no-referrer"
                  className="h-12 w-12 rounded border border-[#2A303E] bg-[#0C0E12] object-contain"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded border border-dashed border-[#343C4E] bg-[#0C0E12] text-[#667085]">
                  <ImagePlus className="h-4 w-4" aria-hidden="true" />
                </div>
              )}
              <div className="text-xs">
                <div className="font-medium text-[#ECEFF4]">Ícone do mod (icon.png)</div>
                <div className="text-[#8C96A8]">Opcional na raiz do ZIP</div>
              </div>
            </div>
            <label className="cursor-pointer rounded-md border border-[#2E3545] bg-[#1A1F2A] px-3 py-1.5 text-xs font-medium text-[#ECEFF4] hover:border-[#465068]">
              Enviar PNG
              <input type="file" accept="image/png" className="hidden" onChange={handleModIcon} />
            </label>
          </div>
        </div>

        <div className="rounded-lg border border-[#242936] bg-[#12151C] p-6 space-y-3">
          <h2 className="font-display text-sm font-semibold text-[#ECEFF4]">Versão Offline (.HTML único)</h2>
          <p className="text-xs text-[#8C96A8] leading-relaxed">
            Arquivo único com todo o Shadow Forge embutido para abrir offline no navegador ou compartilhar com a comunidade de mods.
          </p>
          <a
            href="/shadow_forge_portable.html"
            download="shadow_forge_project_eclipse.html"
            className="inline-flex items-center gap-2 rounded-md bg-[#1D222D] border border-[#323A4C] px-4 py-2 text-xs font-semibold text-[#ECEFF4] hover:border-[#E05A47] transition-colors"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Baixar shadow_forge_project_eclipse.html
          </a>
        </div>
      </div>

      {/* Right Code Preview */}
      <div className="xl:col-span-7 rounded-lg border border-[#242936] bg-[#12151C] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242936] px-4 py-3 bg-[#101319]">
          <div className="flex items-center gap-1 overflow-x-auto">
            {(
              [
                ['mod.toml', 'mod.toml'],
                ['weapons.json', 'weapons.json'],
                ['sprite.asset', '.asset'],
                ['model.xml', 'modelo.xml'],
              ] as [FileTabKey, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveFile(key)}
                className={`rounded px-3 py-1.5 font-mono text-xs transition-colors whitespace-nowrap ${
                  activeFile === key
                    ? 'bg-[#1D222D] text-[#ECEFF4] border border-[#323A4C]'
                    : 'text-[#8C96A8] hover:text-[#ECEFF4]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded border border-[#2E3545] bg-[#1A1F2A] px-2.5 py-1.5 text-xs font-medium text-[#ECEFF4] hover:border-[#465068]"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[#22C55E]" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copiado' : 'Copiar'}
            </button>
            <button
              type="button"
              onClick={handleDownloadFile}
              className="inline-flex items-center gap-1.5 rounded border border-[#2E3545] bg-[#1A1F2A] px-2.5 py-1.5 text-xs font-medium text-[#ECEFF4] hover:border-[#465068]"
            >
              <Download className="h-3.5 w-3.5" />
              Baixar
            </button>
          </div>
        </div>

        <div className="px-4 py-2 border-b border-[#242936] font-mono text-[11px] text-[#8C96A8]">
          {fileName}
        </div>
        <pre className="max-h-[540px] overflow-auto p-4 font-mono text-xs leading-relaxed text-[#D1D5DB]">
          <code>{fileContent}</code>
        </pre>
      </div>
    </div>
  );
};
