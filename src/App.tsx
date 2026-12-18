import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ShieldAlert, X } from 'lucide-react';
import type {
  DiagnosticIssue,
  GymnastLibraryState,
  ModConfig,
  ParsedModelData,
  ReferenceXmlEntry,
  WeaponItem,
  WorkspaceTab,
} from './types/mod';
import {
  diagnoseProject,
  mergeReferenceIntoBaseXml,
  parseModelData,
  repairWeaponXml,
  safeXmlDoc,
} from './lib/eclipseXml';
import { detectSubtypeFromXml, weaponIdFromName } from './lib/subtypes';
import { buildModZipBlob, parseImportedModEntries, unzipToMap } from './lib/zipUtils';
import {
  buildEmbeddedPortableHtml,
  classifyLibraryXmlFiles,
  clearLibraryIndexedDb,
  EMPTY_LIBRARY,
  isLikelySkeletonXml,
  loadLibraryFromIndexedDb,
  readEmbeddedLibrary,
  saveLibraryToIndexedDb,
} from './lib/libraryStorage';
import { TopBar, WorkspaceTabs } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { WeaponShopEditor } from './components/WeaponShopEditor';
import { ModelViewport3D } from './components/ModelViewport3D';
import { ObjConverterPanel } from './components/ObjConverterPanel';
import { LibraryPanel } from './components/LibraryPanel';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { FilesPreviewPanel } from './components/FilesPreviewPanel';
import { useI18n } from './lib/i18n';

const INITIAL_CONFIG: ModConfig = {
  id: 'creator.custom_weapons',
  name: 'Custom Weapons',
  version: '1.0.0',
  authors: 'Modder',
  description: 'Adiciona novas armas customizadas ao Shadow Fight 2: Project Eclipse.',
  includeCoreDependency: true,
  coreVersionRange: '>=2.0 <3.0',
  assetTextureHasPngExt: true,
  modIconBlob: null,
  modIconDataUrl: null,
  tomlOriginal: '',
  weaponDocExtras: {},
  weaponJsonPath: 'weapons/weapons.json',
  weaponJsonPaths: [],
  loadedMod: false,
};

export default function App() {
  const { lang } = useI18n();
  const L = (pt: string, en: string, ru: string) => (lang === 'en' ? en : lang === 'ru' ? ru : pt);
  const [config, setConfig] = useState<ModConfig>(INITIAL_CONFIG);
  const [weapons, setWeapons] = useState<WeaponItem[]>([]);
  const [baseFiles, setBaseFiles] = useState<Map<string, Uint8Array>>(() => new Map());
  const [selectedWeaponId, setSelectedWeaponId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('weapons');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [library, setLibrary] = useState<GymnastLibraryState>(() => readEmbeddedLibrary() || EMPTY_LIBRARY);

  useEffect(() => {
    let active = true;
    (async () => {
      const embedded = readEmbeddedLibrary();
      const saved = await loadLibraryFromIndexedDb();
      if (!active) return;
      if (saved && (!embedded || !embedded.updatedAt || !saved.updatedAt || saved.updatedAt >= embedded.updatedAt)) {
        setLibrary(saved);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const persistLibrary = (next: GymnastLibraryState) => {
    setLibrary(next);
    void saveLibraryToIndexedDb(next);
  };

  const selectedWeapon = useMemo(
    () => weapons.find((w) => w.id === selectedWeaponId) || null,
    [weapons, selectedWeaponId]
  );

  const weaponsWithEffectiveSkeleton = useMemo(() => {
    if (!library.skeletonXml) return weapons;
    return weapons.map((w) =>
      w.dependenciesXml ? w : { ...w, dependenciesXml: library.skeletonXml || undefined }
    );
  }, [weapons, library.skeletonXml]);

  const parsedModelsById = useMemo(() => {
    const map = new Map<string, ParsedModelData>();
    for (const w of weaponsWithEffectiveSkeleton) {
      if (w.xmlContent.trim()) {
        map.set(w.id, parseModelData(w.xmlContent, w.dependenciesXml));
      }
    }
    return map;
  }, [weaponsWithEffectiveSkeleton]);

  const issues = useMemo(
    () => diagnoseProject(config, weaponsWithEffectiveSkeleton, lang),
    [config, weaponsWithEffectiveSkeleton, lang]
  );

  const weaponIssueCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const issue of issues) {
      if (issue.weaponId && issue.severity !== 'info') {
        counts[issue.weaponId] = (counts[issue.weaponId] || 0) + 1;
      }
    }
    return counts;
  }, [issues]);

  const handleUpdateConfig = (patch: Partial<ModConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleCreateWeapon = () => {
    let idx = weapons.length + 1;
    let id = `custom_weapon_${idx}`;
    while (weapons.some((w) => w.id === id)) {
      idx++;
      id = `custom_weapon_${idx}`;
    }
    const newWeapon: WeaponItem = {
      id,
      name: `Custom Weapon ${idx}`,
      subtype: 'Katana',
      tacticSubtype: null,
      level: 1,
      price: 100,
      currency: 'coins',
      damage: null,
      xmlContent: '',
      iconDataUrl: null,
      iconBlob: null,
      sourceEntry: {},
      modelPath: `models/${id}`,
      xmlPath: `assets/models/${id}.xml`,
      requiresXml: true,
      spriteRef: null,
      iconAssetPath: null,
      texturePath: null,
    };
    setWeapons((prev) => [...prev, newWeapon]);
    setSelectedWeaponId(id);
    setActiveTab('weapons');
  };

  const handleUpdateSelectedWeapon = (updated: WeaponItem) => {
    setWeapons((prev) => prev.map((w) => (w.id === selectedWeaponId ? updated : w)));
    if (updated.id !== selectedWeaponId) {
      setSelectedWeaponId(updated.id);
    }
  };

  const handleDeleteWeapon = (id: string) => {
    setWeapons((prev) => {
      const next = prev.filter((w) => w.id !== id);
      if (selectedWeaponId === id) {
        setSelectedWeaponId(next[0]?.id || null);
      }
      return next;
    });
  };

  const handleImportZip = async (file: File) => {
    try {
      const rawEntries = await unzipToMap(file);
      const imported = await parseImportedModEntries(rawEntries, file.name);
      setConfig(imported.config);
      setWeapons(imported.weapons);
      setBaseFiles(imported.baseFiles);
      setSelectedWeaponId(imported.weapons[0]?.id || null);
      setNotice({
        type: 'success',
        text: L(
          `Mod "${imported.config.name}" importado com ${imported.weapons.length} arma(s).`,
          `Mod "${imported.config.name}" imported with ${imported.weapons.length} weapon(s).`,
          `Мод «${imported.config.name}» импортирован (оружия: ${imported.weapons.length}).`
        ),
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: L(
          `Falha ao importar ZIP: ${(err as Error).message}`,
          `Failed to import ZIP: ${(err as Error).message}`,
          `Ошибка импорта ZIP: ${(err as Error).message}`
        ),
      });
    }
  };

  const handleImportFolder = async (files: FileList) => {
    try {
      const entries = new Map<string, Uint8Array>();
      for (const f of Array.from(files)) {
        const path = f.webkitRelativePath || f.name;
        entries.set(path, new Uint8Array(await f.arrayBuffer()));
      }
      const folderName = files[0]?.webkitRelativePath?.split('/')[0] || 'Pasta do Mod';
      const imported = await parseImportedModEntries(entries, folderName);
      setConfig(imported.config);
      setWeapons(imported.weapons);
      setBaseFiles(imported.baseFiles);
      setSelectedWeaponId(imported.weapons[0]?.id || null);
      setNotice({
        type: 'success',
        text: L(
          `Pasta "${folderName}" importada com ${imported.weapons.length} arma(s).`,
          `Folder "${folderName}" imported with ${imported.weapons.length} weapon(s).`,
          `Папка «${folderName}» импортирована (оружия: ${imported.weapons.length}).`
        ),
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: L(
          `Falha ao ler pasta: ${(err as Error).message}`,
          `Failed to read folder: ${(err as Error).message}`,
          `Ошибка чтения папки: ${(err as Error).message}`
        ),
      });
    }
  };

  const handleImportStandaloneXml = async (file: File) => {
    try {
      const xml = await file.text();
      const check = safeXmlDoc(xml);
      if (!check.ok) {
        setNotice({ type: 'error', text: check.error });
        return;
      }
      const stem = file.name.replace(/\.xml$/i, '');
      const baseId = weaponIdFromName(stem) || 'custom_weapon';
      let id = baseId;
      let i = 2;
      while (weapons.some((w) => w.id === id)) {
        id = `${baseId}_${i++}`;
      }
      const niceName = stem
        .replace(/[_-]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
      const detectedSubtype = detectSubtypeFromXml(xml) || 'Knives';

      const created: WeaponItem = {
        id,
        name: niceName || id,
        subtype: detectedSubtype,
        tacticSubtype: null,
        level: 1,
        price: 100,
        currency: 'coins',
        damage: null,
        xmlContent: xml,
        iconDataUrl: null,
        iconBlob: null,
        sourceEntry: {},
        modelPath: `models/${id}`,
        xmlPath: `assets/models/${id}.xml`,
        requiresXml: true,
        spriteRef: null,
        iconAssetPath: null,
        texturePath: null,
      };
      setWeapons((prev) => [...prev, created]);
      setSelectedWeaponId(id);
      setActiveTab('model3d');
      setNotice({
        type: 'success',
        text: L(
          `XML "${file.name}" carregado como "${created.name}". Revise o diagnóstico para reparar automaticamente se necessário.`,
          `XML "${file.name}" loaded as "${created.name}". Check Diagnostics to auto-repair if needed.`,
          `XML «${file.name}» загружен как «${created.name}». Проверьте Диагностику для автоисправления.`
        ),
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: L(
          `Erro ao ler XML: ${(err as Error).message}`,
          `Error reading XML: ${(err as Error).message}`,
          `Ошибка чтения XML: ${(err as Error).message}`
        ),
      });
    }
  };

  const handleFixIssue = (issue: DiagnosticIssue) => {
    if (issue.fixAction === 'add-core-dep') {
      setConfig((prev) => ({ ...prev, includeCoreDependency: true }));
      setNotice({
        type: 'success',
        text: L(
          'Dependência "core" adicionada ao mod.toml.',
          'Added "core" dependency to mod.toml.',
          'Зависимость "core" добавлена в mod.toml.'
        ),
      });
      return;
    }
    if (issue.fixAction === 'fix-asset-ext') {
      setConfig((prev) => ({ ...prev, assetTextureHasPngExt: true }));
      setNotice({
        type: 'success',
        text: L(
          'Extensão .png ativada nos arquivos .asset.',
          'Enabled .png extension in .asset files.',
          'Расширение .png включено в файлах .asset.'
        ),
      });
      return;
    }
    if (issue.fixAction === 'repair-xml' && issue.weaponId) {
      setWeapons((prev) =>
        prev.map((w) => {
          if (w.id !== issue.weaponId || !w.xmlContent.trim()) return w;
          try {
            const repaired = repairWeaponXml(w.xmlContent, {
              doubleSided: true,
              enrichCustomAttackEdges: true,
              dependenciesXml: w.dependenciesXml || library.skeletonXml || undefined,
            });
            return { ...w, xmlContent: repaired.xml };
          } catch {
            return w;
          }
        })
      );
      setNotice({
        type: 'success',
        text: L(
          `XML de "${issue.weaponName || issue.weaponId}" reparado.`,
          `Repaired XML for "${issue.weaponName || issue.weaponId}".`,
          `XML для «${issue.weaponName || issue.weaponId}» исправлен.`
        ),
      });
    }
  };

  const handleFixAll = () => {
    let repairedCount = 0;
    setConfig((prev) => ({
      ...prev,
      includeCoreDependency: true,
      assetTextureHasPngExt: true,
    }));
    setWeapons((prev) =>
      prev.map((w) => {
        if (!w.xmlContent.trim()) return w;
        try {
          const res = repairWeaponXml(w.xmlContent, {
            doubleSided: true,
            enrichCustomAttackEdges: true,
            dependenciesXml: w.dependenciesXml || library.skeletonXml || undefined,
          });
          repairedCount++;
          return { ...w, xmlContent: res.xml };
        } catch {
          return w;
        }
      })
    );
    setNotice({
      type: 'success',
      text: L(
        `Correções aplicadas ao mod.toml, sprites e ${repairedCount} modelo(s) XML.`,
        `Fixes applied to mod.toml, sprites, and ${repairedCount} XML model(s).`,
        `Исправления применены к mod.toml, спрайтам и ${repairedCount} XML моделям.`
      ),
    });
  };

  const handleImportLibraryFolder = async (files: FileList) => {
    try {
      const xmlItems: { name: string; relativePath: string; content: string }[] = [];
      for (const f of Array.from(files)) {
        if (!/\.xml$/i.test(f.name)) continue;
        xmlItems.push({
          name: f.name,
          relativePath: f.webkitRelativePath || f.name,
          content: await f.text(),
        });
      }
      const folderName = files[0]?.webkitRelativePath?.split('/')[0] || 'Pasta Gymnast';
      const parsed = classifyLibraryXmlFiles(xmlItems);
      if (!parsed.skeletonXml && parsed.references.length === 0) {
        setNotice({
          type: 'error',
          text: L(
            'Nenhum XML válido do Gymnast encontrado nessa pasta.',
            'No valid Gymnast XML found in that folder.',
            'В этой папке не найдено подходящих XML Gymnast.'
          ),
        });
        return;
      }
      const next: GymnastLibraryState = {
        folderName,
        skeletonName: parsed.skeletonName || library.skeletonName,
        skeletonXml: parsed.skeletonXml || library.skeletonXml,
        references: parsed.references.length > 0 ? parsed.references : library.references,
        updatedAt: new Date().toISOString(),
        source: 'folder',
      };
      persistLibrary(next);
      setNotice({
        type: 'success',
        text: L(
          `Pasta "${folderName}" carregada e salva: ${parsed.references.length} referência(s)${
            parsed.skeletonName ? ` + skeleton (${parsed.skeletonName})` : ''
          }.`,
          `Folder "${folderName}" loaded & saved: ${parsed.references.length} reference(s)${
            parsed.skeletonName ? ` + skeleton (${parsed.skeletonName})` : ''
          }.`,
          `Папка «${folderName}» загружена: эталонов ${parsed.references.length}${
            parsed.skeletonName ? ` + скелет (${parsed.skeletonName})` : ''
          }.`
        ),
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: L(
          `Falha ao ler pasta de XMLs: ${(err as Error).message}`,
          `Failed to read XML folder: ${(err as Error).message}`,
          `Ошибка чтения папки XML: ${(err as Error).message}`
        ),
      });
    }
  };

  const handleImportLibraryFiles = async (files: FileList) => {
    try {
      const xmlItems: { name: string; relativePath: string; content: string }[] = [];
      for (const f of Array.from(files)) {
        if (!/\.xml$/i.test(f.name)) continue;
        xmlItems.push({
          name: f.name,
          relativePath: f.name,
          content: await f.text(),
        });
      }
      const parsed = classifyLibraryXmlFiles(xmlItems);
      const mergedMap = new Map(library.references.map((r) => [r.id, r]));
      for (const r of parsed.references) {
        mergedMap.set(r.id, r);
      }
      const next: GymnastLibraryState = {
        folderName: library.folderName || 'XML Files',
        skeletonName: parsed.skeletonName || library.skeletonName,
        skeletonXml: parsed.skeletonXml || library.skeletonXml,
        references: Array.from(mergedMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
        updatedAt: new Date().toISOString(),
        source: 'folder',
      };
      persistLibrary(next);
      setNotice({
        type: 'success',
        text: L(
          `${parsed.references.length} referência(s) adicionada(s)${
            parsed.skeletonName ? ` e skeleton "${parsed.skeletonName}" atualizado` : ''
          }.`,
          `Added ${parsed.references.length} reference(s)${
            parsed.skeletonName ? ` and updated skeleton "${parsed.skeletonName}"` : ''
          }.`,
          `Добавлено эталонов: ${parsed.references.length}${
            parsed.skeletonName ? `, скелет «${parsed.skeletonName}» обновлён` : ''
          }.`
        ),
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: L(
          `Falha ao importar XML(s): ${(err as Error).message}`,
          `Failed to import XML(s): ${(err as Error).message}`,
          `Ошибка импорта XML: ${(err as Error).message}`
        ),
      });
    }
  };

  const handleUploadLibrarySkeleton = async (file: File) => {
    try {
      const txt = await file.text();
      const check = safeXmlDoc(txt);
      if (!check.ok) {
        setNotice({ type: 'error', text: check.error });
        return;
      }
      persistLibrary({
        ...library,
        skeletonName: file.name,
        skeletonXml: txt,
        updatedAt: new Date().toISOString(),
        source: 'folder',
      });
      setNotice({
        type: 'success',
        text: L(
          `Skeleton padrão "${file.name}" salvo na biblioteca.`,
          `Default skeleton "${file.name}" saved to Library.`,
          `Стандартный скелет «${file.name}» сохранён в библиотеку.`
        ),
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: L(
          `Erro ao ler skeleton: ${(err as Error).message}`,
          `Error reading skeleton: ${(err as Error).message}`,
          `Ошибка чтения skeleton: ${(err as Error).message}`
        ),
      });
    }
  };

  const handleClearLibrarySkeleton = () => {
    persistLibrary({
      ...library,
      skeletonName: null,
      skeletonXml: null,
      updatedAt: new Date().toISOString(),
    });
    setNotice({
      type: 'success',
      text: L(
        'Skeleton padrão removido da biblioteca.',
        'Default skeleton removed from Library.',
        'Стандартный скелет удалён из библиотеки.'
      ),
    });
  };

  const handleClearLibrary = () => {
    setLibrary(EMPTY_LIBRARY);
    void clearLibraryIndexedDb();
    setNotice({
      type: 'success',
      text: L(
        'Biblioteca Gymnast limpa.',
        'Gymnast Library cleared.',
        'Библиотека Gymnast очищена.'
      ),
    });
  };

  const handleRemoveLibraryReference = (id: string) => {
    persistLibrary({
      ...library,
      references: library.references.filter((r) => r.id !== id),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSetReferenceAsSkeleton = (refEntry: ReferenceXmlEntry) => {
    persistLibrary({
      ...library,
      skeletonName: refEntry.relativePath || refEntry.name,
      skeletonXml: refEntry.xmlContent,
      references: isLikelySkeletonXml(refEntry.name, refEntry.xmlContent)
        ? library.references.filter((r) => r.id !== refEntry.id)
        : library.references,
      updatedAt: new Date().toISOString(),
    });
    setNotice({
      type: 'success',
      text: L(
        `"${refEntry.name}" definido como skeleton padrão.`,
        `"${refEntry.name}" set as default skeleton.`,
        `«${refEntry.name}» назначен стандартным скелетом.`
      ),
    });
  };

  const handleMergeReferenceFromLibrary = (refEntry: ReferenceXmlEntry) => {
    if (!selectedWeapon) return;
    if (!selectedWeapon.xmlContent.trim()) {
      setNotice({
        type: 'error',
        text: L(
          'A arma selecionada ainda não tem um XML base.',
          'The selected weapon does not have a base XML yet.',
          'У выбранного оружия ещё нет базового XML.'
        ),
      });
      return;
    }
    try {
      const merged = mergeReferenceIntoBaseXml(selectedWeapon.xmlContent, refEntry.xmlContent, true);
      const detected = refEntry.subtype || detectSubtypeFromXml(refEntry.xmlContent);
      handleUpdateSelectedWeapon({
        ...selectedWeapon,
        xmlContent: merged,
        referenceXml: refEntry.xmlContent,
        subtype: detected || selectedWeapon.subtype,
      });
      setActiveTab('model3d');
      setNotice({
        type: 'success',
        text: L(
          `Referência "${refEntry.name}" mesclada em "${selectedWeapon.name}".`,
          `Reference "${refEntry.name}" merged into "${selectedWeapon.name}".`,
          `Эталон «${refEntry.name}» объединён с «${selectedWeapon.name}».`
        ),
      });
    } catch (err) {
      setNotice({ type: 'error', text: (err as Error).message });
    }
  };

  const handleCreateWeaponFromReference = (refEntry: ReferenceXmlEntry) => {
    const baseId = weaponIdFromName(refEntry.name) || 'custom_weapon';
    let id = baseId;
    let i = 2;
    while (weapons.some((w) => w.id === id)) {
      id = `${baseId}_${i++}`;
    }
    const niceName = refEntry.name.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const created: WeaponItem = {
      id,
      name: niceName || id,
      subtype: refEntry.subtype || detectSubtypeFromXml(refEntry.xmlContent) || 'Knives',
      tacticSubtype: null,
      level: 1,
      price: 100,
      currency: 'coins',
      damage: null,
      xmlContent: refEntry.xmlContent,
      iconDataUrl: null,
      iconBlob: null,
      sourceEntry: {},
      modelPath: `models/${id}`,
      xmlPath: `assets/models/${id}.xml`,
      requiresXml: true,
      spriteRef: null,
      iconAssetPath: null,
      texturePath: null,
    };
    setWeapons((prev) => [...prev, created]);
    setSelectedWeaponId(id);
    setActiveTab('model3d');
    setNotice({
      type: 'success',
      text: L(
        `Arma "${created.name}" criada a partir da biblioteca.`,
        `Weapon "${created.name}" created from Library.`,
        `Оружие «${created.name}» создано из библиотеки.`
      ),
    });
  };

  const handleDownloadEmbeddedHtml = async () => {
    try {
      const html = await buildEmbeddedPortableHtml(library);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'shadow_forge_com_biblioteca.html';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice({
        type: 'success',
        text: L(
          'HTML portátil exportado já com seu skeleton e biblioteca de referências embutidos.',
          'Portable HTML exported with your skeleton and reference library embedded.',
          'Портативный HTML экспортирован со встроенным скелетом и библиотекой эталонов.'
        ),
      });
    } catch (err) {
      setNotice({ type: 'error', text: (err as Error).message });
    }
  };

  const handleApplyConvertedXmlToSelected = (xml: string, _modelId: string) => {
    if (!selectedWeapon) return;
    handleUpdateSelectedWeapon({
      ...selectedWeapon,
      xmlContent: xml,
      dependenciesXml: selectedWeapon.dependenciesXml || library.skeletonXml || undefined,
    });
    setActiveTab('model3d');
    setNotice({
      type: 'success',
      text: L(
        `Modelo OBJ convertido e aplicado em "${selectedWeapon.name}".`,
        `OBJ model converted and applied to "${selectedWeapon.name}".`,
        `OBJ модель конвертирована и применена к «${selectedWeapon.name}».`
      ),
    });
  };

  const handleCreateWeaponFromConvertedXml = (
    xml: string,
    modelId: string,
    subtype: string | null
  ) => {
    const baseId = weaponIdFromName(modelId) || 'custom_weapon';
    let id = baseId;
    let i = 2;
    while (weapons.some((w) => w.id === id)) {
      id = `${baseId}_${i++}`;
    }
    const niceName = modelId.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const detectedSubtype = subtype || detectSubtypeFromXml(xml) || 'Katana';
    const created: WeaponItem = {
      id,
      name: niceName || id,
      subtype: detectedSubtype,
      tacticSubtype: null,
      level: 1,
      price: 100,
      currency: 'coins',
      damage: null,
      xmlContent: xml,
      dependenciesXml: library.skeletonXml || undefined,
      iconDataUrl: null,
      iconBlob: null,
      sourceEntry: {},
      modelPath: `models/${id}`,
      xmlPath: `assets/models/${id}.xml`,
      requiresXml: true,
      spriteRef: null,
      iconAssetPath: null,
      texturePath: null,
    };
    setWeapons((prev) => [...prev, created]);
    setSelectedWeaponId(id);
    setActiveTab('model3d');
    setNotice({
      type: 'success',
      text: L(
        `Arma "${created.name}" criada a partir do OBJ e aberta no Editor 3D.`,
        `Weapon "${created.name}" created from OBJ and opened in the 3D Editor.`,
        `Оружие «${created.name}» создано из OBJ и открыто в 3D-редакторе.`
      ),
    });
  };

  const handleSaveExtraModelToZip = (modelPath: string, xml: string) => {
    const normalizedPath = modelPath.replace(/^\/+/, '');
    const bytes = new TextEncoder().encode(xml);
    setBaseFiles((prev) => {
      const next = new Map(prev);
      next.set(normalizedPath, bytes);
      return next;
    });
    setNotice({
      type: 'success',
      text: L(
        `Modelo salvo em "${normalizedPath}" para inclusão automática ao exportar o .ZIP.`,
        `Model saved to "${normalizedPath}" for automatic inclusion on .ZIP export.`,
        `Модель сохранена в «${normalizedPath}» и будет добавлена в .ZIP при экспорте.`
      ),
    });
  };

  const handleExportZip = async () => {
    const blockingErrors = issues.filter((i) => i.severity === 'error');
    if (blockingErrors.length > 0) {
      setActiveTab('diagnostics');
      setNotice({
        type: 'error',
        text: L(
          `Existem ${blockingErrors.length} erro(s) crítico(s) que impedem o mod de funcionar no jogo. Corrija-os abaixo antes de exportar.`,
          `${blockingErrors.length} critical error(s) will prevent the mod from working in-game. Fix them below before exporting.`,
          `Обнаружено критических ошибок: ${blockingErrors.length}. Исправьте их ниже перед экспортом.`
        ),
      });
      return;
    }
    try {
      const blob = await buildModZipBlob(config, weapons, baseFiles);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${config.id.trim() || 'eclipse_mod'}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice({
        type: 'success',
        text: L(
          `Pacote "${config.id.trim() || 'eclipse_mod'}.zip" exportado com sucesso.`,
          `Package "${config.id.trim() || 'eclipse_mod'}.zip" exported successfully.`,
          `Пакет «${config.id.trim() || 'eclipse_mod'}.zip» успешно экспортирован.`
        ),
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: L(
          `Falha ao gerar ZIP: ${(err as Error).message}`,
          `Failed to build ZIP: ${(err as Error).message}`,
          `Ошибка создания ZIP: ${(err as Error).message}`
        ),
      });
    }
  };

  const actionableIssueCount = issues.filter((i) => i.severity !== 'info').length;

  return (
    <div id="top" className="min-h-screen flex flex-col bg-[#0C0E12] text-[#ECEFF4]">
      <TopBar
        onSelectHome={() => setActiveTab('weapons')}
        onExportZip={handleExportZip}
      />

      <WorkspaceTabs
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        issueCount={actionableIssueCount}
        libraryCount={library.references.length}
      />

      <div className="flex-1 flex flex-col lg:flex-row mx-auto w-full max-w-[1600px]">
        <Sidebar
          config={config}
          weapons={weapons}
          selectedWeaponId={selectedWeaponId}
          weaponIssueCounts={weaponIssueCounts}
          onUpdateConfig={handleUpdateConfig}
          onSelectWeapon={(id) => setSelectedWeaponId(id)}
          onAddNewWeapon={handleCreateWeapon}
          onDeleteWeapon={handleDeleteWeapon}
          onImportZip={handleImportZip}
          onImportFolder={handleImportFolder}
          onImportStandaloneXml={handleImportStandaloneXml}
        />

        <main className="flex-1 min-w-0 p-6 lg:p-8 space-y-6">
          {notice && (
            <div
              className={`flex items-center justify-between gap-3 rounded-md border px-4 py-3 text-xs ${
                notice.type === 'success'
                  ? 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#86EFAC]'
                  : 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#FCA5A5]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {notice.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{notice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Fechar aviso"
                className="rounded p-1 hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {activeTab === 'weapons' && (
            <WeaponShopEditor
              weapon={selectedWeapon}
              parsedModel={selectedWeapon ? parsedModelsById.get(selectedWeapon.id) || null : null}
              onChangeWeapon={handleUpdateSelectedWeapon}
              onGoToModel3D={() => setActiveTab('model3d')}
              onCreateWeapon={handleCreateWeapon}
            />
          )}

          {activeTab === 'converter' && (
            <ObjConverterPanel
              library={library}
              selectedWeapon={selectedWeapon}
              onApplyXmlToSelected={handleApplyConvertedXmlToSelected}
              onCreateWeaponFromXml={handleCreateWeaponFromConvertedXml}
              onSaveExtraModelToZip={handleSaveExtraModelToZip}
              onOpenLibrary={() => setActiveTab('library')}
            />
          )}

          {activeTab === 'model3d' && (
            <ModelViewport3D
              weapon={selectedWeapon}
              parsedModel={selectedWeapon ? parsedModelsById.get(selectedWeapon.id) || null : null}
              library={library}
              onChangeWeapon={handleUpdateSelectedWeapon}
              onCreateFromXml={handleImportStandaloneXml}
              onOpenLibrary={() => setActiveTab('library')}
            />
          )}

          {activeTab === 'library' && (
            <LibraryPanel
              library={library}
              selectedWeapon={selectedWeapon}
              onImportFolder={handleImportLibraryFolder}
              onImportXmlFiles={handleImportLibraryFiles}
              onUploadSkeletonFile={handleUploadLibrarySkeleton}
              onClearSkeleton={handleClearLibrarySkeleton}
              onClearLibrary={handleClearLibrary}
              onRemoveReference={handleRemoveLibraryReference}
              onSetReferenceAsSkeleton={handleSetReferenceAsSkeleton}
              onMergeReferenceIntoSelected={handleMergeReferenceFromLibrary}
              onCreateWeaponFromReference={handleCreateWeaponFromReference}
              onDownloadEmbeddedHtml={handleDownloadEmbeddedHtml}
            />
          )}

          {activeTab === 'diagnostics' && (
            <DiagnosticsPanel
              issues={issues}
              weaponCount={weapons.length}
              onFixAll={handleFixAll}
              onFixIssue={handleFixIssue}
              onNavigateToWeapon={(id, tab) => {
                setSelectedWeaponId(id);
                setActiveTab(tab);
              }}
            />
          )}

          {activeTab === 'files' && (
            <FilesPreviewPanel
              config={config}
              weapons={weapons}
              selectedWeapon={selectedWeapon}
              onUpdateConfig={handleUpdateConfig}
            />
          )}
        </main>
      </div>
    </div>
  );
}
