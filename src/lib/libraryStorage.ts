import type { GymnastLibraryState, ReferenceXmlEntry } from '../types/mod';
import { directChildByTag, parseModelData, safeXmlDoc } from './eclipseXml';
import { detectSubtypeFromXml, normalizeSubtype } from './subtypes';

const DB_NAME = 'shadow_forge_library_db';
const DB_VERSION = 1;
const STORE_NAME = 'library';
const LIBRARY_KEY = 'gymnast_library_v1';
const EMBEDDED_SCRIPT_ID = 'shadow-forge-embedded-library';

export const EMPTY_LIBRARY: GymnastLibraryState = {
  folderName: null,
  skeletonName: null,
  skeletonXml: null,
  references: [],
  updatedAt: null,
  source: null,
};

function openLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste navegador.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Falha ao abrir IndexedDB.'));
  });
}

export async function loadLibraryFromIndexedDb(): Promise<GymnastLibraryState | null> {
  try {
    const db = await openLibraryDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(LIBRARY_KEY);
      req.onsuccess = () => {
        const val = req.result as GymnastLibraryState | undefined;
        if (val && (val.skeletonXml || (Array.isArray(val.references) && val.references.length > 0))) {
          resolve({ ...EMPTY_LIBRARY, ...val, source: 'indexeddb' });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveLibraryToIndexedDb(library: GymnastLibraryState): Promise<boolean> {
  try {
    const db = await openLibraryDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const payload: GymnastLibraryState = {
        ...library,
        updatedAt: library.updatedAt || new Date().toISOString(),
      };
      const req = store.put(payload, LIBRARY_KEY);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function clearLibraryIndexedDb(): Promise<void> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(LIBRARY_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore cleanup errors
  }
}

export function readEmbeddedLibrary(): GymnastLibraryState | null {
  if (typeof document === 'undefined') return null;
  const el = document.getElementById(EMBEDDED_SCRIPT_ID);
  if (!el || !el.textContent?.trim()) return null;
  try {
    const parsed = JSON.parse(el.textContent) as Partial<GymnastLibraryState>;
    if (!parsed.skeletonXml && (!Array.isArray(parsed.references) || !parsed.references.length)) {
      return null;
    }
    return {
      ...EMPTY_LIBRARY,
      ...parsed,
      references: Array.isArray(parsed.references) ? parsed.references : [],
      source: 'embedded',
    };
  } catch {
    return null;
  }
}

export function isLikelySkeletonXml(fileName: string, xmlContent: string): boolean {
  const parsed = safeXmlDoc(xmlContent);
  if (!parsed.ok) return false;
  const nodesRoot = directChildByTag(parsed.doc, 'Nodes');
  if (!nodesRoot) return false;
  const nodeChildren = Array.from(nodesRoot.children);
  const hasWeaponNodes = nodeChildren.some((el) => /^Weapon-Node/i.test(el.tagName));
  const hasBodyBones = nodeChildren.some((el) => /^(Body|Head|Arm|Leg|Hand|Torso|Spine)/i.test(el.tagName));
  const figuresRoot = directChildByTag(parsed.doc, 'Figures');
  const triangleCount = figuresRoot
    ? Array.from(figuresRoot.children).filter(
        (el) => /Triangle/i.test(el.tagName) || (el.getAttribute('Type') || '').toLowerCase() === 'triangle'
      ).length
    : 0;

  if (/skeleton|dependencies/i.test(fileName) && (hasWeaponNodes || hasBodyBones || nodeChildren.length > 0)) {
    return triangleCount === 0;
  }
  return (hasWeaponNodes || hasBodyBones) && triangleCount === 0 && !/WEAPON_[A-Z0-9_]+-Edge/i.test(xmlContent);
}

export function buildReferenceEntry(
  name: string,
  relativePath: string,
  xmlContent: string
): ReferenceXmlEntry | null {
  const parsed = safeXmlDoc(xmlContent);
  if (!parsed.ok) return null;
  const nodesRoot = directChildByTag(parsed.doc, 'Nodes');
  const edgesRoot = directChildByTag(parsed.doc, 'Edges');
  if (!nodesRoot || !edgesRoot) return null;

  const model = parseModelData(xmlContent);
  const stem = name.replace(/\.xml$/i, '');
  const detectedSubtype =
    detectSubtypeFromXml(xmlContent) ||
    normalizeSubtype(stem.replace(/^weapon[_\s-]*/i, '')) ||
    null;

  const idBase = (relativePath || name)
    .toLowerCase()
    .replace(/\.xml$/i, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  return {
    id: idBase || `ref_${Math.random().toString(36).slice(2, 8)}`,
    name: stem,
    relativePath: relativePath || name,
    subtype: detectedSubtype,
    prefixes: model.detectedWeaponPrefixes,
    attackEdgesCount: model.edges.filter((e) => e.attack).length,
    nodesCount: nodesRoot.children.length,
    xmlContent,
  };
}

export function classifyLibraryXmlFiles(
  files: { name: string; relativePath: string; content: string }[]
): {
  skeletonName: string | null;
  skeletonXml: string | null;
  references: ReferenceXmlEntry[];
  skippedCount: number;
} {
  let skeletonName: string | null = null;
  let skeletonXml: string | null = null;
  let skeletonPriority = -1;
  const references: ReferenceXmlEntry[] = [];
  let skippedCount = 0;

  for (const file of files) {
    if (!/\.xml$/i.test(file.name)) continue;
    if (isLikelySkeletonXml(file.name, file.content)) {
      const exactSkeleton = /^skeleton\.xml$/i.test(file.name) ? 2 : /skeleton/i.test(file.name) ? 1 : 0;
      if (exactSkeleton >= skeletonPriority) {
        skeletonPriority = exactSkeleton;
        skeletonName = file.relativePath || file.name;
        skeletonXml = file.content;
      }
      continue;
    }

    const ref = buildReferenceEntry(file.name, file.relativePath, file.content);
    if (ref) {
      references.push(ref);
    } else {
      skippedCount++;
    }
  }

  references.sort((a, b) => {
    const subA = (a.subtype || 'zzz').toLowerCase();
    const subB = (b.subtype || 'zzz').toLowerCase();
    if (subA !== subB) return subA.localeCompare(subB);
    return a.name.localeCompare(b.name);
  });

  return { skeletonName, skeletonXml, references, skippedCount };
}

export async function buildEmbeddedPortableHtml(library: GymnastLibraryState): Promise<string> {
  let templateHtml: string | null = null;

  if (typeof window !== 'undefined' && window.location.protocol !== 'file:') {
    try {
      const res = await fetch('/shadow_forge_portable.html', { cache: 'no-store' });
      if (res.ok) {
        const txt = await res.text();
        if (txt.includes('id="root"') && !txt.includes('/src/main.tsx')) {
          templateHtml = txt;
        }
      }
    } catch {
      // fallback to captured runtime template below
    }
  }

  if (!templateHtml && typeof window !== 'undefined' && window.__SHADOW_FORGE_CLEAN_TEMPLATE__) {
    const captured = window.__SHADOW_FORGE_CLEAN_TEMPLATE__;
    if (!captured.includes('/src/main.tsx')) {
      templateHtml = captured;
    }
  }

  if (!templateHtml) {
    throw new Error(
      'Não foi possível obter a base do HTML portátil. Use a versão portátil gerada ou verifique se shadow_forge_portable.html existe.'
    );
  }

  const cleanTemplate = templateHtml.replace(
    new RegExp(`<script\\b[^>]*id=["']${EMBEDDED_SCRIPT_ID}["'][^>]*>[\\s\\S]*?<\\/script>\\s*`, 'gi'),
    ''
  );

  const payload: GymnastLibraryState = {
    folderName: library.folderName,
    skeletonName: library.skeletonName,
    skeletonXml: library.skeletonXml,
    references: library.references,
    updatedAt: new Date().toISOString(),
    source: 'embedded',
  };

  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const scriptTag = `  <script id="${EMBEDDED_SCRIPT_ID}" type="application/json">${safeJson}</script>\n`;

  if (/<\/head>/i.test(cleanTemplate)) {
    return cleanTemplate.replace(/<\/head>/i, () => `${scriptTag}</head>`);
  }
  return `${scriptTag}${cleanTemplate}`;
}
