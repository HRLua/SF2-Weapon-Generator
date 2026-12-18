import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  Download,
  FileCode2,
  FolderOpen,
  GitMerge,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import type { GymnastLibraryState, WeaponItem } from '../types/mod';
import {
  BODY_SEGMENTS,
  combineObjMeshes,
  convertObjToEclipseXml,
  extractReferenceAnchorGroups,
  guessBodySegmentForPart,
  mapObjPoint,
  parseObjMesh,
  parseReferenceMeshForPreview,
  parseWeaponRig,
  slugifyModelId,
  type ConverterMode,
  type ParsedObjMesh,
  type RotationSpace,
  type UpAxis,
  type Vec3Tuple,
} from '../lib/objConverter';
import { useI18n } from '../lib/i18n';
import { detectSubtypeFromXml } from '../lib/subtypes';
import { ReferenceSearchPicker } from './ReferenceSearchPicker';

interface ObjConverterPanelProps {
  library: GymnastLibraryState;
  selectedWeapon: WeaponItem | null;
  onApplyXmlToSelected: (xml: string, modelId: string) => void;
  onCreateWeaponFromXml: (xml: string, modelId: string, subtype: string | null) => void;
  onSaveExtraModelToZip: (modelPath: string, xml: string) => void;
  onOpenLibrary: () => void;
}

type EditMode =
  | 'grip'
  | 'attack'
  | 'move'
  | 'rotate-free'
  | 'rotate-roll'
  | 'rotate-pitch'
  | 'rotate-yaw'
  | null;

function wrapDegrees(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (Object.is(d, -0)) d = 0;
  return Math.round(d * 10) / 10;
}

function roundClean(val: number, decimals = 3): number {
  if (!Number.isFinite(val)) return 0;
  const factor = 10 ** decimals;
  const rounded = Math.round(val * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

interface SignedNumberInputProps {
  id?: string;
  value: number;
  onChange: (val: number) => void;
  step?: number;
  microStep?: number;
  min?: number;
  max?: number;
  decimals?: number;
  disabled?: boolean;
  className?: string;
}

const SignedNumberInput: React.FC<SignedNumberInputProps> = ({
  id,
  value,
  onChange,
  step = 0.5,
  microStep = 0.1,
  min,
  max,
  decimals = 3,
  disabled = false,
  className = '',
}) => {
  const formatNum = useCallback(
    (n: number) => String(roundClean(n, decimals)),
    [decimals]
  );

  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => formatNum(value));

  useEffect(() => {
    if (!focused) {
      setDraft(formatNum(value));
    }
  }, [value, focused, formatNum]);

  const clampVal = (n: number) => {
    let next = n;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    return Object.is(next, -0) ? 0 : next;
  };

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      disabled={disabled}
      value={focused ? draft : formatNum(value)}
      onFocus={() => {
        setFocused(true);
        setDraft(formatNum(value));
      }}
      onChange={(e) => {
        const raw = e.target.value;
        const trimmed = raw.trim();
        if (!/^-?\d*([.,]\d*)?$/.test(trimmed)) return;
        setDraft(raw);
        const normalized = trimmed.replace(',', '.');
        if (
          normalized !== '' &&
          normalized !== '-' &&
          normalized !== '.' &&
          normalized !== '-.'
        ) {
          const parsed = Number(normalized);
          if (Number.isFinite(parsed)) {
            onChange(clampVal(parsed));
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        const normalized = draft.trim().replace(',', '.');
        if (
          normalized === '' ||
          normalized === '-' ||
          normalized === '.' ||
          normalized === '-.'
        ) {
          const fallback = clampVal(0);
          onChange(fallback);
          setDraft(formatNum(fallback));
        } else {
          setDraft(formatNum(value));
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const delta = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? microStep : step);
          const next = clampVal(roundClean(value + delta, decimals));
          onChange(next);
          setDraft(formatNum(next));
        } else if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
};

const SEGMENT_COLORS: string[] = [
  'rgba(196, 181, 253, 0.72)',
  'rgba(103, 232, 249, 0.72)',
  'rgba(134, 239, 172, 0.72)',
  'rgba(253, 186, 116, 0.72)',
  'rgba(249, 168, 212, 0.72)',
  'rgba(252, 211, 77, 0.72)',
  'rgba(147, 197, 253, 0.72)',
];

export const ObjConverterPanel: React.FC<ObjConverterPanelProps> = ({
  library,
  selectedWeapon,
  onApplyXmlToSelected,
  onCreateWeaponFromXml,
  onSaveExtraModelToZip,
  onOpenLibrary,
}) => {
  const { t } = useI18n();
  const objInputRef = useRef<HTMLInputElement>(null);
  const attackObjInputRef = useRef<HTMLInputElement>(null);
  const skeletonInputRef = useRef<HTMLInputElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [mode, setMode] = useState<ConverterMode>('weapon');
  const [modelId, setModelId] = useState('custom_weapon');
  const [idEditedManually, setIdEditedManually] = useState(false);

  const [loadedObjs, setLoadedObjs] = useState<{ name: string; mesh: ParsedObjMesh }[]>([]);
  const [attackObj, setAttackObj] = useState<{ name: string; mesh: ParsedObjMesh } | null>(null);

  const [localSkeleton, setLocalSkeleton] = useState<{ name: string; xml: string } | null>(null);
  const [selectedLibraryRefId, setSelectedLibraryRefId] = useState<string>('');
  const [localReference, setLocalReference] = useState<{ name: string; xml: string } | null>(null);
  const [includeReferencePhysics, setIncludeReferencePhysics] = useState(false);

  const [weaponSideChoice, setWeaponSideChoice] = useState<'1' | '2' | 'both'>('1');
  const [upAxis, setUpAxis] = useState<UpAxis>('y');
  const [autoFit, setAutoFit] = useState(true);
  const [targetLength, setTargetLength] = useState<number>(120);
  const [flipTip, setFlipTip] = useState(false);
  const [flipRoll, setFlipRoll] = useState(false);
  const [scalePercent, setScalePercent] = useState<number>(100);
  const [offsets, setOffsets] = useState<Vec3Tuple>([0, 0, 0]);
  const [rotations, setRotations] = useState<Vec3Tuple>([0, 0, 0]);
  const [rotationSpace, setRotationSpace] = useState<RotationSpace>('local');

  const [autoSkinArmorVertices, setAutoSkinArmorVertices] = useState(true);
  const [partSegmentKeys, setPartSegmentKeys] = useState<Record<string, string>>({});

  const [gripVertex, setGripVertex] = useState<number | null>(null);
  const [drawnAttackEdges, setDrawnAttackEdges] = useState<[number, number][]>([]);
  const [pendingAttackVertex, setPendingAttackVertex] = useState<number | null>(null);
  const [editMode, setEditMode] = useState<EditMode>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [showRig, setShowRig] = useState(true);
  const [showRefMesh, setShowRefMesh] = useState(true);
  const [showPivotAxes, setShowPivotAxes] = useState(true);
  const [showTransformPanel, setShowTransformPanel] = useState(true);
  const [projectionMode, setProjectionMode] = useState<'ortho' | 'perspective'>('perspective');
  const [parseError, setParseError] = useState<string | null>(null);

  // Blender-style camera state stored in ref for smooth 60fps canvas interaction
  const cameraRef = useRef<{
    yaw: number;
    pitch: number;
    zoom: number;
    panX: number;
    panY: number;
    projection: 'ortho' | 'perspective';
  }>({
    yaw: 0.45,
    pitch: 0.12,
    zoom: 1,
    panX: 0,
    panY: 0,
    projection: 'perspective',
  });
  const dragRef = useRef<{
    x: number;
    y: number;
    mode: 'orbit' | 'pan' | 'zoom' | 'rotate' | 'move';
  } | null>(null);
  const viewMetricsRef = useRef({
    fitScale: 0.02,
    cosY: 1,
    sinY: 0,
    cosP: 1,
    sinP: 0,
    persp: 150,
  });
  const projectedPointsRef = useRef<{ x: number; y: number; z: number }[]>([]);

  const effectiveSkeletonXml = localSkeleton?.xml || library.skeletonXml || null;
  const effectiveSkeletonLabel = localSkeleton
    ? `${localSkeleton.name} (${t('conv.localTag')})`
    : library.skeletonXml
      ? `${library.skeletonName || 'skeleton.xml'} (${t('conv.libTag')})`
      : null;

  const selectedLibraryRef = useMemo(
    () => library.references.find((r) => r.id === selectedLibraryRefId) || null,
    [library.references, selectedLibraryRefId]
  );

  const effectiveRefXml = localReference?.xml || selectedLibraryRef?.xmlContent || null;
  const effectiveRefLabel = localReference?.name || selectedLibraryRef?.name || null;

  const combinedMesh = useMemo(() => {
    if (!loadedObjs.length) return null;
    return combineObjMeshes(loadedObjs);
  }, [loadedObjs]);

  const parsedRig = useMemo(() => {
    if (!effectiveSkeletonXml) return { rig: null, error: null as string | null };
    try {
      return { rig: parseWeaponRig(effectiveSkeletonXml), error: null as string | null };
    } catch (err) {
      return { rig: null, error: (err as Error).message };
    }
  }, [effectiveSkeletonXml]);

  const refAnchorGroups = useMemo(() => {
    if (!effectiveRefXml || !parsedRig.rig) return [];
    return extractReferenceAnchorGroups(effectiveRefXml, parsedRig.rig);
  }, [effectiveRefXml, parsedRig.rig]);

  const refPreviewMesh = useMemo(
    () => (effectiveRefXml ? parseReferenceMeshForPreview(effectiveRefXml, parsedRig.rig) : null),
    [effectiveRefXml, parsedRig.rig]
  );

  const modeOptions = useMemo(
    () => [
      { id: 'weapon' as ConverterMode, title: t('conv.mode.weapon'), desc: t('conv.mode.weaponDesc') },
      { id: 'articulated' as ConverterMode, title: t('conv.mode.articulated'), desc: t('conv.mode.articulatedDesc') },
      { id: 'helm' as ConverterMode, title: t('conv.mode.helm'), desc: t('conv.mode.helmDesc') },
      { id: 'armor' as ConverterMode, title: t('conv.mode.armor'), desc: t('conv.mode.armorDesc') },
    ],
    [t]
  );

  const weaponSides: (1 | 2)[] = useMemo(
    () => (weaponSideChoice === 'both' ? [1, 2] : [weaponSideChoice === '2' ? 2 : 1]),
    [weaponSideChoice]
  );

  // Auto-guess part segments when mesh, rig, or mode changes
  useEffect(() => {
    if (!combinedMesh || !parsedRig.rig) return;
    setPartSegmentKeys((prev) => {
      const next: Record<string, string> = {};
      for (const part of combinedMesh.parts) {
        if (prev[part.id]) {
          // Keep user override if switching within compatible segment keys
          next[part.id] = prev[part.id];
          continue;
        }
        const sum: Vec3Tuple = [0, 0, 0];
        for (const vi of part.vertexIndices) {
          const p = mapObjPoint(combinedMesh.vertices[vi], upAxis);
          sum[0] += p[0];
          sum[1] += p[1];
          sum[2] += p[2];
        }
        const count = Math.max(part.vertexIndices.length, 1);
        const centroid: Vec3Tuple = [sum[0] / count, sum[1] / count, sum[2] / count];
        next[part.id] = guessBodySegmentForPart(part.name, centroid, parsedRig.rig!, mode);
      }
      return next;
    });
  }, [combinedMesh, parsedRig.rig, mode, upAxis]);

  const handleModeSwitch = (nextMode: ConverterMode) => {
    setMode(nextMode);
    setEditMode(null);
    setPendingAttackVertex(null);
    if (nextMode === 'helm' || nextMode === 'armor') {
      setTargetLength(0);
      setRotationSpace('global');
      setPartSegmentKeys({});
      if (!idEditedManually && loadedObjs.length) {
        const stem = slugifyModelId(loadedObjs[0].name.replace(/\.[^.]+$/, ''));
        setModelId(stem || (nextMode === 'helm' ? 'custom_helm' : 'custom_armor'));
      } else if (!loadedObjs.length) {
        setModelId(nextMode === 'helm' ? 'custom_helm' : 'custom_armor');
      }
    } else {
      if (targetLength === 0) setTargetLength(120);
      setRotationSpace('local');
      if (nextMode === 'articulated') {
        setPartSegmentKeys({});
        if (effectiveRefXml) setIncludeReferencePhysics(true);
      }
      if (!loadedObjs.length && !idEditedManually) {
        setModelId(nextMode === 'articulated' ? 'custom_articulated_weapon' : 'custom_weapon');
      }
    }
  };

  const conversion = useMemo(() => {
    if (!combinedMesh || !parsedRig.rig) {
      return { result: null, error: parsedRig.error };
    }
    if (!Number.isFinite(scalePercent) || scalePercent <= 0) {
      return { result: null, error: t('conv.errScaleZero') };
    }
    if (
      autoFit &&
      (mode === 'weapon' || mode === 'articulated') &&
      (!Number.isFinite(targetLength) || targetLength <= 0)
    ) {
      return { result: null, error: t('conv.errTargetLen') };
    }
    try {
      const res = convertObjToEclipseXml({
        mesh: combinedMesh,
        attackMesh: attackObj?.mesh || null,
        drawnAttackEdges,
        rig: parsedRig.rig,
        modelId: modelId.trim() || 'custom_model',
        settings: {
          mode,
          up: upAxis,
          auto: autoFit,
          targetLength: Number.isFinite(targetLength) ? targetLength : 0,
          flipTip,
          flipRoll,
          scale: scalePercent / 100,
          offsets,
          rotations,
          rotationSpace,
          gripVertex,
        },
        weaponSides,
        partSegmentKeys,
        autoSkinArmorVertices,
        referenceXmlText: effectiveRefXml,
        includeReferencePhysics,
      });
      return { result: res, error: null as string | null };
    } catch (err) {
      return { result: null, error: (err as Error).message };
    }
  }, [
    combinedMesh,
    parsedRig.rig,
    parsedRig.error,
    attackObj,
    drawnAttackEdges,
    modelId,
    mode,
    upAxis,
    autoFit,
    targetLength,
    flipTip,
    flipRoll,
    scalePercent,
    offsets,
    rotations,
    rotationSpace,
    gripVertex,
    weaponSides,
    partSegmentKeys,
    autoSkinArmorVertices,
    effectiveRefXml,
    includeReferencePhysics,
    t,
  ]);

  const activeError = parseError || conversion.error;
  const result = conversion.result;

  const drawPreview = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const hasObjResult = Boolean(result && combinedMesh);
    const hasRefPreview = Boolean(showRefMesh && refPreviewMesh && refPreviewMesh.points.length);

    if (!hasObjResult && !hasRefPreview) {
      projectedPointsRef.current = [];
      ctx.fillStyle = 'rgba(200, 210, 224, 0.55)';
      ctx.font = '500 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        !combinedMesh
          ? t('conv.emptyCanvasNoObj')
          : !effectiveSkeletonXml
            ? t('conv.emptyCanvasNoSkel')
            : t('conv.emptyCanvasParams'),
        width / 2,
        height / 2
      );
      return;
    }

    const rig = showRig ? parsedRig.rig : null;
    const mins: Vec3Tuple = [Infinity, Infinity, Infinity];
    const maxs: Vec3Tuple = [-Infinity, -Infinity, -Infinity];
    const include = (pt: Vec3Tuple) => {
      for (let k = 0; k < 3; k++) {
        if (pt[k] < mins[k]) mins[k] = pt[k];
        if (pt[k] > maxs[k]) maxs[k] = pt[k];
      }
    };
    if (result) {
      result.previewPoints.forEach(include);
      result.previewExtras.forEach((ex) => ex.points.forEach(include));
    }
    if (hasRefPreview && refPreviewMesh) {
      refPreviewMesh.points.forEach(include);
    }
    if (rig) {
      rig.bones.forEach(([a, b]) => {
        include(a);
        include(b);
      });
      result?.previewAnchors.forEach((g) => g.points.forEach(include));
    }

    const center: Vec3Tuple = [
      (mins[0] + maxs[0]) / 2,
      (mins[1] + maxs[1]) / 2,
      (mins[2] + maxs[2]) / 2,
    ];
    const extent = Math.max(maxs[0] - mins[0], maxs[1] - mins[1], maxs[2] - mins[2], 1e-6);
    const { yaw, pitch, zoom, panX, panY, projection } = cameraRef.current;
    const fitScale = (2 / extent) * zoom;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const focalLength = Math.min(width, height) * 1.18;
    const cameraDistance = 4.6;
    viewMetricsRef.current = {
      fitScale,
      cosY,
      sinY,
      cosP,
      sinP,
      persp: focalLength / cameraDistance,
    };

    const project = (pt: Vec3Tuple) => {
      const x = (pt[0] - center[0]) * fitScale;
      const y = (pt[2] - center[2]) * fitScale;
      const z = -(pt[1] - center[1]) * fitScale;
      const yawX = x * cosY - z * sinY;
      const yawZ = x * sinY + z * cosY;
      const pitchY = y * cosP - yawZ * sinP;
      const pitchZ = y * sinP + yawZ * cosP;
      const perspective =
        projection === 'perspective'
          ? focalLength / Math.max(cameraDistance - pitchZ, 0.35)
          : focalLength / cameraDistance;
      return {
        x: width / 2 + panX + yawX * perspective,
        y: height / 2 + panY - pitchY * perspective,
        z: pitchZ,
      };
    };

    // 3D-Projected Blender Floor Grid (on z = floorZ plane)
    if (showGrid) {
      let floorZ = mins[2];
      const baseRig = parsedRig.rig;
      if (baseRig) {
        let footMin = Infinity;
        for (const [name, pt] of baseRig.nodes) {
          if (/^N(Ankle|Heel|Toe)/.test(name)) {
            footMin = Math.min(footMin, pt[2]);
          }
        }
        if (Number.isFinite(footMin)) floorZ = footMin;
      }
      const gridOriginX = baseRig ? 0 : center[0];
      const gridOriginY = baseRig ? 0 : center[1];
      const gridHalf = Math.max(extent * 0.72, 65);
      const gridSteps = 7;

      ctx.save();
      for (let i = -gridSteps; i <= gridSteps; i++) {
        const offset = (i / gridSteps) * gridHalf;
        const isCenter = i === 0;

        // Line parallel to Y (at X = gridOriginX + offset)
        const pyA = project([gridOriginX + offset, gridOriginY - gridHalf, floorZ]);
        const pyB = project([gridOriginX + offset, gridOriginY + gridHalf, floorZ]);
        ctx.beginPath();
        ctx.moveTo(pyA.x, pyA.y);
        ctx.lineTo(pyB.x, pyB.y);
        ctx.strokeStyle = isCenter ? 'rgba(56, 189, 248, 0.38)' : 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = isCenter ? 1.4 : 1;
        ctx.stroke();

        // Line parallel to X (at Y = gridOriginY + offset)
        const pxA = project([gridOriginX - gridHalf, gridOriginY + offset, floorZ]);
        const pxB = project([gridOriginX + gridHalf, gridOriginY + offset, floorZ]);
        ctx.beginPath();
        ctx.moveTo(pxA.x, pxA.y);
        ctx.lineTo(pxB.x, pxB.y);
        ctx.strokeStyle = isCenter ? 'rgba(239, 68, 68, 0.38)' : 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = isCenter ? 1.4 : 1;
        ctx.stroke();
      }
      ctx.restore();
    }

    const transformed = result ? result.previewPoints.map(project) : [];
    projectedPointsRef.current = transformed;

    // Color lookup per segment so articulated & armor parts are visually distinguishable
    const uniqueSegs = Array.from(new Set(result?.vertexSegmentLabels || []));
    const segOutline = (segKey: string) => {
      if (uniqueSegs.length <= 1) {
        return rig ? 'rgba(196, 181, 253, 0.55)' : 'rgba(150, 157, 166, 0.28)';
      }
      const idx = uniqueSegs.indexOf(segKey);
      return SEGMENT_COLORS[idx % SEGMENT_COLORS.length];
    };

    const drawFaces = (
      projected: { x: number; y: number; z: number }[],
      triangles: [number, number, number][],
      fixedOutline: string | null
    ) => {
      const faces = triangles
        .map((tri) => {
          const [a, b, c] = tri.map((idx) => projected[idx]);
          if (!a || !b || !c) return null;
          const ab = [b.x - a.x, b.y - a.y, b.z - a.z];
          const ac = [c.x - a.x, c.y - a.y, c.z - a.z];
          const nx = ab[1] * ac[2] - ab[2] * ac[1];
          const ny = ab[2] * ac[0] - ab[0] * ac[2];
          const nz = ab[0] * ac[1] - ab[1] * ac[0];
          const len = Math.hypot(nx, ny, nz) || 1;
          const light = Math.max(0, (nx * -0.38 + ny * 0.72 + nz * -0.58) / len);
          return {
            points: [a, b, c],
            depth: (a.z + b.z + c.z) / 3,
            light,
            segKey: result?.vertexSegmentLabels[tri[0]] || 'weapon_1',
          };
        })
        .filter((f): f is { points: { x: number; y: number; z: number }[]; depth: number; light: number; segKey: string } => f !== null)
        .sort((f1, f2) => f1.depth - f2.depth);

      for (const face of faces) {
        const [a, b, c] = face.points;
        const shade = Math.round(31 + face.light * 38);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.closePath();
        ctx.fillStyle = `rgb(${shade},${shade + 3},${shade + 8})`;
        ctx.fill();
        ctx.strokeStyle = fixedOutline || segOutline(face.segKey);
        ctx.lineWidth = 0.65;
        ctx.stroke();
      }
    };

    const drawAttackEdges = (segments: [Vec3Tuple, Vec3Tuple][]) => {
      ctx.strokeStyle = 'rgba(248, 92, 92, 0.92)';
      ctx.lineWidth = 2.6;
      for (const [pa, pb] of segments) {
        const a = project(pa);
        const b = project(pb);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    };

    // Enhanced Gymnast Skeleton: distinct spine, side-1 vs side-2 limbs, head circle & joint dots
    if (rig) {
      ctx.save();
      ctx.lineCap = 'round';

      const drawBonePair = (nA: string, nB: string, color: string, lineWidth: number) => {
        const a = rig.nodes.get(nA);
        const b = rig.nodes.get(nB);
        if (!a || !b) return;
        const pa = project(a);
        const pb = project(b);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      };

      // Head silhouette ring so orientation/height is instantly clear
      const nTop = rig.nodes.get('NTop');
      const nNeck = rig.nodes.get('NNeck');
      const nHead = rig.nodes.get('NHead');
      if (nTop && nNeck) {
        const headCenter: Vec3Tuple = nHead || [
          (nTop[0] + nNeck[0]) / 2,
          (nTop[1] + nNeck[1]) / 2,
          (nTop[2] + nNeck[2]) / 2,
        ];
        const pTop = project(nTop);
        const pNeck = project(nNeck);
        const pHead = project(headCenter);
        const headRadius = Math.max(5, Math.hypot(pTop.x - pNeck.x, pTop.y - pNeck.y) * 0.48);
        ctx.beginPath();
        ctx.arc(pHead.x, pHead.y, headRadius, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.48)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Spine
      for (const [a, b] of [
        ['NTop', 'NHead'],
        ['NHead', 'NNeck'],
        ['NNeck', 'NChest'],
        ['NChest', 'NStomach'],
      ]) {
        drawBonePair(a, b, 'rgba(226, 232, 240, 0.56)', 3.6);
      }

      // Limbs: Side 1 (front/primary cool cyan) vs Side 2 (secondary lavender)
      for (const s of [1, 2] as const) {
        const limbColor = s === 1 ? 'rgba(125, 211, 252, 0.52)' : 'rgba(196, 181, 253, 0.44)';
        for (const [a, b] of [
          ['NStomach', `NHip_${s}`],
          [`NHip_${s}`, `NKnee_${s}`],
          [`NKnee_${s}`, `NAnkle_${s}`],
          [`NAnkle_${s}`, `NHeel_${s}`],
          [`NAnkle_${s}`, `NToe_${s}`],
          ['NNeck', `NShoulder_${s}`],
          [`NShoulder_${s}`, `NElbow_${s}`],
          [`NElbow_${s}`, `NWrist_${s}`],
          [`NWrist_${s}`, `NKnuckles_${s}`],
          [`NKnuckles_${s}`, `NFingertips_${s}`],
        ]) {
          drawBonePair(a, b, limbColor, 2.7);
        }
      }

      // Joint dots on key skeleton nodes
      const jointNames = [
        'NTop', 'NHead', 'NNeck', 'NChest', 'NStomach',
        'NShoulder_1', 'NElbow_1', 'NWrist_1', 'NHip_1', 'NKnee_1', 'NAnkle_1',
        'NShoulder_2', 'NElbow_2', 'NWrist_2', 'NHip_2', 'NKnee_2', 'NAnkle_2',
      ];
      for (const jn of jointNames) {
        const pt = rig.nodes.get(jn);
        if (!pt) continue;
        const p = project(pt);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.7, 0, Math.PI * 2);
        ctx.fillStyle = jn.endsWith('_1')
          ? '#7dd3fc'
          : jn.endsWith('_2')
            ? '#c4b5fd'
            : '#e2e8f0';
        ctx.fill();
      }
      ctx.restore();
    }

    // Translucent Cyan Reference XML Visual Overlay
    if (hasRefPreview && refPreviewMesh) {
      const refPts = refPreviewMesh.points.map(project);
      if (refPreviewMesh.triangles.length) {
        const refFaces = refPreviewMesh.triangles
          .map((tri) => {
            const a = refPts[tri[0]];
            const b = refPts[tri[1]];
            const c = refPts[tri[2]];
            if (!a || !b || !c) return null;
            return { a, b, c, depth: (a.z + b.z + c.z) / 3 };
          })
          .filter((f): f is { a: { x: number; y: number; z: number }; b: { x: number; y: number; z: number }; c: { x: number; y: number; z: number }; depth: number } => f !== null)
          .sort((f1, f2) => f1.depth - f2.depth);

        for (const f of refFaces) {
          ctx.beginPath();
          ctx.moveTo(f.a.x, f.a.y);
          ctx.lineTo(f.b.x, f.b.y);
          ctx.lineTo(f.c.x, f.c.y);
          ctx.closePath();
          ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.46)';
          ctx.lineWidth = 0.7;
          ctx.stroke();
        }
      } else if (refPreviewMesh.edges.length) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.lineWidth = 1.1;
        for (const [i1, i2] of refPreviewMesh.edges) {
          const a = refPts[i1];
          const b = refPts[i2];
          if (!a || !b) continue;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      if (refPreviewMesh.attackEdges.length) {
        ctx.save();
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        for (const [i1, i2] of refPreviewMesh.attackEdges) {
          const a = refPts[i1];
          const b = refPts[i2];
          if (!a || !b) continue;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    if (result && combinedMesh) {
      for (const extra of result.previewExtras) {
        drawFaces(extra.points.map(project), combinedMesh.triangles, 'rgba(167, 139, 250, 0.5)');
      }
      drawFaces(transformed, combinedMesh.triangles, null);

      if (result.previewAttackEdges.length) drawAttackEdges(result.previewAttackEdges);
      for (const extra of result.previewExtras) {
        if (extra.attackEdges.length) drawAttackEdges(extra.attackEdges);
      }
    }

    if (rig && result) {
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textAlign = 'left';
      for (const anchorSet of result.previewAnchors) {
        anchorSet.points.forEach((pt, idx) => {
          const isHandOrBase = idx === 2;
          const p = project(pt);
          ctx.beginPath();
          ctx.arc(p.x, p.y, isHandOrBase ? 5.5 : 3.4, 0, Math.PI * 2);
          ctx.fillStyle = isHandOrBase ? '#facc15' : '#67e8f9';
          ctx.fill();
          ctx.strokeStyle = 'rgba(8, 12, 18, 0.9)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          if (isHandOrBase) {
            ctx.fillStyle = 'rgba(237, 242, 248, 0.92)';
            ctx.fillText(anchorSet.label, p.x + 8, p.y - 6);
          }
        });
      }
    }

    if (showPivotAxes && result?.previewPivot) {
      const pivotPos = result.previewPivot.position;
      const axisLen = Math.max(extent * 0.14, 16);
      const axisColors = ['#ef4444', '#22c55e', '#38bdf8'];
      const axisTags =
        rotationSpace === 'local' && (mode === 'weapon' || mode === 'articulated') && autoFit
          ? ['Roll', 'Pitch', 'Yaw']
          : ['X', 'Y', 'Z'];
      const p0 = project(pivotPos);
      ctx.font = '600 10px system-ui, sans-serif';
      ctx.textAlign = 'left';
      result.previewPivot.axes.forEach((ax, idx) => {
        const tip: Vec3Tuple = [
          pivotPos[0] + ax[0] * axisLen,
          pivotPos[1] + ax[1] * axisLen,
          pivotPos[2] + ax[2] * axisLen,
        ];
        const p1 = project(tip);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.strokeStyle = axisColors[idx];
        ctx.lineWidth = 2.4;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(p1.x, p1.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = axisColors[idx];
        ctx.fill();
        ctx.fillStyle = axisColors[idx];
        ctx.fillText(axisTags[idx], p1.x + 5, p1.y + 3);
      });
    }

    if (editMode === 'attack' || editMode === 'grip' || gripVertex !== null) {
      transformed.forEach((p, idx) => {
        const isGrip = idx === gripVertex;
        const isPending = idx === pendingAttackVertex;
        ctx.beginPath();
        ctx.arc(p.x, p.y, isGrip || isPending ? 6 : editMode === 'attack' || editMode === 'grip' ? 3.2 : 2.5, 0, Math.PI * 2);
        ctx.fillStyle = isGrip ? '#facc15' : isPending ? '#67e8f9' : 'rgba(225, 232, 240, 0.78)';
        ctx.fill();
        if (isGrip || isPending) {
          ctx.strokeStyle = 'rgba(8, 12, 18, 0.92)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      });
    }
  }, [
    result,
    combinedMesh,
    effectiveSkeletonXml,
    showGrid,
    showRig,
    showRefMesh,
    refPreviewMesh,
    showPivotAxes,
    rotationSpace,
    mode,
    autoFit,
    parsedRig.rig,
    editMode,
    gripVertex,
    pendingAttackVertex,
    t,
  ]);

  useEffect(() => {
    drawPreview();
  }, [drawPreview]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(() => drawPreview());
    obs.observe(canvas);
    return () => obs.disconnect();
  }, [drawPreview]);

  const handleUploadObjFiles = async (files: FileList | null) => {
    if (!files || !files.length) return;
    setParseError(null);
    try {
      const items: { name: string; mesh: ParsedObjMesh }[] = [];
      for (const file of Array.from(files)) {
        const text = await file.text();
        items.push({ name: file.name, mesh: parseObjMesh(text, file.name) });
      }
      setLoadedObjs(items);
      setGripVertex(null);
      setDrawnAttackEdges([]);
      setPendingAttackVertex(null);
      setEditMode(null);
      setPartSegmentKeys({});
      if (!idEditedManually && items[0]) {
        setModelId(slugifyModelId(items[0].name.replace(/\.[^.]+$/, '')) || 'custom_model');
      }
    } catch (err) {
      setParseError((err as Error).message);
    }
  };

  const handleUploadAttackObj = async (file: File | null) => {
    if (!file) return;
    setParseError(null);
    try {
      const mesh = parseObjMesh(await file.text(), file.name, true);
      setAttackObj({ name: file.name, mesh });
    } catch (err) {
      setParseError((err as Error).message);
    }
  };

  const handleUploadSkeleton = async (file: File | null) => {
    if (!file) return;
    setParseError(null);
    try {
      const xml = await file.text();
      parseWeaponRig(xml);
      setLocalSkeleton({ name: file.name, xml });
    } catch (err) {
      setParseError((err as Error).message);
    }
  };

  const handleUploadReferenceXml = async (file: File | null) => {
    if (!file) return;
    setParseError(null);
    try {
      const xml = await file.text();
      setLocalReference({ name: file.name, xml });
      setSelectedLibraryRefId('');
      if (mode === 'articulated') setIncludeReferencePhysics(true);
    } catch (err) {
      setParseError((err as Error).message);
    }
  };

  const handleAlignGripToHand = () => {
    if (!combinedMesh || !parsedRig.rig || gripVertex === null) return;
    const rawPt = combinedMesh.vertices[gripVertex];
    if (!rawPt) return;
    const side = weaponSides[0];
    const sideInfo = side === 1 ? parsedRig.rig.sides[1] : parsedRig.rig.sides[2];
    if (!sideInfo) return;
    const mapped = mapObjPoint(rawPt, upAxis);
    const hand = sideInfo.anchors[2];
    setOffsets([
      Number((hand[0] - mapped[0]).toFixed(4)),
      Number((hand[1] - mapped[1]).toFixed(4)),
      Number((hand[2] - mapped[2]).toFixed(4)),
    ]);
    if (editMode === 'grip') setEditMode(null);
  };

  const nearestPreviewVertex = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return -1;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let bestIdx = -1;
    let bestDist = 22;
    let bestDepth = -Infinity;
    projectedPointsRef.current.forEach((pt, idx) => {
      const d = Math.hypot(pt.x - x, pt.y - y);
      if (d < bestDist || (d === bestDist && pt.z > bestDepth)) {
        bestIdx = idx;
        bestDist = d;
        bestDepth = pt.z;
      }
    });
    return bestIdx;
  };

  const isMoveMode = editMode === 'move';
  const isRotateMode = editMode !== null && editMode.startsWith('rotate-');

  const applyCameraPreset = useCallback(
    (preset: 'front' | 'side' | 'top' | 'reset') => {
      if (preset === 'front') {
        cameraRef.current.yaw = 0;
        cameraRef.current.pitch = 0;
        cameraRef.current.panX = 0;
        cameraRef.current.panY = 0;
      } else if (preset === 'side') {
        cameraRef.current.yaw = Math.PI / 2;
        cameraRef.current.pitch = 0;
        cameraRef.current.panX = 0;
        cameraRef.current.panY = 0;
      } else if (preset === 'top') {
        cameraRef.current.yaw = 0;
        cameraRef.current.pitch = -Math.PI / 2 + 0.001;
        cameraRef.current.panX = 0;
        cameraRef.current.panY = 0;
      } else {
        cameraRef.current.yaw = 0.45;
        cameraRef.current.pitch = 0.12;
        cameraRef.current.zoom = 1;
        cameraRef.current.panX = 0;
        cameraRef.current.panY = 0;
      }
      drawPreview();
    },
    [drawPreview]
  );

  const toggleProjection = useCallback(() => {
    const next = cameraRef.current.projection === 'ortho' ? 'perspective' : 'ortho';
    cameraRef.current.projection = next;
    setProjectionMode(next);
    drawPreview();
  }, [drawPreview]);

  // Blender-style keyboard shortcuts: 1=Front, 3=Side, 7=Top, 5=Ortho/Persp, .=Reset, G=Move 3D, N=Transform Panel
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
        applyCameraPreset('front');
      } else if (e.key === '3' || e.code === 'Numpad3') {
        e.preventDefault();
        applyCameraPreset('side');
      } else if (e.key === '7' || e.code === 'Numpad7') {
        e.preventDefault();
        applyCameraPreset('top');
      } else if (e.key === '5' || e.code === 'Numpad5') {
        e.preventDefault();
        toggleProjection();
      } else if (e.key === '.' || e.code === 'NumpadDecimal' || e.key === 'Home') {
        e.preventDefault();
        applyCameraPreset('reset');
      } else if ((e.key === 'g' || e.key === 'G') && combinedMesh) {
        e.preventDefault();
        setPendingAttackVertex(null);
        setEditMode((prev) => (prev === 'move' ? null : 'move'));
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        setShowTransformPanel((prev) => !prev);
      } else if (e.key === 'Escape') {
        setPendingAttackVertex(null);
        setEditMode(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applyCameraPreset, toggleProjection, combinedMesh]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Blender MMB = Orbit | Shift+MMB = Pan | Ctrl+MMB = Zoom
    if (e.button === 1) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const navMode = e.ctrlKey ? 'zoom' : e.shiftKey ? 'pan' : 'orbit';
      dragRef.current = { x: e.clientX, y: e.clientY, mode: navMode };
      return;
    }

    // RMB or Shift+LMB (outside move/rotate mode) = Pan
    if (e.button === 2 || (e.button === 0 && e.shiftKey && !isRotateMode && !isMoveMode)) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { x: e.clientX, y: e.clientY, mode: 'pan' };
      return;
    }

    if (editMode === 'grip' || editMode === 'attack') {
      e.preventDefault();
      const idx = nearestPreviewVertex(e);
      if (idx < 0) return;
      if (editMode === 'grip') {
        setGripVertex(idx);
        setEditMode(null);
        setPendingAttackVertex(null);
      } else if (pendingAttackVertex === null) {
        setPendingAttackVertex(idx);
      } else if (pendingAttackVertex === idx) {
        setPendingAttackVertex(null);
      } else {
        setDrawnAttackEdges((prev) => [...prev, [pendingAttackVertex, idx]]);
        setPendingAttackVertex(null);
      }
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      mode: isMoveMode ? 'move' : isRotateMode ? 'rotate' : 'orbit',
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    const dragMode = dragRef.current.mode;
    dragRef.current = { x: e.clientX, y: e.clientY, mode: dragMode };

    if (dragMode === 'move') {
      const mult = e.shiftKey ? 0.2 : 1;
      const { fitScale, cosY, sinY, cosP, sinP, persp } = viewMetricsRef.current;
      const denom = Math.max(fitScale * persp, 1e-4);
      const dYawX = (dx * mult) / denom;
      const dPitchY = -(dy * mult) / denom;
      const dyCam = dPitchY * cosP;
      const dYawZ = -dPitchY * sinP;
      const dxCam = dYawX * cosY + dYawZ * sinY;
      const dzCam = -dYawX * sinY + dYawZ * cosY;

      setOffsets((prev) => [
        prev[0] + dxCam,
        prev[1] - dzCam,
        prev[2] + dyCam,
      ]);
      return;
    }

    if (dragMode === 'rotate') {
      const speed = e.shiftKey ? 0.08 : 0.45;
      setRotations((prev) => {
        const next: Vec3Tuple = [...prev] as Vec3Tuple;
        if (editMode === 'rotate-roll') {
          next[0] = wrapDegrees(next[0] + dx * speed);
        } else if (editMode === 'rotate-pitch') {
          next[1] = wrapDegrees(next[1] - dy * speed + dx * speed * 0.25);
        } else if (editMode === 'rotate-yaw') {
          next[2] = wrapDegrees(next[2] + dx * speed);
        } else {
          next[0] = wrapDegrees(next[0] + dx * speed);
          next[1] = wrapDegrees(next[1] - dy * speed);
        }
        return next;
      });
      return;
    }

    if (dragMode === 'pan') {
      cameraRef.current.panX += dx;
      cameraRef.current.panY += dy;
      drawPreview();
      return;
    }

    if (dragMode === 'zoom') {
      cameraRef.current.zoom = Math.max(
        0.2,
        Math.min(12, cameraRef.current.zoom * Math.exp(-dy * 0.01))
      );
      drawPreview();
      return;
    }

    cameraRef.current.yaw += dx * 0.009;
    cameraRef.current.pitch = Math.max(
      -1.56,
      Math.min(1.56, cameraRef.current.pitch + dy * 0.009)
    );
    drawPreview();
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    cameraRef.current.zoom = Math.max(
      0.2,
      Math.min(12, cameraRef.current.zoom * Math.exp(-e.deltaY * 0.0012))
    );
    drawPreview();
  };

  const handleDownloadXml = () => {
    if (!result) return;
    const clean = slugifyModelId(modelId) || 'custom_model';
    const blob = new Blob([result.xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${clean}.xml`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleResetTransform = () => {
    setAutoFit(true);
    setTargetLength(mode === 'helm' || mode === 'armor' ? 0 : 120);
    setFlipTip(false);
    setFlipRoll(false);
    setScalePercent(100);
    setOffsets([0, 0, 0]);
    setRotations([0, 0, 0]);
  };

  const isWeaponMode = mode === 'weapon' || mode === 'articulated';
  const isBodyMode = mode === 'helm' || mode === 'armor';
  const detectedSubtype = useMemo(() => {
    if (selectedLibraryRef?.subtype) return selectedLibraryRef.subtype;
    if (effectiveRefXml) return detectSubtypeFromXml(effectiveRefXml);
    return weaponSideChoice === 'both' ? 'Knives' : 'Katana';
  }, [selectedLibraryRef, effectiveRefXml, weaponSideChoice]);

  return (
    <div className="space-y-6">
      {/* Header + Mode Selector */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#242936] pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#ECEFF4]">{t('conv.title')}</h1>
          <p className="mt-1 text-xs text-[#8C96A8] max-w-3xl leading-relaxed">
            {t('conv.subtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenLibrary}
          className="inline-flex items-center gap-2 rounded-md border border-[#2E3545] bg-[#1A1F2A] px-3 py-2 text-xs font-medium text-[#ECEFF4] hover:border-[#465068] transition-colors"
        >
          <BookMarked className="h-3.5 w-3.5 text-[#E05A47]" aria-hidden="true" />
          {t('nav.library')} ({library.references.length})
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {modeOptions.map((opt) => {
          const active = mode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleModeSwitch(opt.id)}
              className={`text-left rounded-lg border px-4 py-3 transition-colors ${
                active
                  ? 'border-[#E05A47] bg-[#E05A47]/10'
                  : 'border-[#242936] bg-[#12151C] hover:border-[#343C4E]'
              }`}
            >
              <div className={`text-xs font-semibold ${active ? 'text-[#ECEFF4]' : 'text-[#D1D5DB]'}`}>
                {opt.title}
              </div>
              <div className="mt-0.5 text-[11px] text-[#8C96A8]">{opt.desc}</div>
            </button>
          );
        })}
      </div>

      {/* Top Card: 1. Files & Skeleton (compact horizontal 3-column strip) */}
      <div className="rounded-lg border border-[#242936] bg-[#12151C] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-[#ECEFF4]">{t('conv.sec1')}</h2>
          <span className="font-mono text-[11px] text-[#8C96A8]">
            {combinedMesh
              ? `${combinedMesh.vertices.length}v · ${combinedMesh.triangles.length}t · ${combinedMesh.parts.length} ${t('conv.partsSuffix')}`
              : t('conv.noObj')}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Col 1: Prefix + OBJ upload */}
          <div className="lg:col-span-5 space-y-3">
            <div>
              <label htmlFor="conv-model-id" className="block text-xs font-medium text-[#B3BDCE] mb-1">
                {t('conv.prefixLabel')}
              </label>
              <input
                id="conv-model-id"
                type="text"
                value={modelId}
                onChange={(e) => {
                  setIdEditedManually(true);
                  setModelId(e.target.value);
                }}
                placeholder={t('conv.prefixPlaceholder')}
                className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-3 py-1.5 font-mono text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#B3BDCE]">
                  {mode === 'articulated' || mode === 'armor'
                    ? t('conv.mainObjMulti')
                    : t('conv.mainObjSingle')}
                </span>
                <button
                  type="button"
                  onClick={() => objInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#E05A47] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#EB6B59] transition-colors shrink-0"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('conv.selectObj')}
                </button>
              </div>
              <input
                ref={objInputRef}
                type="file"
                accept=".obj"
                multiple={mode === 'articulated' || mode === 'armor'}
                className="hidden"
                onChange={(e) => {
                  void handleUploadObjFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              {loadedObjs.length > 0 && (
                <div className="rounded border border-[#242936] bg-[#0C0E12] px-3 py-2 text-[11px] text-[#B3BDCE] space-y-1 max-h-24 overflow-y-auto">
                  {loadedObjs.map((item, idx) => (
                    <div key={`${item.name}-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono">{item.name}</span>
                      <span className="text-[#8C96A8] shrink-0">
                        {item.mesh.vertices.length}v · {item.mesh.triangles.length}t
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Col 2: Skeleton Status / Override */}
          <div className="lg:col-span-3 space-y-2 lg:border-l lg:border-[#242936] lg:pl-5">
            <div className="text-xs font-medium text-[#B3BDCE]">{t('conv.skeletonLabel')}</div>
            <div className="rounded border border-[#242936] bg-[#0C0E12] px-3 py-2 text-xs">
              {effectiveSkeletonLabel ? (
                <span className="text-[#86EFAC] font-mono text-[11px] break-all">{effectiveSkeletonLabel}</span>
              ) : (
                <span className="text-[#FCA5A5] text-[11px]">{t('conv.notLoaded')}</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => skeletonInputRef.current?.click()}
                className="rounded border border-[#2E3545] bg-[#1A1F2A] px-2.5 py-1 text-[11px] font-medium text-[#ECEFF4] hover:border-[#465068]"
              >
                {t('conv.replace')}
              </button>
              {localSkeleton && (
                <button
                  type="button"
                  onClick={() => setLocalSkeleton(null)}
                  title={t('conv.restoreSkeletonTitle')}
                  className="rounded border border-[#2E3545] bg-[#1A1F2A] px-2 py-1 text-[11px] text-[#8C96A8] hover:text-[#ECEFF4]"
                >
                  {t('conv.defaultBtn')}
                </button>
              )}
            </div>
            <input
              ref={skeletonInputRef}
              type="file"
              accept=".xml"
              className="hidden"
              onChange={(e) => {
                void handleUploadSkeleton(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />
          </div>

          {/* Col 3: Reference XML Selector */}
          <div className="lg:col-span-4 space-y-2 lg:border-l lg:border-[#242936] lg:pl-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#B3BDCE]">
                {t('conv.refOptional')}
              </span>
              <button
                type="button"
                onClick={() => refInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded border border-[#2E3545] bg-[#1A1F2A] px-2.5 py-1 text-[11px] font-medium text-[#ECEFF4] hover:border-[#465068] shrink-0"
              >
                <FolderOpen className="h-3 w-3" aria-hidden="true" />
                {t('conv.refFile')}
              </button>
            </div>
            <input
              ref={refInputRef}
              type="file"
              accept=".xml"
              className="hidden"
              onChange={(e) => {
                void handleUploadReferenceXml(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />
            {library.references.length > 0 && (
              <ReferenceSearchPicker
                references={library.references}
                value={selectedLibraryRefId}
                onChange={(id) => {
                  setSelectedLibraryRefId(id);
                  setLocalReference(null);
                  if (id && mode === 'articulated') {
                    setIncludeReferencePhysics(true);
                  }
                }}
                preferSubtype={detectedSubtype}
                allowClear
                clearLabel={t('picker.noRef')}
              />
            )}

            {effectiveRefLabel && (
              <div className="space-y-1.5 rounded border border-[#242936] bg-[#0C0E12] px-3 py-2 text-[11px]">
                <div className="flex items-center justify-between gap-2 text-[#B3BDCE]">
                  <span className="truncate font-mono text-[#67E8F9]">Ref: {effectiveRefLabel}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setLocalReference(null);
                      setSelectedLibraryRefId('');
                      setIncludeReferencePhysics(false);
                    }}
                    className="text-[#8C96A8] hover:text-[#FCA5A5] shrink-0"
                  >
                    {t('conv.clear')}
                  </button>
                </div>
                <label className="flex items-start gap-2 text-[#D1D5DB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeReferencePhysics}
                    onChange={(e) => setIncludeReferencePhysics(e.target.checked)}
                    className="mt-0.5 accent-[#E05A47]"
                  />
                  <span>
                    {t('conv.includeRefPhysics')} ({refAnchorGroups.length})
                  </span>
                </label>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Centerpiece: Blender-Style 3D Viewport + Docked Right Transform N-Panel */}
      <div className="rounded-lg border border-[#242936] bg-[#12151C] overflow-hidden">
        {/* Unified 3D Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242936] px-4 py-2.5 bg-[#101319]">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={showGrid}
                onChange={(e) => setShowGrid(e.target.checked)}
                className="accent-[#E05A47]"
              />
              <span>{t('conv.showGrid')}</span>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={showRig}
                onChange={(e) => setShowRig(e.target.checked)}
                className="accent-[#E05A47]"
              />
              <span>{t('conv.showSkeleton')}</span>
            </label>
            <label
              className={`flex items-center gap-1.5 text-xs cursor-pointer ${
                refPreviewMesh ? 'text-[#67E8F9]' : 'text-[#667085]'
              }`}
            >
              <input
                type="checkbox"
                checked={showRefMesh}
                disabled={!refPreviewMesh}
                onChange={(e) => setShowRefMesh(e.target.checked)}
                className="accent-[#38BDF8]"
              />
              <span>{t('conv.showRef3d')}</span>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={showPivotAxes}
                onChange={(e) => setShowPivotAxes(e.target.checked)}
                className="accent-[#E05A47]"
              />
              <span>{t('conv.showAxes')}</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => applyCameraPreset('front')}
              className="rounded border border-[#2E3545] bg-[#1A1F2A] px-2 py-1 text-[11px] text-[#B3BDCE] hover:text-[#ECEFF4]"
              title="Numpad 1 / 1"
            >
              {t('conv.viewFront')}
            </button>
            <button
              type="button"
              onClick={() => applyCameraPreset('side')}
              className="rounded border border-[#2E3545] bg-[#1A1F2A] px-2 py-1 text-[11px] text-[#B3BDCE] hover:text-[#ECEFF4]"
              title="Numpad 3 / 3"
            >
              {t('conv.viewSide')}
            </button>
            <button
              type="button"
              onClick={() => applyCameraPreset('top')}
              className="rounded border border-[#2E3545] bg-[#1A1F2A] px-2 py-1 text-[11px] text-[#B3BDCE] hover:text-[#ECEFF4]"
              title="Numpad 7 / 7"
            >
              {t('conv.viewTop')}
            </button>
            <button
              type="button"
              onClick={toggleProjection}
              className="rounded border border-[#2E3545] bg-[#1A1F2A] px-2 py-1 text-[11px] text-[#B3BDCE] hover:text-[#ECEFF4]"
              title="Numpad 5 / 5"
            >
              {projectionMode === 'ortho' ? 'Orto' : 'Persp'}
            </button>

            <div className="h-4 w-px bg-[#242936] mx-0.5" />

            {(
              [
                { id: null, label: t('conv.camMode') },
                { id: 'move', label: t('conv.moveMode') },
                { id: 'rotate-free', label: t('conv.rotFree') },
                { id: 'rotate-roll', label: rotationSpace === 'local' && isWeaponMode && autoFit ? t('conv.onlyRoll') : t('conv.onlyX') },
                { id: 'rotate-pitch', label: rotationSpace === 'local' && isWeaponMode && autoFit ? t('conv.onlyPitch') : t('conv.onlyY') },
                { id: 'rotate-yaw', label: rotationSpace === 'local' && isWeaponMode && autoFit ? t('conv.onlyYaw') : t('conv.onlyZ') },
              ] as { id: EditMode; label: string }[]
            ).map((tool) => {
              const active = editMode === tool.id || (tool.id === null && !editMode);
              return (
                <button
                  key={tool.label}
                  type="button"
                  disabled={tool.id !== null && !combinedMesh}
                  onClick={() => {
                    setPendingAttackVertex(null);
                    setEditMode(tool.id);
                  }}
                  className={`rounded px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                    active
                      ? 'bg-[#E05A47] text-white'
                      : 'border border-[#2E3545] bg-[#1A1F2A] text-[#B3BDCE] hover:text-[#ECEFF4]'
                  }`}
                >
                  {tool.label}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => applyCameraPreset('reset')}
              title="Numpad . / Home"
              className="inline-flex items-center gap-1 rounded border border-[#2E3545] bg-[#1A1F2A] px-2 py-1 text-[11px] text-[#ECEFF4] hover:border-[#465068]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
            </button>

            <div className="h-4 w-px bg-[#242936] mx-0.5" />

            <button
              type="button"
              onClick={() => setShowTransformPanel((v) => !v)}
              title={t('conv.transformToggleTitle')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                showTransformPanel
                  ? 'border border-[#E05A47]/60 bg-[#E05A47]/15 text-[#ECEFF4]'
                  : 'border border-[#2E3545] bg-[#1A1F2A] text-[#B3BDCE] hover:text-[#ECEFF4]'
              }`}
            >
              {showTransformPanel ? (
                <PanelRightClose className="h-3.5 w-3.5 text-[#E05A47]" aria-hidden="true" />
              ) : (
                <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{t('conv.transformPanel')}</span>
            </button>
          </div>
        </div>

        {/* Split Viewport + Docked Right Transform N-Panel */}
        <div className="flex flex-col lg:flex-row">
          {/* 3D Canvas Area */}
          <div className="relative flex-1 min-w-0 bg-[#080A0D]">
            <canvas
              ref={canvasRef}
              onMouseDown={(e) => {
                if (e.button === 1) e.preventDefault();
              }}
              onAuxClick={(e) => e.preventDefault()}
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={() => {
                dragRef.current = null;
              }}
              onPointerCancel={() => {
                dragRef.current = null;
              }}
              onWheel={handleCanvasWheel}
              style={{
                cursor:
                  editMode === 'grip' || editMode === 'attack'
                    ? 'crosshair'
                    : isMoveMode
                      ? 'move'
                      : isRotateMode
                        ? 'ew-resize'
                        : 'grab',
              }}
              className="block w-full h-[500px] lg:h-[600px] touch-none"
            />
            <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
              <div className="rounded bg-[#0C0E12]/85 border border-[#242936] px-2.5 py-1 text-[11px] text-[#B3BDCE]">
                {editMode === 'grip'
                  ? t('conv.hintGrip')
                  : editMode === 'attack'
                    ? t('conv.hintAttack')
                    : isMoveMode
                      ? t('conv.hintMove', {
                          x: roundClean(offsets[0], 2).toFixed(2),
                          y: roundClean(offsets[1], 2).toFixed(2),
                          z: roundClean(offsets[2], 2).toFixed(2),
                        })
                      : isRotateMode
                        ? t('conv.hintRotate', {
                            x: rotations[0].toFixed(1),
                            y: rotations[1].toFixed(1),
                            z: rotations[2].toFixed(1),
                          })
                        : t('conv.blenderHint')}
              </div>
            </div>
          </div>

          {/* Embedded Blender N-Panel: Position, Scale, Axis & Precision Rotation */}
          {showTransformPanel && (
            <aside className="w-full lg:w-[360px] shrink-0 border-t lg:border-t-0 lg:border-l border-[#242936] bg-[#12151C] flex flex-col lg:max-h-[600px]">
              <div className="flex items-center justify-between gap-2 border-b border-[#242936] px-4 py-2.5 bg-[#101319] shrink-0">
                <h2 className="font-display text-xs font-semibold text-[#ECEFF4] flex items-center gap-2 uppercase tracking-wider">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#E05A47]" aria-hidden="true" />
                  {t('conv.sec2')}
                </h2>
                <button
                  type="button"
                  onClick={handleResetTransform}
                  className="inline-flex items-center gap-1 text-[11px] text-[#8C96A8] hover:text-[#ECEFF4]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  {t('conv.resetTransform')}
                </button>
              </div>

              <div className="p-4 space-y-3.5 overflow-y-auto flex-1">
                <div className="grid grid-cols-2 gap-2.5">
                  {mode === 'weapon' && (
                    <div>
                      <label htmlFor="conv-side" className="block text-[11px] text-[#8C96A8] mb-1">
                        {t('conv.gripSide')}
                      </label>
                      <select
                        id="conv-side"
                        value={weaponSideChoice}
                        onChange={(e) => setWeaponSideChoice(e.target.value as '1' | '2' | 'both')}
                        className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-2 py-1.5 text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                      >
                        <option value="1">{t('conv.hand1')}</option>
                        <option value="2">{t('conv.hand2')}</option>
                        <option value="both">{t('conv.dualHands')}</option>
                      </select>
                    </div>
                  )}

                  <div className={mode === 'weapon' ? '' : 'col-span-2'}>
                    <label htmlFor="conv-up" className="block text-[11px] text-[#8C96A8] mb-1">
                      {t('conv.blenderUpAxis')}
                    </label>
                    <select
                      id="conv-up"
                      value={upAxis}
                      onChange={(e) => setUpAxis(e.target.value as UpAxis)}
                      className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-2 py-1.5 text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                    >
                      <option value="y">{t('conv.upY')}</option>
                      <option value="z">{t('conv.upZ')}</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#D1D5DB]">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoFit}
                      onChange={(e) => setAutoFit(e.target.checked)}
                      className="accent-[#E05A47]"
                    />
                    <span>
                      {isWeaponMode
                        ? t('conv.autoFitWeapon')
                        : mode === 'helm'
                          ? t('conv.autoFitHelm')
                          : t('conv.autoFitArmor')}
                    </span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={flipTip}
                      onChange={(e) => setFlipTip(e.target.checked)}
                      className="accent-[#E05A47]"
                    />
                    <span>{t('conv.flipTip')}</span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={flipRoll}
                      onChange={(e) => setFlipRoll(e.target.checked)}
                      className="accent-[#E05A47]"
                    />
                    <span>{t('conv.flipRoll')}</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="conv-target-len" className="block text-[11px] text-[#8C96A8] mb-1">
                      {isWeaponMode
                        ? t('conv.targetLenWeapon')
                        : mode === 'helm'
                          ? t('conv.targetLenHelm')
                          : t('conv.targetLenArmor')}
                    </label>
                    <SignedNumberInput
                      id="conv-target-len"
                      min={0}
                      step={5}
                      microStep={1}
                      decimals={2}
                      value={targetLength}
                      onChange={setTargetLength}
                      disabled={!autoFit}
                      className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-2.5 py-1.5 font-mono text-xs text-[#ECEFF4] disabled:opacity-50 focus:border-[#E05A47] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="conv-scale" className="block text-[11px] text-[#8C96A8] mb-1">
                      {t('conv.fineScale')}
                    </label>
                    <SignedNumberInput
                      id="conv-scale"
                      min={0.1}
                      step={5}
                      microStep={1}
                      decimals={2}
                      value={scalePercent}
                      onChange={setScalePercent}
                      className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-2.5 py-1.5 font-mono text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Precision Position Panel */}
                <div className="border-t border-[#242936] pt-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#ECEFF4]">{t('conv.posTitle')}</span>
                    <button
                      type="button"
                      onClick={() => setOffsets([0, 0, 0])}
                      className="rounded border border-[#2A303E] bg-[#0C0E12] px-1.5 py-0.5 text-[10px] text-[#8C96A8] hover:text-[#ECEFF4]"
                    >
                      0 / 0 / 0
                    </button>
                  </div>

                  {(
                    [
                      { axis: 'X', dot: 'bg-[#ef4444]' },
                      { axis: 'Y', dot: 'bg-[#22c55e]' },
                      { axis: 'Z', dot: 'bg-[#38bdf8]' },
                    ] as const
                  ).map((meta, idx) => (
                    <div key={`pos-row-${meta.axis}`} className="space-y-1.5 rounded border border-[#242936] bg-[#0C0E12] p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#D1D5DB]">
                          <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                          {t('conv.offsetAxis', { axis: meta.axis })}
                        </span>
                        <div className="flex items-center gap-1">
                          <SignedNumberInput
                            step={0.5}
                            microStep={0.1}
                            decimals={3}
                            value={offsets[idx]}
                            onChange={(val) =>
                              setOffsets((prev) => {
                                const next: Vec3Tuple = [...prev] as Vec3Tuple;
                                next[idx] = val;
                                return next;
                              })
                            }
                            className="w-20 rounded border border-[#2A303E] bg-[#12151C] px-1.5 py-0.5 text-right font-mono text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setOffsets((prev) => {
                                const next: Vec3Tuple = [...prev] as Vec3Tuple;
                                next[idx] = 0;
                                return next;
                              })
                            }
                            className="rounded border border-[#2A303E] bg-[#12151C] px-1.5 py-0.5 text-[10px] text-[#8C96A8] hover:text-[#ECEFF4]"
                          >
                            0
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        {[-10, -1, -0.2, 0.2, 1, 10].map((delta) => (
                          <button
                            key={delta}
                            type="button"
                            onClick={() =>
                              setOffsets((prev) => {
                                const next: Vec3Tuple = [...prev] as Vec3Tuple;
                                next[idx] = roundClean(next[idx] + delta, 3);
                                return next;
                              })
                            }
                            className="flex-1 rounded border border-[#242936] bg-[#12151C] py-0.5 font-mono text-[10px] text-[#B3BDCE] hover:border-[#465068] hover:text-[#ECEFF4]"
                          >
                            {delta > 0 ? `+${delta}` : `${delta}`}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Precision Rotation Panel */}
                <div className="border-t border-[#242936] pt-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#ECEFF4]">{t('conv.rotTitle')}</span>
                    {isWeaponMode && autoFit && (
                      <div className="inline-flex rounded border border-[#2A303E] bg-[#0C0E12] p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setRotationSpace('local')}
                          className={`rounded px-2 py-0.5 transition-colors ${
                            rotationSpace === 'local'
                              ? 'bg-[#E05A47] text-white font-medium'
                              : 'text-[#8C96A8] hover:text-[#ECEFF4]'
                          }`}
                        >
                          {t('conv.rotLocal')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRotationSpace('global')}
                          className={`rounded px-2 py-0.5 transition-colors ${
                            rotationSpace === 'global'
                              ? 'bg-[#E05A47] text-white font-medium'
                              : 'text-[#8C96A8] hover:text-[#ECEFF4]'
                          }`}
                        >
                          {t('conv.rotGlobal')}
                        </button>
                      </div>
                    )}
                  </div>

                  {(
                    rotationSpace === 'local' && isWeaponMode && autoFit
                      ? [
                          { label: t('conv.axisRoll'), dot: 'bg-[#ef4444]' },
                          { label: t('conv.axisPitch'), dot: 'bg-[#22c55e]' },
                          { label: t('conv.axisYaw'), dot: 'bg-[#38bdf8]' },
                        ]
                      : [
                          { label: t('conv.axisX'), dot: 'bg-[#ef4444]' },
                          { label: t('conv.axisY'), dot: 'bg-[#22c55e]' },
                          { label: t('conv.axisZ'), dot: 'bg-[#38bdf8]' },
                        ]
                  ).map((meta, idx) => (
                    <div key={`rot-row-${idx}`} className="space-y-1.5 rounded border border-[#242936] bg-[#0C0E12] p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#D1D5DB]">
                          <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                          {meta.label}
                        </span>
                        <div className="flex items-center gap-1">
                          <SignedNumberInput
                            step={0.5}
                            microStep={0.1}
                            min={-360}
                            max={360}
                            decimals={2}
                            value={rotations[idx]}
                            onChange={(val) =>
                              setRotations((prev) => {
                                const next: Vec3Tuple = [...prev] as Vec3Tuple;
                                next[idx] = val;
                                return next;
                              })
                            }
                            className="w-16 rounded border border-[#2A303E] bg-[#12151C] px-1.5 py-0.5 text-right font-mono text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setRotations((prev) => {
                                const next: Vec3Tuple = [...prev] as Vec3Tuple;
                                next[idx] = 0;
                                return next;
                              })
                            }
                            className="rounded border border-[#2A303E] bg-[#12151C] px-1.5 py-0.5 text-[10px] text-[#8C96A8] hover:text-[#ECEFF4]"
                          >
                            0°
                          </button>
                        </div>
                      </div>

                      <input
                        type="range"
                        min={-180}
                        max={180}
                        step={0.5}
                        value={Math.max(-180, Math.min(180, rotations[idx]))}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setRotations((prev) => {
                            const next: Vec3Tuple = [...prev] as Vec3Tuple;
                            next[idx] = val;
                            return next;
                          });
                        }}
                        className="w-full accent-[#E05A47] cursor-pointer"
                      />

                      <div className="flex items-center justify-between gap-1">
                        {[-90, -5, -1, 1, 5, 90].map((delta) => (
                          <button
                            key={delta}
                            type="button"
                            onClick={() =>
                              setRotations((prev) => {
                                const next: Vec3Tuple = [...prev] as Vec3Tuple;
                                next[idx] = wrapDegrees(next[idx] + delta);
                                return next;
                              })
                            }
                            className="flex-1 rounded border border-[#242936] bg-[#12151C] py-0.5 font-mono text-[10px] text-[#B3BDCE] hover:border-[#465068] hover:text-[#ECEFF4]"
                          >
                            {delta > 0 ? `+${delta}°` : `${delta}°`}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </aside>
          )}
        </div>
      </div>

      {/* Bottom Row: Rigging / Hitboxes & Status / Export */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-6 space-y-5">
          {/* Segment / Articulation / Armor Binding Card */}
          {(mode === 'articulated' || mode === 'armor' || mode === 'helm') && (
            <div className="rounded-lg border border-[#242936] bg-[#12151C] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-[#ECEFF4] flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#E05A47]" aria-hidden="true" />
                  {t('conv.secBones')}
                </h2>
                <span className="font-mono text-[11px] text-[#8C96A8]">
                  {combinedMesh ? `${combinedMesh.parts.length} ${t('conv.partsSuffix')}` : t('conv.awaitingObj')}
                </span>
              </div>

              {mode === 'armor' && (
                <label className="flex items-start gap-2 rounded border border-[#242936] bg-[#0C0E12] px-3 py-2 text-xs text-[#D1D5DB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSkinArmorVertices}
                    onChange={(e) => setAutoSkinArmorVertices(e.target.checked)}
                    className="mt-0.5 accent-[#E05A47]"
                  />
                  <span>{t('conv.armorAutoSkin')}</span>
                </label>
              )}

              {mode === 'helm' && (
                <div className="space-y-2 text-xs text-[#8C96A8]">
                  <p>{t('conv.helmDesc')}</p>
                  {refAnchorGroups.length > 0 && (
                    <div>
                      <label className="block text-[11px] text-[#B3BDCE] mb-1">{t('conv.helmUseRef')}</label>
                      <select
                        value={partSegmentKeys[combinedMesh?.parts[0]?.id || 'default'] || 'head'}
                        onChange={(e) => {
                          const pId = combinedMesh?.parts[0]?.id || 'default';
                          setPartSegmentKeys((prev) => ({ ...prev, [pId]: e.target.value }));
                        }}
                        className="w-full rounded-md border border-[#2A303E] bg-[#0C0E12] px-2.5 py-1.5 text-xs text-[#ECEFF4]"
                      >
                        <option value="head">{t('conv.helmDefaultHead')}</option>
                        {refAnchorGroups.map((g) => (
                          <option key={g.key} value={g.key}>
                            {g.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {(mode === 'articulated' || (mode === 'armor' && !autoSkinArmorVertices)) && (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {!combinedMesh ? (
                    <p className="text-xs text-[#8C96A8]">{t('conv.multiPartHint')}</p>
                  ) : (
                    combinedMesh.parts.map((part, idx) => (
                      <div
                        key={part.id}
                        className="flex flex-col gap-1.5 rounded border border-[#242936] bg-[#0C0E12] p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-mono font-medium text-[#ECEFF4] truncate">
                            {idx + 1}. {part.name}
                          </span>
                          <span className="font-mono text-[10px] text-[#8C96A8] shrink-0">
                            {part.vertexIndices.length}v · {part.triangles.length}t
                          </span>
                        </div>
                        <select
                          value={partSegmentKeys[part.id] || (mode === 'articulated' ? 'weapon_1' : 'torso')}
                          onChange={(e) =>
                            setPartSegmentKeys((prev) => ({ ...prev, [part.id]: e.target.value }))
                          }
                          className="w-full rounded border border-[#2A303E] bg-[#12151C] px-2 py-1 text-xs text-[#ECEFF4] focus:border-[#E05A47] focus:outline-none"
                        >
                          {refAnchorGroups.length > 0 && (
                            <optgroup label={t('conv.refGroupsOpt')}>
                              {refAnchorGroups.map((g) => (
                                <option key={g.key} value={g.key}>
                                  {g.label}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <optgroup label={t('conv.bonesOpt')}>
                            {BODY_SEGMENTS.map((seg) => (
                              <option key={seg.key} value={seg.key}>
                                {seg.label}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* Grip & Attack Edges Card (Weapons only) */}
          {isWeaponMode && (
            <div className="rounded-lg border border-[#242936] bg-[#12151C] p-5 space-y-4">
              <h2 className="font-display text-sm font-semibold text-[#ECEFF4] flex items-center gap-2">
                <Wrench className="h-4 w-4 text-[#E05A47]" aria-hidden="true" />
                {t('conv.secGripHitbox')}
              </h2>

              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!combinedMesh}
                    onClick={() => {
                      setPendingAttackVertex(null);
                      setEditMode((prev) => (prev === 'grip' ? null : 'grip'));
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                      editMode === 'grip'
                        ? 'bg-[#E05A47] text-white'
                        : 'border border-[#2E3545] bg-[#1A1F2A] text-[#ECEFF4] hover:border-[#465068]'
                    }`}
                  >
                    {editMode === 'grip' ? t('conv.cancelGrip') : t('conv.markGrip')}
                  </button>

                  <button
                    type="button"
                    disabled={!combinedMesh || gripVertex === null || autoFit}
                    onClick={handleAlignGripToHand}
                    className="rounded-md border border-[#2E3545] bg-[#1A1F2A] px-3 py-1.5 text-xs font-medium text-[#ECEFF4] hover:border-[#465068] disabled:opacity-40"
                  >
                    {t('conv.alignGrip')}
                  </button>
                </div>
                <p className="text-[11px] text-[#8C96A8]">
                  {gripVertex !== null
                    ? t('conv.gripMarked', { n: gripVertex + 1 })
                    : autoFit
                      ? t('conv.gripHintAuto')
                      : t('conv.gripHintManual')}
                </p>
              </div>

              <div className="border-t border-[#242936] pt-3 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!combinedMesh}
                    onClick={() => {
                      setPendingAttackVertex(null);
                      setEditMode((prev) => (prev === 'attack' ? null : 'attack'));
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                      editMode === 'attack'
                        ? 'bg-[#E05A47] text-white'
                        : 'border border-[#2E3545] bg-[#1A1F2A] text-[#ECEFF4] hover:border-[#465068]'
                    }`}
                  >
                    {editMode === 'attack' ? t('conv.finishAttack') : t('conv.drawAttack')}
                  </button>

                  <button
                    type="button"
                    disabled={!drawnAttackEdges.length && pendingAttackVertex === null}
                    onClick={() => {
                      if (pendingAttackVertex !== null) setPendingAttackVertex(null);
                      else setDrawnAttackEdges((prev) => prev.slice(0, -1));
                    }}
                    className="rounded-md border border-[#2E3545] bg-[#1A1F2A] px-2.5 py-1.5 text-xs text-[#ECEFF4] disabled:opacity-40"
                  >
                    {t('conv.undo')}
                  </button>

                  <button
                    type="button"
                    disabled={!drawnAttackEdges.length}
                    onClick={() => {
                      setDrawnAttackEdges([]);
                      setPendingAttackVertex(null);
                    }}
                    className="rounded-md border border-[#2E3545] bg-[#1A1F2A] px-2.5 py-1.5 text-xs text-[#FCA5A5] disabled:opacity-40"
                  >
                    {t('conv.clear')}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-[#8C96A8]">
                  <span>
                    {editMode === 'attack'
                      ? pendingAttackVertex !== null
                        ? t('conv.attackPick2')
                        : t('conv.attackPick1')
                      : t('conv.attackCount', { n: drawnAttackEdges.length })}
                  </span>
                  <button
                    type="button"
                    onClick={() => attackObjInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded border border-[#2E3545] bg-[#1A1F2A] px-2 py-1 text-[11px] text-[#ECEFF4] hover:border-[#465068] shrink-0"
                  >
                    <Upload className="h-3 w-3" aria-hidden="true" />
                    {t('conv.attackObjBtn')}
                  </button>
                  <input
                    ref={attackObjInputRef}
                    type="file"
                    accept=".obj"
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadAttackObj(e.target.files?.[0] || null);
                      e.target.value = '';
                    }}
                  />
                </div>

                {attackObj && (
                  <div className="flex items-center justify-between rounded border border-[#242936] bg-[#0C0E12] px-2.5 py-1.5 text-[11px] text-[#B3BDCE]">
                    <span className="truncate font-mono">
                      Attack OBJ: {attackObj.name} ({attackObj.mesh.edges.length} {t('conv.attackObjLines')})
                    </span>
                    <button
                      type="button"
                      onClick={() => setAttackObj(null)}
                      className="text-[#8C96A8] hover:text-[#FCA5A5]"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Diagnostic & Export Actions */}
        <div className="xl:col-span-6 space-y-4">
          {activeError ? (
            <div className="flex items-start gap-2.5 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-xs text-[#FCA5A5]">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{activeError}</span>
            </div>
          ) : result ? (
            <div
              className={`rounded-md border px-4 py-3 text-xs space-y-1.5 ${
                result.warningNotes.length
                  ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FDE68A]'
                  : 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#86EFAC]'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {t('conv.statusSuccess', {
                    v: combinedMesh?.vertices.length ?? 0,
                    t: combinedMesh?.triangles.length ?? 0,
                    ae: isWeaponMode ? t('conv.statusAeSuffix', { n: result.attackEdgeCount }) : '',
                    lcc: result.maxLcc.toFixed(2),
                  })}
                </span>
              </div>
              {result.warningNotes.map((w, i) => (
                <div key={i} className="pl-6 text-[11px] opacity-95">
                  • {w}
                </div>
              ))}
            </div>
          ) : null}

          {/* Export / Apply Buttons */}
          <div className="rounded-lg border border-[#242936] bg-[#12151C] p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={!result}
                onClick={handleDownloadXml}
                className="inline-flex items-center gap-2 rounded-md border border-[#2E3545] bg-[#1A1F2A] px-4 py-2 text-xs font-semibold text-[#ECEFF4] hover:border-[#E05A47] disabled:opacity-45 transition-colors"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                {t('conv.downloadXml')}
              </button>

              {isWeaponMode && (
                <>
                  <button
                    type="button"
                    disabled={!result || !selectedWeapon}
                    onClick={() => {
                      if (!result) return;
                      onApplyXmlToSelected(result.xml, slugifyModelId(modelId) || 'custom_weapon');
                    }}
                    className="inline-flex items-center gap-2 rounded-md border border-[#2E3545] bg-[#1A1F2A] px-4 py-2 text-xs font-semibold text-[#ECEFF4] hover:border-[#E05A47] disabled:opacity-45 transition-colors"
                  >
                    <GitMerge className="h-3.5 w-3.5 text-[#E05A47]" aria-hidden="true" />
                    {selectedWeapon
                      ? t('conv.applyInWeapon', { name: selectedWeapon.name })
                      : t('conv.applySelected')}
                  </button>

                  <button
                    type="button"
                    disabled={!result}
                    onClick={() => {
                      if (!result) return;
                      onCreateWeaponFromXml(result.xml, slugifyModelId(modelId) || 'custom_weapon', detectedSubtype);
                    }}
                    className="inline-flex items-center gap-2 rounded-md bg-[#E05A47] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EB6B59] disabled:opacity-45 transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('conv.createWeapon')}
                  </button>
                </>
              )}

              {isBodyMode && (
                <button
                  type="button"
                  disabled={!result}
                  onClick={() => {
                    if (!result) return;
                    const clean = slugifyModelId(modelId) || (mode === 'helm' ? 'custom_helm' : 'custom_armor');
                    onSaveExtraModelToZip(`assets/models/${clean}.xml`, result.xml);
                  }}
                  className="inline-flex items-center gap-2 rounded-md bg-[#E05A47] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EB6B59] disabled:opacity-45 transition-colors"
                >
                  <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('conv.saveZipPath', {
                    path: `assets/models/${slugifyModelId(modelId) || (mode === 'helm' ? 'custom_helm' : 'custom_armor')}.xml`,
                  })}
                </button>
              )}
            </div>

            <p className="text-[11px] text-[#8C96A8] leading-relaxed">
              {isWeaponMode ? t('conv.tipWeapon') : t('conv.tipBody')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
