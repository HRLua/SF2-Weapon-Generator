export const WEAPON_SUBTYPES: string[] = [
  'Axes',
  'Batons',
  'BattleHammers',
  'BigSwords',
  'ButcherKnives',
  'ChineseSabers',
  'Claws',
  'CompositeScythe',
  'CompositeSpear',
  'CompositeStaff',
  'CompositeSword',
  'CrescentKnives',
  'Cudgel',
  'Daggers',
  'DoubleScythe',
  'ElectroHammers',
  'Fans',
  'FireBatons',
  'Fists',
  'Glaive',
  'Glaivebow',
  'HermitSwords',
  'HunterClaws',
  'Katana',
  'Katars',
  'Keris',
  'Knives',
  'Knobsticks',
  'Knuckles',
  'Kusarigama',
  'Machete',
  'MagariYari',
  'Mine',
  'MonkKatars',
  'Musket',
  'Naginata',
  'NinjaSword',
  'Nunchaku',
  'OneHandedSword',
  'PowerFists',
  'PowerFistsPrometheus',
  'Rifle',
  'Sai',
  'Scythe',
  'ShockerClaws',
  'ShogunKatana',
  'ShuangGou',
  'Sickles',
  'SilverGlaive',
  'Spear',
  'Staff',
  'SteelClaws',
  'Swords',
  'TitanGiantSword',
  'Tonfa',
  'TonfaGuns',
  'Trident',
  'TwoHanded',
  'TwoHandedBlunt',
  'Wakidzashi',
  'WandererStaff',
];

const SUBTYPE_ALIASES: Record<string, string> = {
  TECHNOKNIVES: 'Daggers',
  SWORD: 'OneHandedSword',
  BROADSWORD: 'TwoHanded',
  TWOHANDEDSWORD: 'TwoHanded',
  SABERS: 'Swords',
  ORIENTALSABERS: 'ChineseSabers',
  BLOODREAPER: 'Kusarigama',
  HALBERD: 'Glaive',
  PNEUMOFISTS: 'PowerFists',
  SHOCKER: 'ShockerClaws',
  MACES: 'TwoHandedBlunt',
  HAMMERS: 'BattleHammers',
  REAVER: 'CompositeScythe',
  TONFAGUN: 'TonfaGuns',
};

export function normalizeSubtype(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const normalized = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const direct = WEAPON_SUBTYPES.find((s) => s.toUpperCase() === normalized);
  if (direct) return direct;
  return SUBTYPE_ALIASES[normalized] || null;
}

export function subtypeToXmlPrefix(subtype: string): string {
  return 'WEAPON_' + subtype.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
}

export function detectSubtypeFromXml(xml: string): string | null {
  const matches = xml.match(/<WEAPON_([A-Z0-9_]+)-/gi);
  if (!matches || !matches.length) return null;
  // Prefer Edge prefixes or most frequent prefix
  const counts = new Map<string, number>();
  for (const m of matches) {
    const raw = m.replace(/^<WEAPON_/i, '').replace(/-$/, '');
    const norm = normalizeSubtype(raw);
    if (norm) counts.set(norm, (counts.get(norm) || 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [k, v] of counts.entries()) {
    if (v > bestCount) {
      best = k;
      bestCount = v;
    }
  }
  return best;
}

export function weaponIdFromName(name: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48)
    .replace(/_+$/, '');
}
