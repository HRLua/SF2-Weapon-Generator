import type { ModConfig, WeaponItem } from '../types/mod';
import { detectSubtypeFromXml, normalizeSubtype } from './subtypes';

function readU16(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function readU32(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

export async function unzipToMap(file: File): Promise<Map<string, Uint8Array>> {
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  let eocd = -1;
  for (let p = buffer.byteLength - 22; p >= Math.max(0, buffer.byteLength - 65557); p--) {
    if (readU32(view, p) === 0x06054b50) {
      eocd = p;
      break;
    }
  }
  if (eocd < 0) throw new Error('Não encontrei o diretório central do ZIP.');

  const count = readU16(view, eocd + 10);
  const centralOffset = readU32(view, eocd + 16);
  let ptr = centralOffset;
  const map = new Map<string, Uint8Array>();

  for (let i = 0; i < count; i++) {
    if (readU32(view, ptr) !== 0x02014b50) {
      throw new Error('Estrutura ZIP inválida no diretório central.');
    }
    const method = readU16(view, ptr + 10);
    const compressedSize = readU32(view, ptr + 20);
    const nameLen = readU16(view, ptr + 28);
    const extraLen = readU16(view, ptr + 30);
    const commentLen = readU16(view, ptr + 32);
    const localOffset = readU32(view, ptr + 42);
    const name = new TextDecoder().decode(new Uint8Array(buffer, ptr + 46, nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/') || name.startsWith('/') || name.split('/').includes('..')) continue;
    if (readU32(view, localOffset) !== 0x04034b50) continue;

    const localName = readU16(view, localOffset + 26);
    const localExtra = readU16(view, localOffset + 28);
    const dataStart = localOffset + 30 + localName + localExtra;
    const compressed = new Uint8Array(buffer, dataStart, compressedSize);
    let bytes: Uint8Array;

    if (method === 0) {
      bytes = new Uint8Array(compressed);
    } else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('Este navegador não oferece descompactação DEFLATE.');
      }
      const stream = new Blob([compressed])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    } else {
      throw new Error(`Método de compressão ZIP não suportado (${method}) no arquivo ${name}.`);
    }
    map.set(name, bytes);
  }
  return map;
}

export function createZipBlob(files: { name: string; data: Uint8Array }[]): Blob {
  const encoder = new TextEncoder();
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c;
  }
  const crc32 = (buf: Uint8Array) => {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ buf[i]) & 0xff];
    return (crc ^ 0xffffffff) >>> 0;
  };

  const entries: {
    nameBytes: Uint8Array;
    dataBytes: Uint8Array;
    crc: number;
    offset: number;
    header: Uint8Array;
  }[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = encoder.encode(f.name);
    const dataBytes = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
    const crc = crc32(dataBytes);
    const h = new Uint8Array(30 + nameBytes.length);
    const v = new DataView(h.buffer);
    v.setUint32(0, 0x04034b50, true);
    v.setUint16(4, 20, true);
    v.setUint16(6, 0x0800, true);
    v.setUint16(8, 0, true);
    v.setUint16(10, 0, true);
    v.setUint16(12, 0, true);
    v.setUint32(14, crc, true);
    v.setUint32(18, dataBytes.length, true);
    v.setUint32(22, dataBytes.length, true);
    v.setUint16(26, nameBytes.length, true);
    v.setUint16(28, 0, true);
    h.set(nameBytes, 30);
    entries.push({ nameBytes, dataBytes, crc, offset, header: h });
    offset += h.length + dataBytes.length;
  }

  const centrals: Uint8Array[] = [];
  let centralSize = 0;
  for (const e of entries) {
    const h = new Uint8Array(46 + e.nameBytes.length);
    const v = new DataView(h.buffer);
    v.setUint32(0, 0x02014b50, true);
    v.setUint16(4, 20, true);
    v.setUint16(6, 20, true);
    v.setUint16(8, 0x0800, true);
    v.setUint16(10, 0, true);
    v.setUint16(12, 0, true);
    v.setUint16(14, 0, true);
    v.setUint32(16, e.crc, true);
    v.setUint32(20, e.dataBytes.length, true);
    v.setUint32(24, e.dataBytes.length, true);
    v.setUint16(28, e.nameBytes.length, true);
    v.setUint16(30, 0, true);
    v.setUint16(32, 0, true);
    v.setUint16(34, 0, true);
    v.setUint16(36, 0, true);
    v.setUint32(38, 0, true);
    v.setUint32(42, e.offset, true);
    h.set(e.nameBytes, 46);
    centrals.push(h);
    centralSize += h.length;
  }

  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(4, 0, true);
  v.setUint16(6, 0, true);
  v.setUint16(8, entries.length, true);
  v.setUint16(10, entries.length, true);
  v.setUint32(12, centralSize, true);
  v.setUint32(16, offset, true);
  v.setUint16(20, 0, true);

  const parts: BlobPart[] = [];
  for (const e of entries) {
    parts.push(e.header as unknown as BlobPart, e.dataBytes as unknown as BlobPart);
  }
  for (const c of centrals) parts.push(c as unknown as BlobPart);
  parts.push(end as unknown as BlobPart);
  return new Blob(parts, { type: 'application/zip' });
}

export function fileToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = (e) => resolve(String(e.target?.result || ''));
    r.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    r.readAsDataURL(blob);
  });
}

export async function cloneFileToMemoryBlob(file: Blob): Promise<Blob> {
  const buf = await file.arrayBuffer();
  return new Blob([buf], { type: file.type || 'image/png' });
}

function dataUrlToUint8Array(dataUrl: string | null | undefined): Uint8Array | null {
  if (!dataUrl || !dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  if (/;base64/i.test(header)) {
    const bin = atob(body);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
  return new TextEncoder().encode(decodeURIComponent(body));
}

async function readBlobOrDataUrlBytes(
  blob: Blob | null | undefined,
  dataUrl: string | null | undefined
): Promise<Uint8Array | null> {
  if (blob) {
    try {
      return new Uint8Array(await blob.arrayBuffer());
    } catch {
      // Fallback to in-memory DataURL on Android when temporary content:// permission expires
    }
  }
  return dataUrlToUint8Array(dataUrl);
}

function tomlQuote(s: string): string {
  return JSON.stringify(String(s ?? ''));
}

function extractDependencyBlocks(original: string): string[] {
  const lines = String(original || '')
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\n|\r/);
  const blocks: string[] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    if (/^\s*\[\[dependencies\]\]\s*(?:#.*)?$/.test(line)) {
      if (current) blocks.push(current.join('\n'));
      current = [line];
    } else if (/^\s*\[\[?[^\]]+\]\]?\s*(?:#.*)?$/.test(line)) {
      if (current) blocks.push(current.join('\n'));
      current = null;
    } else if (current) {
      current.push(line);
    }
  }
  if (current) blocks.push(current.join('\n'));
  return blocks.filter((b) => /^\s*id\s*=/m.test(b) && /^\s*version\s*=/m.test(b));
}

export function generateModToml(config: ModConfig): string {
  const id = config.id.trim() || 'creator.custom_weapons';
  const name = config.name.trim() || 'Custom Weapons';
  const version = config.version.trim() || '1.0.0';
  const authorNames = config.authors
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const authors = authorNames.length ? authorNames : ['Modder'];

  const lines = [
    'schema = 1',
    `id = ${tomlQuote(id)}`,
    `name = ${tomlQuote(name)}`,
    `version = ${tomlQuote(version)}`,
    `authors = [${authors.map(tomlQuote).join(', ')}]`,
  ];

  const existingDeps = extractDependencyBlocks(config.tomlOriginal).filter(
    (b) => !/^\s*id\s*=\s*"core"/m.test(b)
  );
  if (config.includeCoreDependency) {
    lines.push('', '[[dependencies]]', 'id = "core"', `version = ${tomlQuote(config.coreVersionRange || '>=2.0 <3.0')}`);
  }
  if (existingDeps.length) {
    lines.push('', ...existingDeps.flatMap((block, i) => (i ? ['', block] : [block])));
  }

  return lines.join('\n') + '\n';
}

export function generateWeaponsJson(config: ModConfig, weapons: WeaponItem[]): string {
  const entries = weapons.map((w) => {
    const entry: Record<string, unknown> = { ...(w.sourceEntry || {}) };
    entry.id = w.id;
    entry.name = w.name;
    entry.subtype = w.subtype;
    entry.model = w.modelPath || `models/${w.id}`;

    if (w.tacticSubtype) entry.tactic_subtype = w.tacticSubtype;
    else delete entry.tactic_subtype;

    if (w.iconBlob || w.iconDataUrl) {
      entry.icon = w.spriteRef || `sprites/${w.id}_icon`;
    } else if (!entry.icon) {
      delete entry.icon;
    }

    if (w.damage !== null && w.damage !== undefined && !Number.isNaN(w.damage)) {
      entry.damage = w.damage;
    } else {
      delete entry.damage;
    }

    const prevShop = (typeof entry.shop === 'object' && entry.shop !== null ? entry.shop : {}) as Record<string, unknown>;
    entry.shop = {
      ...prevShop,
      level: w.level,
      price: w.price,
      currency: w.currency,
    };

    return entry;
  });

  const doc = {
    schema: 1,
    kind: 'eclipse.weapons',
    ...config.weaponDocExtras,
    weapons: entries,
  };
  return JSON.stringify(doc, null, 2);
}

export function generateSpriteAssetContent(weaponId: string, usePngExt: boolean): string {
  const ext = usePngExt ? '.png' : '';
  return `type=sprite\ntexture=textures/${weaponId}_icon${ext}\npixels_per_unit=100\n`;
}

function parseTomlSimple(toml: string, key: string): string | string[] | null {
  const match = toml.match(new RegExp(`^\\s*${key}\\s*=\\s*(.+?)\\s*$`, 'm'));
  if (!match) return null;
  const raw = match[1].trim();
  if (raw.startsWith('"') || raw.startsWith('[')) {
    try {
      return JSON.parse(raw);
    } catch {
      return raw.replace(/^["[]|["\]]$/g, '');
    }
  }
  return raw;
}

export async function parseImportedModEntries(rawEntries: Map<string, Uint8Array>, sourceName: string): Promise<{
  config: ModConfig;
  weapons: WeaponItem[];
  baseFiles: Map<string, Uint8Array>;
}> {
  const entriesList = Array.from(rawEntries.entries());
  const tomlEntry =
    entriesList.find(([p]) => p.toLowerCase() === 'mod.toml') ||
    entriesList.find(([p]) => p.toLowerCase().endsWith('/mod.toml'));

  let prefix = '';
  if (tomlEntry) {
    const idx = tomlEntry[0].lastIndexOf('/');
    prefix = idx >= 0 ? tomlEntry[0].slice(0, idx + 1) : '';
  }

  const entries = new Map<string, Uint8Array>();
  for (const [path, data] of entriesList) {
    let p = prefix && path.startsWith(prefix) ? path.slice(prefix.length) : path;
    if (p.startsWith('/')) p = p.slice(1);
    if (!p || p.split('/').includes('..')) continue;
    entries.set(p, data);
  }

  const decoder = new TextDecoder();
  const tomlPath = entries.has('mod.toml')
    ? 'mod.toml'
    : Array.from(entries.keys()).find((p) => p.endsWith('/mod.toml'));
  if (!tomlPath) {
    throw new Error('Arquivo mod.toml não encontrado na raiz do pacote.');
  }

  const toml = decoder.decode(entries.get(tomlPath));
  const id = String(parseTomlSimple(toml, 'id') || 'creator.imported_mod');
  const name = String(parseTomlSimple(toml, 'name') || sourceName || 'Imported Mod');
  const version = String(parseTomlSimple(toml, 'version') || '1.0.0');
  const authorsRaw = parseTomlSimple(toml, 'authors');
  const authors = Array.isArray(authorsRaw)
    ? authorsRaw.join(', ')
    : String(authorsRaw || 'Modder').replace(/^\[|\]$/g, '').replace(/"/g, '');

  const depBlocks = extractDependencyBlocks(toml);
  const coreBlock = depBlocks.find((b) => /^\s*id\s*=\s*"core"/m.test(b));
  const coreVersionMatch = coreBlock?.match(/^\s*version\s*=\s*"([^"]+)"/m);

  const jsonPaths = Array.from(entries.keys()).filter((p) => /^weapons\/.*\.json$/i.test(p));
  if (!jsonPaths.length) {
    throw new Error('Nenhum arquivo weapons/*.json encontrado no mod.');
  }

  let firstDoc: Record<string, unknown> | null = null;
  let primaryJsonPath = jsonPaths[0];
  const mergedWeapons: Record<string, unknown>[] = [];
  const mergedPatches: unknown[] = [];

  for (const p of jsonPaths) {
    const doc = JSON.parse(decoder.decode(entries.get(p))) as Record<string, unknown>;
    if (!firstDoc) {
      firstDoc = doc;
      primaryJsonPath = p;
    }
    if (Array.isArray(doc.weapons)) mergedWeapons.push(...(doc.weapons as Record<string, unknown>[]));
    if (Array.isArray(doc.patches)) mergedPatches.push(...doc.patches);
  }

  const weaponDocExtras: Record<string, unknown> = { ...(firstDoc || {}) };
  delete weaponDocExtras.weapons;
  delete weaponDocExtras.patches;
  delete weaponDocExtras.schema;
  delete weaponDocExtras.kind;
  if (mergedPatches.length) weaponDocExtras.patches = mergedPatches;

  let modIconBlob: Blob | null = null;
  let modIconDataUrl: string | null = null;
  if (entries.has('icon.png')) {
    modIconBlob = new Blob([entries.get('icon.png')! as unknown as BlobPart], { type: 'image/png' });
    modIconDataUrl = await fileToDataURL(modIconBlob);
  }

  const weapons: WeaponItem[] = [];
  let detectedPngExt = true;

  for (const entry of mergedWeapons) {
    if (!entry || !entry.id) continue;
    const wId = String(entry.id);
    const modelStr = String(entry.model || `models/${wId}`);
    const modelStem = modelStr.replace(/^core:/, '').replace(/^models\//, '');
    const xmlCandidates = [`assets/models/${modelStem}.xml`, `assets/models/${wId}.xml`];
    const xmlPath =
      xmlCandidates.find((p) => entries.has(p)) ||
      Array.from(entries.keys()).find((p) => p.startsWith('assets/models/') && p.endsWith(`/${wId}.xml`)) ||
      `assets/models/${wId}.xml`;
    const xmlContent = entries.has(xmlPath) ? decoder.decode(entries.get(xmlPath)) : '';

    let iconDataUrl: string | null = null;
    let iconBlob: Blob | null = null;
    let iconAssetPath: string | null = null;
    let texturePath: string | null = null;
    const spriteRef = entry.icon ? String(entry.icon) : null;

    if (spriteRef && spriteRef.startsWith('sprites/')) {
      const stem = spriteRef.replace(/^sprites\//, '');
      const assetPath = `assets/sprites/${stem}.asset`;
      let texStem = stem;
      if (entries.has(assetPath)) {
        iconAssetPath = assetPath;
        const assetTxt = decoder.decode(entries.get(assetPath));
        const m = assetTxt.match(/^\s*texture\s*=\s*(.+?)\s*$/m);
        if (m) {
          detectedPngExt = m[1].trim().toLowerCase().endsWith('.png');
          texStem = m[1].trim().replace(/^textures\//, '').replace(/\.png$/i, '');
        }
      }
      const texCandidates = [`assets/textures/${texStem}.png`, `assets/textures/${stem}.png`];
      texturePath = texCandidates.find((p) => entries.has(p)) || null;
      if (texturePath) {
        iconBlob = new Blob([entries.get(texturePath)! as unknown as BlobPart], { type: 'image/png' });
        iconDataUrl = await fileToDataURL(iconBlob);
      }
    }

    const shop = (typeof entry.shop === 'object' && entry.shop !== null ? entry.shop : {}) as Record<string, unknown>;
    const rawSubtype = String(entry.subtype || detectSubtypeFromXml(xmlContent) || 'Katana');

    weapons.push({
      id: wId,
      name: String(entry.name || wId),
      subtype: normalizeSubtype(rawSubtype) || rawSubtype,
      tacticSubtype: entry.tactic_subtype ? String(entry.tactic_subtype) : null,
      level: Number(shop.level) || 1,
      price: Number(shop.price) || 0,
      currency: shop.currency === 'gems' ? 'gems' : 'coins',
      damage: entry.damage === undefined ? null : Number(entry.damage),
      xmlContent,
      iconDataUrl,
      iconBlob,
      sourceEntry: { ...entry },
      modelPath: modelStr,
      xmlPath,
      requiresXml: !modelStr.startsWith('core:'),
      spriteRef,
      iconAssetPath,
      texturePath,
    });
  }

  return {
    config: {
      id,
      name,
      version,
      authors,
      description: entries.has('README.md')
        ? decoder.decode(entries.get('README.md'))
        : 'Adiciona novas armas customizadas ao Shadow Fight 2: Project Eclipse.',
      includeCoreDependency: Boolean(coreBlock) || true,
      coreVersionRange: coreVersionMatch?.[1] || '>=2.0 <3.0',
      assetTextureHasPngExt: detectedPngExt,
      modIconBlob,
      modIconDataUrl,
      tomlOriginal: toml,
      weaponDocExtras,
      weaponJsonPath: primaryJsonPath,
      weaponJsonPaths: jsonPaths,
      loadedMod: true,
    },
    weapons,
    baseFiles: entries,
  };
}

export async function buildModZipBlob(
  config: ModConfig,
  weapons: WeaponItem[],
  baseFiles: Map<string, Uint8Array>
): Promise<Blob> {
  const encoder = new TextEncoder();
  const fileMap = new Map<string, Uint8Array>();

  for (const [p, b] of baseFiles.entries()) {
    fileMap.set(p, new Uint8Array(b));
  }

  fileMap.set('mod.toml', encoder.encode(generateModToml(config)));
  fileMap.set('README.md', encoder.encode(config.description || ''));

  for (const p of config.weaponJsonPaths) {
    if (p !== config.weaponJsonPath) fileMap.delete(p);
  }
  fileMap.set(config.weaponJsonPath || 'weapons/weapons.json', encoder.encode(generateWeaponsJson(config, weapons)));

  const modIconBytes = await readBlobOrDataUrlBytes(config.modIconBlob, config.modIconDataUrl);
  if (modIconBytes) {
    fileMap.set('icon.png', modIconBytes);
  }

  for (const w of weapons) {
    if (w.xmlContent) {
      fileMap.set(w.xmlPath || `assets/models/${w.id}.xml`, encoder.encode(w.xmlContent));
    }
    const weaponIconBytes = await readBlobOrDataUrlBytes(w.iconBlob, w.iconDataUrl);
    if (weaponIconBytes) {
      const spriteStem = (w.spriteRef || `sprites/${w.id}_icon`).replace(/^sprites\//, '');
      const texPath = `assets/textures/${w.id}_icon.png`;
      const spritePath = `assets/sprites/${spriteStem}.asset`;
      fileMap.set(texPath, weaponIconBytes);
      fileMap.set(
        spritePath,
        encoder.encode(generateSpriteAssetContent(w.id, config.assetTextureHasPngExt))
      );
    }
  }

  const files = Array.from(fileMap.entries()).map(([name, data]) => ({ name, data }));
  return createZipBlob(files);
}
