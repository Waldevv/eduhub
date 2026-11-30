import { formatNumber } from '@/lib/format-number';
import type { EvaluationResult } from '@/lib/api';

/** Nota final já com a unidade (média em %, soma e fórmula em pts), ou null enquanto não há nota. */
export function evaluationScoreText(result: EvaluationResult | null | undefined): string | null {
  if (!result || result.status !== 'ready') return null;
  return `${formatNumber(result.score)}${result.unit === 'percent' ? '%' : ' pts'}`;
}

/** O que falta para a nota final aparecer. */
export function evaluationWaitingText(result: EvaluationResult | null | undefined): string {
  if (result?.status === 'waiting') return `${result.done}/${result.total} blocos concluídos e corrigidos`;
  if (result?.status === 'unavailable') return 'Avaliação ainda não configurada';
  return '';
}
