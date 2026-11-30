import type { Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

/** O que a remoção precisa do bot; o bot real é ligado em `routes/courses.ts` e nos testes entra um falso. */
export interface RevokeDeps {
  isReady(): boolean;
  /** tira a permissão individual do membro no canal ou categoria (sem erro se ele não tinha) */
  removeOverwrite(channelId: string, discordId: string): Promise<void>;
}

export interface RevokeResult {
  /** false quando nada foi feito: sem servidor, sem Discord vinculado ou bot fora do ar */
  attempted: boolean;
  channels: number;
  failures: number;
}

/**
 * Estudante removido do curso: retira as permissões individuais que ele ganhou nas categorias das aulas e nos canais
 * do servidor. O sincronizador só concede acesso a matrículas ativas, então depois disso ele não volta a ganhar.
 * Melhor esforço: uma falha em um canal não impede os demais.
 */
export async function revokeStudentDiscordAccess(db: Db, courseId: string, studentId: string, deps: RevokeDeps): Promise<RevokeResult> {
  const none: RevokeResult = { attempted: false, channels: 0, failures: 0 };

  const student = await db.usuario.findUnique({ where: { id: studentId }, select: { discord_id: true } });
  if (!student?.discord_id) return none;

  const server = await db.servidorDiscord.findUnique({ where: { course_id: courseId }, include: { channels: true } });
  if (!server || !server.is_active || !deps.isReady()) return none;

  const categories = await db.unidade.findMany({
    where: { course_id: courseId, discord_category_id: { not: null } },
    select: { discord_category_id: true },
  });
  const targets = new Set<string>([
    ...categories.map((c) => c.discord_category_id!),
    ...server.channels.map((c) => c.discord_channel_id),
  ]);

  let failures = 0;
  for (const channelId of targets) {
    try {
      await deps.removeOverwrite(channelId, student.discord_id);
    } catch (err) {
      failures++;
      console.warn(`[revoke] ${channelId}:`, (err as Error)?.message ?? err);
    }
  }
  return { attempted: true, channels: targets.size, failures };
}

/** Foto de quem tem acesso ao servidor do curso, tirada antes de desvincular (depois disso os canais deixam de existir no banco). */
export interface CourseRevokePlan {
  targets: string[];
  discordIds: string[];
}

export async function planCourseRevoke(db: Db, courseId: string): Promise<CourseRevokePlan> {
  const server = await db.servidorDiscord.findUnique({ where: { course_id: courseId }, include: { channels: true } });
  if (!server) return { targets: [], discordIds: [] };

  const categories = await db.unidade.findMany({
    where: { course_id: courseId, discord_category_id: { not: null } },
    select: { discord_category_id: true },
  });
  const enrollments = await db.matricula.findMany({
    where: { course_id: courseId, status: 'active', student: { discord_id: { not: null } } },
    select: { student: { select: { discord_id: true } } },
  });

  return {
    targets: [...new Set<string>([...categories.map((c) => c.discord_category_id!), ...server.channels.map((c) => c.discord_channel_id)])],
    discordIds: enrollments.map((e) => e.student.discord_id!),
  };
}

/** Tira as permissões individuais de todos os estudantes do plano. Melhor esforço, como na remoção de um estudante. */
export async function revokeCourseDiscordAccess(plan: CourseRevokePlan, deps: RevokeDeps): Promise<RevokeResult> {
  if (!deps.isReady() || plan.targets.length === 0 || plan.discordIds.length === 0) return { attempted: false, channels: 0, failures: 0 };
  let failures = 0;
  for (const channelId of plan.targets) {
    for (const discordId of plan.discordIds) {
      try {
        await deps.removeOverwrite(channelId, discordId);
      } catch (err) {
        failures++;
        console.warn(`[revoke] ${channelId}:`, (err as Error)?.message ?? err);
      }
    }
  }
  return { attempted: true, channels: plan.targets.length, failures };
}

/** Canais e categorias que a plataforma criou no servidor do curso (os escolhidos pelo professor, já existentes, ficam de fora). */
export interface ChannelCleanupPlan {
  channelIds: string[];
  categoryIds: string[];
}

export async function planChannelCleanup(db: Db, courseId: string): Promise<ChannelCleanupPlan> {
  const server = await db.servidorDiscord.findUnique({
    where: { course_id: courseId },
    include: { channels: { where: { created_by_platform: true } } },
  });
  if (!server) return { channelIds: [], categoryIds: [] };
  const categories = await db.unidade.findMany({
    where: { course_id: courseId, discord_category_id: { not: null } },
    select: { discord_category_id: true },
  });
  return {
    channelIds: [...new Set(server.channels.map((c) => c.discord_channel_id))],
    categoryIds: [...new Set(categories.map((c) => c.discord_category_id!))],
  };
}

/** Apaga no Discord os canais e depois as categorias do plano. Melhor esforço: cada falha é contada e as demais seguem. */
export async function deleteCourseChannels(
  plan: ChannelCleanupPlan,
  deps: { isReady(): boolean; deleteChannel(channelId: string): Promise<void> },
): Promise<{ attempted: boolean; deleted: number; failures: number }> {
  if (!deps.isReady()) return { attempted: false, deleted: 0, failures: 0 };
  let deleted = 0;
  let failures = 0;
  for (const id of [...plan.channelIds, ...plan.categoryIds]) {
    try {
      await deps.deleteChannel(id);
      deleted++;
    } catch (err) {
      failures++;
      console.warn(`[unlink] não apagou ${id}:`, (err as Error)?.message ?? err);
    }
  }
  return { attempted: true, deleted, failures };
}
