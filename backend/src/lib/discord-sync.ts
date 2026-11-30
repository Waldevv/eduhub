import type { Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

/** O que a sincronização precisa do bot; o bot real é ligado em `routes/discord.ts` e nos testes entra um falso. */
export interface SyncDeps {
  isReady(): boolean;
  syncUnit(unitId: string): Promise<void>;
  syncCategory(unitId: string): Promise<void>;
}

export interface SyncResult {
  synced_units: number;
  /** matriculados com Discord vinculado (recebem o acesso aos canais) */
  students_with_discord: number;
  /** matriculados sem Discord vinculado (não têm como entrar nos canais) */
  students_without_discord: string[];
}

export class SyncError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Sincronização manual: reaplica o acesso dos estudantes aos canais de todas as aulas publicadas do curso.
 * É o mesmo trabalho do comando /sync do bot, agora com resultado para o professor.
 */
export async function syncCourseDiscord(db: Db, courseId: string, deps: SyncDeps): Promise<SyncResult> {
  const server = await db.servidorDiscord.findUnique({ where: { course_id: courseId } });
  if (!server || !server.is_active) throw new SyncError(404, 'no_server', 'Este curso não tem servidor Discord vinculado.');
  if (!deps.isReady()) throw new SyncError(503, 'bot_offline', 'O bot do Discord está indisponível agora. Tente de novo em instantes.');

  const units = await db.unidade.findMany({
    where: { course_id: courseId, is_published: true },
    orderBy: { sequence_order: 'asc' },
    select: { id: true },
  });
  const students = await db.matricula.findMany({
    where: { course_id: courseId, status: 'active' },
    include: { student: { select: { name: true, discord_id: true } } },
  });

  for (const unit of units) await deps.syncUnit(unit.id);
  if (units.length > 0) await deps.syncCategory(units[0].id);

  return {
    synced_units: units.length,
    students_with_discord: students.filter((s) => s.student.discord_id).length,
    students_without_discord: students.filter((s) => !s.student.discord_id).map((s) => s.student.name),
  };
}
