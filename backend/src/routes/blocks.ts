import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authMiddleware } from '../middleware/auth';
import { ownsAll, ownsBlock, ownsUnit } from '../middleware/ownership';
import { validateEvaluationConfig } from '../lib/evaluation';
import { syncBlockChildren, applyScheduledEvents } from '../lib/block-sync';

const router = Router();

router.use(authMiddleware);

router.get('/unit/:unitId', ownsUnit('unitId'), async (req: Request, res: Response) => {
  try {
    const blocks = await prisma.bloco.findMany({
      where: { unit_id: req.params.unitId as string },
      orderBy: { sequence_order: 'asc' },
    });
    res.json(blocks);
  } catch {
    res.status(500).json({ error: 'Failed to fetch blocks' });
  }
});

router.post('/', ownsUnit('unit_id', { from: 'body' }), async (req: Request, res: Response) => {
  const { unit_id, title, block_type, is_required, config_json } = req.body;
  if (block_type === 'evaluation') {
    const problem = validateEvaluationConfig(config_json);
    if (problem) return res.status(400).json({ code: 'invalid_evaluation', error: problem });
  }
  try {
    const last = await prisma.bloco.findFirst({
      where: { unit_id },
      orderBy: { sequence_order: 'desc' },
    });
    const sequence_order = (last?.sequence_order ?? 0) + 1;
    const block = await prisma.bloco.create({
      data: { unit_id, title, block_type, is_required: is_required ?? false, sequence_order, config_json },
    });
    res.status(201).json(block);
  } catch {
    res.status(500).json({ error: 'Failed to create block' });
  }
});

router.patch('/reorder', ownsAll('block', (req) => req.body), async (req: Request, res: Response) => {
  const items: { id: string; sequence_order: number }[] = req.body;
  try {
    await Promise.all(
      items.map(({ id, sequence_order }) =>
        prisma.bloco.update({ where: { id }, data: { sequence_order } })
      )
    );
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to reorder blocks' });
  }
});

router.patch('/:id', ownsBlock('id'), async (req: Request, res: Response) => {
  const { title, is_required, status, config_json } = req.body;
  if (config_json) {
    const current = await prisma.bloco.findUnique({ where: { id: req.params.id as string }, select: { block_type: true } });
    if (current?.block_type === 'evaluation') {
      const problem = validateEvaluationConfig(config_json);
      if (problem) return res.status(400).json({ code: 'invalid_evaluation', error: problem });
    }
  }
  try {
    const block = await prisma.bloco.update({
      where: { id: req.params.id as string },
      data: { title, is_required, status, config_json },
    });

    await syncBlockChildren(prisma, block, config_json);
    await applyScheduledEvents(prisma, block, config_json);

    res.json(block);
  } catch {
    res.status(500).json({ error: 'Failed to update block' });
  }
});

router.delete('/:id', ownsBlock('id', { missingOk: true }), async (req: Request, res: Response) => {
  try {
    // deleteMany: excluir de novo um bloco já removido (clique repetido) não é erro
    await prisma.bloco.deleteMany({ where: { id: req.params.id as string } });
    res.status(204).send();
  } catch {
    res.status(500).json({ error: 'Failed to delete block' });
  }
});

export default router;
