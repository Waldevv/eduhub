import type { Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

export const DEFAULT_MAX_SCORE = 100;
export const MAX_FEEDBACK_LENGTH = 2000;

/** Pontuação máxima do bloco: a da atividade, a do config_json do bloco ou 100. */
export async function maxScoreForBlock(db: Db, blockId: string): Promise<number> {
  const block = await db.bloco.findUnique({
    where: { id: blockId },
    select: { config_json: true, activity: { select: { max_score: true } } },
  });
  const fromActivity = block?.activity?.max_score != null ? Number(block.activity.max_score) : NaN;
  if (Number.isFinite(fromActivity) && fromActivity > 0) return fromActivity;
  const fromConfig = Number((block?.config_json as Record<string, unknown> | null)?.maxScore);
  if (Number.isFinite(fromConfig) && fromConfig > 0) return fromConfig;
  return DEFAULT_MAX_SCORE;
}

export interface GradeInput {
  score: unknown;
  is_approved?: unknown;
  feedback_text?: unknown;
}

export interface ValidGrade {
  score: number;
  is_approved: boolean;
  feedback_text: string | null;
}

/** Valida a correção no servidor. Devolve a correção limpa ou a mensagem do primeiro problema. */
export function validateGrade(input: GradeInput, maxScore: number, requireApproval = true): ValidGrade | string {
  const score = typeof input.score === 'number' ? input.score : typeof input.score === 'string' && input.score.trim() !== '' ? Number(input.score) : NaN;
  if (!Number.isFinite(score)) return 'A nota precisa ser um número.';
  if (score < 0 || score > maxScore) return `A nota deve estar entre 0 e ${maxScore}.`;

  let approved: boolean;
  if (typeof input.is_approved === 'boolean') approved = input.is_approved;
  else if (!requireApproval && input.is_approved === undefined) approved = score > 0;
  else return 'Informe se a entrega foi aprovada ou não.';

  let feedback: string | null = null;
  if (input.feedback_text !== undefined && input.feedback_text !== null) {
    if (typeof input.feedback_text !== 'string') return 'O feedback precisa ser um texto.';
    feedback = input.feedback_text.trim() || null;
    if (feedback && feedback.length > MAX_FEEDBACK_LENGTH) return `O feedback pode ter no máximo ${MAX_FEEDBACK_LENGTH} caracteres.`;
  }
  return { score, is_approved: approved, feedback_text: feedback };
}
