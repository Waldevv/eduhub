import type { Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

export class AccessError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** O professor do curso pode ver o curso como estudante (pré-visualização), sem matrícula e sem gravar nada. */
export async function isCourseTeacher(db: Db, courseId: string, userId: string): Promise<boolean> {
  const course = await db.curso.findUnique({ where: { id: courseId }, select: { teacher_id: true } });
  return course?.teacher_id === userId;
}

/** Uma aula está completa quando todos os blocos contáveis (ativos, exceto avaliação) foram concluídos. */
export async function isUnitComplete(db: Db, unitId: string, studentId: string): Promise<boolean> {
  const blocks = await db.bloco.findMany({
    where: { unit_id: unitId, status: { not: 'disabled' } },
    select: { id: true, block_type: true },
  });
  const countable = blocks.filter((b) => b.block_type !== 'evaluation').map((b) => b.id);
  if (countable.length === 0) return false;
  const done = await db.progressoBloco.count({
    where: { block_id: { in: countable }, student_id: studentId, is_completed: true },
  });
  return done >= countable.length;
}

/** A aula fica travada até o estudante concluir a aula publicada anterior do curso. */
export async function isUnitLocked(
  db: Db,
  unit: { id: string; course_id: string },
  studentId: string,
): Promise<boolean> {
  const units = await db.unidade.findMany({
    where: { course_id: unit.course_id, is_published: true },
    orderBy: { sequence_order: 'asc' },
    select: { id: true },
  });
  const index = units.findIndex((u) => u.id === unit.id);
  if (index <= 0) return false;
  return !(await isUnitComplete(db, units[index - 1].id, studentId));
}

/**
 * Garante que o estudante pode agir sobre o bloco: matriculado, aula publicada, aula e bloco destravados.
 * Lança AccessError com o status HTTP adequado.
 */
export async function assertBlockAccess(db: Db, blockId: string, studentId: string) {
  const block = await db.bloco.findUnique({
    where: { id: blockId },
    include: { unit: { select: { id: true, course_id: true, is_published: true } } },
  });
  if (!block) throw new AccessError(404, 'block_not_found', 'Block not found');

  // professor do curso na pré-visualização: pode olhar, mas nenhuma ação é registrada
  if (await isCourseTeacher(db, block.unit.course_id, studentId)) {
    throw new AccessError(403, 'preview_readonly', 'Pré-visualização: nada é salvo.');
  }

  const enrollment = await db.matricula.findUnique({
    where: { course_id_student_id: { course_id: block.unit.course_id, student_id: studentId } },
  });
  if (!enrollment || enrollment.status !== 'active') throw new AccessError(403, 'not_enrolled', 'Not enrolled');
  if (!block.unit.is_published || block.status === 'disabled') {
    throw new AccessError(403, 'block_unavailable', 'Este bloco não está disponível');
  }
  if (await isUnitLocked(db, block.unit, studentId)) {
    throw new AccessError(403, 'unit_locked', 'Conclua a aula anterior para acessar esta aula');
  }

  // dentro da aula: os blocos obrigatórios anteriores precisam estar concluídos (ou com ausência registrada)
  const siblings = await db.bloco.findMany({
    where: { unit_id: block.unit.id, status: { not: 'disabled' } },
    orderBy: { sequence_order: 'asc' },
    select: { id: true, is_required: true },
  });
  const index = siblings.findIndex((b) => b.id === block.id);
  const before = siblings.slice(0, Math.max(index, 0)).filter((b) => b.is_required);
  if (before.length > 0) {
    const progress = await db.progressoBloco.findMany({
      where: { block_id: { in: before.map((b) => b.id) }, student_id: studentId },
    });
    const done = new Set(progress.filter((p) => p.is_completed || p.status === 'absent').map((p) => p.block_id));
    if (before.some((b) => !done.has(b.id))) {
      throw new AccessError(403, 'block_locked', 'Conclua os blocos anteriores para liberar este bloco');
    }
  }
  return block;
}

/** Exige ao menos um conteúdo no envio de uma entrega (arquivo, texto ou link válido). */
export function validateSubmissionContent(input: { file_url?: string; text_content?: string; link_url?: string }): string | null {
  const file = input.file_url?.trim();
  const text = input.text_content?.trim();
  const link = input.link_url?.trim();
  if (!file && !text && !link) return 'Envie ao menos um arquivo, um texto ou um link.';
  if (link && !/^https?:\/\/\S+$/i.test(link)) return 'O link informado não é válido (use http:// ou https://).';
  return null;
}
