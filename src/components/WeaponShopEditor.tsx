import React, { useState } from 'react';
import { ArrowRight, Coins, Gem, ImagePlus, ShieldAlert, CheckCircle2, Swords } from 'lucide-react';
import type { Currency, ParsedModelData, WeaponItem } from '../types/mod';
import { WEAPON_SUBTYPES, weaponIdFromName } from '../lib/subtypes';
import { cloneFileToMemoryBlob, fileToDataURL } from '../lib/zipUtils';
import { useI18n } from '../lib/i18n';

interface WeaponShopEditorProps {
  weapon: WeaponItem | null;
  parsedModel: ParsedModelData | null;
  onChangeWeapon: (updated: WeaponItem) => void;
  onGoToModel3D: () => void;
  onCreateWeapon: () => void;
}

export const WeaponShopEditor: React.FC<WeaponShopEditorProps> = ({
  weapon,
  parsedModel,
  onChangeWeapon,
  onGoToModel3D,
  onCreateWeapon,
}) => {
  const { t, lang } = useI18n();
  const [lockIdToName, setLockIdToName] = useState(true);
  const [customSubtypeMode, setCustomSubtypeMode] = useState(false);

  if (!weapon) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#2B3242] bg-[#12151C] py-20 px-6 text-center">
        <Swords className="h-10 w-10 text-[#667085] mb-4" aria-hidden="true" />
        <h2 className="font-display text-xl font-semibold text-[#ECEFF4]">{t('shop.emptyTitle')}</h2>
        <p className="mt-2 max-w-md text-sm text-[#8C96A8]">{t('shop.emptyDesc')}</p>
        <button
          type="button"
          onClick={onCreateWeapon}
          className="mt-6 rounded-md bg-[#E05A47] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#EB6B59] transition-colors"
        >
          {t('shop.createFirst')}
        </button>
      </div>
    );
  }

  const isKnownSubtype = WEAPON_SUBTYPES.includes(weapon.subtype);

  const handleNameChange = (name: string) => {
    const nextId = lockIdToName ? weaponIdFromName(name) || weapon.id : weapon.id;
    onChangeWeapon({
      ...weapon,
      name,
      id: nextId,
      modelPath: weapon.modelPath.startsWith('core:') ? weapon.modelPath : `models/${nextId}`,
      xmlPath: `assets/models/${nextId}.xml`,
    });
  };

  const handleIconUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const memoryBlob = await cloneFileToMemoryBlob(file);
    const dataUrl = await fileToDataURL(memoryBlob);
    onChangeWeapon({
      ...weapon,
      iconBlob: memoryBlob,
      iconDataUrl: dataUrl,
      spriteRef: `sprites/${weapon.id}_icon`,
    });
    e.target.value = '';
  };

  const xmlIssueCount =
    (parsedModel?.staticHitboxNodes.length || 0) +
    (parsedModel?.missingNodeAttrsCount || 0) +
    (parsedModel?.mismatchedEndAttrsCount || 0);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
      {/* Left: Form */}
      <div className="xl:col-span-7 space-y-6">
        <div className="border-b border-[#242936] pb-4">
          <h1 className="font-display text-2xl font-semibold text-[#ECEFF4]">{t('shop.title')}</h1>
          <p className="mt-1 text-sm text-[#8C96A8]">{t('shop.subtitle')}</p>
        </div>

        <div className="rounded-lg border border-[#242936] bg-[#12151C] p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label htmlFor="w-name" className="block text-xs font-medium text-[#B3BDCE] mb-1.5">
                {t('shop.displayName')}
              </label>
              <input
                id="w-name"
                type="text"
                maxLength={64}
                value={weapon.name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder={t('shop.namePlaceholder')}
                className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-2 text-sm text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="w-id" className="block text-xs font-medium text-[#B3BDCE]">
                  {t('shop.internalId')}
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-[#8C96A8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lockIdToName}
                    onChange={(e) => setLockIdToName(e.target.checked)}
                    className="accent-[#E05A47]"
                  />
                  {t('shop.autoFromName')}
                </label>
              </div>
              <input
                id="w-id"
                type="text"
                maxLength={48}
                readOnly={lockIdToName}
                value={weapon.id}
                onChange={(e) => {
                  const clean = e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 48);
                  onChangeWeapon({
                    ...weapon,
                    id: clean,
                    modelPath: weapon.modelPath.startsWith('core:') ? weapon.modelPath : `models/${clean}`,
                    xmlPath: `assets/models/${clean}.xml`,
                  });
                }}
                className={`w-full rounded-md border border-[#2A303E] px-3 py-2 font-mono text-sm focus:border-[#E05A47] focus:outline-none ${
                  lockIdToName ? 'bg-[#0E1117] text-[#8C96A8]' : 'bg-[#0C0E12] text-[#ECEFF4]'
                }`}
              />
            </div>

            <div>
              <label htmlFor="w-subtype" className="block text-xs font-medium text-[#B3BDCE] mb-1.5">
                {t('shop.subtype')}
              </label>
              <select
                id="w-subtype"
                value={customSubtypeMode || !isKnownSubtype ? '__custom__' : weapon.subtype}
                onChange={(e) => {
                  if (e.target.value === '__custom__') {
                    setCustomSubtypeMode(true);
                  } else {
                    setCustomSubtypeMode(false);
                    onChangeWeapon({ ...weapon, subtype: e.target.value });
                  }
                }}
                className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-2 text-sm text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
              >
                {WEAPON_SUBTYPES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                <option value="__custom__">{t('shop.customOption')}</option>
              </select>
            </div>

            {customSubtypeMode || !isKnownSubtype ? (
              <div>
                <label htmlFor="w-custom-sub" className="block text-xs font-medium text-[#B3BDCE] mb-1.5">
                  {t('shop.customSubtypeLabel')}
                </label>
                <input
                  id="w-custom-sub"
                  type="text"
                  value={weapon.subtype}
                  onChange={(e) => onChangeWeapon({ ...weapon, subtype: e.target.value })}
                  className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-2 text-sm text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="w-tactic" className="block text-xs font-medium text-[#B3BDCE] mb-1.5">
                  {t('shop.tacticSubtype')}
                </label>
                <input
                  id="w-tactic"
                  type="text"
                  value={weapon.tacticSubtype || ''}
                  onChange={(e) => onChangeWeapon({ ...weapon, tacticSubtype: e.target.value || null })}
                  placeholder={t('shop.sameAsSubtype')}
                  className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-2 text-sm text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="border-t border-[#242936] pt-5 grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="w-level" className="block text-xs font-medium text-[#B3BDCE] mb-1.5">
                {t('shop.level')}
              </label>
              <input
                id="w-level"
                type="number"
                min={1}
                max={52}
                value={weapon.level}
                onChange={(e) =>
                  onChangeWeapon({ ...weapon, level: Math.max(1, Math.min(52, Number(e.target.value) || 1)) })
                }
                className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-2 font-mono text-sm tabular-nums text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="w-price" className="block text-xs font-medium text-[#B3BDCE] mb-1.5">
                {t('shop.price')}
              </label>
              <input
                id="w-price"
                type="number"
                min={0}
                step={1}
                value={weapon.price}
                onChange={(e) => onChangeWeapon({ ...weapon, price: Math.max(0, Number(e.target.value) || 0) })}
                className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-2 font-mono text-sm tabular-nums text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="w-currency" className="block text-xs font-medium text-[#B3BDCE] mb-1.5">
                {t('shop.currency')}
              </label>
              <select
                id="w-currency"
                value={weapon.currency}
                onChange={(e) => onChangeWeapon({ ...weapon, currency: e.target.value as Currency })}
                className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-2 text-sm text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
              >
                <option value="coins">{t('shop.coins')}</option>
                <option value="gems">{t('shop.gems')}</option>
              </select>
            </div>

            <div>
              <label htmlFor="w-damage" className="block text-xs font-medium text-[#B3BDCE] mb-1.5">
                {t('shop.damage')}
              </label>
              <input
                id="w-damage"
                type="number"
                min={0}
                max={1000000}
                value={weapon.damage ?? ''}
                placeholder={t('shop.auto')}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  onChangeWeapon({ ...weapon, damage: raw === '' ? null : Number(raw) });
                }}
                className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-2 font-mono text-sm tabular-nums text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
              />
            </div>
          </div>

          <div className="border-t border-[#242936] pt-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {weapon.iconDataUrl ? (
                <img
                  src={weapon.iconDataUrl}
                  alt={weapon.name}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 rounded-md border border-[#2A303E] bg-[#0C0E12] object-contain p-1"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-md border border-dashed border-[#343C4E] bg-[#0C0E12] text-[#667085]">
                  <ImagePlus className="h-5 w-5" aria-hidden="true" />
                </div>
              )}
              <div>
                <div className="text-xs font-medium text-[#ECEFF4]">{t('shop.iconTitle')}</div>
                <div className="text-xs text-[#8C96A8]">
                  {t('shop.iconSavedAs')} <span className="font-mono text-[#B3BDCE]">assets/textures/{weapon.id}_icon.png</span>
                </div>
              </div>
            </div>
            <label className="cursor-pointer rounded-md border border-[#2E3545] bg-[#1A1F2A] px-3.5 py-2 text-xs font-medium text-[#ECEFF4] hover:border-[#465068] transition-colors">
              {t('shop.choosePng')}
              <input type="file" accept="image/png" className="hidden" onChange={handleIconUpload} />
            </label>
          </div>
        </div>
      </div>

      {/* Right: Shop Card Preview & Model Summary */}
      <div className="xl:col-span-5 space-y-6">
        <div className="rounded-lg border border-[#242936] bg-[#12151C] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#ECEFF4]">{t('shop.previewTitle')}</h2>
            <span className="text-xs text-[#8C96A8] tabular-nums">{t('shop.previewLevel', { n: weapon.level })}</span>
          </div>

          <div className="rounded-md border border-[#2A303E] bg-[#0C0E12] p-5 flex items-center gap-4">
            {weapon.iconDataUrl ? (
              <img
                src={weapon.iconDataUrl}
                alt={weapon.name}
                referrerPolicy="no-referrer"
                className="h-20 w-20 shrink-0 rounded border border-[#242936] bg-[#14171E] object-contain p-1.5"
              />
            ) : (
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded border border-[#242936] bg-[#14171E] text-[#667085]">
                <Swords className="h-8 w-8" aria-hidden="true" />
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="truncate font-display text-lg font-semibold text-[#ECEFF4]">{weapon.name || t('shop.unnamed')}</div>
              <div className="text-xs text-[#8C96A8] flex items-center gap-2">
                <span>{weapon.subtype}</span>
                {weapon.damage !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{t('shop.damageVal', { n: weapon.damage })}</span>
                  </>
                )}
              </div>
              <div className="pt-1 flex items-center gap-1.5 text-sm font-semibold tabular-nums">
                {weapon.currency === 'gems' ? (
                  <>
                    <Gem className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                    <span className="text-[#ECEFF4]">{weapon.price.toLocaleString(lang)}</span>
                    <span className="text-xs font-normal text-[#8C96A8]">{t('shop.gems').toLowerCase()}</span>
                  </>
                ) : (
                  <>
                    <Coins className="h-4 w-4 text-[#F59E0B]" aria-hidden="true" />
                    <span className="text-[#ECEFF4]">{weapon.price.toLocaleString(lang)}</span>
                    <span className="text-xs font-normal text-[#8C96A8]">{t('shop.coins').toLowerCase()}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <p className="text-xs text-[#8C96A8] leading-relaxed">{t('shop.levelTip')}</p>
        </div>

        <div className="rounded-lg border border-[#242936] bg-[#12151C] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#ECEFF4]">{t('shop.modelStatusTitle')}</h2>
            <span className="font-mono text-xs text-[#8C96A8]">{weapon.modelPath}</span>
          </div>

          {!weapon.xmlContent.trim() ? (
            <div className="rounded-md border border-[#F59E0B]/30 bg-[#F59E0B]/5 p-4 text-xs text-[#FCD34D]">
              {t('shop.noXmlYet')}
            </div>
          ) : parsedModel?.error ? (
            <div className="rounded-md border border-[#EF4444]/30 bg-[#EF4444]/5 p-4 text-xs text-[#FCA5A5]">
              {parsedModel.error}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-md border border-[#242936] bg-[#0C0E12] py-2.5 px-2">
                  <div className="font-mono text-base font-semibold text-[#ECEFF4] tabular-nums">
                    {parsedModel?.nodes.length || 0}
                  </div>
                  <div className="text-[11px] text-[#8C96A8]">{t('shop.nodes')}</div>
                </div>
                <div className="rounded-md border border-[#242936] bg-[#0C0E12] py-2.5 px-2">
                  <div className="font-mono text-base font-semibold text-[#ECEFF4] tabular-nums">
                    {parsedModel?.edges.filter((e) => e.attack).length || 0}
                  </div>
                  <div className="text-[11px] text-[#8C96A8]">{t('shop.attackEdges')}</div>
                </div>
                <div className="rounded-md border border-[#242936] bg-[#0C0E12] py-2.5 px-2">
                  <div className="font-mono text-base font-semibold text-[#ECEFF4] tabular-nums">
                    {parsedModel?.triangles.length || 0}
                  </div>
                  <div className="text-[11px] text-[#8C96A8]">{t('shop.triangles')}</div>
                </div>
              </div>

              {xmlIssueCount > 0 ? (
                <div className="flex items-start gap-2.5 rounded-md border border-[#F59E0B]/30 bg-[#F59E0B]/5 p-3 text-xs text-[#FCD34D]">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{t('shop.issuesFound', { n: xmlIssueCount })}</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-md border border-[#22C55E]/30 bg-[#22C55E]/5 p-3 text-xs text-[#86EFAC]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('shop.xmlValidated')}</span>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onGoToModel3D}
            className="w-full inline-flex items-center justify-center gap-2 rounded-md border border-[#2E3545] bg-[#1A1F2A] px-4 py-2.5 text-xs font-semibold text-[#ECEFF4] hover:border-[#465068] transition-colors"
          >
            {t('shop.open3d')}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
