import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { computeRisk, summarize } from '../lib/student-risk';
import { maxScoreForBlock, validateGrade } from '../lib/grading';
import { discordChannelUrl } from '../lib/discord-links';
import { evaluateForStudent, recalculateEvaluationBlocks, type EvaluationResult } from '../lib/evaluation';
import { getBlockAttendance, setManualAttendance } from '../lib/attendance';

const router = Router();
router.use(authMiddleware);

const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

function calcStatus(
  progressCount: number,
  isComplete: boolean,
  progress: number,
  lastAccess: Date | null
): string {
  if (progressCount === 0) return 'not_started';
  if (isComplete) return 'completed';
  if (lastAccess && Date.now() - lastAccess.getTime() > TWO_DAYS_MS && progress < 50) return 'at_risk';
  return 'in_progress';
}

function latestDate(dates: (Date | null)[]): Date | null {
  const valid = dates.filter((d): d is Date => d !== null);
  if (valid.length === 0) return null;
  return new Date(Math.max(...valid.map(d => d.getTime())));
}

function earliestDate(dates: (Date | null)[]): Date | null {
  const valid = dates.filter((d): d is Date => d !== null);
  if (valid.length === 0) return null;
  return new Date(Math.min(...valid.map(d => d.getTime())));
}

router.get('/units/:unitId/progress', async (req: Request, res: Response) => {
  const teacherId = (req as AuthRequest).user!.id;
  try {
    const unit = await prisma.unidade.findUnique({
      where: { id: req.params.unitId },
      include: {
        course: {
          select: {
            id: true, title: true, teacher_id: true,
            discord_server: { select: { discord_guild_id: true, discord_invite_url: true, is_active: true } },
          },
        },
        blocks: {
          where: { status: { not: 'disabled' } },
          orderBy: { sequence_order: 'asc' },
          select: {
            id: true, title: true, block_type: true, sequence_order: true, is_required: true,
            interaction: { select: { interaction_type: true, channel: { select: { discord_channel_id: true } } } },
            consolidation: { select: { consolidation_type: true, channel: { select: { discord_channel_id: true } } } },
          },
        },
      },
    });
    if (!unit) return res.status(404).json({ error: 'Unit not found' });
    if (unit.course.teacher_id !== teacherId) return res.status(403).json({ error: 'Not authorized' });

    const blockIds = unit.blocks.map(b => b.id);
    const countableIds = unit.blocks.filter(b => b.block_type !== 'evaluation').map(b => b.id);

    const enrollments = await prisma.matricula.findMany({
      where: { course_id: unit.course_id, status: 'active' },
      include: { student: { select: { id: true, name: true, avatar: true, email: true } } },
    });

    const allProgress = await prisma.progressoBloco.findMany({
      where: { block_id: { in: blockIds } },
    });
    const progressByStudent = new Map<string, typeof allProgress>();
    for (const p of allProgress) {
      if (!progressByStudent.has(p.student_id)) progressByStudent.set(p.student_id, []);
      progressByStudent.get(p.student_id)!.push(p);
    }

    const students = enrollments.map((e) => {
      const records = progressByStudent.get(e.student.id) ?? [];
      const progressMap = new Map(records.map(p => [p.block_id, p]));

      const completedCount = countableIds.filter(id => progressMap.get(id)?.is_completed).length;
      const total = countableIds.length;
      const progress = total > 0 ? Math.round((completedCount / total) * 100) : 0;
      const isComplete = total > 0 && completedCount >= total;

      const allDates = records.flatMap(p => [p.started_at, p.completed_at]);
      const lastAccess = latestDate(allDates);

      const block_completions: Record<string, boolean> = {};
      for (const b of unit.blocks) {
        block_completions[b.id] = progressMap.get(b.id)?.is_completed ?? false;
      }

      const status = calcStatus(records.length, isComplete, progress, lastAccess);
      return {
        ...e.student,
        completed_blocks: completedCount,
        countable_blocks: total,
        progress,
        status,
        risk: computeRisk({ status, progress, lastAccess }),
        last_access: lastAccess?.toISOString() ?? null,
        block_completions,
      };
    });

    // filtro opcional no servidor: ?status=completed|in_progress|not_started|at_risk (at_risk = critério de risco)
    const wanted = typeof req.query.status === 'string' ? req.query.status : '';
    const visible = !wanted ? students : students.filter((s) => (wanted === 'at_risk' ? s.risk.is_at_risk : s.status === wanted));

    // Discord: link direto do canal de cada bloco e convite do servidor (quando existem)
    const server = unit.course.discord_server?.is_active ? unit.course.discord_server : null;
    const channelUrl = (channelId?: string | null) => (server && channelId ? discordChannelUrl(server.discord_guild_id, channelId) : null);

    const blocksOut = unit.blocks.map((b, index) => {
      const accessed = allProgress.filter((p) => p.block_id === b.id).length;
      const completed = allProgress.filter((p) => p.block_id === b.id && p.is_completed).length;
      return {
        id: b.id,
        title: b.title,
        block_type: b.block_type,
        sequence_order: b.sequence_order,
        is_required: b.is_required,
        students_accessed: accessed,
        students_completed: completed,
        // o estudante só chega ao bloco depois de concluir os blocos obrigatórios anteriores
        requires: unit.blocks.slice(0, index).filter((prev) => prev.is_required).map((prev) => prev.title),
        discord_url: channelUrl(b.interaction?.channel?.discord_channel_id ?? b.consolidation?.channel?.discord_channel_id),
        // encontros de voz (interação por voz e revisão guiada) têm lista de presença
        has_attendance: b.interaction?.interaction_type === 'voice' || b.consolidation?.consolidation_type === 'guided_stage',
      };
    });

    res.json({
      unit: { id: unit.id, title: unit.title, course_id: unit.course_id, status: unit.status, is_published: unit.is_published },
      course: { id: unit.course.id, title: unit.course.title },
      discord: server
        ? { server_url: discordChannelUrl(server.discord_guild_id), invite_url: server.discord_invite_url }
        : null,
      blocks: blocksOut,
      students: visible,
      summary: summarize(students),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch unit progress' });
  }
});

router.get('/units/:unitId/students/:studentId', async (req: Request, res: Response) => {
  const teacherId = (req as AuthRequest).user!.id;
  try {
    const unit = await prisma.unidade.findUnique({
      where: { id: req.params.unitId },
      include: {
        course: { select: { id: true, title: true, teacher_id: true } },
        blocks: {
          where: { status: { not: 'disabled' } },
          orderBy: { sequence_order: 'asc' },
          include: {
            activity: {
              include: {
                quiz: {
                  include: { questions: { include: { options: true }, orderBy: { sequence_order: 'asc' } } },
                },
              },
            },
          },
        },
      },
    });
    if (!unit) return res.status(404).json({ error: 'Unit not found' });
    if (unit.course.teacher_id !== teacherId) return res.status(403).json({ error: 'Not authorized' });

    const student = await prisma.usuario.findUnique({
      where: { id: req.params.studentId },
      select: { id: true, name: true, email: true, avatar: true },
    });
    if (!student) return res.status(404).json({ error: 'Student not found' });

    const blockIds = unit.blocks.map(b => b.id);
    const countableIds = unit.blocks.filter(b => b.block_type !== 'evaluation').map(b => b.id);

    const progressRecords = await prisma.progressoBloco.findMany({
      where: { block_id: { in: blockIds }, student_id: student.id },
    });
    const progressMap = new Map(progressRecords.map(p => [p.block_id, p]));

    const completedCount = countableIds.filter(id => progressMap.get(id)?.is_completed).length;
    const total = countableIds.length;
    const progress = total > 0 ? Math.round((completedCount / total) * 100) : 0;
    const isComplete = total > 0 && completedCount >= total;

    const allDates = progressRecords.flatMap(p => [p.started_at, p.completed_at]);
    const lastAccess = latestDate(allDates);
    const startedAt = earliestDate(allDates);

    const completedAt = isComplete
      ? latestDate(progressRecords.map(p => p.completed_at))
      : null;

    const blocks = await Promise.all(unit.blocks.map(async (block) => {
      const prog = progressMap.get(block.id);
      const activity = (block as any).activity as {
        id: string;
        activity_type: string;
        quiz: { questions: { id: string; statement: string; score: number; options: { id: string; option_text: string; is_correct: boolean }[] }[] } | null;
      } | null;

      let activityBlockId = activity?.id;
      let activityType = activity?.activity_type ?? null;

      if (!activityBlockId && ['activity', 'exam', 'consolidation'].includes(block.block_type)) {
        const ab = await prisma.blocoAtividade.findUnique({ where: { block_id: block.id } });
        if (ab) { activityBlockId = ab.id; activityType = ab.activity_type; }
      }

      let content_info: { content_type: string; url: string | null; body_text: string | null } | null = null;
      if (block.block_type === 'content') {
        const cfg = (block.config_json as Record<string, unknown>) ?? {};
        const contentType = (cfg.contentType as string) ?? 'text';
        const url =
          contentType === 'video'    ? ((cfg.videoUrl    as string | null) ?? null) :
          contentType === 'file'     ? ((cfg.fileUrl     as string | null) ?? null) :
          contentType === 'external' ? ((cfg.externalUrl as string | null) ?? null) :
          null;
        const bodyText = (cfg.text as string | null) ?? null;
        content_info = { content_type: contentType, url, body_text: bodyText };
      }

      let interaction_info: { interaction_type: string; min_messages: number } | null = null;
      if (block.block_type === 'interaction') {
        const cfg = (block.config_json as Record<string, unknown>) ?? {};
        const interactionType = (cfg.interactionType as string) ?? 'text';
        const minMessages = typeof cfg.minMessages === 'number' ? cfg.minMessages : 1;
        interaction_info = { interaction_type: interactionType, min_messages: minMessages };
      }

      let consolidation_type: string | null = null;
      if (block.block_type === 'consolidation') {
        const cfg = (block.config_json as Record<string, unknown>) ?? {};
        consolidation_type = (cfg.consolidationType as string) ?? 'summary';
      }

      let evaluation_type: string | null = null;
      let evaluation_result: EvaluationResult | null = null;
      let evaluation_blocks: string[] = [];
      if (block.block_type === 'evaluation') {
        const cfg = (block.config_json as Record<string, unknown>) ?? {};
        evaluation_type = (cfg.evaluationType as string) ?? 'simple_average';
        evaluation_blocks = Array.isArray(cfg.selectedBlocks) ? (cfg.selectedBlocks as string[]) : [];
        // nota final com as mesmas regras (blocos escolhidos, pesos, fórmula) usadas para aprovar
        evaluation_result = await evaluateForStudent(prisma, block, student.id);
      }

      let submission: {
        id: string; submitted_at: Date; score: number | null; total_score: number;
        is_approved: boolean | null; feedback_text: string | null;
        submission_data: unknown; responses: unknown[];
      } | null = null;

      if (activityBlockId) {
        const latestSub = await prisma.submissao.findFirst({
          where: { activity_block_id: activityBlockId, student_id: student.id },
          orderBy: { submitted_at: 'desc' },
          include: { quiz_responses: true },
        });

        if (latestSub) {
          const questionMap = new Map(
            (activity?.quiz?.questions ?? []).map(q => [q.id, q])
          );
          const totalScore = (activity?.quiz?.questions ?? []).reduce(
            (s: number, q: { score: number }) => s + Number(q.score), 0
          );
          submission = {
            id: latestSub.id,
            submitted_at: latestSub.submitted_at,
            score: latestSub.score != null ? Number(latestSub.score) : null,
            total_score: totalScore,
            is_approved: latestSub.is_approved,
            feedback_text: latestSub.feedback_text,
            submission_data: latestSub.submission_data,
            responses: latestSub.quiz_responses.map(r => {
              const q = questionMap.get(r.question_id);
              const opt = q?.options.find(o => o.id === r.selected_option_id);
              return {
                question_id: r.question_id,
                statement: q?.statement ?? `Questão ${r.sequence_order}`,
                is_correct: r.is_correct,
                selected_option_text: opt?.option_text ?? null,
              };
            }),
          };
        }
      }

      const attempts = activityBlockId
        ? await prisma.submissao.count({ where: { activity_block_id: activityBlockId, student_id: student.id } })
        : 0;

      return {
        id: block.id,
        title: block.title,
        block_type: block.block_type,
        sequence_order: block.sequence_order,
        is_completed: prog?.is_completed ?? false,
        completed_at: prog?.completed_at?.toISOString() ?? null,
        latest_score: submission?.score ?? null,
        latest_passed: submission?.is_approved ?? null,
        attempts,
        activity_type: activityType,
        content_info,
        interaction_info,
        consolidation_type,
        evaluation_type,
        evaluation_result,
        evaluation_blocks,
        submission,
      };
    }));

    res.json({
      student,
      unit: { id: unit.id, title: unit.title, course_id: unit.course.id },
      course: { id: unit.course.id, title: unit.course.title },
      progress,
      completed_blocks: completedCount,
      countable_blocks: total,
      status: calcStatus(progressRecords.length, isComplete, progress, lastAccess),
      last_access: lastAccess?.toISOString() ?? null,
      started_at: startedAt?.toISOString() ?? null,
      completed_at: completedAt?.toISOString() ?? null,
      blocks,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch student progress' });
  }
});

router.post('/submissions/:id/grade', async (req: Request, res: Response) => {
  const teacherId = (req as AuthRequest).user!.id;

  try {
    const submission = await prisma.submissao.findUnique({
      where: { id: req.params.id },
      include: { activity_block: { include: { block: { select: { id: true, unit_id: true } } } } },
    });
    if (!submission) return res.status(404).json({ error: 'Submission not found' });

    const unit = await prisma.unidade.findUnique({
      where: { id: submission.activity_block.block.unit_id },
      include: { course: { select: { teacher_id: true } } },
    });
    if (!unit || unit.course.teacher_id !== teacherId) {
      return res.status(403).json({ error: 'Not authorized' });
    }

    const grade = validateGrade(req.body ?? {}, await maxScoreForBlock(prisma, submission.activity_block.block.id));
    if (typeof grade === 'string') return res.status(400).json({ code: 'invalid_grade', error: grade });
    const { score, feedback_text, is_approved } = grade;
    const blockId = submission.activity_block.block.id;

    // nota, feedback e status do bloco mudam juntos (ou nenhum muda)
    await prisma.$transaction(async (tx) => {
      await tx.submissao.update({
        where: { id: submission.id },
        data: { score, feedback_text, is_approved, graded_by: teacherId, graded_at: new Date() },
      });

      await tx.progressoBloco.upsert({
        where: { block_id_student_id: { block_id: blockId, student_id: submission.student_id } },
        update: is_approved
          ? { is_completed: true, is_approved: true, status: 'completed', completed_at: new Date() }
          // reprovada: o bloco volta a ficar pendente para o estudante reenviar
          : { is_completed: false, is_approved: false, status: 'in_progress', completed_at: null },
        create: is_approved
          ? {
              block_id: blockId, student_id: submission.student_id,
              status: 'completed', is_completed: true, is_approved: true,
              started_at: submission.submitted_at, completed_at: new Date(),
            }
          : {
              block_id: blockId, student_id: submission.student_id,
              status: 'in_progress', is_completed: false, is_approved: false,
              started_at: submission.submitted_at,
            },
      });
    });

    await recalculateEvaluationBlocks(prisma, submission.activity_block.block.unit_id, submission.student_id);

    res.json({ ok: true, status: is_approved ? 'completed' : 'in_progress', is_approved, score });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to grade submission' });
  }
});

router.post('/blocks/:blockId/students/:studentId/grade', async (req: Request, res: Response) => {
  const teacherId = (req as AuthRequest).user!.id;
  const blockId = String(req.params.blockId);
  const studentId = String(req.params.studentId);

  try {
    const block = await prisma.bloco.findUnique({ where: { id: blockId } });
    if (!block) return res.status(404).json({ error: 'Block not found' });

    const unit = await prisma.unidade.findUnique({
      where: { id: block.unit_id },
      include: { course: { select: { teacher_id: true } } },
    });
    if (!unit || unit.course.teacher_id !== teacherId) {
      return res.status(403).json({ error: 'Not authorized' });
    }

    const enrolled = await prisma.matricula.findUnique({
      where: { course_id_student_id: { course_id: unit.course_id, student_id: studentId } },
    });
    if (!enrolled) return res.status(404).json({ error: 'Student not enrolled in this course' });

    const grade = validateGrade({ score: req.body.score }, await maxScoreForBlock(prisma, blockId), false);
    if (typeof grade === 'string') return res.status(400).json({ code: 'invalid_grade', error: grade });
    const score = grade.score;

    const activityBlock = await prisma.blocoAtividade.upsert({
      where: { block_id: blockId },
      update: { activity_type: 'manual' },
      create: { block_id: blockId, activity_type: 'manual' },
    });

    const attemptCount = await prisma.submissao.count({
      where: { activity_block_id: activityBlock.id, student_id: studentId },
    });

    await prisma.submissao.create({
      data: {
        activity_block_id: activityBlock.id,
        student_id: studentId,
        attempt_number: attemptCount + 1,
        score,
        is_approved: score > 0,
        graded_by: teacherId,
        graded_at: new Date(),
      },
    });

    await prisma.progressoBloco.upsert({
      where: { block_id_student_id: { block_id: blockId, student_id: studentId } },
      update: { is_completed: true, is_approved: score > 0, status: 'completed', completed_at: new Date() },
      create: {
        block_id: blockId, student_id: studentId,
        status: 'completed', is_completed: true, is_approved: score > 0,
        started_at: new Date(), completed_at: new Date(),
      },
    });

    await recalculateEvaluationBlocks(prisma, block.unit_id, studentId);

    res.json({ ok: true });
  } catch (e: any) {
    console.error('[grade block]', e?.message ?? e);
    res.status(500).json({ error: e?.message ?? 'Failed to set grade' });
  }
});

router.get('/courses/:courseId/students-progress', async (req: Request, res: Response) => {
  const teacherId = (req as AuthRequest).user!.id;
  try {
    const course = await prisma.curso.findUnique({
      where: { id: req.params.courseId },
      select: { id: true, title: true, teacher_id: true },
    });
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacher_id !== teacherId) return res.status(403).json({ error: 'Not authorized' });

    const courseUnits = await prisma.unidade.findMany({
      where: { course_id: course.id },
      orderBy: { sequence_order: 'asc' },
      include: {
        blocks: {
          where: { status: { not: 'disabled' } },
          select: { id: true, block_type: true },
        },
      },
    });

    const enrollments = await prisma.matricula.findMany({
      where: { course_id: course.id, status: 'active' },
      include: { student: { select: { id: true, name: true, email: true, avatar: true } } },
    });

    const allBlockIds = courseUnits.flatMap(u => u.blocks.map(b => b.id));
    const allProgressRecords = allBlockIds.length > 0
      ? await prisma.progressoBloco.findMany({ where: { block_id: { in: allBlockIds } } })
      : [];

    const progressByStudent = new Map<string, Map<string, typeof allProgressRecords[0]>>();
    for (const p of allProgressRecords) {
      if (!progressByStudent.has(p.student_id)) progressByStudent.set(p.student_id, new Map());
      progressByStudent.get(p.student_id)!.set(p.block_id, p);
    }

    const units = courseUnits.map(u => ({
      id: u.id,
      title: u.title,
      sequence_order: u.sequence_order,
    }));

    const students = enrollments.map(e => {
      const blockMap = progressByStudent.get(e.student.id) ?? new Map<string, typeof allProgressRecords[0]>();

      let overallCompleted = 0;
      let overallTotal = 0;
      const allLastAccesses: (Date | null)[] = [];

      const unit_statuses: Record<string, {
        status: string; progress: number;
        completed_blocks: number; countable_blocks: number; last_access: string | null;
      }> = {};

      for (const unit of courseUnits) {
        const countableIds = unit.blocks
          .filter(b => b.block_type !== 'evaluation')
          .map(b => b.id);
        const blockIds = unit.blocks.map(b => b.id);

        const unitRecords = blockIds
          .map(id => blockMap.get(id))
          .filter((p): p is typeof allProgressRecords[0] => p !== undefined);

        const completedCount = countableIds.filter(id => blockMap.get(id)?.is_completed).length;
        const total = countableIds.length;
        const progress = total > 0 ? Math.round((completedCount / total) * 100) : 0;
        const isComplete = total > 0 && completedCount >= total;

        const unitDates = unitRecords.flatMap(p => [p.started_at, p.completed_at]);
        const lastAccess = latestDate(unitDates);
        allLastAccesses.push(lastAccess);

        unit_statuses[unit.id] = {
          status: calcStatus(unitRecords.length, isComplete, progress, lastAccess),
          progress,
          completed_blocks: completedCount,
          countable_blocks: total,
          last_access: lastAccess?.toISOString() ?? null,
        };

        overallCompleted += completedCount;
        overallTotal += total;
      }

      const overallProgress = overallTotal > 0 ? Math.round((overallCompleted / overallTotal) * 100) : 0;
      const overallLastAccess = latestDate(allLastAccesses);

      const statusValues = Object.values(unit_statuses);
      const overallStatus =
        statusValues.length === 0 || statusValues.every(u => u.status === 'not_started') ? 'not_started'
        : statusValues.every(u => u.status === 'completed') ? 'completed'
        : statusValues.some(u => u.status === 'at_risk') ? 'at_risk'
        : 'in_progress';

      return {
        ...e.student,
        unit_statuses,
        overall_progress: overallProgress,
        overall_status: overallStatus,
        risk: computeRisk({ status: overallStatus, progress: overallProgress, lastAccess: overallLastAccess }),
        last_access: overallLastAccess?.toISOString() ?? null,
      };
    });

    res.json({
      course: { id: course.id, title: course.title },
      units,
      students,
      summary: summarize(students.map((s) => ({ status: s.overall_status, risk: s.risk }))),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch course students progress' });
  }
});


async function assertTeacherOfBlock(blockId: string, teacherId: string): Promise<'ok' | 'not_found' | 'forbidden'> {
  const block = await prisma.bloco.findUnique({
    where: { id: blockId },
    select: { unit: { select: { course: { select: { teacher_id: true } } } } },
  });
  if (!block) return 'not_found';
  return block.unit.course.teacher_id === teacherId ? 'ok' : 'forbidden';
}

router.get('/blocks/:blockId/attendance', async (req: Request, res: Response) => {
  const teacherId = (req as AuthRequest).user!.id;
  const blockId = String(req.params.blockId);
  try {
    const access = await assertTeacherOfBlock(blockId, teacherId);
    if (access === 'not_found') return res.status(404).json({ error: 'Block not found' });
    if (access === 'forbidden') return res.status(403).json({ error: 'Not authorized' });
    res.json(await getBlockAttendance(prisma, blockId));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch attendance' });
  }
});

router.put('/blocks/:blockId/attendance/:studentId', async (req: Request, res: Response) => {
  const teacherId = (req as AuthRequest).user!.id;
  const blockId = String(req.params.blockId);
  const studentId = String(req.params.studentId);
  const { status } = (req.body ?? {}) as { status?: unknown };
  if (status !== 'present' && status !== 'absent' && status !== null) {
    return res.status(400).json({ code: 'invalid_status', error: 'Use "present", "absent" ou null.' });
  }
  try {
    const access = await assertTeacherOfBlock(blockId, teacherId);
    if (access === 'not_found') return res.status(404).json({ error: 'Block not found' });
    if (access === 'forbidden') return res.status(403).json({ error: 'Not authorized' });

    const attendance = await getBlockAttendance(prisma, blockId);
    if (!attendance?.supported) return res.status(400).json({ code: 'no_attendance', error: 'Este bloco não tem presença.' });
    if (!attendance.rows.some((r) => r.student_id === studentId)) return res.status(404).json({ error: 'Student not enrolled in this course' });

    await setManualAttendance(prisma, blockId, studentId, status);
    res.json(await getBlockAttendance(prisma, blockId));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to update attendance' });
  }
});

export default router;
