export const COLOR_PALETTE = [
  { id: 'sky', name: 'Azul', hex: '#38bdf8' },
  { id: 'pink', name: 'Rosa', hex: '#f472b6' },
  { id: 'green', name: 'Verde', hex: '#4ade80' },
  { id: 'amber', name: 'Amarelo', hex: '#fbbf24' },
  { id: 'purple', name: 'Roxo', hex: '#a78bfa' },
  { id: 'coral', name: 'Coral', hex: '#fb7185' },
  { id: 'orange', name: 'Laranja', hex: '#fb923c' },
  { id: 'teal', name: 'Turquesa', hex: '#2dd4bf' },
];

export const BODY_TYPES = [
  { id: 'bumper', name: 'Carrinho' },
  { id: 'sphere', name: 'Esfera' },
];

export const ACCESSORIES = [
  { id: 'none', name: 'Sem acessório' },
  { id: 'cap', name: 'Boné' },
  { id: 'crown', name: 'Coroa' },
  { id: 'mohawk', name: 'Moicano' },
  { id: 'pompadour', name: 'Topete' },
];

export const DEFAULT_CUSTOMIZATION = {
  colorId: 'sky',
  bodyType: 'bumper',
  accessoryId: 'none',
};

function getSupabaseConfig() {
  const url = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  return { url, key, enabled: Boolean(url && key) };
}

export function getColorHex(colorId) {
  return COLOR_PALETTE.find((c) => c.id === colorId)?.hex || COLOR_PALETTE[0].hex;
}

export function getGuestRandomCustomization() {
  const randomColor = COLOR_PALETTE[Math.floor(Math.random() * COLOR_PALETTE.length)];
  return {
    colorId: randomColor.id,
    bodyType: 'sphere',
    accessoryId: 'none',
  };
}

function normalizeCustomization(raw) {
  const validColor = COLOR_PALETTE.some((c) => c.id === raw?.color)
    ? raw.color
    : COLOR_PALETTE.some((c) => c.id === raw?.colorId)
      ? raw.colorId
      : DEFAULT_CUSTOMIZATION.colorId;
  const validBody = BODY_TYPES.some((b) => b.id === raw?.body_type)
    ? raw.body_type
    : BODY_TYPES.some((b) => b.id === raw?.bodyType)
      ? raw.bodyType
      : DEFAULT_CUSTOMIZATION.bodyType;
  const validAcc = ACCESSORIES.some((a) => a.id === raw?.accessory_id)
    ? raw.accessory_id
    : ACCESSORIES.some((a) => a.id === raw?.accessoryId)
      ? raw.accessoryId
      : DEFAULT_CUSTOMIZATION.accessoryId;

  return {
    colorId: validColor,
    bodyType: validBody,
    accessoryId: validAcc,
  };
}

export async function loadProfileCustomization(accountId) {
  if (!accountId) return getGuestRandomCustomization();

  const { url, key, enabled } = getSupabaseConfig();
  if (!enabled) return { ...DEFAULT_CUSTOMIZATION };

  try {
    const res = await fetch(
      `${url}/rest/v1/player_profiles?account_id=eq.${encodeURIComponent(accountId)}&select=account_id,name,color,body_type,accessory_id&limit=1`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
        },
      }
    );
    if (!res.ok) return { ...DEFAULT_CUSTOMIZATION };
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      return { ...DEFAULT_CUSTOMIZATION };
    }
    return normalizeCustomization(rows[0]);
  } catch {
    return { ...DEFAULT_CUSTOMIZATION };
  }
}

export async function saveProfileCustomization({ accountId, name, customization }) {
  if (!accountId) return false;

  const { url, key, enabled } = getSupabaseConfig();
  if (!enabled) return false;

  try {
    const res = await fetch(
      `${url}/rest/v1/player_profiles?on_conflict=account_id`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: key,
          Authorization: `Bearer ${key}`,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify({
          account_id: accountId,
          name: (name || 'Jogador').slice(0, 18),
          color: customization?.colorId || DEFAULT_CUSTOMIZATION.colorId,
          body_type: customization?.bodyType || DEFAULT_CUSTOMIZATION.bodyType,
          accessory_id: customization?.accessoryId || DEFAULT_CUSTOMIZATION.accessoryId,
          updated_at: new Date().toISOString(),
        }),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}
