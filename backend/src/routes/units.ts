import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { client, deleteDiscordChannel, syncUnitDiscordAccess, syncCourseCategoryAccess } from '../lib/discord-bot';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { ownsAll, ownsCourse, ownsUnit } from '../middleware/ownership';
import { countDiscordBlocks, discordPublishBlocker } from '../lib/discord-usage';
import { StructureError, createUnitWithStructure, saveUnitStructure } from '../lib/unit-structure';
import { discordOps } from '../lib/discord-ops';
import { deleteUnitWithChannels } from '../lib/lesson-publisher';

const router = Router();

router.use(authMiddleware);

router.get('/course/:courseId', ownsCourse('courseId'), async (req: Request, res: Response) => {
  try {
    const units = await prisma.unidade.findMany({
      where: { course_id: req.params.courseId },
      include: {
        _count: { select: { blocks: true } },
        // só para contar os blocos que usam o Discord (não vão na resposta)
        blocks: { where: { block_type: { in: ['interaction', 'consolidation'] } }, select: { block_type: true, config_json: true } },
      },
      orderBy: { sequence_order: 'asc' },
    });
    res.json(units.map(({ blocks, ...unit }) => ({ ...unit, discord_blocks: countDiscordBlocks(blocks) })));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch units' });
  }
});

router.get('/:id', ownsUnit('id'), async (req: Request, res: Response) => {
  try {
    const unit = await prisma.unidade.findUnique({
      where: { id: req.params.id },
      include: {
        blocks: {
          include: { content: true, activity: true, interaction: true, consolidation: true },
          orderBy: { sequence_order: 'asc' },
        },
      },
    });
    if (!unit) return res.status(404).json({ error: 'Unit not found' });
    res.json(unit);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch unit' });
  }
});

router.post('/', ownsCourse('course_id', { from: 'body' }), async (req: Request, res: Response) => {
  const { course_id, title, description, pedagogical_guidance } = req.body;
  try {
    const lastUnit = await prisma.unidade.findFirst({
      where: { course_id },
      orderBy: { sequence_order: 'desc' },
    });
    const sequence_order = (lastUnit?.sequence_order ?? 0) + 1;

    const unit = await prisma.unidade.create({
      data: { course_id, title, description, pedagogical_guidance, sequence_order },
    });
    res.status(201).json(unit);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create unit' });
  }
});

// Cria a aula já com a estrutura (blocos) em uma única transação
router.post('/structure', async (req: Request, res: Response) => {
  const userId = (req as AuthRequest).user!.id;
  const { course_id, title, description, pedagogical_guidance, blocks } = req.body;
  try {
    if (!course_id || !title || !String(title).trim()) return res.status(400).json({ error: 'Curso e título são obrigatórios' });
    const course = await prisma.curso.findFirst({ where: { id: course_id, teacher_id: userId }, select: { id: true } });
    if (!course) return res.status(403).json({ error: 'Curso não encontrado para este professor' });

    const result = await createUnitWithStructure(
      prisma,
      { course_id, title: String(title).trim(), description, pedagogical_guidance },
      { blocks: blocks ?? [] },
    );
    if ('code' in result) return res.status(409).json(result);
    res.status(201).json(result);
  } catch (error: any) {
    if (error instanceof StructureError) return res.status(error.status).json({ error: error.message });
    console.error('create unit structure error:', error);
    res.status(500).json({ error: 'Failed to create unit' });
  }
});

// Salva as informações e a estrutura da aula de uma vez (o "Salvar" do fluxo de edição)
router.put('/:id/structure', ownsUnit('id'), async (req: Request, res: Response) => {
  const userId = (req as AuthRequest).user!.id;
  try {
    const unit = await prisma.unidade.findUnique({ where: { id: req.params.id }, include: { course: { select: { teacher_id: true } } } });
    if (!unit) return res.status(404).json({ error: 'Unit not found' });
    if (unit.course.teacher_id !== userId) return res.status(403).json({ error: 'Esta aula pertence a outro professor' });

    const { title, description, pedagogical_guidance, blocks, force } = req.body;
    if (title !== undefined && !String(title).trim()) return res.status(400).json({ error: 'O título da aula é obrigatório' });

    const result = await saveUnitStructure(prisma, unit.id, {
      title: title !== undefined ? String(title).trim() : undefined,
      description,
      pedagogical_guidance,
      blocks: blocks ?? [],
      force: force === true,
    });
    if ('code' in result) return res.status(409).json(result);
    res.json(result);
  } catch (error: any) {
    if (error instanceof StructureError) return res.status(error.status).json({ error: error.message });
    console.error('save unit structure error:', error);
    res.status(500).json({ error: 'Failed to save unit structure' });
  }
});

router.patch('/reorder', ownsAll('unit', (req) => req.body?.items), async (req: Request, res: Response) => {
  const { items } = req.body as { items: { id: string; sequence_order: number }[] };
  try {
    await prisma.$transaction(
      items.map(({ id, sequence_order }) =>
        prisma.unidade.update({ where: { id }, data: { sequence_order } })
      )
    );
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: 'Failed to reorder units' });
  }
});

router.patch('/:id', ownsUnit('id'), async (req: Request, res: Response) => {
  const { title, description, pedagogical_guidance, status, is_published } = req.body;
  try {
    if (is_published === true) {
      const blocker = await discordPublishBlocker(prisma, req.params.id as string);
      if (blocker) return res.status(409).json({ code: 'DISCORD_SERVER_REQUIRED', error: blocker });
    }
    const unit = await prisma.unidade.update({
      where: { id: req.params.id },
      data: { title, description, pedagogical_guidance, status, is_published, ...(is_published === true ? { needs_republish: false } : {}) },
    });

    if (is_published === true) {
      syncUnitDiscordAccess(req.params.id).catch(() => {});
      syncCourseCategoryAccess(req.params.id).catch(() => {});
    }

    res.json(unit);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update unit' });
  }
});

router.delete('/:id', ownsUnit('id', { missingOk: true }), async (req: Request, res: Response) => {
  try {
    const unit = await prisma.unidade.findUnique({
      where: { id: req.params.id as string },
      include: {
        blocks: {
          include: { interaction: { include: { channel: true } }, consolidation: { include: { channel: true } } },
        },
        announcement_channels: true,
      },
    });
    if (!unit) return res.status(204).send(); // já removida

    await deleteUnitWithChannels({ prisma, ops: discordOps, unit });
    res.status(204).send();
  } catch (error) {
    console.error('delete unit error:', error);
    res.status(500).json({ error: 'Failed to delete unit' });
  }
});

export default router;
