/** Blocos que acontecem no Discord: interação e revisão guiada (chamada). A mesma regra vale para o aluno e para o professor. */
export function isDiscordBlock(block: { block_type: string; config_json?: unknown }): boolean {
  if (block.block_type === 'interaction') return true;
  if (block.block_type !== 'consolidation') return false;
  return ((block.config_json as Record<string, unknown> | null)?.consolidationType ?? 'quiz') === 'guided_stage';
}

export function countDiscordBlocks(blocks: { block_type: string; config_json?: unknown }[]): number {
  return blocks.filter(isDiscordBlock).length;
}

export interface UnlinkImpact {
  linked: boolean;
  /** aulas publicadas que têm blocos no Discord */
  lessons: number;
  /** blocos de interação e revisão guiada dessas aulas */
  discordBlocks: number;
  /** estudantes ativos matriculados no curso */
  students: number;
}

/** O que se perde ao desvincular o servidor de um curso (para o aviso ao professor). */
export async function unlinkImpact(db: any, courseId: string): Promise<UnlinkImpact> {
  const server = await db.servidorDiscord.findUnique({ where: { course_id: courseId }, select: { id: true } });
  if (!server) return { linked: false, lessons: 0, discordBlocks: 0, students: 0 };

  const units = await db.unidade.findMany({
    where: { course_id: courseId, is_published: true },
    select: { blocks: { select: { block_type: true, config_json: true } } },
  });
  const perLesson = units.map((u: any) => countDiscordBlocks(u.blocks));
  const students = await db.matricula.count({ where: { course_id: courseId, status: 'active' } });

  return {
    linked: true,
    lessons: perLesson.filter((n: number) => n > 0).length,
    discordBlocks: perLesson.reduce((a: number, b: number) => a + b, 0),
    students,
  };
}

/**
 * Servidor desvinculado: as aulas publicadas que têm blocos do Discord voltam a rascunho e ficam marcadas para publicar de novo
 * (os canais deixaram de existir). As categorias de todas as aulas são zeradas, pois eram do servidor antigo.
 * Devolve os ids das aulas que voltaram a rascunho.
 */
export async function demoteDiscordLessons(db: any, courseId: string): Promise<string[]> {
  const published = await db.unidade.findMany({
    where: { course_id: courseId, is_published: true },
    select: { id: true, blocks: { select: { block_type: true, config_json: true } } },
  });
  const ids: string[] = published.filter((u: any) => countDiscordBlocks(u.blocks) > 0).map((u: any) => u.id);

  if (ids.length > 0) {
    await db.unidade.updateMany({ where: { id: { in: ids } }, data: { is_published: false, status: 'draft', needs_republish: true } });
  }
  await db.unidade.updateMany({ where: { course_id: courseId }, data: { discord_category_id: null } });
  return ids;
}

/**
 * Aula com blocos do Discord só pode ser publicada em curso com servidor vinculado e ativo.
 * Devolve a mensagem de recusa, ou null quando pode publicar.
 */
export async function discordPublishBlocker(db: any, unitId: string): Promise<string | null> {
  const unit = await db.unidade.findUnique({
    where: { id: unitId },
    select: {
      blocks: { select: { block_type: true, config_json: true } },
      course: { select: { discord_server: { select: { is_active: true } } } },
    },
  });
  if (!unit || countDiscordBlocks(unit.blocks) === 0) return null;
  if (unit.course.discord_server?.is_active) return null;
  return 'Esta aula usa o Discord. Vincule um servidor ao curso antes de publicá-la.';
}
