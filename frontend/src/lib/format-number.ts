const formatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** Número para exibição em português: vírgula decimal e no máximo 2 casas (8,5 e não 8.5). */
export function formatNumber(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? formatter.format(n) : '—';
}
