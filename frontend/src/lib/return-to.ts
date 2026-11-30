/**
 * Guarda para onde o usuário deve voltar depois de entrar (ex.: o link da aula que veio num aviso do Discord).
 * Só aceita caminhos internos do site, nunca endereços de outro domínio.
 */
const KEY = 'join_redirect';

export function isSafeReturnPath(path: unknown): path is string {
  return typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') && !path.includes('\\');
}

export function rememberReturnTo(path: string): void {
  try {
    if (isSafeReturnPath(path)) sessionStorage.setItem(KEY, path);
  } catch { /* sem sessionStorage: o usuário volta para a página padrão */ }
}

/** Devolve o destino guardado (uma vez só) ou null. */
export function takeReturnTo(): string | null {
  try {
    const path = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return isSafeReturnPath(path) ? path : null;
  } catch {
    return null;
  }
}
