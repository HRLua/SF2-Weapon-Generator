import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCode2,
  FolderOpen,
  GitMerge,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { GymnastLibraryState, ReferenceXmlEntry, WeaponItem } from '../types/mod';

interface LibraryPanelProps {
  library: GymnastLibraryState;
  selectedWeapon: WeaponItem | null;
  onImportFolder: (files: FileList) => Promise<void>;
  onImportXmlFiles: (files: FileList) => Promise<void>;
  onUploadSkeletonFile: (file: File) => Promise<void>;
  onClearSkeleton: () => void;
  onClearLibrary: () => void;
  onRemoveReference: (id: string) => void;
  onSetReferenceAsSkeleton: (refEntry: ReferenceXmlEntry) => void;
  onMergeReferenceIntoSelected: (refEntry: ReferenceXmlEntry) => void;
  onCreateWeaponFromReference: (refEntry: ReferenceXmlEntry) => void;
  onDownloadEmbeddedHtml: () => Promise<void>;
}

export const LibraryPanel: React.FC<LibraryPanelProps> = ({
  library,
  selectedWeapon,
  onImportFolder,
  onImportXmlFiles,
  onUploadSkeletonFile,
  onClearSkeleton,
  onClearLibrary,
  onRemoveReference,
  onSetReferenceAsSkeleton,
  onMergeReferenceIntoSelected,
  onCreateWeaponFromReference,
  onDownloadEmbeddedHtml,
}) => {
  const folderInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const skeletonInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  const filteredRefs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return library.references;
    return library.references.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.relativePath.toLowerCase().includes(q) ||
        (r.subtype || '').toLowerCase().includes(q) ||
        r.prefixes.some((p) => p.toLowerCase().includes(q))
    );
  }, [library.references, search]);

  const hasContent = Boolean(library.skeletonXml || library.references.length > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#242936] pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#ECEFF4]">Biblioteca Gymnast</h1>
          <p className="mt-1 text-xs text-[#8C96A8] max-w-2xl leading-relaxed">
            Selecione sua pasta de XMLs do Gymnast uma única vez. O <span className="font-mono text-[#B3BDCE]">skeleton.xml</span> é aplicado automaticamente em todas as armas e as referências ficam salvas aqui no navegador — ou você pode baixar um <span className="font-mono text-[#B3BDCE]">.html</span> portátil já com tudo embutido dentro dele.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-md bg-[#E05A47] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EB6B59] disabled:opacity-50 transition-colors"
          >
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Selecionar Pasta de XMLs
          </button>

          <button
            type="button"
            onClick={() => filesInputRef.current?.click()}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-md border border-[#2E3545] bg-[#1A1F2A] px-3.5 py-2 text-xs font-medium text-[#ECEFF4] hover:border-[#465068] disabled:opacity-50 transition-colors"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Adicionar XML(s)
          </button>

          <button
            type="button"
            onClick={async () => {
              setBusy(true);
              try {
                await onDownloadEmbeddedHtml();
              } finally {
                setBusy(false);
              }
            }}
            disabled={busy || !hasContent}
            className="inline-flex items-center gap-2 rounded-md border border-[#2E3545] bg-[#14171E] px-3.5 py-2 text-xs font-medium text-[#ECEFF4] hover:border-[#465068] disabled:opacity-40 transition-colors"
            title="Baixa uma cópia do Shadow Forge portátil já com o skeleton.xml e todas as referências gravados dentro do próprio arquivo HTML"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Baixar HTML com Biblioteca Embutida
          </button>

          {hasContent && (
            <button
              type="button"
              onClick={onClearLibrary}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2E3545] bg-[#12151C] px-3 py-2 text-xs font-medium text-[#8C96A8] hover:border-[#EF4444]/50 hover:text-[#FCA5A5] transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Limpar
            </button>
          )}
        </div>

        <input
          ref={folderInputRef}
          type="file"
          webkitdirectory=""
          multiple
          className="hidden"
          onChange={async (e) => {
            if (e.target.files?.length) {
              setBusy(true);
              try {
                await onImportFolder(e.target.files);
              } finally {
                setBusy(false);
              }
            }
            e.target.value = '';
          }}
        />
        <input
          ref={filesInputRef}
          type="file"
          accept=".xml,text/xml"
          multiple
          className="hidden"
          onChange={async (e) => {
            if (e.target.files?.length) {
              setBusy(true);
              try {
                await onImportXmlFiles(e.target.files);
              } finally {
                setBusy(false);
              }
            }
            e.target.value = '';
          }}
        />
        <input
          ref={skeletonInputRef}
          type="file"
          accept=".xml,text/xml"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) {
              setBusy(true);
              try {
                await onUploadSkeletonFile(f);
              } finally {
                setBusy(false);
              }
            }
            e.target.value = '';
          }}
        />
      </div>

      {/* Status Cards: Skeleton & References */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-lg border border-[#242936] bg-[#12151C] p-5 flex items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-[#8C96A8]">
              <CheckCircle2
                className={`h-4 w-4 shrink-0 ${library.skeletonXml ? 'text-[#22C55E]' : 'text-[#667085]'}`}
                aria-hidden="true"
              />
              <span>Skeleton Padrão (aplicado automaticamente)</span>
            </div>
            <div className="font-mono text-sm font-semibold text-[#ECEFF4] truncate">
              {library.skeletonName || 'Nenhum skeleton.xml configurado'}
            </div>
            <p className="text-[11px] text-[#8C96A8]">
              {library.skeletonXml
                ? 'Usado automaticamente na prévia 3D e reparo de todas as armas sem precisar carregar de novo.'
                : 'Inclua o skeleton.xml na pasta importada ou selecione-o ao lado.'}
            </p>
          </div>
          <div className="flex flex-col gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => skeletonInputRef.current?.click()}
              className="rounded border border-[#2E3545] bg-[#1A1F2A] px-3 py-1.5 text-xs font-medium text-[#ECEFF4] hover:border-[#465068]"
            >
              {library.skeletonXml ? 'Trocar' : 'Selecionar'}
            </button>
            {library.skeletonXml && (
              <button
                type="button"
                onClick={onClearSkeleton}
                className="rounded border border-[#242936] bg-[#0C0E12] px-3 py-1 text-[11px] text-[#8C96A8] hover:text-[#FCA5A5]"
              >
                Remover
              </button>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[#242936] bg-[#12151C] p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium text-[#8C96A8]">
            <span>Referências Indexadas</span>
            {library.source && (
              <span className="font-mono text-[11px] text-[#B3BDCE]">
                {library.source === 'embedded'
                  ? 'Embutida no HTML'
                  : library.source === 'indexeddb'
                    ? 'Salva no navegador'
                    : 'Pasta carregada'}
              </span>
            )}
          </div>
          <div className="font-display text-2xl font-semibold text-[#ECEFF4] tabular-nums">
            {library.references.length}{' '}
            <span className="text-sm font-normal text-[#8C96A8]">
              XML{library.references.length === 1 ? '' : 's'} de arma
            </span>
          </div>
          <p className="text-[11px] text-[#8C96A8] truncate">
            {library.folderName
              ? `Origem: ${library.folderName}`
              : 'Importe a pasta com seus XMLs vanilla do Gymnast para selecionar direto na aba Modelo 3D.'}
          </p>
        </div>
      </div>

      {/* Reference List */}
      <div className="rounded-lg border border-[#242936] bg-[#12151C] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242936] px-5 py-3.5">
          <div className="text-sm font-semibold text-[#ECEFF4]">
            XMLs de Referência ({filteredRefs.length})
          </div>
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#667085]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar por nome ou subtype..."
              className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] pl-8 pr-3 py-1.5 text-xs text-[#ECEFF4] placeholder-[#667085] focus:border-[#E05A47] focus:outline-none"
            />
          </div>
        </div>

        {library.references.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <FileCode2 className="mx-auto h-9 w-9 text-[#667085]" aria-hidden="true" />
            <div className="text-sm font-medium text-[#ECEFF4]">Nenhum XML de referência salvo ainda</div>
            <p className="mx-auto max-w-md text-xs text-[#8C96A8] leading-relaxed">
              Clique em <strong className="text-[#ECEFF4]">Selecionar Pasta de XMLs</strong> e escolha a pasta onde ficam o <span className="font-mono">skeleton.xml</span> e os modelos vanilla do Gymnast. Eles ficarão salvos para todos os próximos projetos.
            </p>
          </div>
        ) : filteredRefs.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#8C96A8]">
            Nenhuma referência corresponde a "{search}".
          </div>
        ) : (
          <div className="divide-y divide-[#242936] max-h-[500px] overflow-y-auto">
            {filteredRefs.map((refEntry) => (
              <div
                key={refEntry.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-[#171B24] transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#ECEFF4] truncate">
                      {refEntry.name}
                    </span>
                    {refEntry.subtype && (
                      <span className="rounded bg-[#1E2433] px-2 py-0.5 font-mono text-[11px] text-[#93C5FD]">
                        {refEntry.subtype}
                      </span>
                    )}
                    {refEntry.prefixes.length > 0 && (
                      <span className="font-mono text-[11px] text-[#8C96A8]">
                        {refEntry.prefixes.join(', ')}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#8C96A8] font-mono">
                    <span className="truncate max-w-xs">{refEntry.relativePath}</span>
                    <span>·</span>
                    <span>{refEntry.nodesCount} nós</span>
                    <span>·</span>
                    <span>{refEntry.attackEdgesCount} attack edge(s)</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {selectedWeapon && (
                    <button
                      type="button"
                      onClick={() => onMergeReferenceIntoSelected(refEntry)}
                      className="inline-flex items-center gap-1.5 rounded border border-[#E05A47]/50 bg-[#E05A47]/15 px-2.5 py-1.5 text-xs font-medium text-[#FCA5A5] hover:bg-[#E05A47]/25 transition-colors"
                      title={`Mesclar ancoragens deste XML em ${selectedWeapon.name}`}
                    >
                      <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />
                      Mesclar em {selectedWeapon.name}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onCreateWeaponFromReference(refEntry)}
                    className="inline-flex items-center gap-1 rounded border border-[#2E3545] bg-[#1A1F2A] px-2.5 py-1.5 text-xs font-medium text-[#ECEFF4] hover:border-[#465068] transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Criar arma
                  </button>

                  <button
                    type="button"
                    onClick={() => onSetReferenceAsSkeleton(refEntry)}
                    className="rounded border border-[#242936] bg-[#0C0E12] px-2.5 py-1.5 text-[11px] text-[#8C96A8] hover:text-white transition-colors"
                    title="Definir este arquivo como skeleton.xml padrão"
                  >
                    Usar como Skeleton
                  </button>

                  <button
                    type="button"
                    onClick={() => onRemoveReference(refEntry.id)}
                    aria-label={`Remover ${refEntry.name} da biblioteca`}
                    className="rounded p-1.5 text-[#8C96A8] hover:bg-[#2A2024] hover:text-[#EF4444] transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
