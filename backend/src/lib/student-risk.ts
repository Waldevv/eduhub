/**
 * Critério de "estudante em risco", calculado no servidor para que todas as telas usem a mesma regra:
 *  - ainda não iniciou a aula; ou
 *  - tem menos de 50% concluído e está sem atividade há mais de 2 dias.
 */
export const RISK_INACTIVITY_DAYS = 2;
export const RISK_PROGRESS_THRESHOLD = 50;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface Risk {
  is_at_risk: boolean;
  /** explicação curta para mostrar ao professor; nulo quando não há risco */
  reason: string | null;
}

export function computeRisk(input: {
  status: string;
  progress: number;
  lastAccess: Date | null;
  now?: Date;
}): Risk {
  const now = input.now ?? new Date();
  if (input.status === 'completed') return { is_at_risk: false, reason: null };
  if (input.status === 'not_started') return { is_at_risk: true, reason: 'Ainda não iniciou' };

  if (input.progress < RISK_PROGRESS_THRESHOLD && input.lastAccess) {
    const days = Math.floor((now.getTime() - input.lastAccess.getTime()) / DAY_MS);
    if (days >= RISK_INACTIVITY_DAYS) {
      return {
        is_at_risk: true,
        reason: `Sem atividade há ${days} dias e menos de ${RISK_PROGRESS_THRESHOLD}% concluído`,
      };
    }
  }
  return { is_at_risk: false, reason: null };
}

export interface RiskSummary {
  total: number;
  completed: number;
  in_progress: number;
  not_started: number;
  at_risk: number;
}

export function summarize(students: { status: string; risk: Risk }[]): RiskSummary {
  return {
    total: students.length,
    completed: students.filter((s) => s.status === 'completed').length,
    in_progress: students.filter((s) => s.status === 'in_progress' || s.status === 'at_risk').length,
    not_started: students.filter((s) => s.status === 'not_started').length,
    at_risk: students.filter((s) => s.risk.is_at_risk).length,
  };
}
