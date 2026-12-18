export type Currency = 'coins' | 'gems';

export type WorkspaceTab = 'weapons' | 'converter' | 'model3d' | 'library' | 'diagnostics' | 'files';

export interface ReferenceXmlEntry {
  id: string;
  name: string;
  relativePath: string;
  subtype: string | null;
  prefixes: string[];
  attackEdgesCount: number;
  nodesCount: number;
  xmlContent: string;
}

export interface GymnastLibraryState {
  folderName: string | null;
  skeletonName: string | null;
  skeletonXml: string | null;
  references: ReferenceXmlEntry[];
  updatedAt: string | null;
  source: 'embedded' | 'indexeddb' | 'folder' | null;
}

export interface WeaponItem {
  id: string;
  name: string;
  subtype: string;
  tacticSubtype: string | null;
  level: number;
  price: number;
  currency: Currency;
  damage: number | null;
  xmlContent: string;
  referenceXml?: string;
  dependenciesXml?: string;
  iconDataUrl: string | null;
  iconBlob: Blob | null;
  sourceEntry: Record<string, unknown>;
  modelPath: string;
  xmlPath: string;
  requiresXml: boolean;
  spriteRef: string | null;
  iconAssetPath: string | null;
  texturePath: string | null;
}

export interface ModConfig {
  id: string;
  name: string;
  version: string;
  authors: string;
  description: string;
  includeCoreDependency: boolean;
  coreVersionRange: string;
  assetTextureHasPngExt: boolean;
  modIconBlob: Blob | null;
  modIconDataUrl: string | null;
  tomlOriginal: string;
  weaponDocExtras: Record<string, unknown>;
  weaponJsonPath: string;
  weaponJsonPaths: string[];
  loadedMod: boolean;
}

export interface ParsedNode3D {
  name: string;
  x: number;
  y: number;
  z: number;
  macro: boolean;
  handSuffix: '_1' | '_2' | '';
  isWeaponAnchor: boolean;
  isStaticBrokenHitbox: boolean;
  childNodes: string[];
  lcc: number[];
  mc: number[];
  mass: number;
}

export interface ParsedEdge3D {
  name: string;
  a: string;
  b: string;
  hasNodeAttrs: boolean;
  hasEndAttrs: boolean;
  node1: string | null;
  node2: string | null;
  end1: string | null;
  end2: string | null;
  radius: number;
  margin1: number | null;
  margin2: number | null;
  force: number | null;
  length: number | null;
  attack: boolean;
  isCustomAttackEdge: boolean;
  isReferenceEdge: boolean;
}

export interface ParsedTriangle3D {
  a: ParsedNode3D;
  b: ParsedNode3D;
  c: ParsedNode3D;
  doubleSided: boolean;
}

export interface ParsedModelData {
  error?: string;
  nodes: ParsedNode3D[];
  edges: ParsedEdge3D[];
  triangles: ParsedTriangle3D[];
  nodeMap: Map<string, ParsedNode3D>;
  missingNodeAttrsCount: number;
  mismatchedEndAttrsCount: number;
  staticHitboxNodes: string[];
  detectedWeaponPrefixes: string[];
  missingDoubleSidedCount: number;
}

export type IssueSeverity = 'error' | 'warning' | 'info';

export interface DiagnosticIssue {
  id: string;
  severity: IssueSeverity;
  scope: 'mod' | 'weapon' | 'xml';
  weaponId?: string;
  weaponName?: string;
  title: string;
  detail: string;
  autoFixable?: boolean;
  fixAction?: 'repair-xml' | 'add-core-dep' | 'fix-asset-ext';
}
