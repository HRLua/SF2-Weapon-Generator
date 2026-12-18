import { mergeReferenceIntoBaseXml, safeXmlDoc } from './eclipseXml';

export type Vec3Tuple = [number, number, number];
export type ConverterMode = 'weapon' | 'articulated' | 'helm' | 'armor';
export type UpAxis = 'y' | 'z';

export interface ObjMeshPart {
  id: string;
  name: string;
  triangles: [number, number, number][];
  edges: [number, number][];
  vertexIndices: number[];
}

export interface ParsedObjMesh {
  vertices: Vec3Tuple[];
  triangles: [number, number, number][];
  edges: [number, number][];
  lineEdges: [number, number][];
  parts: ObjMeshPart[];
}

export interface RigSideInfo {
  side: 1 | 2;
  names: [string, string, string, string];
  anchors: [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple];
}

export interface ParsedWeaponRig {
  sides: { 1: RigSideInfo | null; 2: RigSideInfo | null };
  nodes: Map<string, Vec3Tuple>;
  bones: [Vec3Tuple, Vec3Tuple][];
  height: number;
}

export interface ReferenceAnchorGroup {
  key: string;
  label: string;
  names: [string, string, string, string];
  anchors: [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple];
  center: Vec3Tuple;
  nodeCount: number;
}

export interface SegmentPreset {
  key: string;
  label: string;
  baseNode: string;
  tipNode: string;
  altNodes?: string[];
}

export const BODY_SEGMENTS: SegmentPreset[] = [
  { key: 'weapon_1', label: 'Arma / Mão 1 (Weapon_1)', baseNode: 'Weapon-Node2_1', tipNode: 'Weapon-Node1_1' },
  { key: 'weapon_2', label: 'Arma / Mão 2 (Weapon_2)', baseNode: 'Weapon-Node2_2', tipNode: 'Weapon-Node1_2' },
  { key: 'head', label: 'Cabeça / Elmo (NNeck → NTop)', baseNode: 'NNeck', tipNode: 'NTop', altNodes: ['NHead'] },
  { key: 'torso', label: 'Tronco / Peito (NStomach → NChest)', baseNode: 'NStomach', tipNode: 'NChest', altNodes: ['NNeck'] },
  { key: 'upper_arm_1', label: 'Braço 1 (NShoulder_1 → NElbow_1)', baseNode: 'NShoulder_1', tipNode: 'NElbow_1' },
  { key: 'forearm_1', label: 'Antebraço 1 (NElbow_1 → NWrist_1)', baseNode: 'NElbow_1', tipNode: 'NWrist_1' },
  { key: 'hand_1', label: 'Luva / Mão 1 (NWrist_1 → NKnuckles_1)', baseNode: 'NWrist_1', tipNode: 'NKnuckles_1' },
  { key: 'upper_arm_2', label: 'Braço 2 (NShoulder_2 → NElbow_2)', baseNode: 'NShoulder_2', tipNode: 'NElbow_2' },
  { key: 'forearm_2', label: 'Antebraço 2 (NElbow_2 → NWrist_2)', baseNode: 'NElbow_2', tipNode: 'NWrist_2' },
  { key: 'hand_2', label: 'Luva / Mão 2 (NWrist_2 → NKnuckles_2)', baseNode: 'NWrist_2', tipNode: 'NKnuckles_2' },
  { key: 'thigh_1', label: 'Coxa 1 (NHip_1 → NKnee_1)', baseNode: 'NHip_1', tipNode: 'NKnee_1' },
  { key: 'shin_1', label: 'Canela 1 (NKnee_1 → NAnkle_1)', baseNode: 'NKnee_1', tipNode: 'NAnkle_1' },
  { key: 'foot_1', label: 'Bota / Pé 1 (NAnkle_1 → NToe_1)', baseNode: 'NAnkle_1', tipNode: 'NToe_1', altNodes: ['NHeel_1'] },
  { key: 'thigh_2', label: 'Coxa 2 (NHip_2 → NKnee_2)', baseNode: 'NHip_2', tipNode: 'NKnee_2' },
  { key: 'shin_2', label: 'Canela 2 (NKnee_2 → NAnkle_2)', baseNode: 'NKnee_2', tipNode: 'NAnkle_2' },
  { key: 'foot_2', label: 'Bota / Pé 2 (NAnkle_2 → NToe_2)', baseNode: 'NAnkle_2', tipNode: 'NToe_2', altNodes: ['NHeel_2'] },
];

export const RIG_BONES: [string, string][] = (() => {
  const pairs: [string, string][] = [
    ['NTop', 'NHead'],
    ['NHead', 'NNeck'],
    ['NNeck', 'NChest'],
    ['NChest', 'NStomach'],
  ];
  for (const s of [1, 2]) {
    pairs.push(
      ['NStomach', `NHip_${s}`],
      [`NHip_${s}`, `NKnee_${s}`],
      [`NKnee_${s}`, `NAnkle_${s}`],
      [`NAnkle_${s}`, `NHeel_${s}`],
      [`NAnkle_${s}`, `NToe_${s}`],
      ['NNeck', `NShoulder_${s}`],
      [`NShoulder_${s}`, `NElbow_${s}`],
      [`NElbow_${s}`, `NWrist_${s}`],
      [`NWrist_${s}`, `NKnuckles_${s}`],
      [`NKnuckles_${s}`, `NFingertips_${s}`]
    );
  }
  return pairs;
})();

const vSub = (a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vAdd = (a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vScale = (a: Vec3Tuple, s: number): Vec3Tuple => [a[0] * s, a[1] * s, a[2] * s];
const vDot = (a: Vec3Tuple, b: Vec3Tuple): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vCross = (a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const vLength = (a: Vec3Tuple): number => Math.hypot(a[0], a[1], a[2]);
const vDist = (a: Vec3Tuple, b: Vec3Tuple): number => vLength(vSub(a, b));
function vNormalize(a: Vec3Tuple): Vec3Tuple | null {
  const len = vLength(a);
  return len > 1e-12 ? [a[0] / len, a[1] / len, a[2] / len] : null;
}
const matVec = (m: number[][], v: Vec3Tuple): Vec3Tuple => [
  vDot(m[0] as Vec3Tuple, v),
  vDot(m[1] as Vec3Tuple, v),
  vDot(m[2] as Vec3Tuple, v),
];

function pointToSegmentDistance(p: Vec3Tuple, a: Vec3Tuple, b: Vec3Tuple): number {
  const ab = vSub(b, a);
  const len2 = vDot(ab, ab);
  if (len2 <= 1e-12) return vDist(p, a);
  const t = Math.max(0, Math.min(1, vDot(vSub(p, a), ab) / len2));
  return vDist(p, vAdd(a, vScale(ab, t)));
}

export function slugifyModelId(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^[^a-z]+/, '')
    .slice(0, 48);
}

export function parseObjMesh(text: string, label: string, linesOnly = false): ParsedObjMesh {
  const vertices: Vec3Tuple[] = [];
  const triangles: [number, number, number][] = [];
  const edges = new Map<string, [number, number]>();
  const lineEdges = new Map<string, [number, number]>();

  const defaultPartName = label.replace(/\.[^.]+$/, '') || 'Parte_1';
  let currentPartName = defaultPartName;
  const partMap = new Map<
    string,
    {
      name: string;
      triangles: [number, number, number][];
      edges: Map<string, [number, number]>;
      vertexSet: Set<number>;
    }
  >();

  const ensurePart = (name: string) => {
    const clean = name.trim() || defaultPartName;
    if (!partMap.has(clean)) {
      partMap.set(clean, {
        name: clean,
        triangles: [],
        edges: new Map(),
        vertexSet: new Set(),
      });
    }
    return partMap.get(clean)!;
  };

  const edgeKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const parseIndex = (token: string) => {
    const raw = Number.parseInt(token.split('/')[0], 10);
    const index = raw > 0 ? raw - 1 : vertices.length + raw;
    if (!Number.isInteger(raw) || raw === 0 || index < 0 || index >= vertices.length) {
      throw new Error(`${label} contém um índice OBJ inválido.`);
    }
    return index;
  };

  const rawLines = text.split(/\r?\n/);
  for (let lineIndex = 0; lineIndex < rawLines.length; lineIndex++) {
    const line = rawLines[lineIndex].split('#', 1)[0].trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    const cmd = parts[0];

    if (cmd === 'o' || cmd === 'g') {
      const nextName = parts.slice(1).join('_').trim();
      if (nextName) currentPartName = nextName;
    } else if (cmd === 'v') {
      const point = parts.slice(1, 4).map(Number);
      if (point.length !== 3 || !point.every(Number.isFinite)) {
        throw new Error(`${label} contém um vértice inválido na linha ${lineIndex + 1}.`);
      }
      vertices.push(point as Vec3Tuple);
    } else if (cmd === 'f') {
      const polygon = parts.slice(1).map(parseIndex);
      if (polygon.length < 3) {
        throw new Error(`${label} contém uma face inválida na linha ${lineIndex + 1}.`);
      }
      const part = ensurePart(currentPartName);
      for (const vi of polygon) part.vertexSet.add(vi);

      for (let idx = 0; idx < polygon.length; idx++) {
        const a = polygon[idx];
        const b = polygon[(idx + 1) % polygon.length];
        if (a !== b) {
          const k = edgeKey(a, b);
          edges.set(k, [a, b]);
          part.edges.set(k, [a, b]);
        }
      }
      for (let idx = 1; idx < polygon.length - 1; idx++) {
        const tri: [number, number, number] = [polygon[0], polygon[idx], polygon[idx + 1]];
        triangles.push(tri);
        part.triangles.push(tri);
      }
    } else if (cmd === 'l') {
      const polyline = parts.slice(1).map(parseIndex);
      if (polyline.length < 2) {
        throw new Error(`${label} contém uma linha inválida na linha ${lineIndex + 1}.`);
      }
      const part = ensurePart(currentPartName);
      for (let idx = 0; idx < polyline.length - 1; idx++) {
        const a = polyline[idx];
        const b = polyline[idx + 1];
        const key = edgeKey(a, b);
        lineEdges.set(key, [a, b]);
        edges.set(key, [a, b]);
        part.edges.set(key, [a, b]);
        part.vertexSet.add(a);
        part.vertexSet.add(b);
      }
    }
  }

  if (!linesOnly) {
    for (const [a, b, c] of triangles) {
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        if (p !== q) edges.set(edgeKey(p, q), [p, q]);
      }
    }
    for (const part of partMap.values()) {
      for (const [a, b, c] of part.triangles) {
        for (const [p, q] of [
          [a, b],
          [b, c],
          [c, a],
        ]) {
          if (p !== q) part.edges.set(edgeKey(p, q), [p, q]);
        }
      }
    }
  }

  if (!vertices.length) throw new Error(`${label} não contém vértices.`);
  if (linesOnly && !lineEdges.size && !edges.size) {
    throw new Error(`${label} precisa conter linhas OBJ (l) ou arestas de uma malha para definir a hitbox.`);
  }
  if (!linesOnly && !triangles.length) {
    throw new Error(`${label} precisa conter faces para formar a malha.`);
  }

  const parsedParts: ObjMeshPart[] = Array.from(partMap.values())
    .filter((p) => p.vertexSet.size > 0)
    .map((p, idx) => ({
      id: `part_${idx}_${slugifyModelId(p.name) || idx}`,
      name: p.name,
      triangles: p.triangles,
      edges: Array.from(p.edges.values()),
      vertexIndices: Array.from(p.vertexSet.values()),
    }));

  if (!parsedParts.length) {
    parsedParts.push({
      id: 'part_0',
      name: defaultPartName,
      triangles,
      edges: Array.from(edges.values()),
      vertexIndices: vertices.map((_, i) => i),
    });
  }

  return {
    vertices,
    triangles,
    edges: Array.from(linesOnly && lineEdges.size ? lineEdges.values() : edges.values()),
    lineEdges: Array.from(lineEdges.values()),
    parts: parsedParts,
  };
}

export function combineObjMeshes(items: { name: string; mesh: ParsedObjMesh }[]): ParsedObjMesh {
  const vertices: Vec3Tuple[] = [];
  const triangles: [number, number, number][] = [];
  const edges: [number, number][] = [];
  const lineEdges: [number, number][] = [];
  const parts: ObjMeshPart[] = [];

  for (const item of items) {
    const baseOffset = vertices.length;
    vertices.push(...item.mesh.vertices);

    const remapTri = (t: [number, number, number]): [number, number, number] => [
      t[0] + baseOffset,
      t[1] + baseOffset,
      t[2] + baseOffset,
    ];
    const remapEdge = (e: [number, number]): [number, number] => [e[0] + baseOffset, e[1] + baseOffset];

    triangles.push(...item.mesh.triangles.map(remapTri));
    edges.push(...item.mesh.edges.map(remapEdge));
    lineEdges.push(...item.mesh.lineEdges.map(remapEdge));

    for (const part of item.mesh.parts) {
      const partName =
        items.length > 1 && item.mesh.parts.length === 1
          ? item.name.replace(/\.[^.]+$/, '')
          : items.length > 1
            ? `${item.name.replace(/\.[^.]+$/, '')} · ${part.name}`
            : part.name;
      parts.push({
        id: `part_${parts.length}_${slugifyModelId(partName) || parts.length}`,
        name: partName,
        triangles: part.triangles.map(remapTri),
        edges: part.edges.map(remapEdge),
        vertexIndices: part.vertexIndices.map((v) => v + baseOffset),
      });
    }
  }

  return { vertices, triangles, edges, lineEdges, parts };
}

export function parseWeaponRig(text: string): ParsedWeaponRig {
  const parsed = safeXmlDoc(text);
  if (!parsed.ok) throw new Error(parsed.error);
  const xml = parsed.doc;
  const scene = xml.documentElement.tagName === 'Scene' ? xml.documentElement : xml.querySelector('Scene');
  const nodesElement = scene && Array.from(scene.children).find((el) => el.tagName === 'Nodes');
  if (!nodesElement) throw new Error('O Skeleton XML precisa conter Scene/Nodes.');

  const nodeByName = new Map<string, Element>(Array.from(nodesElement.children, (node) => [node.tagName, node]));
  const xmlPositions = new Map<string, Vec3Tuple>();
  const resolving = new Set<string>();

  const directPosition = (node: Element): Vec3Tuple | null => {
    const raw = ['X', 'Y', 'Z'].map((axis) => node.getAttribute(axis));
    if (raw.some((value) => value === null || value.trim() === '')) return null;
    const point = raw.map((value) => Number(value!.replace(',', '.')));
    if (!point.every(Number.isFinite)) {
      throw new Error(`O Skeleton XML contém coordenadas inválidas em ${node.tagName}.`);
    }
    return point as Vec3Tuple;
  };

  function resolve(name: string): Vec3Tuple | null {
    if (xmlPositions.has(name)) return xmlPositions.get(name)!;
    const node = nodeByName.get(name);
    if (!node || resolving.has(name)) return null;
    const direct = directPosition(node);
    if (node.getAttribute('Type') !== 'MacroNode') {
      if (direct) xmlPositions.set(name, direct);
      return direct;
    }
    resolving.add(name);
    const position: Vec3Tuple = [0, 0, 0];
    let found = false;
    for (let index = 1; index <= 16; index++) {
      const childName = node.getAttribute('ChildNode' + index);
      if (!childName || childName === 'Null') continue;
      const child = resolve(childName);
      if (!child) continue;
      const rawWeight = node.getAttribute('LCC' + index);
      const weight = rawWeight === null || rawWeight === '' ? 0 : Number(rawWeight.replace(',', '.'));
      if (!Number.isFinite(weight)) {
        throw new Error(`O Skeleton XML contém um LCC inválido em ${node.tagName}.`);
      }
      position[0] += child[0] * weight;
      position[1] += child[1] * weight;
      position[2] += child[2] * weight;
      found = true;
    }
    resolving.delete(name);
    const resolved = found ? position : direct;
    if (resolved) xmlPositions.set(name, resolved);
    return resolved;
  }

  const nodes = new Map<string, Vec3Tuple>();
  for (const name of nodeByName.keys()) {
    const point = resolve(name);
    if (point) nodes.set(name, [point[0], -point[2], point[1]]);
  }

  const buildSide = (side: 1 | 2): RigSideInfo | null => {
    const names = [4, 3, 2, 1].map((index) => `Weapon-Node${index}_${side}`) as [string, string, string, string];
    if (!names.every((n) => nodes.has(n))) return null;
    const anchors = names.map((n) => nodes.get(n)!) as [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple];
    return { side, names, anchors };
  };

  const sides = { 1: buildSide(1), 2: buildSide(2) };
  const bones: [Vec3Tuple, Vec3Tuple][] = RIG_BONES.filter(([a, b]) => nodes.has(a) && nodes.has(b)).map(([a, b]) => [
    nodes.get(a)!,
    nodes.get(b)!,
  ]);

  let floor = Infinity;
  for (const [name, point] of nodes) {
    if (/^N(Ankle|Heel|Toe)/.test(name)) floor = Math.min(floor, point[2]);
  }
  let height = nodes.has('NTop') && Number.isFinite(floor) ? nodes.get('NTop')![2] - floor : 0;
  if (!(height > 0)) {
    const zs = Array.from(nodes.values(), (point) => point[2]);
    height = zs.length ? Math.max(...zs) - Math.min(...zs) : 0;
  }

  return { sides, nodes, bones, height };
}

export function extractReferenceAnchorGroups(
  refXmlText: string,
  rig: ParsedWeaponRig
): ReferenceAnchorGroup[] {
  const parsed = safeXmlDoc(refXmlText);
  if (!parsed.ok) return [];
  const scene = parsed.doc.documentElement.tagName === 'Scene' ? parsed.doc.documentElement : parsed.doc.querySelector('Scene');
  const nodesRoot = scene && Array.from(scene.children).find((el) => el.tagName === 'Nodes');
  if (!nodesRoot) return [];

  const groups = new Map<
    string,
    { names: [string, string, string, string]; sum: Vec3Tuple; count: number; sampleTag: string }
  >();

  // Resolve any Node positions inside reference XML too (in case it defines local chain nodes)
  const localNodes = new Map<string, Vec3Tuple>(rig.nodes);
  for (const el of Array.from(nodesRoot.children)) {
    if (localNodes.has(el.tagName)) continue;
    const x = Number(el.getAttribute('X'));
    const y = Number(el.getAttribute('Y'));
    const z = Number(el.getAttribute('Z'));
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      localNodes.set(el.tagName, [x, -z, y]);
    }
  }

  for (const el of Array.from(nodesRoot.children)) {
    const count = Number(el.getAttribute('NodesCount')) || 0;
    if (count !== 4) continue;
    const c1 = el.getAttribute('ChildNode1');
    const c2 = el.getAttribute('ChildNode2');
    const c3 = el.getAttribute('ChildNode3');
    const c4 = el.getAttribute('ChildNode4');
    if (!c1 || !c2 || !c3 || !c4) continue;
    if (![c1, c2, c3, c4].every((cn) => localNodes.has(cn))) continue;

    const anchors = [c1, c2, c3, c4].map((cn) => localNodes.get(cn)!) as [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple];
    if (Math.abs(tetrahedronVolume(...anchors)) < 1e-9) continue;

    const x = Number(el.getAttribute('X'));
    const y = Number(el.getAttribute('Y'));
    const z = Number(el.getAttribute('Z'));
    const pos: Vec3Tuple =
      Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)
        ? [x, -z, y]
        : anchors[2];

    const key = [c1, c2, c3, c4].join('|');
    if (!groups.has(key)) {
      groups.set(key, {
        names: [c1, c2, c3, c4],
        sum: [0, 0, 0],
        count: 0,
        sampleTag: el.tagName,
      });
    }
    const g = groups.get(key)!;
    g.sum[0] += pos[0];
    g.sum[1] += pos[1];
    g.sum[2] += pos[2];
    g.count++;
  }

  return Array.from(groups.entries()).map(([key, g], idx) => {
    const anchors = g.names.map((cn) => localNodes.get(cn)!) as [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple];
    const center: Vec3Tuple = [g.sum[0] / g.count, g.sum[1] / g.count, g.sum[2] / g.count];
    const shortTag = g.names[0].replace(/Weapon-Node\d_/i, 'Weapon_');
    return {
      key: `ref:${key}`,
      label: `Ref #${idx + 1}: ${shortTag} (${g.count} nós)`,
      names: g.names,
      anchors,
      center,
      nodeCount: g.count,
    };
  });
}

export interface ReferencePreviewMesh {
  points: Vec3Tuple[];
  triangles: [number, number, number][];
  edges: [number, number][];
  attackEdges: [number, number][];
}

export function parseReferenceMeshForPreview(
  refXmlText: string,
  rig: ParsedWeaponRig | null
): ReferencePreviewMesh | null {
  const parsed = safeXmlDoc(refXmlText);
  if (!parsed.ok) return null;
  const doc = parsed.doc;
  const scene = doc.documentElement.tagName === 'Scene' ? doc.documentElement : doc.querySelector('Scene');
  if (!scene) return null;

  const nodesRoot = Array.from(scene.children).find((el) => el.tagName === 'Nodes');
  const edgesRoot = Array.from(scene.children).find((el) => el.tagName === 'Edges');
  const figuresRoot = Array.from(scene.children).find((el) => el.tagName === 'Figures');
  if (!nodesRoot) return null;

  const nodeElMap = new Map<string, Element>();
  for (const el of Array.from(nodesRoot.children)) {
    nodeElMap.set(el.tagName, el);
  }

  // Fallback positions in XML space [X, Y, Z] converted back from rig preview space [X, -Z, Y]
  const resolvedXml = new Map<string, Vec3Tuple>();
  if (rig) {
    for (const [name, p] of rig.nodes) {
      resolvedXml.set(name, [p[0], p[2], -p[1]]);
    }
  }

  const resolving = new Set<string>();
  const resolveXml = (name: string): Vec3Tuple | null => {
    if (resolvedXml.has(name)) return resolvedXml.get(name)!;
    const el = nodeElMap.get(name);
    if (!el || resolving.has(name)) return null;
    const rawX = el.getAttribute('X');
    const rawY = el.getAttribute('Y');
    const rawZ = el.getAttribute('Z');
    const direct: Vec3Tuple | null =
      rawX !== null && rawY !== null && rawZ !== null && rawX !== '' && rawY !== '' && rawZ !== ''
        ? [Number(rawX.replace(',', '.')), Number(rawY.replace(',', '.')), Number(rawZ.replace(',', '.'))]
        : null;
    const validDirect = direct && direct.every(Number.isFinite) ? direct : null;

    if (el.getAttribute('Type') !== 'MacroNode') {
      if (validDirect) resolvedXml.set(name, validDirect);
      return validDirect;
    }

    resolving.add(name);
    const pos: Vec3Tuple = [0, 0, 0];
    let found = false;
    for (let i = 1; i <= 16; i++) {
      const childName = el.getAttribute(`ChildNode${i}`);
      if (!childName || childName === 'Null') continue;
      const child = resolveXml(childName);
      if (!child) continue;
      const rawW = el.getAttribute(`LCC${i}`);
      const w = rawW === null || rawW === '' ? 0 : Number(rawW.replace(',', '.'));
      if (!Number.isFinite(w)) continue;
      pos[0] += child[0] * w;
      pos[1] += child[1] * w;
      pos[2] += child[2] * w;
      found = true;
    }
    resolving.delete(name);
    const result = found ? pos : validDirect;
    if (result) resolvedXml.set(name, result);
    return result;
  };

  const points: Vec3Tuple[] = [];
  const indexByName = new Map<string, number>();
  const ensureIdx = (name: string): number | null => {
    if (indexByName.has(name)) return indexByName.get(name)!;
    const xmlPt = resolveXml(name);
    if (!xmlPt) return null;
    const idx = points.length;
    points.push([xmlPt[0], -xmlPt[2], xmlPt[1]]);
    indexByName.set(name, idx);
    return idx;
  };

  const triangles: [number, number, number][] = [];
  if (figuresRoot) {
    for (const fig of Array.from(figuresRoot.children)) {
      if (fig.getAttribute('Type') !== 'Triangle') continue;
      const n1 = fig.getAttribute('Node1');
      const n2 = fig.getAttribute('Node2');
      const n3 = fig.getAttribute('Node3');
      if (!n1 || !n2 || !n3) continue;
      const i1 = ensureIdx(n1);
      const i2 = ensureIdx(n2);
      const i3 = ensureIdx(n3);
      if (i1 !== null && i2 !== null && i3 !== null) {
        triangles.push([i1, i2, i3]);
      }
    }
  }

  const edges: [number, number][] = [];
  const attackEdges: [number, number][] = [];
  if (edgesRoot) {
    for (const edge of Array.from(edgesRoot.children)) {
      const n1 = edge.getAttribute('Node1') || edge.getAttribute('End1');
      const n2 = edge.getAttribute('Node2') || edge.getAttribute('End2');
      if (!n1 || !n2) continue;
      const i1 = ensureIdx(n1);
      const i2 = ensureIdx(n2);
      if (i1 === null || i2 === null) continue;
      const isAtk =
        /Attack/i.test(edge.tagName) ||
        edge.getAttribute('Force') !== null ||
        edge.getAttribute('Selectable') === '1';
      if (isAtk) attackEdges.push([i1, i2]);
      else edges.push([i1, i2]);
    }
  }

  if (!points.length) return null;
  return { points, triangles, edges, attackEdges };
}

export function tetrahedronVolume(a: Vec3Tuple, b: Vec3Tuple, c: Vec3Tuple, d: Vec3Tuple): number {
  const u = vSub(b, a);
  const v = vSub(c, a);
  const w = vSub(d, a);
  return (
    (u[0] * (v[1] * w[2] - v[2] * w[1]) -
      u[1] * (v[0] * w[2] - v[2] * w[0]) +
      u[2] * (v[0] * w[1] - v[1] * w[0])) /
    6
  );
}

export function calculateLcc(point: Vec3Tuple, anchors: [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple]): number[] {
  const volume = tetrahedronVolume(...anchors);
  if (Math.abs(volume) < 1e-12) {
    throw new Error('Os quatro nós de ancoragem formam um tetraedro plano/degenerado; escolha outro segmento ou use um XML de referência.');
  }
  const weights = [
    tetrahedronVolume(point, anchors[1], anchors[2], anchors[3]) / volume,
    tetrahedronVolume(anchors[0], point, anchors[2], anchors[3]) / volume,
    tetrahedronVolume(anchors[0], anchors[1], point, anchors[3]) / volume,
    tetrahedronVolume(anchors[0], anchors[1], anchors[2], point) / volume,
  ];
  const sum = weights.reduce((total, w) => total + w, 0);
  if (!Number.isFinite(sum) || Math.abs(sum) < 1e-12) {
    throw new Error('Não foi possível normalizar os LCCs desta malha.');
  }
  return weights.map((w) => w / sum);
}

export function resolveSegmentAnchors(
  rig: ParsedWeaponRig,
  segmentKey: string,
  refGroups: ReferenceAnchorGroup[] = []
): { names: [string, string, string, string]; anchors: [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple] } {
  if (segmentKey.startsWith('ref:')) {
    const match = refGroups.find((g) => g.key === segmentKey);
    if (match) return { names: match.names, anchors: match.anchors };
  }

  if (segmentKey === 'weapon_1' && rig.sides[1]) {
    return { names: rig.sides[1].names, anchors: rig.sides[1].anchors };
  }
  if (segmentKey === 'weapon_2' && rig.sides[2]) {
    return { names: rig.sides[2].names, anchors: rig.sides[2].anchors };
  }

  const preset = BODY_SEGMENTS.find((s) => s.key === segmentKey) || BODY_SEGMENTS[2];
  const baseName = rig.nodes.has(preset.baseNode)
    ? preset.baseNode
    : preset.altNodes?.find((n) => rig.nodes.has(n)) || Array.from(rig.nodes.keys())[0];
  const tipName = rig.nodes.has(preset.tipNode)
    ? preset.tipNode
    : preset.altNodes?.find((n) => rig.nodes.has(n) && n !== baseName) || baseName;

  const basePos = rig.nodes.get(baseName);
  const tipPos = rig.nodes.get(tipName);
  if (!basePos || !tipPos) {
    throw new Error(`Não encontrei os nós "${preset.baseNode}" / "${preset.tipNode}" no skeleton.xml.`);
  }

  const mid: Vec3Tuple = vScale(vAdd(basePos, tipPos), 0.5);
  const candidates = Array.from(rig.nodes.entries())
    .filter(([name]) => name !== baseName && name !== tipName)
    .sort(([, pa], [, pb]) => vDist(pa, mid) - vDist(pb, mid))
    .slice(0, 28);

  let bestScore = -1;
  let bestPair: [string, string] | null = null;

  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const [n3, p3] = candidates[i];
      const [n4, p4] = candidates[j];
      const vol = Math.abs(tetrahedronVolume(p4, p3, basePos, tipPos));
      if (vol < 1e-6) continue;
      const avgDist = (vDist(p3, mid) + vDist(p4, mid)) / 2;
      const score = vol / (1 + 0.02 * avgDist);
      if (score > bestScore) {
        bestScore = score;
        bestPair = [n3, n4];
      }
    }
  }

  if (!bestPair) {
    // Fallback to any 3D non-coplanar nodes across entire skeleton
    const all = Array.from(rig.nodes.entries()).filter(([name]) => name !== baseName && name !== tipName);
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const vol = Math.abs(tetrahedronVolume(all[j][1], all[i][1], basePos, tipPos));
        if (vol > bestScore) {
          bestScore = vol;
          bestPair = [all[i][0], all[j][0]];
        }
      }
    }
  }

  if (!bestPair || bestScore < 1e-7) {
    throw new Error(
      `O skeleton.xml selecionado é plano (2D) ao redor de ${baseName}/${tipName} e não forma um tetraedro 3D para calcular LCC1..4. Carregue o skeleton.xml 3D completo ou um XML de referência.`
    );
  }

  const [n3, n4] = bestPair;
  const names: [string, string, string, string] = [n4, n3, baseName, tipName];
  const anchors = names.map((n) => rig.nodes.get(n)!) as [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple];
  return { names, anchors };
}

export function guessBodySegmentForPart(
  partName: string,
  centroid: Vec3Tuple,
  rig: ParsedWeaponRig,
  mode: ConverterMode
): string {
  const lower = partName.toLowerCase();
  if (mode === 'helm' || /helm|head|cabec|elmo|capacet|mask|hood/.test(lower)) return 'head';

  const isSide2 = /(_2|\b2\b|right|dir|_r\b|\.r\b)/.test(lower);
  const side = isSide2 ? '2' : '1';

  if (mode === 'armor') {
    if (/torso|chest|peit|armad|body|vest|coat|plate|tronco/.test(lower)) return 'torso';
    if (/forearm|antebrac|bracer/.test(lower)) return `forearm_${side}`;
    if (/hand|glove|luva|manopla|gauntlet/.test(lower)) return `hand_${side}`;
    if (/shoulder|ombro|pauldron|upper_?arm|braco/.test(lower)) return `upper_arm_${side}`;
    if (/thigh|coxa|upper_?leg/.test(lower)) return `thigh_${side}`;
    if (/shin|greave|canela|calf|lower_?leg/.test(lower)) return `shin_${side}`;
    if (/foot|boot|shoe|bota|pe\b/.test(lower)) return `foot_${side}`;
  }

  if (mode === 'articulated') {
    return isSide2 ? 'weapon_2' : 'weapon_1';
  }

  // Fallback by nearest bone in rig
  let bestKey = 'torso';
  let bestDist = Infinity;
  for (const seg of BODY_SEGMENTS) {
    if (mode === 'armor' && seg.key.startsWith('weapon_')) continue;
    const a = rig.nodes.get(seg.baseNode);
    const b = rig.nodes.get(seg.tipNode);
    if (!a || !b) continue;
    const d = pointToSegmentDistance(centroid, a, b);
    if (d < bestDist) {
      bestDist = d;
      bestKey = seg.key;
    }
  }
  return bestKey;
}

export function mapObjPoint(point: Vec3Tuple, up: UpAxis): Vec3Tuple {
  return up === 'y' ? [point[0], -point[2], point[1]] : point;
}

function rotateEuler(point: Vec3Tuple, rotations: Vec3Tuple): Vec3Tuple {
  const angles = rotations.map((deg) => (deg * Math.PI) / 180);
  let [x, y, z] = point;
  const cosX = Math.cos(angles[0]);
  const sinX = Math.sin(angles[0]);
  [y, z] = [y * cosX - z * sinX, y * sinX + z * cosX];
  const cosY = Math.cos(angles[1]);
  const sinY = Math.sin(angles[1]);
  [x, z] = [x * cosY + z * sinY, -x * sinY + z * cosY];
  const cosZ = Math.cos(angles[2]);
  const sinZ = Math.sin(angles[2]);
  [x, y] = [x * cosZ - y * sinZ, x * sinZ + y * cosZ];
  return [x, y, z];
}

function eigenSymmetric3(matrix: number[][]): Vec3Tuple[] {
  const m = matrix.map((row) => row.slice());
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let sweep = 0; sweep < 60; sweep++) {
    if (Math.abs(m[0][1]) + Math.abs(m[0][2]) + Math.abs(m[1][2]) < 1e-14) break;
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      if (Math.abs(m[p][q]) < 1e-18) continue;
      const theta = (m[q][q] - m[p][p]) / (2 * m[p][q]);
      const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        const kp = m[k][p];
        const kq = m[k][q];
        m[k][p] = c * kp - s * kq;
        m[k][q] = s * kp + c * kq;
      }
      for (let k = 0; k < 3; k++) {
        const pk = m[p][k];
        const qk = m[q][k];
        m[p][k] = c * pk - s * qk;
        m[q][k] = s * pk + c * qk;
      }
      for (let k = 0; k < 3; k++) {
        const kp = v[k][p];
        const kq = v[k][q];
        v[k][p] = c * kp - s * kq;
        v[k][q] = s * kp + c * kq;
      }
    }
  }
  return [0, 1, 2].map((i) => [v[0][i], v[1][i], v[2][i]] as Vec3Tuple);
}

function meshFrame(points: Vec3Tuple[]) {
  const center: Vec3Tuple = [0, 0, 0];
  for (const p of points) {
    center[0] += p[0];
    center[1] += p[1];
    center[2] += p[2];
  }
  center[0] /= points.length;
  center[1] /= points.length;
  center[2] /= points.length;

  const cov = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (const p of points) {
    const d = vSub(p, center);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        cov[i][j] += d[i] * d[j];
      }
    }
  }

  const extents = eigenSymmetric3(cov).map((vector) => {
    const axis = vNormalize(vector) || [1, 0, 0];
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of points) {
      const t = vDot(vSub(p, center), axis);
      if (t < lo) lo = t;
      if (t > hi) hi = t;
    }
    return { axis, lo, hi, size: hi - lo };
  });

  extents.sort((a, b) => b.size - a.size);
  return { center, extents };
}

export interface PlacementResult {
  hand: Vec3Tuple;
  grip: Vec3Tuple;
  R: number[][];
  handBasis: [Vec3Tuple, Vec3Tuple, Vec3Tuple];
  meshBasis: [Vec3Tuple, Vec3Tuple, Vec3Tuple];
  scale: number;
  length: number;
  elongated: boolean;
  estimated: boolean;
}

export function computeWeaponPlacement(
  vertices: Vec3Tuple[],
  anchors: [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple],
  opts: { up: UpAxis; length: number; flipTip: boolean; flipRoll: boolean },
  gripIndex: number | null
): PlacementResult {
  const points = vertices.map((point) => mapObjPoint(point, opts.up));
  const { center, extents } = meshFrame(points);
  const elongated = extents[0].size > 1.25 * Math.max(extents[1].size, 1e-9);
  let e1: Vec3Tuple = elongated ? extents[0].axis : [0, 0, 1];
  let e3: Vec3Tuple = elongated ? extents[2].axis : [0, 1, 0];
  const along = (p: Vec3Tuple, axis: Vec3Tuple) => vDot(vSub(p, center), axis);
  const range = (axis: Vec3Tuple) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of points) {
      const t = along(p, axis);
      if (t < lo) lo = t;
      if (t > hi) hi = t;
    }
    return { lo, hi };
  };

  let grip: Vec3Tuple;
  let estimated = false;
  if (gripIndex !== null && Number.isInteger(gripIndex) && points[gripIndex]) {
    grip = points[gripIndex];
    if (vDot(vSub(center, grip), e1) < 0) e1 = vScale(e1, -1);
    if (opts.flipTip) e1 = vScale(e1, -1);
  } else {
    estimated = true;
    let { lo, hi } = range(e1);
    const band = 0.15 * (hi - lo);
    const endRadius = (atLow: boolean) => {
      let sum = 0;
      let count = 0;
      for (const p of points) {
        const t = along(p, e1);
        if (atLow ? t <= lo + band : t >= hi - band) {
          const d = vSub(p, center);
          sum += vLength(vSub(d, vScale(e1, vDot(d, e1))));
          count++;
        }
      }
      return count ? sum / count : Infinity;
    };
    let handleAtLow = endRadius(true) <= endRadius(false);
    if (opts.flipTip) handleAtLow = !handleAtLow;
    if (!handleAtLow) {
      e1 = vScale(e1, -1);
      [lo, hi] = [-hi, -lo];
    }
    const sum: Vec3Tuple = [0, 0, 0];
    let count = 0;
    for (const p of points) {
      if (along(p, e1) <= lo + band) {
        sum[0] += p[0];
        sum[1] += p[1];
        sum[2] += p[2];
        count++;
      }
    }
    const end = count ? vScale(sum, 1 / count) : points[0];
    const wanted = lo + 0.12 * (hi - lo);
    grip = [
      end[0] + e1[0] * (wanted - along(end, e1)),
      end[1] + e1[1] * (wanted - along(end, e1)),
      end[2] + e1[2] * (wanted - along(end, e1)),
    ];
  }

  if (opts.flipRoll) e3 = vScale(e3, -1);
  e3 = vNormalize(vSub(e3, vScale(e1, vDot(e3, e1)))) || [0, 1, 0];
  const e2 = vCross(e3, e1);
  const { lo, hi } = range(e1);
  const length = Math.max(hi - lo, 1e-9);

  const [, n3, n2, n1] = anchors;
  const d = vNormalize(vSub(n1, n2));
  const b = vSub(n3, n2);
  const u3 = d && vNormalize(vSub(b, vScale(d, vDot(b, d))));
  if (!d || !u3) {
    throw new Error('Os nós de ancoragem formam uma base degenerada; desative o ajuste automático.');
  }
  const u2 = vCross(u3, d);
  const R = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      R[i][j] = d[i] * e1[j] + u2[i] * e2[j] + u3[i] * e3[j];
    }
  }
  return {
    hand: n2,
    grip,
    R,
    handBasis: [d, u2, u3],
    meshBasis: [e1, e2, e3],
    scale: opts.length / length,
    length,
    elongated,
    estimated,
  };
}

export function computeBodyTargetPlacement(
  vertices: Vec3Tuple[],
  rig: ParsedWeaponRig,
  mode: 'helm' | 'armor',
  opts: { up: UpAxis; targetSize: number; flipTip: boolean; flipRoll: boolean }
): { origin: Vec3Tuple; meshCenter: Vec3Tuple; scale: number; yawFlip: number } {
  const mapped = vertices.map((v) => mapObjPoint(v, opts.up));
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const [x, y, z] of mapped) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const meshCenter: Vec3Tuple = [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2];
  const meshH = Math.max(maxZ - minZ, 1e-6);

  if (mode === 'helm') {
    const nHead = rig.nodes.get('NHead') || rig.nodes.get('NTop') || [0, 0, rig.height * 0.85];
    const nNeck = rig.nodes.get('NNeck') || nHead;
    const nTop = rig.nodes.get('NTop') || [nHead[0], nHead[1], nHead[2] + rig.height * 0.14];
    const headCenter = vScale(vAdd(nNeck, nTop), 0.5);
    const defaultHeadH = Math.max(vDist(nNeck, nTop) * 1.15, rig.height * 0.16 || 26);
    const wantedH = opts.targetSize > 0 ? opts.targetSize : defaultHeadH;
    return {
      origin: headCenter,
      meshCenter,
      scale: wantedH / meshH,
      yawFlip: opts.flipRoll ? Math.PI : 0,
    };
  }

  // Armor full-body placement
  const nTop = rig.nodes.get('NTop') || [0, 0, rig.height];
  const nNeck = rig.nodes.get('NNeck') || vScale(nTop, 0.84);
  let floorZ = 0;
  for (const [name, pt] of rig.nodes) {
    if (/^N(Ankle|Heel|Toe)/.test(name)) floorZ = Math.min(floorZ, pt[2]);
  }
  const bodyCenter: Vec3Tuple = [nNeck[0], nNeck[1], (floorZ + nNeck[2]) / 2];
  const defaultBodyH = Math.max(nNeck[2] - floorZ, rig.height * 0.84 || 140);
  const wantedH = opts.targetSize > 0 ? opts.targetSize : defaultBodyH;
  return {
    origin: bodyCenter,
    meshCenter,
    scale: wantedH / meshH,
    yawFlip: opts.flipRoll ? Math.PI : 0,
  };
}

export type RotationSpace = 'local' | 'global';

export interface TransformSettings {
  mode: ConverterMode;
  up: UpAxis;
  auto: boolean;
  targetLength: number;
  flipTip: boolean;
  flipRoll: boolean;
  scale: number;
  offsets: Vec3Tuple;
  rotations: Vec3Tuple;
  rotationSpace?: RotationSpace;
  gripVertex: number | null;
}

export function xmlNumber(value: number): string {
  if (!Number.isFinite(value)) throw new Error('A conversão produziu uma coordenada inválida.');
  if (Math.abs(value) < 1e-9) return '0';
  return value.toFixed(7).replace(/\.?0+$/, '');
}

function xmlEscape(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface ConvertAndExportInput {
  mesh: ParsedObjMesh;
  attackMesh: ParsedObjMesh | null;
  drawnAttackEdges: [number, number][];
  rig: ParsedWeaponRig;
  modelId: string;
  settings: TransformSettings;
  weaponSides: (1 | 2)[];
  partSegmentKeys: Record<string, string>;
  autoSkinArmorVertices: boolean;
  referenceXmlText: string | null;
  includeReferencePhysics: boolean;
}

export interface ConvertResult {
  xml: string;
  previewPoints: Vec3Tuple[];
  previewExtras: { points: Vec3Tuple[]; attackEdges: [Vec3Tuple, Vec3Tuple][] }[];
  previewAttackEdges: [Vec3Tuple, Vec3Tuple][];
  previewAnchors: { label: string; points: Vec3Tuple[] }[];
  previewPivot?: { position: Vec3Tuple; axes: [Vec3Tuple, Vec3Tuple, Vec3Tuple] };
  vertexSegmentLabels: string[];
  maxLcc: number;
  attackEdgeCount: number;
  warningNotes: string[];
}

export function convertObjToEclipseXml(input: ConvertAndExportInput): ConvertResult {
  const {
    mesh,
    attackMesh,
    drawnAttackEdges,
    rig,
    modelId,
    settings,
    weaponSides,
    partSegmentKeys,
    autoSkinArmorVertices,
    referenceXmlText,
    includeReferencePhysics,
  } = input;

  const prefix = (slugifyModelId(modelId) || 'custom_model') + '-';
  const refGroups = referenceXmlText ? extractReferenceAnchorGroups(referenceXmlText, rig) : [];
  const warningNotes: string[] = [];
  let maxLcc = 0;

  const rotSpace: RotationSpace = settings.rotationSpace || (settings.mode === 'helm' || settings.mode === 'armor' ? 'global' : 'local');

  const computeManualPivot = (): Vec3Tuple => {
    if (settings.gripVertex !== null && mesh.vertices[settings.gripVertex]) {
      return mapObjPoint(mesh.vertices[settings.gripVertex], settings.up);
    }
    const center: Vec3Tuple = [0, 0, 0];
    for (const v of mesh.vertices) {
      const m = mapObjPoint(v, settings.up);
      center[0] += m[0];
      center[1] += m[1];
      center[2] += m[2];
    }
    const n = Math.max(mesh.vertices.length, 1);
    return [center[0] / n, center[1] / n, center[2] / n];
  };

  const applyPlacementRotation = (
    mapped: Vec3Tuple,
    place: PlacementResult
  ): Vec3Tuple => {
    const relMesh = vSub(mapped, place.grip);
    if (rotSpace === 'local') {
      const [e1, e2, e3] = place.meshBasis;
      const [d, u2, u3] = place.handBasis;
      const c: Vec3Tuple = [vDot(e1, relMesh), vDot(e2, relMesh), vDot(e3, relMesh)];
      const cRot = rotateEuler(c, settings.rotations);
      const rotWorld = vAdd(vAdd(vScale(d, cRot[0]), vScale(u2, cRot[1])), vScale(u3, cRot[2]));
      const scaled = vScale(rotWorld, place.scale * settings.scale);
      return [
        place.hand[0] + scaled[0] + settings.offsets[0],
        place.hand[1] + scaled[1] + settings.offsets[1],
        place.hand[2] + scaled[2] + settings.offsets[2],
      ];
    }
    const local = vScale(matVec(place.R, relMesh), place.scale * settings.scale);
    const rot = rotateEuler(local, settings.rotations);
    return [
      place.hand[0] + rot[0] + settings.offsets[0],
      place.hand[1] + rot[1] + settings.offsets[1],
      place.hand[2] + rot[2] + settings.offsets[2],
    ];
  };

  // Helper for transforming any point in rigid weapon mode
  if (settings.mode === 'weapon') {
    const placements: Record<number, PlacementResult> = {};
    for (const side of weaponSides) {
      const info = side === 1 ? rig.sides[1] : rig.sides[2];
      if (!info) {
        throw new Error(
          `Não encontrei Weapon-Node1_${side}..4_${side} no skeleton.xml.`
        );
      }
      if (settings.auto) {
        placements[side] = computeWeaponPlacement(
          mesh.vertices,
          info.anchors,
          {
            up: settings.up,
            length: settings.targetLength,
            flipTip: settings.flipTip,
            flipRoll: settings.flipRoll,
          },
          settings.gripVertex
        );
      }
    }

    const manualPivot = !settings.auto ? computeManualPivot() : ([0, 0, 0] as Vec3Tuple);

    const transformForSide = (pt: Vec3Tuple, side: 1 | 2): Vec3Tuple => {
      const mapped = mapObjPoint(pt, settings.up);
      const place = settings.auto ? placements[side] : null;
      if (place) {
        return applyPlacementRotation(mapped, place);
      }
      const rel = vScale(vSub(mapped, manualPivot), settings.scale);
      const rot = rotateEuler(rel, settings.rotations);
      return [
        manualPivot[0] + rot[0] + settings.offsets[0],
        manualPivot[1] + rot[1] + settings.offsets[1],
        manualPivot[2] + rot[2] + settings.offsets[2],
      ];
    };

    const nodeXml: string[] = [];
    const edgeXml: string[] = [];
    const figureXml: string[] = [];
    const mainCount = mesh.vertices.length;
    const attackCount = attackMesh ? attackMesh.vertices.length : 0;
    const mass = 1 / Math.max(mainCount + attackCount, 1);
    let nodeBase = 0;
    let edgeBase = 0;
    let triBase = 0;

    const sideViews: { points: Vec3Tuple[]; attackEdges: [Vec3Tuple, Vec3Tuple][] }[] = [];

    for (const side of weaponSides) {
      const info = (side === 1 ? rig.sides[1] : rig.sides[2])!;
      const vertices = mesh.vertices.map((p) => transformForSide(p, side));
      const attackVertices = attackMesh ? attackMesh.vertices.map((p) => transformForSide(p, side)) : [];

      const nodeNames = vertices.map((_, idx) => `${prefix}Node-${nodeBase + idx + 1}`);
      const attackNodeNames = attackVertices.map((_, idx) => `${prefix}Node-${nodeBase + mainCount + idx + 1}`);

      const pushMacroNode = (name: string, pt: Vec3Tuple) => {
        const xmlPt: Vec3Tuple = [pt[0], pt[2], -pt[1]];
        const lcc = calculateLcc(pt, info.anchors);
        for (const w of lcc) maxLcc = Math.max(maxLcc, Math.abs(w));
        const attrs: [string, string][] = [
          ['Type', 'MacroNode'],
          ['X', xmlNumber(xmlPt[0])],
          ['Y', xmlNumber(xmlPt[1])],
          ['Z', xmlNumber(xmlPt[2])],
          ['Mass', xmlNumber(mass)],
          ['Fixed', '0'],
          ['Visible', '1'],
          ['NodesCount', '4'],
          ...info.names.map((cn, idx) => [`ChildNode${idx + 1}`, cn] as [string, string]),
          ...lcc.map((w, idx) => [`LCC${idx + 1}`, xmlNumber(w)] as [string, string]),
        ];
        nodeXml.push(`    <${name} ${attrs.map(([k, v]) => `${k}="${xmlEscape(v)}"`).join(' ')}/>`);
      };

      vertices.forEach((p, idx) => pushMacroNode(nodeNames[idx], p));
      attackVertices.forEach((p, idx) => pushMacroNode(attackNodeNames[idx], p));

      const pushEdges = (
        edges: [number, number][],
        pts: Vec3Tuple[],
        names: string[],
        isAttack: boolean,
        offset: number
      ) => {
        edges.forEach(([a, b], idx) => {
          const length = vDist(pts[a], pts[b]);
          const edgeName = isAttack ? `${prefix}AttackEdge-${offset + idx + 1}_${side}` : `${prefix}Edge-${offset + idx + 1}`;
          const attrs: [string, string][] = [
            ['Type', 'Edge'],
            ['Length', xmlNumber(length)],
            ['WithSign', '0'],
            ['Fixed', '0'],
            ['Visible', '1'],
            ['Collisible', '0'],
            ['SubNodesCount', '0'],
            ['Node1', names[a]],
            ['Node2', names[b]],
            ['End1', names[a]],
            ['End2', names[b]],
          ];
          if (isAttack) {
            attrs.push(['Selectable', '1'], ['Radius', '2'], ['Margin1', '0'], ['Margin2', '0.1'], ['Force', '-1000']);
          }
          edgeXml.push(`    <${edgeName} ${attrs.map(([k, v]) => `${k}="${xmlEscape(v)}"`).join(' ')}/>`);
        });
      };

      pushEdges(mesh.edges, vertices, nodeNames, false, edgeBase);
      edgeBase += mesh.edges.length;
      let attackOffset = 0;
      if (attackMesh) {
        pushEdges(attackMesh.edges, attackVertices, attackNodeNames, true, attackOffset);
        attackOffset += attackMesh.edges.length;
      }
      if (drawnAttackEdges.length) {
        pushEdges(drawnAttackEdges, vertices, nodeNames, true, attackOffset);
      }

      mesh.triangles.forEach((tri, idx) => {
        figureXml.push(
          `    <${prefix}Triangle-${triBase + idx + 1} Type="Triangle" Node1="${nodeNames[tri[0]]}" Node2="${nodeNames[tri[1]]}" Node3="${nodeNames[tri[2]]}" DoubleSided="-1"/>`
        );
      });

      triBase += mesh.triangles.length;
      nodeBase += mainCount + attackCount;

      const edgeSegments: [Vec3Tuple, Vec3Tuple][] = [
        ...(attackMesh ? attackMesh.edges.map(([a, b]) => [attackVertices[a], attackVertices[b]] as [Vec3Tuple, Vec3Tuple]) : []),
        ...drawnAttackEdges.map(([a, b]) => [vertices[a], vertices[b]] as [Vec3Tuple, Vec3Tuple]),
      ];
      sideViews.push({ points: vertices, attackEdges: edgeSegments });

      // Diagnostics
      const lo: Vec3Tuple = [Infinity, Infinity, Infinity];
      const hi: Vec3Tuple = [-Infinity, -Infinity, -Infinity];
      let nearest = Infinity;
      for (const p of vertices) {
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], p[k]);
          hi[k] = Math.max(hi[k], p[k]);
        }
        nearest = Math.min(nearest, vDist(p, info.anchors[2]));
      }
      const size = vDist(lo, hi);
      const label = weaponSides.length > 1 ? `Conjunto ${side}` : 'A arma';
      if (rig.height && size < 0.12 * rig.height) {
        warningNotes.push(`${label} ficou muito pequena (~${Math.round(size)} unid.).`);
      } else if (rig.height && size > 1.45 * rig.height) {
        warningNotes.push(`${label} ficou muito grande (~${Math.round(size)} unid.).`);
      }
      if (rig.height && nearest > 0.18 * rig.height) {
        warningNotes.push(`${label} está a ${Math.round(nearest)} unid. do pulso (Weapon-Node2).`);
      }
    }

    if (maxLcc > 30) {
      warningNotes.push(`LCCs altos (±${Math.round(maxLcc)}); verifique a escala.`);
    }
    const attackEdgeCount = (attackMesh ? attackMesh.edges.length : 0) + drawnAttackEdges.length;
    if (!attackEdgeCount) {
      warningNotes.push('Nenhuma Attack Edge definida (desenhe no preview ou anexe OBJ de linhas para causar dano).');
    }

    let xml =
      `<?xml version="1.0" ?>\n<Scene>\n  <Nodes>\n${nodeXml.join('\n')}\n  </Nodes>\n  <Edges>\n${edgeXml.join('\n')}\n  </Edges>\n  <Figures>\n${figureXml.join('\n')}\n  </Figures>\n</Scene>\n`;

    if (includeReferencePhysics && referenceXmlText) {
      xml = mergeReferenceIntoBaseXml(xml, referenceXmlText, true);
    }

    const primaryPlace = settings.auto ? placements[weaponSides[0]] : null;
    const rawAxes: [Vec3Tuple, Vec3Tuple, Vec3Tuple] =
      primaryPlace && rotSpace === 'local'
        ? primaryPlace.handBasis
        : [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
          ];
    const rotatedPivotAxes = rawAxes.map((ax) => {
      if (primaryPlace && rotSpace === 'local') {
        const [d, u2, u3] = primaryPlace.handBasis;
        const c: Vec3Tuple = [vDot(d, ax), vDot(u2, ax), vDot(u3, ax)];
        const cRot = rotateEuler(c, settings.rotations);
        return vAdd(vAdd(vScale(d, cRot[0]), vScale(u2, cRot[1])), vScale(u3, cRot[2]));
      }
      return rotateEuler(ax, settings.rotations);
    }) as [Vec3Tuple, Vec3Tuple, Vec3Tuple];
    const pivotOrigin = primaryPlace ? primaryPlace.hand : manualPivot;
    const previewPivot = {
      position: [
        pivotOrigin[0] + settings.offsets[0],
        pivotOrigin[1] + settings.offsets[1],
        pivotOrigin[2] + settings.offsets[2],
      ] as Vec3Tuple,
      axes: rotatedPivotAxes,
    };

    return {
      xml,
      previewPoints: sideViews[0].points,
      previewExtras: sideViews.slice(1),
      previewAttackEdges: sideViews[0].attackEdges,
      previewAnchors: weaponSides.map((s) => ({
        label: `Mão ${s}`,
        points: (s === 1 ? rig.sides[1] : rig.sides[2])!.anchors,
      })),
      previewPivot,
      vertexSegmentLabels: mesh.vertices.map(() => `weapon_${weaponSides[0]}`),
      maxLcc,
      attackEdgeCount,
      warningNotes,
    };
  }

  // ---- Multi-segment / Articulated / Helm / Armor Modes ----
  const isWeaponLike = settings.mode === 'articulated';
  let transformGlobal: (pt: Vec3Tuple) => Vec3Tuple;
  let articulatedPlace: PlacementResult | null = null;
  let bodyCenterOrigin: Vec3Tuple | null = null;
  const manualPivot = !settings.auto ? computeManualPivot() : ([0, 0, 0] as Vec3Tuple);

  if (settings.auto && (settings.mode === 'helm' || settings.mode === 'armor')) {
    const bodyPlace = computeBodyTargetPlacement(mesh.vertices, rig, settings.mode, {
      up: settings.up,
      targetSize: settings.targetLength,
      flipTip: settings.flipTip,
      flipRoll: settings.flipRoll,
    });
    bodyCenterOrigin = bodyPlace.origin;
    transformGlobal = (pt: Vec3Tuple) => {
      const mapped = mapObjPoint(pt, settings.up);
      let rel = vScale(vSub(mapped, bodyPlace.meshCenter), bodyPlace.scale * settings.scale);
      if (settings.flipTip) rel = [rel[0], rel[1], -rel[2]];
      if (settings.flipRoll) rel = [-rel[0], -rel[1], rel[2]];
      const rot = rotateEuler(rel, settings.rotations);
      return [
        bodyPlace.origin[0] + rot[0] + settings.offsets[0],
        bodyPlace.origin[1] + rot[1] + settings.offsets[1],
        bodyPlace.origin[2] + rot[2] + settings.offsets[2],
      ];
    };
  } else if (settings.auto && settings.mode === 'articulated') {
    const primaryInfo = rig.sides[weaponSides[0]] || rig.sides[1] || rig.sides[2];
    if (!primaryInfo) {
      throw new Error('Skeleton.xml precisa dos Weapon-Node1..4 para auto-encaixe articulado.');
    }
    const place = computeWeaponPlacement(
      mesh.vertices,
      primaryInfo.anchors,
      {
        up: settings.up,
        length: settings.targetLength,
        flipTip: settings.flipTip,
        flipRoll: settings.flipRoll,
      },
      settings.gripVertex
    );
    articulatedPlace = place;
    transformGlobal = (pt: Vec3Tuple) => applyPlacementRotation(mapObjPoint(pt, settings.up), place);
  } else {
    transformGlobal = (pt: Vec3Tuple) => {
      const mapped = mapObjPoint(pt, settings.up);
      const rel = vScale(vSub(mapped, manualPivot), settings.scale);
      const rot = rotateEuler(rel, settings.rotations);
      return [
        manualPivot[0] + rot[0] + settings.offsets[0],
        manualPivot[1] + rot[1] + settings.offsets[1],
        manualPivot[2] + rot[2] + settings.offsets[2],
      ];
    };
  }

  const transformedVertices = mesh.vertices.map(transformGlobal);
  const transformedAttackVertices = attackMesh ? attackMesh.vertices.map(transformGlobal) : [];

  // Map each vertex index to a segment key
  const vertexSegmentKey = new Array<string>(transformedVertices.length);

  if (settings.mode === 'helm') {
    const helmKey = partSegmentKeys[mesh.parts[0]?.id || 'default'] || 'head';
    vertexSegmentKey.fill(helmKey);
  } else if (settings.mode === 'armor' && autoSkinArmorVertices) {
    const armorBodyBones = BODY_SEGMENTS.filter((s) => !s.key.startsWith('weapon_'));
    for (let i = 0; i < transformedVertices.length; i++) {
      const pt = transformedVertices[i];
      let bestKey = 'torso';
      let bestDist = Infinity;
      for (const seg of armorBodyBones) {
        const a = rig.nodes.get(seg.baseNode);
        const b = rig.nodes.get(seg.tipNode);
        if (!a || !b) continue;
        const d = pointToSegmentDistance(pt, a, b);
        if (d < bestDist) {
          bestDist = d;
          bestKey = seg.key;
        }
      }
      vertexSegmentKey[i] = bestKey;
    }
  } else {
    for (const part of mesh.parts) {
      let sum: Vec3Tuple = [0, 0, 0];
      for (const vi of part.vertexIndices) {
        sum = vAdd(sum, transformedVertices[vi]);
      }
      const centroid = vScale(sum, 1 / Math.max(part.vertexIndices.length, 1));
      const chosenKey =
        partSegmentKeys[part.id] || guessBodySegmentForPart(part.name, centroid, rig, settings.mode);
      for (const vi of part.vertexIndices) {
        vertexSegmentKey[vi] = chosenKey;
      }
    }
    for (let i = 0; i < vertexSegmentKey.length; i++) {
      if (!vertexSegmentKey[i]) {
        vertexSegmentKey[i] = settings.mode === 'articulated' ? 'weapon_1' : 'torso';
      }
    }
  }

  // Resolve anchors once per unique segment key used
  const resolvedAnchorsMap = new Map<
    string,
    { names: [string, string, string, string]; anchors: [Vec3Tuple, Vec3Tuple, Vec3Tuple, Vec3Tuple] }
  >();
  for (const key of new Set(vertexSegmentKey)) {
    resolvedAnchorsMap.set(key, resolveSegmentAnchors(rig, key, refGroups));
  }

  const nodeXml: string[] = [];
  const edgeXml: string[] = [];
  const figureXml: string[] = [];
  const mainCount = transformedVertices.length;
  const attackCount = transformedAttackVertices.length;
  const mass = 1 / Math.max(mainCount + attackCount, 1);

  const nodeNames = transformedVertices.map((_, idx) => `${prefix}Node-${idx + 1}`);
  const attackNodeNames = transformedAttackVertices.map((_, idx) => `${prefix}Node-${mainCount + idx + 1}`);

  const pushMacro = (name: string, pt: Vec3Tuple, segKey: string) => {
    const anchorInfo = resolvedAnchorsMap.get(segKey) || resolvedAnchorsMap.values().next().value!;
    const xmlPt: Vec3Tuple = [pt[0], pt[2], -pt[1]];
    const lcc = calculateLcc(pt, anchorInfo.anchors);
    for (const w of lcc) maxLcc = Math.max(maxLcc, Math.abs(w));
    const attrs: [string, string][] = [
      ['Type', 'MacroNode'],
      ['X', xmlNumber(xmlPt[0])],
      ['Y', xmlNumber(xmlPt[1])],
      ['Z', xmlNumber(xmlPt[2])],
      ['Mass', xmlNumber(mass)],
      ['Fixed', '0'],
      ['Visible', '1'],
      ['NodesCount', '4'],
      ...anchorInfo.names.map((cn, idx) => [`ChildNode${idx + 1}`, cn] as [string, string]),
      ...lcc.map((w, idx) => [`LCC${idx + 1}`, xmlNumber(w)] as [string, string]),
    ];
    nodeXml.push(`    <${name} ${attrs.map(([k, v]) => `${k}="${xmlEscape(v)}"`).join(' ')}/>`);
  };

  transformedVertices.forEach((p, idx) => pushMacro(nodeNames[idx], p, vertexSegmentKey[idx]));
  transformedAttackVertices.forEach((p, idx) => {
    // Bind attack node to nearest vertex's segment
    let nearestSeg = vertexSegmentKey[0] || 'weapon_1';
    let minD = Infinity;
    for (let i = 0; i < transformedVertices.length; i++) {
      const d = vDist(p, transformedVertices[i]);
      if (d < minD) {
        minD = d;
        nearestSeg = vertexSegmentKey[i];
      }
    }
    pushMacro(attackNodeNames[idx], p, nearestSeg);
  });

  mesh.edges.forEach(([a, b], idx) => {
    const len = vDist(transformedVertices[a], transformedVertices[b]);
    const attrs = [
      `Type="Edge"`,
      `Length="${xmlNumber(len)}"`,
      `WithSign="0"`,
      `Fixed="0"`,
      `Visible="1"`,
      `Collisible="0"`,
      `SubNodesCount="0"`,
      `Node1="${nodeNames[a]}"`,
      `Node2="${nodeNames[b]}"`,
      `End1="${nodeNames[a]}"`,
      `End2="${nodeNames[b]}"`,
    ];
    edgeXml.push(`    <${prefix}Edge-${idx + 1} ${attrs.join(' ')}/>`);
  });

  const attackSegments: [Vec3Tuple, Vec3Tuple][] = [];
  if (isWeaponLike) {
    let attackIdx = 0;
    const emitAttackEdge = (n1: string, n2: string, p1: Vec3Tuple, p2: Vec3Tuple, segKey: string) => {
      attackIdx++;
      const sideTag = segKey.endsWith('_2') ? '_2' : '_1';
      const len = vDist(p1, p2);
      const attrs = [
        `Type="Edge"`,
        `Length="${xmlNumber(len)}"`,
        `WithSign="0"`,
        `Fixed="0"`,
        `Visible="1"`,
        `Collisible="0"`,
        `SubNodesCount="0"`,
        `Node1="${n1}"`,
        `Node2="${n2}"`,
        `End1="${n1}"`,
        `End2="${n2}"`,
        `Selectable="1"`,
        `Radius="2"`,
        `Margin1="0"`,
        `Margin2="0.1"`,
        `Force="-1000"`,
      ];
      edgeXml.push(`    <${prefix}AttackEdge-${attackIdx}${sideTag} ${attrs.join(' ')}/>`);
      attackSegments.push([p1, p2]);
    };

    if (attackMesh) {
      attackMesh.edges.forEach(([a, b]) => {
        emitAttackEdge(
          attackNodeNames[a],
          attackNodeNames[b],
          transformedAttackVertices[a],
          transformedAttackVertices[b],
          vertexSegmentKey[0] || 'weapon_1'
        );
      });
    }
    drawnAttackEdges.forEach(([a, b]) => {
      emitAttackEdge(
        nodeNames[a],
        nodeNames[b],
        transformedVertices[a],
        transformedVertices[b],
        vertexSegmentKey[a] || 'weapon_1'
      );
    });

    if (!attackIdx) {
      warningNotes.push('Nenhuma Attack Edge desenhada (marque pares de vértices no preview para causar dano).');
    }
  }

  mesh.triangles.forEach((tri, idx) => {
    figureXml.push(
      `    <${prefix}Triangle-${idx + 1} Type="Triangle" Node1="${nodeNames[tri[0]]}" Node2="${nodeNames[tri[1]]}" Node3="${nodeNames[tri[2]]}" DoubleSided="-1"/>`
    );
  });

  if (maxLcc > 35) {
    warningNotes.push(`LCCs altos (±${Math.round(maxLcc)}); confira se o modelo está encaixado perto dos ossos escolhidos.`);
  }

  let xml =
    `<?xml version="1.0" ?>\n<Scene>\n  <Nodes>\n${nodeXml.join('\n')}\n  </Nodes>\n  <Edges>\n${edgeXml.join('\n')}\n  </Edges>\n  <Figures>\n${figureXml.join('\n')}\n  </Figures>\n</Scene>\n`;

  if (includeReferencePhysics && referenceXmlText) {
    xml = mergeReferenceIntoBaseXml(xml, referenceXmlText, true);
  }

  const previewAnchors = Array.from(resolvedAnchorsMap.entries()).map(([k, info]) => ({
    label: k,
    points: info.anchors,
  }));

  const rawAxes: [Vec3Tuple, Vec3Tuple, Vec3Tuple] =
    articulatedPlace && rotSpace === 'local'
      ? articulatedPlace.handBasis
      : [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ];
  const rotatedPivotAxes = rawAxes.map((ax) => {
    if (articulatedPlace && rotSpace === 'local') {
      const [d, u2, u3] = articulatedPlace.handBasis;
      const c: Vec3Tuple = [vDot(d, ax), vDot(u2, ax), vDot(u3, ax)];
      const cRot = rotateEuler(c, settings.rotations);
      return vAdd(vAdd(vScale(d, cRot[0]), vScale(u2, cRot[1])), vScale(u3, cRot[2]));
    }
    return rotateEuler(ax, settings.rotations);
  }) as [Vec3Tuple, Vec3Tuple, Vec3Tuple];
  const pivotOrigin = articulatedPlace ? articulatedPlace.hand : bodyCenterOrigin || manualPivot;
  const previewPivot = {
    position: [
      pivotOrigin[0] + settings.offsets[0],
      pivotOrigin[1] + settings.offsets[1],
      pivotOrigin[2] + settings.offsets[2],
    ] as Vec3Tuple,
    axes: rotatedPivotAxes,
  };

  return {
    xml,
    previewPoints: transformedVertices,
    previewExtras: [],
    previewAttackEdges: attackSegments,
    previewAnchors,
    previewPivot,
    vertexSegmentLabels: vertexSegmentKey,
    maxLcc,
    attackEdgeCount: attackSegments.length,
    warningNotes,
  };
}
