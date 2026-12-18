import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode2,
  GitMerge,
  Layers,
  RotateCcw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import type { GymnastLibraryState, ParsedEdge3D, ParsedModelData, WeaponItem } from '../types/mod';
import {
  mergeReferenceIntoBaseXml,
  parseModelData,
  repairWeaponXml,
  safeXmlDoc,
  updateAttackEdgeEndpoint,
  updateEdgeCombatProps,
  type Vec3,
} from '../lib/eclipseXml';
import { useI18n } from '../lib/i18n';
import { detectSubtypeFromXml } from '../lib/subtypes';
import { ReferenceSearchPicker } from './ReferenceSearchPicker';

interface ModelViewport3DProps {
  weapon: WeaponItem | null;
  parsedModel: ParsedModelData | null;
  library: GymnastLibraryState;
  onChangeWeapon: (updated: WeaponItem) => void;
  onCreateFromXml: (file: File) => void;
  onOpenLibrary: () => void;
}

interface ViewCamera {
  yaw: number;
  pitch: number;
  zoom: number;
  panX: number;
  panY: number;
  projection: 'ortho' | 'perspective';
}

interface ProjectedPoint {
  x: number;
  y: number;
  z: number;
  perspective: number;
}

interface ViewportFrame {
  center: [number, number, number];
  scale: number;
  cosY: number;
  sinY: number;
  cosP: number;
  sinP: number;
  distance: number;
  view: ViewCamera;
  projected: Map<string, ProjectedPoint>;
  hitSegments: { name: string; a: ProjectedPoint; b: ProjectedPoint }[];
  handles: { edgeName: string; end: 'a' | 'b'; x: number; y: number }[];
}

function distanceToSegment(px: number, py: number, a: ProjectedPoint, b: ProjectedPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  if (!len) return Math.hypot(px - a.x, py - a.y);
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len));
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

export const ModelViewport3D: React.FC<ModelViewport3DProps> = ({
  weapon,
  parsedModel,
  library,
  onChangeWeapon,
  onCreateFromXml,
  onOpenLibrary,
}) => {
  const { t, lang } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<ViewportFrame | null>(null);

  const [view, setView] = useState<ViewCamera>({
    yaw: -0.58,
    pitch: 0.2,
    zoom: 1,
    panX: 0,
    panY: 0,
    projection: 'ortho',
  });

  const [showGrid, setShowGrid] = useState(true);
  const [showMesh, setShowMesh] = useState(true);
  const [showEdges, setShowEdges] = useState(true);
  const [showNodes, setShowNodes] = useState(false);
  const [showRefMesh, setShowRefMesh] = useState(true);

  const [selectedEdgeName, setSelectedEdgeName] = useState<string>('');
  const [activeEnd, setActiveEnd] = useState<'a' | 'b'>('a');
  const [dragLive, setDragLive] = useState<{ edgeName: string; end: 'a' | 'b'; pos: Vec3 } | null>(null);

  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showRawXml, setShowRawXml] = useState(false);
  const [selectedLibraryRefId, setSelectedLibraryRefId] = useState<string>('');

  // Combat props local state for selected edge
  const [edgeRename, setEdgeRename] = useState('');
  const [edgeRadius, setEdgeRadius] = useState('');
  const [edgeForce, setEdgeForce] = useState('');
  const [edgeMargin1, setEdgeMargin1] = useState('');
  const [edgeMargin2, setEdgeMargin2] = useState('');

  // Coordinate fields
  const [posX, setPosX] = useState('');
  const [posY, setPosY] = useState('');
  const [posZ, setPosZ] = useState('');

  const dragStateRef = useRef<{
    mode: 'orbit' | 'pan' | 'zoom' | 'edge-drag' | 'select' | null;
    lastX: number;
    lastY: number;
    startX: number;
    startY: number;
    edgeName: string;
    end: 'a' | 'b';
    startWorld: Vec3;
    depth: number;
    frame: ViewportFrame;
  } | null>(null);

  const attackEdges = useMemo<ParsedEdge3D[]>(
    () => parsedModel?.edges.filter((e) => e.attack) || [],
    [parsedModel]
  );

  // Keep selectedEdgeName valid
  useEffect(() => {
    if (!attackEdges.length) {
      if (selectedEdgeName) setSelectedEdgeName('');
      return;
    }
    if (!selectedEdgeName || !attackEdges.some((e) => e.name === selectedEdgeName)) {
      setSelectedEdgeName(attackEdges[0].name);
    }
  }, [attackEdges, selectedEdgeName]);

  const sortedLibraryRefs = useMemo(() => {
    const targetSubtype = (weapon?.subtype || '').toLowerCase();
    return [...library.references].sort((a, b) => {
      const aMatch = targetSubtype && (a.subtype || '').toLowerCase() === targetSubtype ? 1 : 0;
      const bMatch = targetSubtype && (b.subtype || '').toLowerCase() === targetSubtype ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return a.name.localeCompare(b.name);
    });
  }, [library.references, weapon?.subtype]);

  useEffect(() => {
    if (!sortedLibraryRefs.length) {
      if (selectedLibraryRefId) setSelectedLibraryRefId('');
      return;
    }
    if (!selectedLibraryRefId || !sortedLibraryRefs.some((r) => r.id === selectedLibraryRefId)) {
      setSelectedLibraryRefId(sortedLibraryRefs[0].id);
    }
  }, [sortedLibraryRefs, selectedLibraryRefId]);

  const selectedLibraryRef = useMemo(
    () => sortedLibraryRefs.find((r) => r.id === selectedLibraryRefId) || null,
    [sortedLibraryRefs, selectedLibraryRefId]
  );

  const effectiveRefXml = selectedLibraryRef?.xmlContent || weapon?.referenceXml || null;

  const parsedRefModel = useMemo(
    () =>
      effectiveRefXml
        ? parseModelData(effectiveRefXml, weapon?.dependenciesXml || library.skeletonXml || undefined)
        : null,
    [effectiveRefXml, weapon?.dependenciesXml, library.skeletonXml]
  );

  const selectedEdge = useMemo(
    () => attackEdges.find((e) => e.name === selectedEdgeName) || null,
    [attackEdges, selectedEdgeName]
  );

  // Sync inspector inputs when selected edge or activeEnd changes
  useEffect(() => {
    if (!selectedEdge || !parsedModel) return;
    setEdgeRename(selectedEdge.name);
    setEdgeRadius(String(selectedEdge.radius ?? 2));
    setEdgeForce(selectedEdge.force !== null ? String(selectedEdge.force) : '-1000');
    setEdgeMargin1(selectedEdge.margin1 !== null ? String(selectedEdge.margin1) : '0');
    setEdgeMargin2(selectedEdge.margin2 !== null ? String(selectedEdge.margin2) : '0.1');

    if (dragLive && dragLive.edgeName === selectedEdge.name && dragLive.end === activeEnd) {
      setPosX(dragLive.pos.x.toFixed(4));
      setPosY(dragLive.pos.y.toFixed(4));
      setPosZ(dragLive.pos.z.toFixed(4));
    } else {
      const nodeKey = activeEnd === 'b' ? selectedEdge.b : selectedEdge.a;
      const node = parsedModel.nodeMap.get(nodeKey);
      if (node) {
        setPosX(node.x.toFixed(4));
        setPosY(node.y.toFixed(4));
        setPosZ(node.z.toFixed(4));
      }
    }
  }, [selectedEdge, activeEnd, parsedModel, dragLive]);

  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(280, rect.width || 680);
    const cssH = Math.max(300, rect.height || 500);
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const bw = Math.round(cssW * dpr);
    const bh = Math.round(cssH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    if (!weapon?.xmlContent.trim() || !parsedModel || parsedModel.error || !parsedModel.nodes.length) {
      if (showGrid) {
        const cosY0 = Math.cos(view.yaw);
        const sinY0 = Math.sin(view.yaw);
        const cosP0 = Math.cos(view.pitch);
        const sinP0 = Math.sin(view.pitch);
        const scale0 = Math.min(cssW, cssH) * 0.004 * view.zoom;
        const proj0 = (px: number, py: number, pz: number) => {
          const rx = px * cosY0 + pz * sinY0;
          const rz = -px * sinY0 + pz * cosY0;
          const ry = py * cosP0 - rz * sinP0;
          const depth = py * sinP0 + rz * cosP0;
          const persp = view.projection === 'perspective' ? 400 / Math.max(400 + depth, 40) : 1;
          return {
            x: cssW / 2 + view.panX + rx * scale0 * persp,
            y: cssH / 2 + view.panY - ry * scale0 * persp,
          };
        };
        ctx.save();
        for (let i = -6; i <= 6; i++) {
          const off = i * 16;
          const isCenter = i === 0;
          const a = proj0(off, -40, -96);
          const b = proj0(off, -40, 96);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = isCenter ? 'rgba(56, 189, 248, 0.35)' : 'rgba(255, 255, 255, 0.07)';
          ctx.lineWidth = isCenter ? 1.4 : 1;
          ctx.stroke();

          const c = proj0(-96, -40, off);
          const d = proj0(96, -40, off);
          ctx.beginPath();
          ctx.moveTo(c.x, c.y);
          ctx.lineTo(d.x, d.y);
          ctx.strokeStyle = isCenter ? 'rgba(239, 68, 68, 0.35)' : 'rgba(255, 255, 255, 0.07)';
          ctx.lineWidth = isCenter ? 1.4 : 1;
          ctx.stroke();
        }
        ctx.restore();
      }
      frameRef.current = null;
      return;
    }

    const geometryNames = new Set<string>();
    for (const tri of parsedModel.triangles) {
      geometryNames.add(tri.a.name);
      geometryNames.add(tri.b.name);
      geometryNames.add(tri.c.name);
    }
    for (const edge of attackEdges) {
      geometryNames.add(edge.a);
      geometryNames.add(edge.b);
    }

    let fitNodes = parsedModel.nodes.filter((n) => geometryNames.has(n.name));
    if (!fitNodes.length) fitNodes = parsedModel.nodes;

    const hasRefOverlay = Boolean(
      showRefMesh && parsedRefModel && !parsedRefModel.error && parsedRefModel.nodes.length
    );

    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (const p of fitNodes) {
      const coords = [p.x, p.y, p.z];
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], coords[i]);
        max[i] = Math.max(max[i], coords[i]);
      }
    }
    if (hasRefOverlay && parsedRefModel) {
      const refGeomNames = new Set<string>();
      for (const tri of parsedRefModel.triangles) {
        refGeomNames.add(tri.a.name);
        refGeomNames.add(tri.b.name);
        refGeomNames.add(tri.c.name);
      }
      for (const edge of parsedRefModel.edges) {
        if (edge.attack) {
          refGeomNames.add(edge.a);
          refGeomNames.add(edge.b);
        }
      }
      const refFitNodes = refGeomNames.size
        ? parsedRefModel.nodes.filter((n) => refGeomNames.has(n.name))
        : parsedRefModel.nodes;
      for (const p of refFitNodes) {
        const coords = [p.x, p.y, p.z];
        for (let i = 0; i < 3; i++) {
          min[i] = Math.min(min[i], coords[i]);
          max[i] = Math.max(max[i], coords[i]);
        }
      }
    }

    const center: [number, number, number] = [
      (min[0] + max[0]) / 2,
      (min[1] + max[1]) / 2,
      (min[2] + max[2]) / 2,
    ];
    const spans = [
      Math.max(max[0] - min[0], 1e-4),
      Math.max(max[1] - min[1], 1e-4),
      Math.max(max[2] - min[2], 1e-4),
    ];
    const span = Math.max(...spans);
    const fit = Math.min(
      (cssW * 0.72) / spans[0],
      (cssH * 0.72) / spans[1],
      (Math.min(cssW, cssH) * 0.72) / span
    );
    const scale = fit * view.zoom;
    const cosY = Math.cos(view.yaw);
    const sinY = Math.sin(view.yaw);
    const cosP = Math.cos(view.pitch);
    const sinP = Math.sin(view.pitch);
    const distance = span * 4;

    const project = (p: Vec3): ProjectedPoint => {
      const x = p.x - center[0];
      const y = p.y - center[1];
      const z = p.z - center[2];
      const rx = x * cosY + z * sinY;
      const rz = -x * sinY + z * cosY;
      const ry = y * cosP - rz * sinP;
      const depth = y * sinP + rz * cosP;
      const perspective = view.projection === 'perspective' ? distance / (distance + depth) : 1;
      return {
        x: cssW / 2 + view.panX + rx * scale * perspective,
        y: cssH / 2 + view.panY - ry * scale * perspective,
        z: depth,
        perspective,
      };
    };

    // True 3D-projected Blender floor grid on y = min[1]
    if (showGrid) {
      const floorY = min[1];
      const gridHalf = Math.max(span * 0.85, 40);
      const gridSteps = 7;
      ctx.save();
      for (let i = -gridSteps; i <= gridSteps; i++) {
        const off = (i / gridSteps) * gridHalf;
        const isCenter = i === 0;

        const pa = project({ x: center[0] + off, y: floorY, z: center[2] - gridHalf });
        const pb = project({ x: center[0] + off, y: floorY, z: center[2] + gridHalf });
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.strokeStyle = isCenter ? 'rgba(56, 189, 248, 0.36)' : 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = isCenter ? 1.4 : 1;
        ctx.stroke();

        const pc = project({ x: center[0] - gridHalf, y: floorY, z: center[2] + off });
        const pd = project({ x: center[0] + gridHalf, y: floorY, z: center[2] + off });
        ctx.beginPath();
        ctx.moveTo(pc.x, pc.y);
        ctx.lineTo(pd.x, pd.y);
        ctx.strokeStyle = isCenter ? 'rgba(239, 68, 68, 0.36)' : 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = isCenter ? 1.4 : 1;
        ctx.stroke();
      }
      ctx.restore();
    }

    const projected = new Map<string, ProjectedPoint>();
    for (const n of parsedModel.nodes) {
      projected.set(n.name, project(n));
    }

    // Reference XML 3D translucent overlay
    if (hasRefOverlay && parsedRefModel) {
      const refProjected = new Map<string, ProjectedPoint>();
      for (const n of parsedRefModel.nodes) {
        refProjected.set(n.name, project(n));
      }

      if (parsedRefModel.triangles.length) {
        const refPolys = parsedRefModel.triangles
          .map((tri) => {
            const pa = refProjected.get(tri.a.name);
            const pb = refProjected.get(tri.b.name);
            const pc = refProjected.get(tri.c.name);
            if (!pa || !pb || !pc) return null;
            return { pts: [pa, pb, pc], z: (pa.z + pb.z + pc.z) / 3 };
          })
          .filter((x): x is { pts: ProjectedPoint[]; z: number } => x !== null)
          .sort((a, b) => b.z - a.z);

        for (const poly of refPolys) {
          const [a, b, c] = poly.pts;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.lineTo(c.x, c.y);
          ctx.closePath();
          ctx.fillStyle = 'rgba(34, 211, 238, 0.12)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
          ctx.lineWidth = 0.65;
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = 1;
        for (const edge of parsedRefModel.edges) {
          if (edge.attack) continue;
          const pa = refProjected.get(edge.a);
          const pb = refProjected.get(edge.b);
          if (!pa || !pb) continue;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
        }
      }

      const refAttackEdges = parsedRefModel.edges.filter((e) => e.attack);
      if (refAttackEdges.length) {
        ctx.save();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        for (const edge of refAttackEdges) {
          const pa = refProjected.get(edge.a);
          const pb = refProjected.get(edge.b);
          if (!pa || !pb) continue;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Mesh triangles
    if (showMesh && parsedModel.triangles.length) {
      const polys = parsedModel.triangles
        .map((t) => {
          const pa = projected.get(t.a.name);
          const pb = projected.get(t.b.name);
          const pc = projected.get(t.c.name);
          if (!pa || !pb || !pc) return null;
          return { pts: [pa, pb, pc], z: (pa.z + pb.z + pc.z) / 3 };
        })
        .filter((x): x is { pts: ProjectedPoint[]; z: number } => x !== null)
        .sort((a, b) => b.z - a.z);

      for (const poly of polys) {
        const [a, b, c] = poly.pts;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.closePath();
        const shade = Math.max(0, Math.min(1, 0.48 - poly.z / (span * 10)));
        const r = Math.round(52 + shade * 42);
        const g = Math.round(58 + shade * 44);
        const bl = Math.round(70 + shade * 48);
        ctx.fillStyle = `rgba(${r}, ${g}, ${bl}, 0.92)`;
        ctx.fill();
        ctx.strokeStyle = 'rgba(220, 228, 240, 0.14)';
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
    }

    const meshNames = new Set<string>();
    for (const t of parsedModel.triangles) {
      meshNames.add(t.a.name);
      meshNames.add(t.b.name);
      meshNames.add(t.c.name);
    }

    const visibleEdges = showEdges
      ? parsedModel.edges.filter((e) => e.attack || (meshNames.has(e.a) && meshNames.has(e.b)))
      : parsedModel.edges.filter((e) => e.attack);

    const hitSegments: { name: string; a: ProjectedPoint; b: ProjectedPoint }[] = [];
    const lines = visibleEdges
      .map((edge) => {
        let a = projected.get(edge.a);
        let b = projected.get(edge.b);
        if (dragLive && dragLive.edgeName === edge.name) {
          if (dragLive.end === 'a') a = project(dragLive.pos);
          else b = project(dragLive.pos);
        }
        if (!a || !b) return null;
        return { edge, a, b, z: (a.z + b.z) / 2 };
      })
      .filter((x): x is { edge: ParsedEdge3D; a: ProjectedPoint; b: ProjectedPoint; z: number } => x !== null)
      .sort((a, b) => b.z - a.z);

    for (const l of lines) {
      const isSelected = l.edge.name === selectedEdgeName;
      ctx.beginPath();
      ctx.moveTo(l.a.x, l.a.y);
      ctx.lineTo(l.b.x, l.b.y);
      ctx.strokeStyle = isSelected
        ? '#E05A47'
        : l.edge.attack
        ? '#F59E0B'
        : 'rgba(148, 163, 184, 0.48)';
      ctx.lineWidth = isSelected ? 4 : l.edge.attack ? 2.6 : 1;
      ctx.lineCap = 'round';
      if (isSelected) {
        ctx.shadowColor = 'rgba(224, 90, 71, 0.7)';
        ctx.shadowBlur = 10;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;

      if (l.edge.attack) {
        hitSegments.push({ name: l.edge.name, a: l.a, b: l.b });
      }
    }

    const handles: { edgeName: string; end: 'a' | 'b'; x: number; y: number }[] = [];
    if (selectedEdge) {
      let a = projected.get(selectedEdge.a);
      let b = projected.get(selectedEdge.b);
      if (dragLive && dragLive.edgeName === selectedEdge.name) {
        if (dragLive.end === 'a') a = project(dragLive.pos);
        else b = project(dragLive.pos);
      }
      const pairs: ['a' | 'b', ProjectedPoint | undefined, string][] = [
        ['a', a, 'A'],
        ['b', b, 'B'],
      ];
      for (const [endKey, pt, label] of pairs) {
        if (!pt) continue;
        handles.push({ edgeName: selectedEdge.name, end: endKey, x: pt.x, y: pt.y });
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 10, 0, Math.PI * 2);
        ctx.fillStyle = endKey === activeEnd ? '#FFFFFF' : '#E05A47';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = endKey === activeEnd ? '#E05A47' : '#FFFFFF';
        ctx.stroke();
        ctx.fillStyle = endKey === activeEnd ? '#0C0E12' : '#FFFFFF';
        ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, pt.x, pt.y + 0.5);
      }
      ctx.textBaseline = 'alphabetic';
    }

    if (showNodes) {
      for (const n of parsedModel.nodes) {
        const q = projected.get(n.name);
        if (!q) continue;
        ctx.beginPath();
        ctx.arc(q.x, q.y, n.isStaticBrokenHitbox ? 4 : 2, 0, Math.PI * 2);
        ctx.fillStyle = n.isStaticBrokenHitbox ? '#EF4444' : n.macro ? '#F59E0B' : '#94A3B8';
        ctx.fill();
      }
    }

    // Gizmo axes at bottom right
    const ax = cssW - 40;
    const ay = cssH - 34;
    ctx.lineWidth = 1.6;
    const axes: [number, number, number, string][] = [
      [1, 0, 0, '#EF4444'],
      [0, 1, 0, '#22C55E'],
      [0, 0, 1, '#38BDF8'],
    ];
    for (const [x, y, z, color] of axes) {
      const tx = x * cosY + z * sinY;
      const tz = -x * sinY + z * cosY;
      const ty = y * cosP - tz * sinP;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + tx * 16, ay - ty * 16);
      ctx.strokeStyle = color;
      ctx.stroke();
    }

    frameRef.current = {
      center,
      scale,
      cosY,
      sinY,
      cosP,
      sinP,
      distance,
      view,
      projected,
      hitSegments,
      handles,
    };
  }, [weapon?.xmlContent, parsedModel, parsedRefModel, showGrid, showRefMesh, attackEdges, view, showMesh, showEdges, showNodes, selectedEdgeName, selectedEdge, activeEnd, dragLive]);

  useEffect(() => {
    const id = requestAnimationFrame(drawCanvas);
    return () => cancelAnimationFrame(id);
  }, [drawCanvas]);

  useEffect(() => {
    const onResize = () => drawCanvas();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [drawCanvas]);

  // Blender-style keyboard shortcuts: 1=Front, 3=Side, 7=Top, 5=Ortho/Persp, .=Reset
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '1' || e.code === 'Numpad1') {
        e.preventDefault();
        setView((v) => ({ ...v, yaw: 0, pitch: 0, panX: 0, panY: 0 }));
      } else if (e.key === '3' || e.code === 'Numpad3') {
        e.preventDefault();
        setView((v) => ({ ...v, yaw: Math.PI / 2, pitch: 0, panX: 0, panY: 0 }));
      } else if (e.key === '7' || e.code === 'Numpad7') {
        e.preventDefault();
        setView((v) => ({ ...v, yaw: 0, pitch: -Math.PI / 2 + 0.001, panX: 0, panY: 0 }));
      } else if (e.key === '5' || e.code === 'Numpad5') {
        e.preventDefault();
        setView((v) => ({ ...v, projection: v.projection === 'ortho' ? 'perspective' : 'ortho' }));
      } else if (e.key === '.' || e.code === 'NumpadDecimal' || e.key === 'Home') {
        e.preventDefault();
        setView({ yaw: -0.58, pitch: 0.2, zoom: 1, panX: 0, panY: 0, projection: 'ortho' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const frame = frameRef.current;
    if (!canvas || !frame || !parsedModel) return;
    if (e.button === 1) e.preventDefault();
    canvas.setPointerCapture(e.pointerId);

    // Blender controls: MMB = Orbit, Shift+MMB / RMB / Shift+LMB = Pan, Ctrl+MMB = Zoom
    const navMode: 'orbit' | 'pan' | 'zoom' | null =
      e.button === 1
        ? e.ctrlKey
          ? 'zoom'
          : e.shiftKey
            ? 'pan'
            : 'orbit'
        : e.button === 2 || (e.button === 0 && e.shiftKey)
          ? 'pan'
          : null;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (!navMode && e.button === 0) {
      const handle = [...frame.handles].reverse().find((h) => Math.hypot(h.x - x, h.y - y) < 15);
      if (handle) {
        const edge = parsedModel.edges.find((ed) => ed.name === handle.edgeName);
        const ref = handle.end === 'b' ? edge?.b : edge?.a;
        const node = ref ? parsedModel.nodeMap.get(ref) : null;
        if (node) {
          setSelectedEdgeName(handle.edgeName);
          setActiveEnd(handle.end);
          dragStateRef.current = {
            mode: 'edge-drag',
            lastX: e.clientX,
            lastY: e.clientY,
            startX: e.clientX,
            startY: e.clientY,
            edgeName: handle.edgeName,
            end: handle.end,
            startWorld: { x: node.x, y: node.y, z: node.z },
            depth: frame.projected.get(ref!)?.z || 0,
            frame,
          };
          return;
        }
      }

      let best: { name: string } | null = null;
      let bestDist = 10;
      for (const seg of frame.hitSegments) {
        const d = distanceToSegment(x, y, seg.a, seg.b);
        if (d < bestDist) {
          bestDist = d;
          best = seg;
        }
      }
      if (best) {
        setSelectedEdgeName(best.name);
        setActiveEnd('a');
        return;
      }
    }

    dragStateRef.current = {
      mode: navMode || 'orbit',
      lastX: e.clientX,
      lastY: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      edgeName: '',
      end: 'a',
      startWorld: { x: 0, y: 0, z: 0 },
      depth: 0,
      frame,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = dragStateRef.current;
    if (!st) return;

    if (st.mode === 'edge-drag') {
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;
      const f = st.frame;
      const perspective = f.view.projection === 'perspective' ? f.distance / (f.distance + st.depth) : 1;
      const denom = Math.max(1e-8, f.scale * perspective);
      const drx = dx / denom;
      const dry = -dy / denom;
      const worldY = dry * f.cosP;
      const worldRZ = -dry * f.sinP;
      const worldX = drx * f.cosY - worldRZ * f.sinY;
      const worldZ = drx * f.sinY + worldRZ * f.cosY;
      setDragLive({
        edgeName: st.edgeName,
        end: st.end,
        pos: {
          x: st.startWorld.x + worldX,
          y: st.startWorld.y + worldY,
          z: st.startWorld.z + worldZ,
        },
      });
      return;
    }

    const dx = e.clientX - st.lastX;
    const dy = e.clientY - st.lastY;
    st.lastX = e.clientX;
    st.lastY = e.clientY;

    if (st.mode === 'orbit') {
      setView((prev) => ({
        ...prev,
        yaw: prev.yaw + dx * 0.008,
        pitch: Math.max(-1.56, Math.min(1.56, prev.pitch + dy * 0.008)),
      }));
    } else if (st.mode === 'pan') {
      setView((prev) => ({
        ...prev,
        panX: prev.panX + dx,
        panY: prev.panY + dy,
      }));
    } else if (st.mode === 'zoom') {
      setView((prev) => ({
        ...prev,
        zoom: Math.max(0.05, Math.min(30, prev.zoom * Math.exp(-dy * 0.01))),
      }));
    }
  };

  const L = (pt: string, en: string, ru: string) => (lang === 'en' ? en : lang === 'ru' ? ru : pt);

  const commitDrag = () => {
    const st = dragStateRef.current;
    if (st?.mode === 'edge-drag' && dragLive && weapon) {
      try {
        const nextXml = updateAttackEdgeEndpoint(
          weapon.xmlContent,
          dragLive.edgeName,
          dragLive.end,
          dragLive.pos,
          weapon.dependenciesXml || library.skeletonXml || undefined
        );
        onChangeWeapon({ ...weapon, xmlContent: nextXml });
        setStatusMessage({
          type: 'success',
          text: L(
            `Ponto ${dragLive.end.toUpperCase()} salvo como MacroNode vinculado a Weapon-Node1..4.`,
            `Point ${dragLive.end.toUpperCase()} saved as a MacroNode bound to Weapon-Node1..4.`,
            `Точка ${dragLive.end.toUpperCase()} сохранена как MacroNode с привязкой к Weapon-Node1..4.`
          ),
        });
      } catch (err) {
        setStatusMessage({ type: 'error', text: (err as Error).message });
      }
      setDragLive(null);
    }
    dragStateRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    setView((prev) => ({
      ...prev,
      zoom: Math.max(0.05, Math.min(30, prev.zoom * Math.exp(-e.deltaY * 0.001))),
    }));
  };

  if (!weapon) {
    return (
      <div className="rounded-lg border border-dashed border-[#2B3242] bg-[#12151C] p-12 text-center">
        <FileCode2 className="mx-auto h-10 w-10 text-[#667085] mb-3" aria-hidden="true" />
        <h2 className="font-display text-lg font-semibold text-[#ECEFF4]">{t('m3d.emptyTitle')}</h2>
        <p className="mt-1 text-sm text-[#8C96A8]">
          {t('m3d.emptyDesc')}
        </p>
        <label className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-md bg-[#E05A47] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EB6B59]">
          {t('m3d.pickXmlFile')}
          <input
            type="file"
            accept=".xml,text/xml"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onCreateFromXml(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>
    );
  }

  const handleUploadBaseXml = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((txt) => {
      const check = safeXmlDoc(txt);
      if (!check.ok) {
        setStatusMessage({ type: 'error', text: check.error });
        return;
      }
      const detected = detectSubtypeFromXml(txt);
      onChangeWeapon({
        ...weapon,
        xmlContent: txt,
        subtype: detected || weapon.subtype,
      });
      setStatusMessage({
        type: 'success',
        text: L(
          `Modelo "${file.name}" carregado.`,
          `Model "${file.name}" loaded.`,
          `Модель «${file.name}» загружена.`
        ),
      });
    });
    e.target.value = '';
  };

  const handleMergeReferenceXml = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((refTxt) => {
      try {
        const merged = mergeReferenceIntoBaseXml(weapon.xmlContent, refTxt, true);
        const detected = detectSubtypeFromXml(refTxt);
        onChangeWeapon({
          ...weapon,
          xmlContent: merged,
          referenceXml: refTxt,
          subtype: detected || weapon.subtype,
        });
        setStatusMessage({
          type: 'success',
          text: L(
            `Nós e edges de ancoragem de "${file.name}" mesclados com sucesso.`,
            `Anchor nodes and edges from "${file.name}" merged successfully.`,
            `Узлы и рёбра привязки из «${file.name}» успешно объединены.`
          ),
        });
      } catch (err) {
        setStatusMessage({ type: 'error', text: (err as Error).message });
      }
    });
    e.target.value = '';
  };

  const handleUploadDependenciesXml = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((txt) => {
      const check = safeXmlDoc(txt);
      if (!check.ok) {
        setStatusMessage({ type: 'error', text: check.error });
        return;
      }
      onChangeWeapon({ ...weapon, dependenciesXml: txt });
      setStatusMessage({
        type: 'success',
        text: L(
          `Skeleton "${file.name}" carregado para prévia.`,
          `Skeleton "${file.name}" loaded for preview.`,
          `Skeleton «${file.name}» загружен для предпросмотра.`
        ),
      });
    });
    e.target.value = '';
  };

  const effectiveDepsXml = weapon.dependenciesXml || library.skeletonXml || undefined;

  const handleAutoRepair = () => {
    try {
      const res = repairWeaponXml(weapon.xmlContent, {
        doubleSided: true,
        enrichCustomAttackEdges: true,
        dependenciesXml: effectiveDepsXml,
      });
      onChangeWeapon({ ...weapon, xmlContent: res.xml });
      setStatusMessage({
        type: 'success',
        text: L(
          `Reparo concluído: ${res.convertedStaticNodes} hitbox(es) convertidas para MacroNode, ${res.syncedEdgeNodeAttrs} edge(s) receberam Node1/Node2, ${res.fixedMismatchedEnds} End1/End2 sincronizados, ${res.addedDoubleSided} triângulo(s) com DoubleSided.`,
          `Repair complete: ${res.convertedStaticNodes} hitbox(es) converted to MacroNode, ${res.syncedEdgeNodeAttrs} edge(s) synced Node1/Node2, ${res.fixedMismatchedEnds} End1/End2 fixed, ${res.addedDoubleSided} triangle(s) marked DoubleSided.`,
          `Исправление завершено: ${res.convertedStaticNodes} хитбокс(ов) -> MacroNode, ${res.syncedEdgeNodeAttrs} рёбер (Node1/Node2), ${res.fixedMismatchedEnds} End1/End2, ${res.addedDoubleSided} треуг. с DoubleSided.`
        ),
      });
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  const handleMergeFromLibrary = () => {
    const refEntry = sortedLibraryRefs.find((r) => r.id === selectedLibraryRefId);
    if (!refEntry) return;
    if (!weapon.xmlContent.trim()) {
      setStatusMessage({
        type: 'error',
        text: L(
          'Carregue o XML do modelo antes de mesclar uma referência.',
          'Load the model XML before merging a reference.',
          'Сначала загрузите XML модели перед слиянием эталона.'
        ),
      });
      return;
    }
    try {
      const merged = mergeReferenceIntoBaseXml(weapon.xmlContent, refEntry.xmlContent, true);
      const detected = refEntry.subtype || detectSubtypeFromXml(refEntry.xmlContent);
      onChangeWeapon({
        ...weapon,
        xmlContent: merged,
        referenceXml: refEntry.xmlContent,
        subtype: detected || weapon.subtype,
      });
      setStatusMessage({
        type: 'success',
        text: L(
          `Referência "${refEntry.name}" da biblioteca mesclada com sucesso.`,
          `Library reference "${refEntry.name}" merged successfully.`,
          `Эталон «${refEntry.name}» из библиотеки успешно объединён.`
        ),
      });
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  const handleApplyNumericCoords = () => {
    if (!selectedEdge) return;
    const x = Number(posX);
    const y = Number(posY);
    const z = Number(posZ);
    if (![x, y, z].every(Number.isFinite)) {
      setStatusMessage({
        type: 'error',
        text: L(
          'Digite coordenadas numéricas válidas.',
          'Enter valid numeric coordinates.',
          'Введите корректные числовые координаты.'
        ),
      });
      return;
    }
    try {
      const nextXml = updateAttackEdgeEndpoint(
        weapon.xmlContent,
        selectedEdge.name,
        activeEnd,
        { x, y, z },
        effectiveDepsXml
      );
      onChangeWeapon({ ...weapon, xmlContent: nextXml });
      setStatusMessage({
        type: 'success',
        text: L(
          'Coordenadas atualizadas mantendo MacroNode LCC1..4.',
          'Coordinates updated while preserving MacroNode LCC1..4.',
          'Координаты обновлены с сохранением MacroNode LCC1..4.'
        ),
      });
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  const handleApplyCombatProps = () => {
    if (!selectedEdge) return;
    try {
      const nextXml = updateEdgeCombatProps(weapon.xmlContent, selectedEdge.name, {
        newName: edgeRename.trim() || undefined,
        radius: Number(edgeRadius),
        force: Number(edgeForce),
        margin1: Number(edgeMargin1),
        margin2: Number(edgeMargin2),
      });
      onChangeWeapon({ ...weapon, xmlContent: nextXml });
      if (edgeRename.trim() && edgeRename.trim() !== selectedEdge.name) {
        setSelectedEdgeName(edgeRename.trim());
      }
      setStatusMessage({
        type: 'success',
        text: L(
          'Atributos de combate da Attack Edge atualizados.',
          'Attack Edge combat properties updated.',
          'Боевые свойства Attack Edge обновлены.'
        ),
      });
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  const handleDownloadXml = () => {
    const blob = new Blob([weapon.xmlContent], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${weapon.id || 'weapon'}.xml`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const repairNeededCount =
    (parsedModel?.staticHitboxNodes.length || 0) +
    (parsedModel?.missingNodeAttrsCount || 0) +
    (parsedModel?.mismatchedEndAttrsCount || 0) +
    (parsedModel?.missingDoubleSidedCount || 0);

  const activeEndpointNode =
    selectedEdge && parsedModel
      ? parsedModel.nodeMap.get(activeEnd === 'b' ? selectedEdge.b : selectedEdge.a) || null
      : null;

  return (
    <div className="space-y-6">
      {/* Top Action & XML Sources Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#242936] pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#ECEFF4]">{t('m3d.title')} — {weapon.name}</h1>
          <p className="mt-0.5 text-xs text-[#8C96A8]">
            {t('m3d.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="cursor-pointer rounded-md border border-[#2E3545] bg-[#1A1F2A] px-3 py-2 text-xs font-medium text-[#ECEFF4] hover:border-[#465068] transition-colors">
            {t('m3d.changeXml')}
            <input type="file" accept=".xml,text/xml" className="hidden" onChange={handleUploadBaseXml} />
          </label>
          <label className="cursor-pointer rounded-md border border-[#2E3545] bg-[#1A1F2A] px-3 py-2 text-xs font-medium text-[#B3BDCE] hover:border-[#465068] hover:text-white transition-colors">
            {t('m3d.mergeRef')}
            <input type="file" accept=".xml,text/xml" className="hidden" onChange={handleMergeReferenceXml} />
          </label>
          <label
            className="cursor-pointer rounded-md border border-[#2E3545] bg-[#1A1F2A] px-3 py-2 text-xs font-medium text-[#B3BDCE] hover:border-[#465068] hover:text-white transition-colors"
            title={library.skeletonName || 'skeleton.xml'}
          >
            {weapon.dependenciesXml
              ? t('m3d.skelOwn')
              : library.skeletonXml
                ? t('m3d.skelDefault')
                : t('m3d.skelOptional')}
            <input type="file" accept=".xml,text/xml" className="hidden" onChange={handleUploadDependenciesXml} />
          </label>
          <button
            type="button"
            onClick={handleDownloadXml}
            disabled={!weapon.xmlContent.trim()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2E3545] bg-[#14171E] px-3 py-2 text-xs font-medium text-[#ECEFF4] hover:border-[#465068] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t('m3d.downloadXml')}
          </button>
        </div>
      </div>

      {/* Quick Reference Library Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#242936] bg-[#12151C] px-4 py-3">
        <div className="flex items-center gap-2.5 text-xs text-[#B3BDCE]">
          <BookMarked className="h-4 w-4 text-[#E05A47] shrink-0" aria-hidden="true" />
          <span>
            {library.references.length > 0
              ? t('m3d.quickRef')
              : t('m3d.quickRefEmpty')}
          </span>
        </div>

        {library.references.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[260px]">
            <ReferenceSearchPicker
              references={library.references}
              value={selectedLibraryRefId}
              onChange={(id) => setSelectedLibraryRefId(id)}
              preferSubtype={weapon.subtype}
              compact
            />
            <button
              type="button"
              onClick={handleMergeFromLibrary}
              disabled={!weapon.xmlContent.trim() || !selectedLibraryRefId}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#E05A47] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#EB6B59] disabled:opacity-40 transition-colors"
            >
              <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />
              {t('m3d.quickRefBtn')}
            </button>
            <button
              type="button"
              onClick={onOpenLibrary}
              className="rounded-md border border-[#2E3545] bg-[#1A1F2A] px-2.5 py-1.5 text-xs text-[#B3BDCE] hover:text-white transition-colors"
            >
              {t('m3d.manageLib')}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenLibrary}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2E3545] bg-[#1A1F2A] px-3 py-1.5 text-xs font-medium text-[#ECEFF4] hover:border-[#465068] transition-colors"
          >
            {t('m3d.setupLibBtn')}
          </button>
        )}
      </div>

      {/* Auto-Repair Alert Banner */}
      {repairNeededCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-5 py-3.5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-5 w-5 text-[#F59E0B] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs text-[#FDE68A] leading-relaxed">
              <strong className="text-white block text-sm">{t('m3d.problemsTitle')}</strong>
              <span>
                {parsedModel?.staticHitboxNodes.length
                  ? `${parsedModel.staticHitboxNodes.length} static Type="Node" hitbox · `
                  : ''}
                {parsedModel?.missingNodeAttrsCount
                  ? `${parsedModel.missingNodeAttrsCount} edge(s) missing Node1/Node2 · `
                  : ''}
                {parsedModel?.mismatchedEndAttrsCount
                  ? `${parsedModel.mismatchedEndAttrsCount} edge(s) End1/End2 mismatch · `
                  : ''}
                {parsedModel?.missingDoubleSidedCount
                  ? `${parsedModel.missingDoubleSidedCount} triangle(s) missing DoubleSided`
                  : ''}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleAutoRepair}
            className="inline-flex items-center gap-2 rounded-md bg-[#F59E0B] px-4 py-2 text-xs font-semibold text-[#0C0E12] hover:bg-[#FBBF24] transition-colors whitespace-nowrap shrink-0"
          >
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            {t('m3d.autoRepairBtn')}
          </button>
        </div>
      )}

      {statusMessage && (
        <div
          className={`flex items-center gap-2.5 rounded-md border px-4 py-2.5 text-xs ${
            statusMessage.type === 'success'
              ? 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#86EFAC]'
              : 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#FCA5A5]'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Main 3D Studio Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* 3D Viewport */}
        <div className="xl:col-span-8 relative rounded-lg border border-[#242936] bg-[#090B0F] overflow-hidden">
          <canvas
            ref={canvasRef}
            onMouseDown={(e) => {
              if (e.button === 1) e.preventDefault();
            }}
            onAuxClick={(e) => e.preventDefault()}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={commitDrag}
            onPointerCancel={commitDrag}
            onWheel={handleWheel}
            onContextMenu={(e) => e.preventDefault()}
            className="block w-full h-[520px] touch-none cursor-grab active:cursor-grabbing"
          />

          {/* Top HUD: Camera & Layers */}
          <div className="pointer-events-none absolute top-3 inset-x-3 flex flex-wrap items-center justify-between gap-2">
            <div className="pointer-events-auto flex items-center gap-1 rounded-md border border-white/10 bg-[#0C0E12]/75 p-1 backdrop-blur-sm">
              <button
                type="button"
                onClick={() => setView((v) => ({ ...v, yaw: 0, pitch: 0, panX: 0, panY: 0 }))}
                title="Numpad 1 / 1"
                className="rounded px-2.5 py-1 text-[11px] font-medium text-[#D1D5DB] hover:bg-white/10 hover:text-white"
              >
                {t('m3d.front')}
              </button>
              <button
                type="button"
                onClick={() => setView((v) => ({ ...v, yaw: Math.PI / 2, pitch: 0, panX: 0, panY: 0 }))}
                title="Numpad 3 / 3"
                className="rounded px-2.5 py-1 text-[11px] font-medium text-[#D1D5DB] hover:bg-white/10 hover:text-white"
              >
                {t('m3d.side')}
              </button>
              <button
                type="button"
                onClick={() => setView((v) => ({ ...v, yaw: 0, pitch: -Math.PI / 2 + 0.001, panX: 0, panY: 0 }))}
                title="Numpad 7 / 7"
                className="rounded px-2.5 py-1 text-[11px] font-medium text-[#D1D5DB] hover:bg-white/10 hover:text-white"
              >
                {t('m3d.top')}
              </button>
              <button
                type="button"
                onClick={() =>
                  setView((v) => ({ ...v, projection: v.projection === 'ortho' ? 'perspective' : 'ortho' }))
                }
                title="Numpad 5 / 5"
                className="rounded px-2.5 py-1 text-[11px] font-medium text-[#D1D5DB] hover:bg-white/10 hover:text-white"
              >
                {view.projection === 'ortho' ? 'Orto' : 'Persp'}
              </button>
              <button
                type="button"
                onClick={() =>
                  setView({ yaw: -0.58, pitch: 0.2, zoom: 1, panX: 0, panY: 0, projection: 'ortho' })
                }
                aria-label="Resetar câmera"
                title="Numpad . / Home"
                className="rounded p-1.5 text-[#D1D5DB] hover:bg-white/10 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-md border border-white/10 bg-[#0C0E12]/75 px-3 py-1.5 backdrop-blur-sm text-[11px] text-[#D1D5DB]">
              <Layers className="h-3.5 w-3.5 text-[#8C96A8]" aria-hidden="true" />
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} className="accent-[#E05A47]" />
                {t('m3d.grid')}
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showMesh} onChange={(e) => setShowMesh(e.target.checked)} className="accent-[#E05A47]" />
                {t('m3d.mesh')}
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showEdges} onChange={(e) => setShowEdges(e.target.checked)} className="accent-[#E05A47]" />
                {t('m3d.edges')}
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showNodes} onChange={(e) => setShowNodes(e.target.checked)} className="accent-[#E05A47]" />
                {t('m3d.nodes')}
              </label>
              <label
                className={`inline-flex items-center gap-1.5 cursor-pointer ${
                  parsedRefModel && !parsedRefModel.error ? 'text-[#67E8F9]' : 'text-[#667085]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={showRefMesh}
                  disabled={!parsedRefModel || Boolean(parsedRefModel.error)}
                  onChange={(e) => setShowRefMesh(e.target.checked)}
                  className="accent-[#38BDF8]"
                />
                {t('m3d.ref3d')}
              </label>
            </div>
          </div>

          {/* Empty state overlay inside viewport */}
          {(!weapon.xmlContent.trim() || !parsedModel || parsedModel.error || !parsedModel.nodes.length) && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#090B0F]/65 p-6 text-center">
              <p className="text-sm font-medium text-[#ECEFF4]">
                {parsedModel?.error ? parsedModel.error : t('m3d.noModelLoaded')}
              </p>
              <p className="mt-1 text-xs text-[#8C96A8]">
                {t('m3d.noModelHint', { btn: t('m3d.changeXml') })}
              </p>
            </div>
          )}

          {/* Bottom helper bar */}
          <div className="pointer-events-none absolute bottom-3 left-3 rounded-md border border-white/10 bg-[#0C0E12]/75 px-3 py-1.5 backdrop-blur-sm text-[11px] text-[#9CA3AF]">
            {t('m3d.blenderHint')}
          </div>
        </div>

        {/* Right Attack Edge Inspector */}
        <div className="xl:col-span-4 rounded-lg border border-[#242936] bg-[#12151C] p-5 space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold text-[#ECEFF4]">{t('m3d.inspectorTitle')}</h2>
            <p className="mt-0.5 text-xs text-[#8C96A8]">
              {t('m3d.inspectorDesc')}
            </p>
          </div>

          <div>
            <label htmlFor="ae-select" className="block text-xs font-medium text-[#B3BDCE] mb-1.5">
              {t('m3d.selectedEdgeLabel', { n: attackEdges.length })}
            </label>
            <select
              id="ae-select"
              value={selectedEdgeName}
              onChange={(e) => {
                setSelectedEdgeName(e.target.value);
                setActiveEnd('a');
              }}
              className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-2 font-mono text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
            >
              {!attackEdges.length ? (
                <option value="">{t('m3d.noEdges')}</option>
              ) : (
                attackEdges.map((edge) => (
                  <option key={edge.name} value={edge.name}>
                    {edge.name}
                  </option>
                ))
              )}
            </select>
          </div>

          {selectedEdge && (
            <>
              <div className="space-y-3 border-t border-[#242936] pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#B3BDCE]">{t('m3d.endpoint')}</span>
                  <div className="inline-flex rounded-md border border-[#2A303E] bg-[#0C0E12] p-0.5">
                    <button
                      type="button"
                      onClick={() => setActiveEnd('a')}
                      className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                        activeEnd === 'a' ? 'bg-[#E05A47] text-white' : 'text-[#8C96A8] hover:text-white'
                      }`}
                    >
                      {t('m3d.pointA')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveEnd('b')}
                      className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                        activeEnd === 'b' ? 'bg-[#E05A47] text-white' : 'text-[#8C96A8] hover:text-white'
                      }`}
                    >
                      {t('m3d.pointB')}
                    </button>
                  </div>
                </div>

                {activeEndpointNode && (
                  <div className="rounded border border-[#242936] bg-[#0C0E12] px-3 py-2 text-[11px] space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[#ECEFF4] truncate">{activeEndpointNode.name}</span>
                      <span
                        className={`font-medium ${
                          activeEndpointNode.isStaticBrokenHitbox ? 'text-[#EF4444]' : 'text-[#22C55E]'
                        }`}
                      >
                        {activeEndpointNode.macro ? t('m3d.macroOk') : t('m3d.staticBroken')}
                      </span>
                    </div>
                    {activeEndpointNode.childNodes.length > 0 && (
                      <div className="text-[#8C96A8] font-mono truncate">
                        {t('m3d.anchoredIn')} {activeEndpointNode.childNodes.join(', ')}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="ae-x" className="block text-[11px] text-[#8C96A8] mb-1">
                      X
                    </label>
                    <input
                      id="ae-x"
                      type="number"
                      step="0.1"
                      value={posX}
                      onChange={(e) => setPosX(e.target.value)}
                      className="w-full rounded border border-[#2A303E] bg-[#0C0E12] px-2 py-1.5 font-mono text-xs tabular-nums text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="ae-y" className="block text-[11px] text-[#8C96A8] mb-1">
                      Y
                    </label>
                    <input
                      id="ae-y"
                      type="number"
                      step="0.1"
                      value={posY}
                      onChange={(e) => setPosY(e.target.value)}
                      className="w-full rounded border border-[#2A303E] bg-[#0C0E12] px-2 py-1.5 font-mono text-xs tabular-nums text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="ae-z" className="block text-[11px] text-[#8C96A8] mb-1">
                      Z
                    </label>
                    <input
                      id="ae-z"
                      type="number"
                      step="0.1"
                      value={posZ}
                      onChange={(e) => setPosZ(e.target.value)}
                      className="w-full rounded border border-[#2A303E] bg-[#0C0E12] px-2 py-1.5 font-mono text-xs tabular-nums text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleApplyNumericCoords}
                  className="w-full rounded-md border border-[#2E3545] bg-[#1A1F2A] py-2 text-xs font-medium text-[#ECEFF4] hover:border-[#465068] transition-colors"
                >
                  {t('m3d.applyCoords')}
                </button>
              </div>

              <div className="space-y-3 border-t border-[#242936] pt-4">
                <div className="text-xs font-medium text-[#B3BDCE]">{t('m3d.combatParams')}</div>
                <div>
                  <label htmlFor="ae-rename" className="block text-[11px] text-[#8C96A8] mb-1">
                    {t('m3d.edgeXmlName')}
                  </label>
                  <input
                    id="ae-rename"
                    type="text"
                    value={edgeRename}
                    onChange={(e) => setEdgeRename(e.target.value)}
                    className="w-full rounded border border-[#2A303E] bg-[#0C0E12] px-2.5 py-1.5 font-mono text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="ae-rad" className="block text-[11px] text-[#8C96A8] mb-1">
                      {t('m3d.radius')}
                    </label>
                    <input
                      id="ae-rad"
                      type="number"
                      step="0.1"
                      value={edgeRadius}
                      onChange={(e) => setEdgeRadius(e.target.value)}
                      className="w-full rounded border border-[#2A303E] bg-[#0C0E12] px-2 py-1.5 font-mono text-xs tabular-nums text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="ae-force" className="block text-[11px] text-[#8C96A8] mb-1">
                      {t('m3d.force')}
                    </label>
                    <input
                      id="ae-force"
                      type="number"
                      step="10"
                      value={edgeForce}
                      onChange={(e) => setEdgeForce(e.target.value)}
                      className="w-full rounded border border-[#2A303E] bg-[#0C0E12] px-2 py-1.5 font-mono text-xs tabular-nums text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="ae-m1" className="block text-[11px] text-[#8C96A8] mb-1">
                      {t('m3d.margin1')}
                    </label>
                    <input
                      id="ae-m1"
                      type="number"
                      step="0.05"
                      value={edgeMargin1}
                      onChange={(e) => setEdgeMargin1(e.target.value)}
                      className="w-full rounded border border-[#2A303E] bg-[#0C0E12] px-2 py-1.5 font-mono text-xs tabular-nums text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="ae-m2" className="block text-[11px] text-[#8C96A8] mb-1">
                      {t('m3d.margin2')}
                    </label>
                    <input
                      id="ae-m2"
                      type="number"
                      step="0.05"
                      value={edgeMargin2}
                      onChange={(e) => setEdgeMargin2(e.target.value)}
                      className="w-full rounded border border-[#2A303E] bg-[#0C0E12] px-2 py-1.5 font-mono text-xs tabular-nums text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleApplyCombatProps}
                  className="w-full rounded-md border border-[#2E3545] bg-[#1A1F2A] py-2 text-xs font-medium text-[#ECEFF4] hover:border-[#465068] transition-colors"
                >
                  {t('m3d.saveEdgeProps')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Collapsible Raw XML Editor */}
      <div className="rounded-lg border border-[#242936] bg-[#12151C]">
        <button
          type="button"
          onClick={() => setShowRawXml((v) => !v)}
          className="flex w-full items-center justify-between px-5 py-3 text-left text-xs font-medium text-[#B3BDCE] hover:text-white"
        >
          <span>{t('m3d.rawXmlToggle')}</span>
          {showRawXml ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {showRawXml && (
          <div className="border-t border-[#242936] p-4">
            <textarea
              rows={12}
              value={weapon.xmlContent}
              onChange={(e) => onChangeWeapon({ ...weapon, xmlContent: e.target.value })}
              className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] p-3 font-mono text-xs text-[#D1D5DB] focus:border-[#E05A47] focus:outline-none"
            />
          </div>
        )}
      </div>
    </div>
  );
};
