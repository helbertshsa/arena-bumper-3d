const LOCAL_RANKING_KEY = 'arena_bumper_local_ranking';

const DEFAULT_TEST_RANKING = [
  { name: 'TurboBot', wins: 12 },
  { name: 'DashMaster', wins: 9 },
  { name: 'BumperPro', wins: 7 },
  { name: 'RingKing', wins: 5 },
  { name: 'SpinFlash', wins: 3 },
];

function getSupabaseConfig() {
  const url = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  return { url, key, enabled: Boolean(url && key) };
}

function readLocalRanking() {
  try {
    const raw = localStorage.getItem(LOCAL_RANKING_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignora erro de storage
  }
  localStorage.setItem(LOCAL_RANKING_KEY, JSON.stringify(DEFAULT_TEST_RANKING));
  return [...DEFAULT_TEST_RANKING];
}

export function isSupabaseRankingEnabled() {
  return getSupabaseConfig().enabled;
}

export async function buscarRanking() {
  const { url, key, enabled } = getSupabaseConfig();

  if (!enabled) {
    return readLocalRanking()
      .sort((a, b) => b.wins - a.wins)
      .slice(0, 5);
  }

  try {
    const res = await fetch(
      `${url}/rest/v1/ranking?select=name,wins&order=wins.desc&limit=5`,
      {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
        },
      }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return readLocalRanking()
      .sort((a, b) => b.wins - a.wins)
      .slice(0, 5);
  }
}

export async function salvarVitoria(jogador) {
  if (!jogador?.name) return;
  const { url, key, enabled } = getSupabaseConfig();

  // Atualiza cache local também
  const local = readLocalRanking();
  const existing = local.find(
    (entry) => entry.name.toLowerCase() === jogador.name.toLowerCase()
  );
  if (existing) {
    existing.wins += 1;
  } else {
    local.push({ name: jogador.name, wins: 1 });
  }
  local.sort((a, b) => b.wins - a.wins);
  localStorage.setItem(LOCAL_RANKING_KEY, JSON.stringify(local.slice(0, 20)));

  if (!enabled) return;

  try {
    await fetch(`${url}/rest/v1/rpc/incrementar_vitoria`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ jogador_nome: jogador.name }),
    });
  } catch {
    // fallback silencioso já salvo localmente
  }
}
