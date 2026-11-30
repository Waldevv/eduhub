const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

function authHeaders(): Record<string, string> {
  const token = localStorage.getItem('auth_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/** Inicia o vínculo do Discord para o usuário logado e volta para `returnTo` (caminho interno) ao final. */
export async function startDiscordLink(returnTo: string = window.location.pathname) {
  const res = await fetch(`${BASE_URL}/api/auth/discord/link`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ returnTo }),
  });
  if (!res.ok) throw new Error('Não foi possível iniciar a conexão com o Discord.');
  const { url } = await res.json();
  window.location.href = url;
}

export async function unlinkDiscord() {
  const res = await fetch(`${BASE_URL}/api/auth/discord/link`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? 'Não foi possível desconectar o Discord.');
  }
}
