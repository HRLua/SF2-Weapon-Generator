import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { ReferenceXmlEntry } from '../types/mod';
import { useI18n } from '../lib/i18n';

interface ReferenceSearchPickerProps {
  references: ReferenceXmlEntry[];
  value: string;
  onChange: (id: string) => void;
  preferSubtype?: string | null;
  allowClear?: boolean;
  clearLabel?: string;
  placeholder?: string;
  compact?: boolean;
}

function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function filterReferenceEntries(
  references: ReferenceXmlEntry[],
  query: string,
  subtypeFilter: string,
  preferSubtype?: string | null
): ReferenceXmlEntry[] {
  const tokens = normalizeSearchText(query).trim().split(/\s+/).filter(Boolean);
  const subFilter = subtypeFilter.trim().toLowerCase();
  const targetSub = (preferSubtype || '').trim().toLowerCase();

  const filtered = references.filter((ref) => {
    if (subFilter && (ref.subtype || '').toLowerCase() !== subFilter) return false;
    if (!tokens.length) return true;
    const haystack = normalizeSearchText(
      `${ref.name} ${ref.relativePath} ${ref.subtype || ''} ${ref.prefixes.join(' ')}`
    );
    return tokens.every((tok) => haystack.includes(tok));
  });

  return filtered.sort((a, b) => {
    if (targetSub) {
      const aMatch = (a.subtype || '').toLowerCase() === targetSub ? 1 : 0;
      const bMatch = (b.subtype || '').toLowerCase() === targetSub ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
    }
    return a.name.localeCompare(b.name);
  });
}

export const ReferenceSearchPicker: React.FC<ReferenceSearchPickerProps> = ({
  references,
  value,
  onChange,
  preferSubtype,
  allowClear = false,
  clearLabel,
  placeholder,
  compact = false,
}) => {
  const { t } = useI18n();
  const resolvedClearLabel = clearLabel ?? t('picker.noRef');
  const resolvedPlaceholder = placeholder ?? t('picker.searchPlaceholder');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [subtypeFilter, setSubtypeFilter] = useState('');

  const selectedRef = useMemo(
    () => references.find((r) => r.id === value) || null,
    [references, value]
  );

  const availableSubtypes = useMemo(() => {
    const set = new Set<string>();
    for (const r of references) {
      if (r.subtype) set.add(r.subtype);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [references]);

  const matched = useMemo(
    () => filterReferenceEntries(references, query, subtypeFilter, preferSubtype),
    [references, query, subtypeFilter, preferSubtype]
  );

  const visibleMatches = useMemo(() => matched.slice(0, 120), [matched]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleOpen = () => {
    setOpen(true);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  return (
    <div ref={containerRef} className={`relative ${compact ? 'min-w-[260px] flex-1 max-w-md' : 'w-full'}`}>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => (open ? setOpen(false) : handleOpen())}
          className="flex w-full items-center justify-between gap-2 rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-1.5 text-left text-xs text-[#ECEFF4] hover:border-[#465068] focus:border-[#E05A47] focus:outline-none transition-colors"
        >
          <span className="flex min-w-0 items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 shrink-0 text-[#667085]" aria-hidden="true" />
            {selectedRef ? (
              <span className="truncate font-mono">
                {selectedRef.subtype ? `[${selectedRef.subtype}] ` : ''}
                {selectedRef.name}
              </span>
            ) : (
              <span className="truncate text-[#8C96A8]">
                {allowClear ? resolvedClearLabel : `${t('picker.choose')} (${references.length})`}
              </span>
            )}
          </span>
          <span className="flex items-center gap-1.5 shrink-0 text-[10px] text-[#8C96A8]">
            <span>{references.length}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180 text-[#E05A47]' : ''}`}
              aria-hidden="true"
            />
          </span>
        </button>

        {allowClear && value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setOpen(false);
            }}
            title="Limpar referência selecionada"
            className="rounded-md border border-[#2A303E] bg-[#0C0E12] p-1.5 text-[#8C96A8] hover:border-[#EF4444]/50 hover:text-[#FCA5A5]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1.5 rounded-lg border border-[#323A4C] bg-[#12151C] shadow-2xl overflow-hidden">
          <div className="border-b border-[#242936] p-2 space-y-2 bg-[#101319]">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#667085]"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={resolvedPlaceholder}
                className="w-full rounded border border-[#2A303E] bg-[#0C0E12] pl-8 pr-7 py-1.5 text-xs text-[#ECEFF4] placeholder-[#667085] focus:border-[#E05A47] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Limpar busca"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8C96A8] hover:text-[#ECEFF4]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              {availableSubtypes.length > 0 ? (
                <select
                  value={subtypeFilter}
                  onChange={(e) => setSubtypeFilter(e.target.value)}
                  className="flex-1 rounded border border-[#2A303E] bg-[#0C0E12] px-2 py-1 text-[11px] text-[#D1D5DB] focus:border-[#E05A47] focus:outline-none"
                >
                  <option value="">{t('picker.allTypes')} ({references.length})</option>
                  {availableSubtypes.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-[11px] text-[#8C96A8]">...</span>
              )}
              <span className="font-mono text-[10px] text-[#8C96A8] shrink-0">
                {matched.length} {t('picker.results')}
              </span>
            </div>
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-[#1E2330]">
            {allowClear && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors ${
                  !value ? 'bg-[#1D222D] text-[#ECEFF4]' : 'text-[#8C96A8] hover:bg-[#171B24] hover:text-[#ECEFF4]'
                }`}
              >
                <span>{resolvedClearLabel}</span>
                {!value && <Check className="h-3.5 w-3.5 text-[#E05A47]" aria-hidden="true" />}
              </button>
            )}

            {visibleMatches.length === 0 ? (
              <div className="px-3 py-5 text-center text-xs text-[#8C96A8]">
                {t('picker.notFound')}
              </div>
            ) : (
              visibleMatches.map((ref) => {
                const isSelected = ref.id === value;
                const isMatch =
                  Boolean(preferSubtype) &&
                  (ref.subtype || '').toLowerCase() === preferSubtype!.toLowerCase();
                return (
                  <button
                    key={ref.id}
                    type="button"
                    onClick={() => {
                      onChange(ref.id);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                      isSelected ? 'bg-[#E05A47]/15' : 'hover:bg-[#171B24]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-xs">
                        {isMatch && <span className="text-[#FACC15] text-[10px]">★</span>}
                        <span className="font-mono font-medium text-[#ECEFF4] truncate">
                          {ref.name}
                        </span>
                        {ref.subtype && (
                          <span className="rounded bg-[#1E2433] px-1.5 py-0.5 font-mono text-[10px] text-[#93C5FD] shrink-0">
                            {ref.subtype}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[10px] font-mono text-[#8C96A8] truncate">
                        <span className="truncate">{ref.relativePath}</span>
                        <span>·</span>
                        <span>{ref.nodesCount}n</span>
                        {ref.attackEdgesCount > 0 && (
                          <>
                            <span>·</span>
                            <span>{ref.attackEdgesCount} atk</span>
                          </>
                        )}
                      </div>
                    </div>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#E05A47]" aria-hidden="true" />}
                  </button>
                );
              })
            )}

            {matched.length > visibleMatches.length && (
              <div className="px-3 py-2 text-center text-[10px] text-[#8C96A8] bg-[#101319]">
                Mostrando {visibleMatches.length} de {matched.length} XMLs — digite mais para refinar.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
