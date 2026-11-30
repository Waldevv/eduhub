import type { Prisma, PrismaClient } from '@prisma/client';
import { validateEvaluationConfig } from './evaluation';
import { applyScheduledEvents, syncBlockChildren } from './block-sync';

export interface StructureBlockInput {
  /** id de um bloco existente da aula, ou um id temporário (qualquer texto) para blocos novos */
  id: string;
  title: string;
  block_type: string;
  is_required?: boolean;
  enabled?: boolean;
  config_json?: unknown;
}

export interface StructureInput {
  title?: string;
  description?: string | null;
  pedagogical_guidance?: string | null;
  blocks: StructureBlockInput[];
  /** confirma a remoção de blocos que já têm progresso de estudantes */
  force?: boolean;
}

export interface StructureConflict {
  code: 'blocks_with_progress';
  students: number;
  blocks: { id: string; title: string; students: number }[];
}

export interface StructureResult {
  unit: Prisma.UnidadeGetPayload<object>;
  blocks: Prisma.BlocoGetPayload<object>[];
  /** id temporário enviado pelo front -> id real gravado */
  idMap: Record<string, string>;
}

const BLOCK_TYPES = ['content', 'activity', 'exam', 'interaction', 'consolidation', 'evaluation'];

export class StructureError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function validate(input: StructureInput) {
  if (!Array.isArray(input.blocks)) throw new StructureError('blocks deve ser uma lista');
  const ids = new Set<string>();
  for (const b of input.blocks) {
    if (!b || typeof b.id !== 'string' || !b.id) throw new StructureError('Bloco sem id');
    if (ids.has(b.id)) throw new StructureError('Bloco repetido na lista');
    ids.add(b.id);
    if (!b.title || !b.title.trim()) throw new StructureError('Todo bloco precisa de um título');
    if (!BLOCK_TYPES.includes(b.block_type)) throw new StructureError(`Tipo de bloco inválido: ${b.block_type}`);
    if (b.block_type === 'evaluation') {
      const problem = validateEvaluationConfig(b.config_json);
      if (problem) throw new StructureError(`Bloco "${b.title}": ${problem}`);
    }
  }
}

/**
 * Grava a estrutura de uma aula de uma vez, em transação: dados da aula, ordem, criação, edição e remoção de blocos.
 * Se algo falhar, nada é gravado. Remover blocos com progresso de estudantes exige `force`.
 */
export async function applyUnitStructure(
  tx: Prisma.TransactionClient,
  unitId: string,
  input: StructureInput,
): Promise<StructureResult | StructureConflict> {
  validate(input);

  const existing = await tx.bloco.findMany({ where: { unit_id: unitId } });
  const existingById = new Map(existing.map((b) => [b.id, b]));

  // um id que existe no banco mas pertence a outra aula não pode ser usado aqui
  const foreign = input.blocks.filter((b) => !existingById.has(b.id)).map((b) => b.id);
  if (foreign.length > 0) {
    const clash = await tx.bloco.findFirst({ where: { id: { in: foreign } }, select: { id: true } });
    if (clash) throw new StructureError('Bloco pertence a outra aula', 400);
  }

  const incomingIds = new Set(input.blocks.map((b) => b.id));
  const removed = existing.filter((b) => !incomingIds.has(b.id));

  if (removed.length > 0 && !input.force) {
    const progress = await tx.progressoBloco.groupBy({
      by: ['block_id'],
      where: { block_id: { in: removed.map((b) => b.id) } },
      _count: { student_id: true },
    });
    if (progress.length > 0) {
      const perBlock = progress.map((p) => ({
        id: p.block_id,
        title: removed.find((b) => b.id === p.block_id)?.title ?? '',
        students: p._count.student_id,
      }));
      const students = await tx.progressoBloco.findMany({
        where: { block_id: { in: removed.map((b) => b.id) } },
        select: { student_id: true },
        distinct: ['student_id'],
      });
      return { code: 'blocks_with_progress', students: students.length, blocks: perBlock };
    }
  }

  const unit = await tx.unidade.update({
    where: { id: unitId },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.pedagogical_guidance !== undefined ? { pedagogical_guidance: input.pedagogical_guidance } : {}),
    },
  });

  if (removed.length > 0) {
    await tx.bloco.deleteMany({ where: { id: { in: removed.map((b) => b.id) } } });
  }

  const idMap: Record<string, string> = {};
  const saved: Prisma.BlocoGetPayload<object>[] = [];

  for (let index = 0; index < input.blocks.length; index++) {
    const b = input.blocks[index];
    const current = existingById.get(b.id);
    const enabled = b.enabled !== false;
    const status = enabled ? (current && current.status !== 'disabled' ? current.status : 'draft') : 'disabled';
    const config = (b.config_json ?? null) as Prisma.InputJsonValue | null;

    const block = current
      ? await tx.bloco.update({
          where: { id: current.id },
          data: {
            title: b.title.trim(),
            is_required: b.is_required ?? false,
            status,
            sequence_order: index + 1,
            ...(b.config_json !== undefined ? { config_json: config ?? undefined } : {}),
          },
        })
      : await tx.bloco.create({
          data: {
            unit_id: unitId,
            title: b.title.trim(),
            block_type: b.block_type,
            is_required: b.is_required ?? false,
            status,
            sequence_order: index + 1,
            ...(config ? { config_json: config } : {}),
          },
        });

    idMap[b.id] = block.id;
    saved.push(block);
    await syncBlockChildren(tx, block, b.config_json);
  }

  return { unit, blocks: saved, idMap };
}

export async function saveUnitStructure(prisma: PrismaClient, unitId: string, input: StructureInput) {
  const result = await prisma.$transaction((tx) => applyUnitStructure(tx, unitId, input), { timeout: 20000 });
  if (!('code' in result)) await runScheduledEvents(prisma, result.blocks);
  return result;
}

export async function createUnitWithStructure(
  prisma: PrismaClient,
  data: { course_id: string; title: string; description?: string | null; pedagogical_guidance?: string | null },
  input: Pick<StructureInput, 'blocks'>,
) {
  const result = await prisma.$transaction(async (tx) => {
    const last = await tx.unidade.findFirst({ where: { course_id: data.course_id }, orderBy: { sequence_order: 'desc' } });
    const unit = await tx.unidade.create({
      data: {
        course_id: data.course_id,
        title: data.title,
        description: data.description ?? null,
        pedagogical_guidance: data.pedagogical_guidance ?? null,
        sequence_order: (last?.sequence_order ?? 0) + 1,
      },
    });
    return applyUnitStructure(tx, unit.id, { ...input, force: true });
  }, { timeout: 20000 });
  if (!('code' in result)) await runScheduledEvents(prisma, result.blocks);
  return result;
}

async function runScheduledEvents(prisma: PrismaClient, blocks: Prisma.BlocoGetPayload<object>[]) {
  for (const block of blocks) {
    await applyScheduledEvents(prisma, block, block.config_json).catch(() => {});
  }
}
