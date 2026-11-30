/**
 * Estilo do resultado de um quiz. Só mostra "Aprovado"/"Não aprovado" quando o quiz tem nota mínima;
 * sem nota mínima o servidor considera tudo aprovado, e uma nota baixa não pode aparecer como sucesso.
 */
export type ResultTone = 'pass' | 'fail' | 'neutral';

export function resultTone(passed: boolean, passingScore: number | null | undefined): ResultTone {
  if (!passingScore || passingScore <= 0) return 'neutral';
  return passed ? 'pass' : 'fail';
}

export const resultStyle: Record<ResultTone, { box: string; title: string; text: string; heading: (passed: boolean) => string }> = {
  pass: { box: 'bg-green-50 border-green-200', title: 'text-green-700', text: 'text-green-700', heading: () => 'Aprovado!' },
  fail: { box: 'bg-red-50 border-red-200', title: 'text-red-700', text: 'text-red-700', heading: () => 'Não aprovado' },
  neutral: { box: 'bg-slate-50 border-slate-200', title: 'text-slate-900', text: 'text-slate-700', heading: () => 'Respostas enviadas' },
};
