import type {
  DiagnosticIssue,
  ModConfig,
  ParsedEdge3D,
  ParsedModelData,
  ParsedNode3D,
  ParsedTriangle3D,
  WeaponItem,
} from '../types/mod';
import { normalizeSubtype, subtypeToXmlPrefix } from './subtypes';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BasisFrame {
  childNames: [string, string, string, string];
  points: [Vec3, Vec3, Vec3, Vec3];
}

export function safeXmlDoc(xml: string): { ok: true; doc: Document } | { ok: false; error: string } {
  if (!xml || !xml.trim()) {
    return { ok: false, error: 'XML vazio.' };
  }
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const err = doc.querySelector('parsererror');
  if (err) {
    return { ok: false, error: 'XML inválido: ' + (err.textContent || '').trim().slice(0, 180) };
  }
  return { ok: true, doc };
}

export function directChildByTag(doc: Document, tag: string): Element | null {
  return (
    Array.from(doc.getElementsByTagName('*')).find(
      (el) => el.tagName.toLowerCase() === tag.toLowerCase()
    ) || null
  );
}

function attrNumber(el: Element, name: string, fallback = 0): number {
  const raw = el.getAttribute(name);
  if (raw === null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function attrNullableNumber(el: Element, name: string): number | null {
  const raw = el.getAttribute(name);
  if (raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function getAttr(el: Element, names: string[]): string | null {
  for (const n of names) {
    const v = el.getAttribute(n);
    if (v !== null && v !== '') return v;
  }
  return null;
}

function safeXmlNumber(v: number): string {
  return Number(Number(v).toFixed(6)).toString();
}

export function detectHandSuffix(name: string, childNode1?: string | null): '_1' | '_2' | '' {
  if (childNode1 && childNode1.endsWith('_1')) return '_1';
  if (childNode1 && childNode1.endsWith('_2')) return '_2';
  if (/_1($|_)/.test(name)) return '_1';
  if (/_2($|_)/.test(name)) return '_2';
  return '';
}

function solve4x4(A: number[][], b: number[]): number[] | null {
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < 4; col++) {
    let piv = col;
    for (let r = col + 1; r < 4; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    }
    [M[col], M[piv]] = [M[piv], M[col]];
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-11) return null;
    for (let j = col; j < 5; j++) M[col][j] /= diag;
    for (let r = 0; r < 4; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j < 5; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }
  return [M[0][4], M[1][4], M[2][4], M[3][4]];
}

/**
 * Reconstructs the 4 Weapon-Node parent positions from existing MacroNodes in the XML
 * that share the exact same 4 ChildNode names (preferring mesh nodes over WEAPON_* reference nodes).
 */
export function reconstructBasisFrames(
  macroElements: Element[],
  knownNodes: Map<string, Vec3>
): Map<string, BasisFrame> {
  const frames = new Map<string, BasisFrame>();
  const groups = new Map<string, { childNames: [string, string, string, string]; meshEls: Element[]; allEls: Element[] }>();

  for (const el of macroElements) {
    const count = Number(el.getAttribute('NodesCount')) || 0;
    if (count !== 4) continue;
    const c1 = el.getAttribute('ChildNode1');
    const c2 = el.getAttribute('ChildNode2');
    const c3 = el.getAttribute('ChildNode3');
    const c4 = el.getAttribute('ChildNode4');
    if (!c1 || !c2 || !c3 || !c4) continue;
    if (!['X', 'Y', 'Z'].every((a) => el.hasAttribute(a))) continue;
    if (!['LCC1', 'LCC2', 'LCC3', 'LCC4'].every((a) => el.hasAttribute(a))) continue;

    const key = [c1, c2, c3, c4].join('|');
    if (!groups.has(key)) {
      groups.set(key, { childNames: [c1, c2, c3, c4], meshEls: [], allEls: [] });
    }
    const g = groups.get(key)!;
    g.allEls.push(el);
    if (!/^WEAPON_/i.test(el.tagName)) {
      g.meshEls.push(el);
    }
  }

  for (const [key, g] of groups.entries()) {
    // If all 4 child nodes are already resolved from dependenciesXml, use them directly
    if (g.childNames.every((cn) => knownNodes.has(cn))) {
      const pts = g.childNames.map((cn) => knownNodes.get(cn)!) as [Vec3, Vec3, Vec3, Vec3];
      frames.set(key, { childNames: g.childNames, points: pts });
      continue;
    }

    const candidates = g.meshEls.length >= 4 ? g.meshEls : g.allEls;
    if (candidates.length < 4) continue;

    const ATA: number[][] = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const ATb: number[][] = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];

    for (const el of candidates) {
      const l = [
        attrNumber(el, 'LCC1'),
        attrNumber(el, 'LCC2'),
        attrNumber(el, 'LCC3'),
        attrNumber(el, 'LCC4'),
      ];
      const p = [attrNumber(el, 'X'), attrNumber(el, 'Y'), attrNumber(el, 'Z')];
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          ATA[r][c] += l[r] * l[c];
        }
        for (let d = 0; d < 3; d++) {
          ATb[d][r] += l[r] * p[d];
        }
      }
    }

    const colX = solve4x4(ATA, ATb[0]);
    const colY = solve4x4(ATA, ATb[1]);
    const colZ = solve4x4(ATA, ATb[2]);
    if (!colX || !colY || !colZ) continue;

    const points: [Vec3, Vec3, Vec3, Vec3] = [
      { x: colX[0], y: colY[0], z: colZ[0] },
      { x: colX[1], y: colY[1], z: colZ[1] },
      { x: colX[2], y: colY[2], z: colZ[2] },
      { x: colX[3], y: colY[3], z: colZ[3] },
    ];
    frames.set(key, { childNames: g.childNames, points });
  }

  return frames;
}

export function worldToMacroLcc(pos: Vec3, frame: BasisFrame): [number, number, number, number] | null {
  const [p0, p1, p2, p3] = frame.points;
  const A = [
    [p0.x, p1.x, p2.x, p3.x],
    [p0.y, p1.y, p2.y, p3.y],
    [p0.z, p1.z, p2.z, p3.z],
    [1, 1, 1, 1],
  ];
  const w = solve4x4(A, [pos.x, pos.y, pos.z, 1]);
  if (!w || w.some((v) => !Number.isFinite(v))) return null;
  return [w[0], w[1], w[2], w[3]];
}

export function combineDependencyForPreview(modelXml: string, dependenciesXml?: string): string {
  if (!modelXml || !dependenciesXml) return modelXml;
  const model = safeXmlDoc(modelXml);
  const deps = safeXmlDoc(dependenciesXml);
  if (!model.ok || !deps.ok) return modelXml;
  for (const tag of ['Nodes', 'Edges']) {
    const target = directChildByTag(model.doc, tag);
    const source = directChildByTag(deps.doc, tag);
    if (!target || !source) continue;
    const existing = new Set(Array.from(target.children).map((el) => el.tagName));
    for (const el of Array.from(source.children)) {
      if (!existing.has(el.tagName)) {
        target.appendChild(el.cloneNode(true));
        existing.add(el.tagName);
      }
    }
  }
  return new XMLSerializer().serializeToString(model.doc);
}

export function parseModelData(xml: string, dependenciesXml?: string): ParsedModelData {
  const parsed = safeXmlDoc(xml);
  if (!parsed.ok) {
    return {
      error: parsed.error,
      nodes: [],
      edges: [],
      triangles: [],
      nodeMap: new Map(),
      missingNodeAttrsCount: 0,
      mismatchedEndAttrsCount: 0,
      staticHitboxNodes: [],
      detectedWeaponPrefixes: [],
      missingDoubleSidedCount: 0,
    };
  }

  const doc = parsed.doc;
  const nodesRoot = directChildByTag(doc, 'Nodes');
  const nodeElements = nodesRoot ? Array.from(nodesRoot.children) : [];

  const nodeMap = new Map<string, ParsedNode3D>();
  const knownVec3 = new Map<string, Vec3>();
  const macroQueue: Element[] = [];
  const prefixSet = new Set<string>();
  const staticHitboxNodes: string[] = [];

  for (const el of nodeElements) {
    const type = (el.getAttribute('Type') || '').toLowerCase();
    const name = el.tagName;
    const prefixMatch = name.match(/^(WEAPON_[A-Z0-9_]+)-/i);
    if (prefixMatch) prefixSet.add(prefixMatch[1].toUpperCase());

    if (type === 'node' || (!type && ['node'].includes(name.toLowerCase()))) {
      const x = attrNumber(el, 'X');
      const y = attrNumber(el, 'Y');
      const z = attrNumber(el, 'Z');
      const isWeaponAnchor = /^Weapon-Node/i.test(name);
      const isStaticBrokenHitbox =
        /^HITBOX_/i.test(name) || (!isWeaponAnchor && ['MC1', 'MC2', 'MC3', 'MC4'].some((a) => el.hasAttribute(a)));
      if (isStaticBrokenHitbox) staticHitboxNodes.push(name);

      const pNode: ParsedNode3D = {
        name,
        x,
        y,
        z,
        macro: false,
        handSuffix: detectHandSuffix(name),
        isWeaponAnchor,
        isStaticBrokenHitbox,
        childNodes: [],
        lcc: [],
        mc: [],
        mass: attrNumber(el, 'Mass', 1),
      };
      nodeMap.set(name, pNode);
      knownVec3.set(name, { x, y, z });
    } else if (type === 'macronode' || /MacroNode/i.test(type) || /MacroNode/i.test(name)) {
      macroQueue.push(el);
    }
  }

  // Merge dependency skeleton nodes ONLY for resolving MacroNodes / 3D preview
  // (never include dependency edges/triangles/nodes in weapon diagnostics)
  if (dependenciesXml) {
    const depsParsed = safeXmlDoc(dependenciesXml);
    if (depsParsed.ok) {
      const depNodesRoot = directChildByTag(depsParsed.doc, 'Nodes');
      if (depNodesRoot) {
        for (const el of Array.from(depNodesRoot.children)) {
          const name = el.tagName;
          if (nodeMap.has(name)) continue;
          const type = (el.getAttribute('Type') || '').toLowerCase();
          if (type === 'node' || !type) {
            const x = attrNumber(el, 'X');
            const y = attrNumber(el, 'Y');
            const z = attrNumber(el, 'Z');
            const isWeaponAnchor = /^Weapon-Node/i.test(name);
            nodeMap.set(name, {
              name,
              x,
              y,
              z,
              macro: false,
              handSuffix: detectHandSuffix(name),
              isWeaponAnchor,
              isStaticBrokenHitbox: false,
              childNodes: [],
              lcc: [],
              mc: [],
              mass: attrNumber(el, 'Mass', 1),
            });
            knownVec3.set(name, { x, y, z });
          } else if (type === 'macronode' || /MacroNode/i.test(type)) {
            macroQueue.push(el);
          }
        }
      }
    }
  }

  // Reconstruct Weapon-Node frames from mesh MacroNodes when skeleton.xml isn't loaded
  const frames = reconstructBasisFrames(macroQueue, knownVec3);
  for (const frame of frames.values()) {
    frame.childNames.forEach((cn, idx) => {
      if (!knownVec3.has(cn)) {
        knownVec3.set(cn, frame.points[idx]);
      }
      if (!nodeMap.has(cn)) {
        nodeMap.set(cn, {
          name: cn,
          ...frame.points[idx],
          macro: false,
          handSuffix: detectHandSuffix(cn),
          isWeaponAnchor: true,
          isStaticBrokenHitbox: false,
          childNodes: [],
          lcc: [],
          mc: [],
          mass: 1,
        });
      }
    });
  }

  for (let pass = 0; pass < macroQueue.length + 1; pass++) {
    let progress = false;
    for (const el of macroQueue) {
      if (nodeMap.has(el.tagName)) continue;
      const count = Math.max(1, Math.min(16, Number(el.getAttribute('NodesCount')) || 4));
      let x = 0;
      let y = 0;
      let z = 0;
      let hasChild = false;
      let ready = true;
      const childNodes: string[] = [];
      const lcc: number[] = [];
      const mc: number[] = [];

      for (let i = 1; i <= count; i++) {
        const child = el.getAttribute('ChildNode' + i);
        if (!child) continue;
        hasChild = true;
        childNodes.push(child);
        const n = nodeMap.get(child);
        if (!n) {
          ready = false;
          break;
        }
        const weight = attrNumber(el, 'LCC' + i, 0);
        lcc.push(weight);
        mc.push(attrNumber(el, 'MC' + i, 0));
        x += n.x * weight;
        y += n.y * weight;
        z += n.z * weight;
      }

      if (hasChild && ready) {
        nodeMap.set(el.tagName, {
          name: el.tagName,
          x,
          y,
          z,
          macro: true,
          handSuffix: detectHandSuffix(el.tagName, childNodes[0]),
          isWeaponAnchor: false,
          isStaticBrokenHitbox: false,
          childNodes,
          lcc,
          mc,
          mass: attrNumber(el, 'Mass', 1),
        });
        progress = true;
      } else if (!hasChild && ['X', 'Y', 'Z'].every((a) => el.hasAttribute(a))) {
        nodeMap.set(el.tagName, {
          name: el.tagName,
          x: attrNumber(el, 'X'),
          y: attrNumber(el, 'Y'),
          z: attrNumber(el, 'Z'),
          macro: true,
          handSuffix: detectHandSuffix(el.tagName),
          isWeaponAnchor: false,
          isStaticBrokenHitbox: false,
          childNodes: [],
          lcc: [],
          mc: [],
          mass: attrNumber(el, 'Mass', 1),
        });
        progress = true;
      }
    }
    if (!progress) break;
  }

  const edgesRoot = directChildByTag(doc, 'Edges');
  const edgeElements = edgesRoot ? Array.from(edgesRoot.children) : [];
  const edges: ParsedEdge3D[] = [];
  let missingNodeAttrsCount = 0;
  let mismatchedEndAttrsCount = 0;

  for (const el of edgeElements) {
    const type = (el.getAttribute('Type') || '').toLowerCase();
    if (type && type !== 'edge' && !/Edge/i.test(el.tagName)) continue;

    const strictNode1 = el.getAttribute('Node1');
    const strictNode2 = el.getAttribute('Node2');
    const node1 = getAttr(el, ['Node1', 'node1', 'StartNode', 'NodeA']);
    const node2 = getAttr(el, ['Node2', 'node2', 'EndNode', 'NodeB']);
    const end1 = getAttr(el, ['End1', 'end1']);
    const end2 = getAttr(el, ['End2', 'end2']);

    const a = node1 || end1;
    const b = node2 || end2;

    const hasStrictNodeAttrs = Boolean(strictNode1 && strictNode2);
    const hasEndAttrs = Boolean(end1 && end2);
    if (a && b && !hasStrictNodeAttrs) missingNodeAttrsCount++;
    if (hasStrictNodeAttrs && hasEndAttrs && (strictNode1 !== end1 || strictNode2 !== end2)) {
      mismatchedEndAttrsCount++;
    }

    const prefixMatch = el.tagName.match(/^(WEAPON_[A-Z0-9_]+)-/i);
    if (prefixMatch) prefixSet.add(prefixMatch[1].toUpperCase());

    if (a && b && nodeMap.has(a) && nodeMap.has(b)) {
      const radius = attrNumber(el, 'Radius', 1);
      const force = attrNullableNumber(el, 'Force');
      const margin1 = attrNullableNumber(el, 'Margin1');
      const margin2 = attrNullableNumber(el, 'Margin2');
      const isCustomAttackEdge = /AttackEdge/i.test(el.tagName);
      const isReferenceEdge = /^WEAPON_/i.test(el.tagName);
      const hasCombatProps = el.hasAttribute('Radius') || (force !== null && Math.abs(force) > 10);
      const attack =
        isCustomAttackEdge ||
        (isReferenceEdge && (hasCombatProps || /Edge(2|18|19|20)/i.test(el.tagName))) ||
        hasCombatProps ||
        /(?:^|[^a-z])attack|Attack(?=[_-]?\d|$)/i.test(el.tagName + ' ' + (el.getAttribute('Name') || ''));

      edges.push({
        name: el.tagName,
        a,
        b,
        hasNodeAttrs: hasStrictNodeAttrs,
        hasEndAttrs,
        node1,
        node2,
        end1,
        end2,
        radius,
        margin1,
        margin2,
        force,
        length: attrNullableNumber(el, 'Length'),
        attack,
        isCustomAttackEdge,
        isReferenceEdge,
      });
    }
  }

  const figureRoot = directChildByTag(doc, 'Figures');
  let figureElements = figureRoot ? Array.from(figureRoot.getElementsByTagName('*')) : [];
  if (!figureElements.length) {
    figureElements = Array.from(doc.getElementsByTagName('*')).filter(
      (el) => /Triangle/i.test(el.tagName) || (el.getAttribute('Type') || '').toLowerCase() === 'triangle'
    );
  }

  const triangles: ParsedTriangle3D[] = [];
  let missingDoubleSidedCount = 0;

  for (const el of figureElements) {
    const type = (el.getAttribute('Type') || '').toLowerCase();
    if (type !== 'triangle' && !/Triangle/i.test(el.tagName)) continue;
    if (!el.hasAttribute('DoubleSided')) missingDoubleSidedCount++;

    const r1 = getAttr(el, ['Node1', 'node1', 'Vertex1']);
    const r2 = getAttr(el, ['Node2', 'node2', 'Vertex2']);
    const r3 = getAttr(el, ['Node3', 'node3', 'Vertex3']);
    if (r1 && r2 && r3 && nodeMap.has(r1) && nodeMap.has(r2) && nodeMap.has(r3)) {
      triangles.push({
        a: nodeMap.get(r1)!,
        b: nodeMap.get(r2)!,
        c: nodeMap.get(r3)!,
        doubleSided: el.hasAttribute('DoubleSided'),
      });
    }
  }

  return {
    nodes: Array.from(nodeMap.values()),
    edges,
    triangles,
    nodeMap,
    missingNodeAttrsCount,
    mismatchedEndAttrsCount,
    staticHitboxNodes,
    detectedWeaponPrefixes: Array.from(prefixSet),
    missingDoubleSidedCount,
  };
}

export interface RepairSummary {
  xml: string;
  convertedStaticNodes: number;
  syncedEdgeNodeAttrs: number;
  fixedMismatchedEnds: number;
  enrichedAttackEdges: number;
  addedDoubleSided: number;
}

export function repairWeaponXml(
  xmlText: string,
  options: { doubleSided?: boolean; enrichCustomAttackEdges?: boolean; dependenciesXml?: string } = {}
): RepairSummary {
  const { doubleSided = true, enrichCustomAttackEdges = true, dependenciesXml } = options;
  const parsed = safeXmlDoc(xmlText);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const doc = parsed.doc;
  const nodesRoot = directChildByTag(doc, 'Nodes');
  const edgesRoot = directChildByTag(doc, 'Edges');
  if (!nodesRoot || !edgesRoot) {
    throw new Error('O XML precisa conter as tags <Nodes> e <Edges>.');
  }

  const nodeEls = Array.from(nodesRoot.children);
  const macroEls = nodeEls.filter(
    (el) => (el.getAttribute('Type') || '').toLowerCase() === 'macronode' || /MacroNode/i.test(el.tagName)
  );
  const knownVec3 = new Map<string, Vec3>();
  for (const el of nodeEls) {
    if ((el.getAttribute('Type') || '').toLowerCase() === 'node' && /^Weapon-Node/i.test(el.tagName)) {
      knownVec3.set(el.tagName, {
        x: attrNumber(el, 'X'),
        y: attrNumber(el, 'Y'),
        z: attrNumber(el, 'Z'),
      });
    }
  }

  if (dependenciesXml) {
    const depsParsed = safeXmlDoc(dependenciesXml);
    if (depsParsed.ok) {
      const depNodes = directChildByTag(depsParsed.doc, 'Nodes');
      if (depNodes) {
        for (const el of Array.from(depNodes.children)) {
          if (
            !knownVec3.has(el.tagName) &&
            (el.getAttribute('Type') || '').toLowerCase() === 'node' &&
            /^Weapon-Node/i.test(el.tagName)
          ) {
            knownVec3.set(el.tagName, {
              x: attrNumber(el, 'X'),
              y: attrNumber(el, 'Y'),
              z: attrNumber(el, 'Z'),
            });
          }
        }
      }
    }
  }

  const frames = reconstructBasisFrames(macroEls, knownVec3);
  const findFrameForHand = (suffix: '_1' | '_2' | ''): BasisFrame | null => {
    for (const f of frames.values()) {
      if (suffix === '' && !f.childNames[0].endsWith('_1') && !f.childNames[0].endsWith('_2')) return f;
      if (suffix && f.childNames[0].endsWith(suffix)) return f;
    }
    return frames.values().next().value || null;
  };

  let convertedStaticNodes = 0;
  for (const el of nodeEls) {
    const type = (el.getAttribute('Type') || '').toLowerCase();
    const isBrokenStatic =
      type === 'node' &&
      !/^Weapon-Node/i.test(el.tagName) &&
      (/^HITBOX_/i.test(el.tagName) || ['MC1', 'MC2', 'MC3', 'MC4'].some((a) => el.hasAttribute(a)));

    if (!isBrokenStatic) continue;

    const hand = detectHandSuffix(el.tagName);
    const frame = findFrameForHand(hand);
    if (!frame) continue;

    const pos = { x: attrNumber(el, 'X'), y: attrNumber(el, 'Y'), z: attrNumber(el, 'Z') };
    const lcc = worldToMacroLcc(pos, frame);
    if (!lcc) continue;

    const mass = attrNumber(el, 'Mass', 0.25);
    const mcScale = mass / 0.2857142857;

    el.setAttribute('Type', 'MacroNode');
    el.setAttribute('NodesCount', '4');
    frame.childNames.forEach((cn, idx) => {
      el.setAttribute(`ChildNode${idx + 1}`, cn);
      el.setAttribute(`LCC${idx + 1}`, safeXmlNumber(lcc[idx]));
      el.setAttribute(`MC${idx + 1}`, safeXmlNumber(lcc[idx] * mcScale));
    });
    convertedStaticNodes++;
  }

  let syncedEdgeNodeAttrs = 0;
  let fixedMismatchedEnds = 0;
  let enrichedAttackEdges = 0;

  for (const el of Array.from(edgesRoot.children)) {
    const type = (el.getAttribute('Type') || '').toLowerCase();
    if (type && type !== 'edge' && !/Edge/i.test(el.tagName)) continue;

    const strictN1 = el.getAttribute('Node1');
    const strictN2 = el.getAttribute('Node2');
    const strictE1 = el.getAttribute('End1');
    const strictE2 = el.getAttribute('End2');

    const altN1 = getAttr(el, ['Node1', 'node1', 'StartNode', 'NodeA']);
    const altN2 = getAttr(el, ['Node2', 'node2', 'EndNode', 'NodeB']);
    const altE1 = getAttr(el, ['End1', 'end1']);
    const altE2 = getAttr(el, ['End2', 'end2']);

    const resolved1 = altN1 || altE1;
    const resolved2 = altN2 || altE2;

    if ((!strictN1 || !strictN2) && resolved1 && resolved2) {
      el.setAttribute('Node1', resolved1);
      el.setAttribute('Node2', resolved2);
      if (!strictE1 || !strictE2) {
        el.setAttribute('End1', resolved1);
        el.setAttribute('End2', resolved2);
      }
      syncedEdgeNodeAttrs++;
    } else if (strictN1 && strictN2 && (!strictE1 || !strictE2 || strictE1 !== strictN1 || strictE2 !== strictN2)) {
      el.setAttribute('End1', strictN1);
      el.setAttribute('End2', strictN2);
      fixedMismatchedEnds++;
    }

    if (enrichCustomAttackEdges && /AttackEdge/i.test(el.tagName)) {
      let changed = false;
      if (!el.hasAttribute('Selectable')) {
        el.setAttribute('Selectable', '1');
        changed = true;
      }
      if (!el.hasAttribute('Radius')) {
        el.setAttribute('Radius', '2');
        changed = true;
      }
      if (!el.hasAttribute('Margin1')) {
        el.setAttribute('Margin1', '0');
        changed = true;
      }
      if (!el.hasAttribute('Margin2')) {
        el.setAttribute('Margin2', '0.1');
        changed = true;
      }
      if (!el.hasAttribute('Force')) {
        el.setAttribute('Force', '-1000');
        changed = true;
      }
      if (changed) enrichedAttackEdges++;
    }
  }

  let addedDoubleSided = 0;
  if (doubleSided) {
    const allEls = Array.from(doc.getElementsByTagName('*'));
    for (const el of allEls) {
      const type = (el.getAttribute('Type') || '').toLowerCase();
      if ((type === 'triangle' || /Triangle/i.test(el.tagName)) && !el.hasAttribute('DoubleSided')) {
        el.setAttribute('DoubleSided', '-1');
        addedDoubleSided++;
      }
    }
  }

  return {
    xml: new XMLSerializer().serializeToString(doc),
    convertedStaticNodes,
    syncedEdgeNodeAttrs,
    fixedMismatchedEnds,
    enrichedAttackEdges,
    addedDoubleSided,
  };
}

export function updateAttackEdgeEndpoint(
  xmlText: string,
  edgeName: string,
  end: 'a' | 'b',
  newPos: Vec3,
  dependenciesXml?: string
): string {
  const parsed = safeXmlDoc(xmlText);
  if (!parsed.ok) throw new Error(parsed.error);
  const doc = parsed.doc;
  const nodesRoot = directChildByTag(doc, 'Nodes');
  const edgesRoot = directChildByTag(doc, 'Edges');
  if (!nodesRoot || !edgesRoot) throw new Error('XML precisa ter <Nodes> e <Edges>.');

  const edgeEl = Array.from(edgesRoot.children).find((el) => el.tagName === edgeName);
  if (!edgeEl) throw new Error(`Edge ${edgeName} não encontrada no XML principal.`);

  const modelData = parseModelData(xmlText, dependenciesXml);
  if (modelData.error) throw new Error(modelData.error);
  const edgeData = modelData.edges.find((e) => e.name === edgeName);
  if (!edgeData) throw new Error(`Não foi possível resolver os nós da Edge ${edgeName}.`);

  const nodeEls = Array.from(nodesRoot.children);
  const macroEls = nodeEls.filter(
    (el) => (el.getAttribute('Type') || '').toLowerCase() === 'macronode' || /MacroNode/i.test(el.tagName)
  );
  const knownVec3 = new Map<string, Vec3>();
  for (const n of modelData.nodes) {
    if (n.isWeaponAnchor) knownVec3.set(n.name, { x: n.x, y: n.y, z: n.z });
  }
  const frames = reconstructBasisFrames(macroEls, knownVec3);

  const refName = end === 'b' ? edgeData.b : edgeData.a;
  const otherRefName = end === 'b' ? edgeData.a : edgeData.b;
  const existingNodeEl = nodeEls.find((el) => el.tagName === refName) || null;
  const hand = detectHandSuffix(refName, existingNodeEl?.getAttribute('ChildNode1')) || detectHandSuffix(edgeName);

  const pickFrame = (): BasisFrame | null => {
    for (const f of frames.values()) {
      if (hand === '' && !f.childNames[0].endsWith('_1') && !f.childNames[0].endsWith('_2')) return f;
      if (hand && f.childNames[0].endsWith(hand)) return f;
    }
    return frames.values().next().value || null;
  };

  const frame = pickFrame();
  const isAlreadyDedicated = /^HITBOX_/i.test(refName) && existingNodeEl !== null;

  let targetEl = existingNodeEl;
  let targetName = refName;

  if (!isAlreadyDedicated) {
    const base =
      'HITBOX_' +
      edgeName
        .replace(/[^A-Za-z0-9_]/g, '_')
        .replace(/^([^A-Za-z_])/, '_$1')
        .slice(0, 38) +
      '_' +
      end.toUpperCase();
    targetName = base;
    let idx = 1;
    const allTagNames = new Set(Array.from(doc.getElementsByTagName('*')).map((e) => e.tagName));
    while (allTagNames.has(targetName)) {
      targetName = `${base}_${++idx}`;
    }
    targetEl = doc.createElement(targetName);
    if (existingNodeEl) {
      for (const attr of Array.from(existingNodeEl.attributes)) {
        targetEl.setAttribute(attr.name, attr.value);
      }
    }
    nodesRoot.appendChild(targetEl);

    if (end === 'a') {
      edgeEl.setAttribute('Node1', targetName);
      edgeEl.setAttribute('End1', targetName);
      if (!edgeEl.getAttribute('Node2')) edgeEl.setAttribute('Node2', otherRefName);
      if (!edgeEl.getAttribute('End2')) edgeEl.setAttribute('End2', otherRefName);
    } else {
      edgeEl.setAttribute('Node2', targetName);
      edgeEl.setAttribute('End2', targetName);
      if (!edgeEl.getAttribute('Node1')) edgeEl.setAttribute('Node1', otherRefName);
      if (!edgeEl.getAttribute('End1')) edgeEl.setAttribute('End1', otherRefName);
    }
  } else {
    // Ensure Node1/Node2 & End1/End2 stay synced
    if (end === 'a') {
      edgeEl.setAttribute('Node1', targetName);
      edgeEl.setAttribute('End1', targetName);
    } else {
      edgeEl.setAttribute('Node2', targetName);
      edgeEl.setAttribute('End2', targetName);
    }
  }

  targetEl!.setAttribute('X', safeXmlNumber(newPos.x));
  targetEl!.setAttribute('Y', safeXmlNumber(newPos.y));
  targetEl!.setAttribute('Z', safeXmlNumber(newPos.z));
  if (!targetEl!.hasAttribute('Mass')) targetEl!.setAttribute('Mass', '0.3');
  if (!targetEl!.hasAttribute('Fixed')) targetEl!.setAttribute('Fixed', '0');
  if (!targetEl!.hasAttribute('Visible')) targetEl!.setAttribute('Visible', '1');
  if (!targetEl!.hasAttribute('Selectable')) targetEl!.setAttribute('Selectable', '1');

  if (frame) {
    const lcc = worldToMacroLcc(newPos, frame);
    if (lcc) {
      const mass = attrNumber(targetEl!, 'Mass', 0.3);
      const mcScale = mass / 0.2857142857;
      targetEl!.setAttribute('Type', 'MacroNode');
      targetEl!.setAttribute('NodesCount', '4');
      frame.childNames.forEach((cn, i) => {
        targetEl!.setAttribute(`ChildNode${i + 1}`, cn);
        targetEl!.setAttribute(`LCC${i + 1}`, safeXmlNumber(lcc[i]));
        targetEl!.setAttribute(`MC${i + 1}`, safeXmlNumber(lcc[i] * mcScale));
      });
    }
  }

  // Update Edge Length
  const otherNode = modelData.nodeMap.get(otherRefName);
  if (otherNode) {
    const len = Math.hypot(newPos.x - otherNode.x, newPos.y - otherNode.y, newPos.z - otherNode.z);
    edgeEl.setAttribute('Length', safeXmlNumber(len));
  }

  return new XMLSerializer().serializeToString(doc);
}

export function updateEdgeCombatProps(
  xmlText: string,
  edgeName: string,
  props: { radius?: number; margin1?: number; margin2?: number; force?: number; newName?: string }
): string {
  const parsed = safeXmlDoc(xmlText);
  if (!parsed.ok) throw new Error(parsed.error);
  const doc = parsed.doc;
  const edgesRoot = directChildByTag(doc, 'Edges');
  if (!edgesRoot) throw new Error('Tag <Edges> ausente.');
  const edgeEl = Array.from(edgesRoot.children).find((el) => el.tagName === edgeName);
  if (!edgeEl) throw new Error(`Edge ${edgeName} não encontrada.`);

  let targetEl = edgeEl;
  if (props.newName && props.newName !== edgeName && /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(props.newName)) {
    const renamed = doc.createElement(props.newName);
    for (const a of Array.from(edgeEl.attributes)) {
      renamed.setAttribute(a.name, a.value);
    }
    edgesRoot.replaceChild(renamed, edgeEl);
    targetEl = renamed;
  }

  if (props.radius !== undefined && Number.isFinite(props.radius)) {
    targetEl.setAttribute('Radius', safeXmlNumber(props.radius));
  }
  if (props.margin1 !== undefined && Number.isFinite(props.margin1)) {
    targetEl.setAttribute('Margin1', safeXmlNumber(props.margin1));
  }
  if (props.margin2 !== undefined && Number.isFinite(props.margin2)) {
    targetEl.setAttribute('Margin2', safeXmlNumber(props.margin2));
  }
  if (props.force !== undefined && Number.isFinite(props.force)) {
    targetEl.setAttribute('Force', safeXmlNumber(props.force));
  }

  return new XMLSerializer().serializeToString(doc);
}

export function mergeReferenceIntoBaseXml(
  baseXml: string,
  referenceXml: string,
  filterAnchorOnly = true
): string {
  const baseParsed = safeXmlDoc(baseXml);
  const refParsed = safeXmlDoc(referenceXml);
  if (!baseParsed.ok) throw new Error(baseParsed.error);
  if (!refParsed.ok) throw new Error(refParsed.error);

  const baseDoc = baseParsed.doc;
  const refDoc = refParsed.doc;

  const baseNodes = directChildByTag(baseDoc, 'Nodes');
  const baseEdges = directChildByTag(baseDoc, 'Edges');
  if (!baseNodes || !baseEdges) {
    throw new Error('O XML base do modelo precisa conter <Nodes> e <Edges>.');
  }

  const refNodes = directChildByTag(refDoc, 'Nodes');
  const refEdges = directChildByTag(refDoc, 'Edges');

  if (refNodes) {
    const existing = new Set(Array.from(baseNodes.children).map((e) => e.tagName));
    for (const el of Array.from(refNodes.children)) {
      if (filterAnchorOnly && !/WEAPON_|Weapon-Node/i.test(el.tagName)) continue;
      if (!existing.has(el.tagName)) {
        baseNodes.appendChild(baseDoc.importNode(el, true));
        existing.add(el.tagName);
      }
    }
  }

  if (refEdges) {
    const existing = new Set(Array.from(baseEdges.children).map((e) => e.tagName));
    for (const el of Array.from(refEdges.children)) {
      if (filterAnchorOnly && !/WEAPON_/i.test(el.tagName)) continue;
      if (!existing.has(el.tagName)) {
        baseEdges.appendChild(baseDoc.importNode(el, true));
        existing.add(el.tagName);
      }
    }
  }

  return new XMLSerializer().serializeToString(baseDoc);
}

export function diagnoseProject(
  config: ModConfig,
  weapons: WeaponItem[],
  lang: 'pt-BR' | 'en' | 'ru' = 'pt-BR'
): DiagnosticIssue[] {
  const issues: DiagnosticIssue[] = [];
  const L = <T,>(pt: T, en: T, ru: T): T => (lang === 'en' ? en : lang === 'ru' ? ru : pt);

  if (!config.id.trim() || !/^[a-z0-9._-]+$/i.test(config.id.trim())) {
    issues.push({
      id: 'mod-id',
      severity: 'error',
      scope: 'mod',
      title: L('ID do mod inválido em mod.toml', 'Invalid mod ID in mod.toml', 'Неверный ID мода в mod.toml'),
      detail: L(
        'Use um identificador válido sem espaços, por exemplo: creator.dark_weapons.',
        'Use a valid identifier without spaces, e.g. creator.dark_weapons.',
        'Используйте корректный идентификатор без пробелов, напр.: creator.dark_weapons.'
      ),
    });
  }

  if (!config.includeCoreDependency) {
    issues.push({
      id: 'mod-core-dep',
      severity: 'warning',
      scope: 'mod',
      title: L('Dependência "core" ausente no mod.toml', 'Missing "core" dependency in mod.toml', 'В mod.toml отсутствует зависимость "core"'),
      detail: L(
        'Armas personalizadas usam subtypes e esqueletos (Weapon-Node1..4) do pacote base. Sem [[dependencies]] id = "core", o Project Eclipse pode falhar ao resolver referências base.',
        'Custom weapons rely on base game subtypes and Weapon-Node1..4 bones. Without [[dependencies]] id = "core", Project Eclipse may fail to resolve base references.',
        'Оружие использует базовые subtype и кости Weapon-Node1..4. Без [[dependencies]] id = "core" Project Eclipse может не найти базовые ссылки.'
      ),
      autoFixable: true,
      fixAction: 'add-core-dep',
    });
  }

  if (!config.assetTextureHasPngExt && weapons.some((w) => w.iconBlob || w.iconDataUrl)) {
    issues.push({
      id: 'asset-png-ext',
      severity: 'warning',
      scope: 'mod',
      title: L('Arquivos .asset de ícone sem extensão .png', 'Icon .asset files missing .png extension', 'В .asset файлах иконок отсутствует .png'),
      detail: L(
        'O Project Eclipse referencia texture=textures/icone.png com extensão explícita. Se os ícones falharem na loja, ative a extensão .png.',
        'Project Eclipse expects texture=textures/icon.png with an explicit extension. Enable .png extension if shop icons fail to load.',
        'Project Eclipse ожидает texture=textures/icon.png с расширением. Включите .png, если иконки не грузятся.'
      ),
      autoFixable: true,
      fixAction: 'fix-asset-ext',
    });
  }

  if (!weapons.length) {
    issues.push({
      id: 'no-weapons',
      severity: 'warning',
      scope: 'mod',
      title: L('Nenhuma arma cadastrada no mod', 'No weapons registered in mod', 'В моде нет ни одного оружия'),
      detail: L(
        'Adicione ao menos uma arma na aba Armas & Loja ou importe um XML/ZIP existente.',
        'Add at least one weapon in Weapons & Shop or import an existing XML/ZIP.',
        'Добавьте хотя бы одно оружие во вкладке «Оружие и Магазин» или импортируйте XML/ZIP.'
      ),
    });
  }

  for (const w of weapons) {
    if (!/^[a-z0-9_]{1,48}$/.test(w.id)) {
      issues.push({
        id: `w-id-${w.id}`,
        severity: 'error',
        scope: 'weapon',
        weaponId: w.id,
        weaponName: w.name,
        title: L(`ID inválido na arma "${w.name}"`, `Invalid ID for weapon "${w.name}"`, `Неверный ID оружия «${w.name}»`),
        detail: L(
          'O ID precisa ter de 1 a 48 caracteres usando apenas letras minúsculas, números e _.',
          'ID must be 1–48 characters using lowercase letters, numbers, and underscores only.',
          'ID должен содержать от 1 до 48 символов: строчные буквы, цифры и _.'
        ),
      });
    }

    if (w.level > 1) {
      issues.push({
        id: `w-lvl-${w.id}`,
        severity: 'info',
        scope: 'weapon',
        weaponId: w.id,
        weaponName: w.name,
        title: L(`"${w.name}" exige nível ${w.level} na loja`, `"${w.name}" requires level ${w.level} in shop`, `«${w.name}» требует уровень ${w.level} в магазине`),
        detail: L(
          'Se estiver testando em um save de nível baixo, defina Nível = 1 para aparecer imediatamente na loja.',
          'If testing on a low-level save, set Level = 1 so it appears in the shop immediately.',
          'Если тестируете на начальном сохранении, поставьте Уровень = 1, чтобы предмет сразу появился в магазине.'
        ),
      });
    }

    if (w.requiresXml && !w.xmlContent.trim()) {
      issues.push({
        id: `w-noxml-${w.id}`,
        severity: 'error',
        scope: 'xml',
        weaponId: w.id,
        weaponName: w.name,
        title: L(`XML do modelo ausente para "${w.name}"`, `Missing model XML for "${w.name}"`, `Отсутствует XML модели для «${w.name}»`),
        detail: L(
          `O arquivo ${w.xmlPath} está vazio. Importe o XML exportado pelo Blender/Gymnast.`,
          `File ${w.xmlPath} is empty. Import the XML exported from Blender/Gymnast or the OBJ Converter.`,
          `Файл ${w.xmlPath} пуст. Импортируйте XML из Blender/Gymnast или через Конвертер OBJ.`
        ),
      });
      continue;
    }

    if (w.xmlContent.trim()) {
      const data = parseModelData(w.xmlContent, w.dependenciesXml);
      if (data.error) {
        issues.push({
          id: `xml-parse-${w.id}`,
          severity: 'error',
          scope: 'xml',
          weaponId: w.id,
          weaponName: w.name,
          title: L(`XML malformado em "${w.name}"`, `Malformed XML in "${w.name}"`, `Некорректный XML в «${w.name}»`),
          detail: data.error,
        });
        continue;
      }

      if (data.staticHitboxNodes.length > 0) {
        issues.push({
          id: `xml-static-hitbox-${w.id}`,
          severity: 'error',
          scope: 'xml',
          weaponId: w.id,
          weaponName: w.name,
          title: L(
            `${data.staticHitboxNodes.length} hitbox(es) com Type="Node" estático em "${w.name}"`,
            `${data.staticHitboxNodes.length} static Type="Node" hitbox(es) in "${w.name}"`,
            `${data.staticHitboxNodes.length} статичных хитбоксов Type="Node" в «${w.name}»`
          ),
          detail: L(
            'Hitboxes precisam ser Type="MacroNode" presas aos Weapon-Node1..4 com pesos LCC1..4 para acompanhar a mão do lutador.',
            'Hitboxes must be Type="MacroNode" bound to Weapon-Node1..4 with LCC1..4 weights so they follow the fighter hand.',
            'Хитбоксы должны иметь Type="MacroNode" с привязкой к Weapon-Node1..4 (LCC1..4), чтобы двигаться за рукой.'
          ),
          autoFixable: true,
          fixAction: 'repair-xml',
        });
      }

      if (data.missingNodeAttrsCount > 0) {
        issues.push({
          id: `xml-missing-node12-${w.id}`,
          severity: 'error',
          scope: 'xml',
          weaponId: w.id,
          weaponName: w.name,
          title: L(
            `${data.missingNodeAttrsCount} Edge(s) sem Node1/Node2 em "${w.name}"`,
            `${data.missingNodeAttrsCount} Edge(s) missing Node1/Node2 in "${w.name}"`,
            `${data.missingNodeAttrsCount} рёбер без Node1/Node2 в «${w.name}»`
          ),
          detail: L(
            'É necessário sincronizar Node1/Node2 = End1/End2 para que o Project Eclipse e o editor leiam as arestas.',
            'Node1/Node2 must match End1/End2 so Project Eclipse and the 3D editor recognize the edges.',
            'Node1/Node2 должны совпадать с End1/End2 для корректного чтения игрой и редактором.'
          ),
          autoFixable: true,
          fixAction: 'repair-xml',
        });
      }

      if (data.mismatchedEndAttrsCount > 0) {
        issues.push({
          id: `xml-mismatch-end-${w.id}`,
          severity: 'error',
          scope: 'xml',
          weaponId: w.id,
          weaponName: w.name,
          title: L(
            `${data.mismatchedEndAttrsCount} Edge(s) com Node1/Node2 diferente de End1/End2`,
            `${data.mismatchedEndAttrsCount} Edge(s) with mismatched Node1/Node2 vs End1/End2`,
            `${data.mismatchedEndAttrsCount} рёбер с несовпадающими Node1/Node2 и End1/End2`
          ),
          detail: L(
            'Node1/Node2 apontam para um nó e End1/End2 para outro. O reparo sincroniza os dois pares.',
            'Node1/Node2 point to different nodes than End1/End2. Auto-fix synchronizes both pairs.',
            'Node1/Node2 и End1/End2 указывают на разные узлы. Автоисправление синхронизирует их.'
          ),
          autoFixable: true,
          fixAction: 'repair-xml',
        });
      }

      const customIncomplete = data.edges.filter(
        (e) => e.isCustomAttackEdge && (e.force === null || !e.hasNodeAttrs)
      );
      if (customIncomplete.length > 0) {
        issues.push({
          id: `xml-custom-attack-${w.id}`,
          severity: 'warning',
          scope: 'xml',
          weaponId: w.id,
          weaponName: w.name,
          title: L(
            `${customIncomplete.length} AttackEdge customizada(s) sem atributos de combate`,
            `${customIncomplete.length} custom AttackEdge(s) missing combat attributes`,
            `${customIncomplete.length} пользовательских AttackEdge без боевых параметров`
          ),
          detail: L(
            'Edges customizadas estão sem Radius/Margin/Force ou Node1/Node2.',
            'Custom attack edges are missing Radius/Margin/Force or Node1/Node2 attributes.',
            'У пользовательских атакующих рёбер отсутствуют Radius/Margin/Force или Node1/Node2.'
          ),
          autoFixable: true,
          fixAction: 'repair-xml',
        });
      }

      const expectedPrefix = subtypeToXmlPrefix(w.subtype);
      const foreignPrefixes = data.detectedWeaponPrefixes.filter((p) => {
        const norm = normalizeSubtype(p.replace(/^WEAPON_/, ''));
        return p !== expectedPrefix && norm !== w.subtype;
      });

      if (foreignPrefixes.length > 0) {
        issues.push({
          id: `xml-prefix-mix-${w.id}`,
          severity: 'warning',
          scope: 'xml',
          weaponId: w.id,
          weaponName: w.name,
          title: L(
            `Prefixos misturados no XML (${data.detectedWeaponPrefixes.join(', ')})`,
            `Mixed prefixes in XML (${data.detectedWeaponPrefixes.join(', ')})`,
            `Смешанные префиксы в XML (${data.detectedWeaponPrefixes.join(', ')})`
          ),
          detail: L(
            `O subtype selecionado é "${w.subtype}" (esperado ${expectedPrefix}), mas o XML contém referências de ${foreignPrefixes.join(', ')}.`,
            `Selected subtype is "${w.subtype}" (expected ${expectedPrefix}), but XML references ${foreignPrefixes.join(', ')}.`,
            `Выбран subtype «${w.subtype}» (ожидался ${expectedPrefix}), но XML ссылается на ${foreignPrefixes.join(', ')}.`
          ),
        });
      }

      if (data.missingDoubleSidedCount > 0) {
        issues.push({
          id: `xml-doublesided-${w.id}`,
          severity: 'info',
          scope: 'xml',
          weaponId: w.id,
          weaponName: w.name,
          title: L(
            `${data.missingDoubleSidedCount} triângulo(s) sem DoubleSided="-1"`,
            `${data.missingDoubleSidedCount} triangle(s) missing DoubleSided="-1"`,
            `${data.missingDoubleSidedCount} треугольников без DoubleSided="-1"`
          ),
          detail: L(
            'Adicionar DoubleSided="-1" evita que faces da arma fiquem invisíveis de um dos lados.',
            'Adding DoubleSided="-1" prevents weapon faces from turning invisible from one side.',
            'Атрибут DoubleSided="-1" предотвращает пропадание граней с обратной стороны.'
          ),
          autoFixable: true,
          fixAction: 'repair-xml',
        });
      }
    }
  }

  return issues;
}
