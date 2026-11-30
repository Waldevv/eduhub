import type { Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

/** Folga para o envio automático do navegador chegar ao servidor depois que o tempo zera. */
export const ATTEMPT_GRACE_SECONDS = 30;

export class AttemptError extends Error {
  status: number;
  code: string;
  data?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export interface AttemptBlock {
  id: string;
  config_json: unknown;
  activity: { id: string; time_limit_minutes: number | null; max_attempts: number | null } | null;
}

/** Limite de tempo (em minutos) do bloco, ou null quando não há. */
export function timeLimitMinutes(block: AttemptBlock): number | null {
  const fromActivity = block.activity?.time_limit_minutes;
  if (fromActivity && fromActivity > 0) return fromActivity;
  const fromConfig = Number((block.config_json as Record<string, unknown> | null)?.timeLimit);
  return Number.isFinite(fromConfig) && fromConfig > 0 ? fromConfig : null;
}

export const isPastDeadline = (deadline: Date | null, now: Date) =>
  !!deadline && now.getTime() > deadline.getTime() + ATTEMPT_GRACE_SECONDS * 1000;

export function findOpenAttempt(db: Db, blockId: string, studentId: string) {
  return db.tentativaQuiz.findFirst({
    where: { block_id: blockId, student_id: studentId, status: 'open' },
    orderBy: { started_at: 'desc' },
  });
}

/**
 * Encerra uma tentativa que passou do prazo sem envio: registra uma submissão com nota zero (a tentativa conta)
 * e deixa o bloco pendente.
 */
export async function expireAttempt(
  db: Db,
  attempt: { id: string },
  block: AttemptBlock,
  studentId: string,
): Promise<number> {
  const activityId = block.activity?.id;
  let attemptNumber = 0;
  if (activityId) {
    attemptNumber = (await db.submissao.count({ where: { activity_block_id: activityId, student_id: studentId } })) + 1;
    await db.submissao.create({
      data: { activity_block_id: activityId, student_id: studentId, attempt_number: attemptNumber, score: 0, is_approved: false, is_late: true },
    });
    await db.progressoBloco.upsert({
      where: { block_id_student_id: { block_id: block.id, student_id: studentId } },
      update: { status: 'in_progress' },
      create: { block_id: block.id, student_id: studentId, status: 'in_progress', is_completed: false, started_at: new Date() },
    });
  }
  await db.tentativaQuiz.update({ where: { id: attempt.id }, data: { status: 'expired', finished_at: new Date() } });
  return attemptNumber;
}

export interface AttemptInfo {
  attempt_id: string;
  started_at: string;
  deadline_at: string | null;
  server_now: string;
  time_limit_minutes: number | null;
}

/** Abre uma tentativa (ou retoma a que está aberta). O prazo é calculado e guardado no servidor. */
export async function startOrResumeAttempt(
  db: Db,
  block: AttemptBlock,
  studentId: string,
  now = new Date(),
): Promise<AttemptInfo> {
  const limit = timeLimitMinutes(block);
  let open = await findOpenAttempt(db, block.id, studentId);

  if (open && isPastDeadline(open.deadline_at, now)) {
    await expireAttempt(db, open, block, studentId);
    open = null;
  }

  if (!open) {
    if (block.activity) {
      const used = await db.submissao.count({ where: { activity_block_id: block.activity.id, student_id: studentId } });
      const max = block.activity.max_attempts ?? 9999;
      if (used >= max) throw new AttemptError(409, 'no_attempts_left', 'Máximo de tentativas atingido');
    }
    open = await db.tentativaQuiz.create({
      data: {
        block_id: block.id,
        student_id: studentId,
        started_at: now,
        deadline_at: limit ? new Date(now.getTime() + limit * 60000) : null,
      },
    });
  }

  return {
    attempt_id: open.id,
    started_at: open.started_at.toISOString(),
    deadline_at: open.deadline_at?.toISOString() ?? null,
    server_now: now.toISOString(),
    time_limit_minutes: limit,
  };
}
