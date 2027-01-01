const STORAGE_PREFIX = 'arena_bumper_customization';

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

function getStorageKey(accountId) {
  return accountId ? `${STORAGE_PREFIX}_${accountId}` : STORAGE_PREFIX;
}

export function getSavedCustomization(accountId = null) {
  if (!accountId) {
    return getGuestRandomCustomization();
  }
  try {
    const raw = localStorage.getItem(getStorageKey(accountId));
    if (!raw) return { ...DEFAULT_CUSTOMIZATION };
    const parsed = JSON.parse(raw);
    const validColor = COLOR_PALETTE.some((c) => c.id === parsed.colorId)
      ? parsed.colorId
      : DEFAULT_CUSTOMIZATION.colorId;
    const validBody = BODY_TYPES.some((b) => b.id === parsed.bodyType)
      ? parsed.bodyType
      : DEFAULT_CUSTOMIZATION.bodyType;
    const validAcc = ACCESSORIES.some((a) => a.id === parsed.accessoryId)
      ? parsed.accessoryId
      : DEFAULT_CUSTOMIZATION.accessoryId;
    return {
      colorId: validColor,
      bodyType: validBody,
      accessoryId: validAcc,
    };
  } catch {
    return { ...DEFAULT_CUSTOMIZATION };
  }
}

export function saveCustomization(custom, accountId = null) {
  if (!accountId) return;
  try {
    localStorage.setItem(getStorageKey(accountId), JSON.stringify(custom));
  } catch {
    // ignora erro de storage
  }
}
