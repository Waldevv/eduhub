import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { syncUnitDiscordAccess, syncCourseCategoryAccess, isBotReady, removeMemberOverwrite, client as discordClient } from '../lib/discord-bot';
import { revokeStudentDiscordAccess } from '../lib/discord-access';
import { blockChannelUrl } from '../lib/discord-links';
import { isDiscordBlock } from '../lib/discord-usage';
import { evaluateForStudent, recalculateEvaluationBlocks } from '../lib/evaluation';
import { AccessError, assertBlockAccess, isCourseTeacher, isUnitLocked, validateSubmissionContent } from '../lib/student-access';
import { AttemptError, expireAttempt, findOpenAttempt, isPastDeadline, startOrResumeAttempt, timeLimitMinutes } from '../lib/quiz-attempt';

const router = Router();
router.use(authMiddleware);

router.get('/courses', async (req: Request, res: Response) => {
  const studentId = (req as AuthRequest).user!.id;
  try {
    const enrollments = await prisma.matricula.findMany({
      where: { student_id: studentId, status: 'active' },
      include: {
        course: {
          include: {
            teacher: { select: { id: true, name: true, avatar: true } },
            _count: { select: { enrollments: true } },
          },
        },
      },
      orderBy: { enrolled_at: 'desc' },
    });

    const result = await Promise.all(enrollments.map(async (e) => {
      const units = await prisma.unidade.findMany({
        where: { course_id: e.course.id, is_published: true },
        select: { id: true },
      });
      const unitIds = units.map(u => u.id);

      const [totalCountable, completedCountable] = await Promise.all([
        prisma.bloco.count({ where: { unit_id: { in: unitIds }, block_type: { not: 'evaluation' }, status: { not: 'disabled' } } }),
        prisma.progressoBloco.count({
          where: {
            student_id: studentId, is_completed: true,
            block: { unit_id: { in: unitIds }, block_type: { not: 'evaluation' } },
          },
        }),
      ]);

      return {
        ...e.course,
        enrolled_at: e.enrolled_at,
        total_units: units.length,
        progress: totalCountable > 0 ? Math.round((completedCountable / totalCountable) * 100) : 0,
      };
    }));

    res.json(result);
  } catch {
    res.status(500).json({ error: 'Failed to fetch courses' });
  }
});

router.get('/courses/:id', async (req: Request, res: Response) => {
  const studentId = (req as AuthRequest).user!.id;
  try {
    // professor do curso: pré-visualização (sem matrícula, aulas em rascunho incluídas, nada é gravado)
    const preview = await isCourseTeacher(prisma, req.params.id as string, studentId);
    if (!preview) {
      const enrollment = await prisma.matricula.findUnique({
        where: { course_id_student_id: { course_id: req.params.id, student_id: studentId } },
      });
      if (!enrollment || enrollment.status !== 'active') return res.status(403).json({ error: 'Not enrolled' });
    }

    const course = await prisma.curso.findUnique({
      where: { id: req.params.id },
      include: {
        teacher: { select: { id: true, name: true, avatar: true } },
        discord_server: { select: { id: true, server_name: true, discord_guild_id: true, is_active: true, discord_invite_url: true } },
        units: {
          where: preview ? {} : { is_published: true },
          orderBy: { sequence_order: 'asc' },
        },
      },
    });
    if (!course) return res.status(404).json({ error: 'Course not found' });

    const unitsWithProgress = await Promise.all(course.units.map(async (unit) => {
      const allBlocks = await prisma.bloco.findMany({
        where: { unit_id: unit.id, status: { not: 'disabled' } },
        select: { id: true, block_type: true, config_json: true },
      });
      const countableIds = allBlocks.filter(b => b.block_type !== 'evaluation').map(b => b.id);

      const completedBlocks = countableIds.length > 0
        ? await prisma.progressoBloco.count({
            where: { block_id: { in: countableIds }, student_id: studentId, is_completed: true },
          })
        : 0;

      const isComplete = countableIds.length > 0 && completedBlocks >= countableIds.length;
      return {
        ...unit,
        total_blocks: allBlocks.length,
        countable_blocks: countableIds.length,
        completed_blocks: completedBlocks,
        progress: countableIds.length > 0 ? Math.round((completedBlocks / countableIds.length) * 100) : 0,
        is_complete: isComplete,
        // blocos que dependem do Discord: interação e revisão guiada (chamada)
        has_interaction: allBlocks.some(isDiscordBlock),
      };
    }));

    const unitsWithLock = unitsWithProgress.map((unit, idx) => ({
      ...unit,
      is_locked: !preview && idx > 0 && !unitsWithProgress[idx - 1].is_complete,
    }));

    // o servidor Discord só é exigido do aluno quando o curso tem bloco de interação
    res.json({ ...course, units: unitsWithLock, requires_discord: unitsWithLock.some(u => u.has_interaction), preview });
  } catch {
    res.status(500).json({ error: 'Failed to fetch course' });
  }
});

router.get('/units/:id', async (req: Request, res: Response) => {
  const studentId = (req as AuthRequest).user!.id;
  try {
    const unit = await prisma.unidade.findUnique({
      where: { id: req.params.id },
      include: {
        course: { select: { id: true, title: true, discord_server: { select: { discord_guild_id: true, is_active: true } } } },
        blocks: {
          where: { status: { not: 'disabled' } },
          orderBy: { sequence_order: 'asc' },
          include: {
            content: true,
            activity: {
              include: {
                quiz: {
                  include: {
                    questions: {
                      orderBy: { sequence_order: 'asc' },
                      include: { options: { orderBy: { sequence_order: 'asc' } } },
                    },
                  },
                },
              },
            },
            interaction: { include: { channel: true } },
            consolidation: { include: { channel: true } },
          },
        },
      },
    });
    if (!unit) return res.status(404).json({ error: 'Unit not found' });

    const preview = await isCourseTeacher(prisma, unit.course_id, studentId);
    if (!preview) {
      const enrollment = await prisma.matricula.findUnique({
        where: { course_id_student_id: { course_id: unit.course_id, student_id: studentId } },
      });
      if (!enrollment || enrollment.status !== 'active') return res.status(403).json({ error: 'Not enrolled' });
      if (await isUnitLocked(prisma, unit, studentId)) {
        return res.status(403).json({ code: 'unit_locked', error: 'Conclua a aula anterior para acessar esta aula' });
      }
    }

    const progressRecords = await prisma.progressoBloco.findMany({
      where: { block_id: { in: unit.blocks.map(b => b.id) }, student_id: studentId },
    });
    const progressMap = new Map(progressRecords.map(p => [p.block_id, p]));

    const submissions = await prisma.submissao.findMany({
      where: {
        student_id: studentId,
        activity_block: { block_id: { in: unit.blocks.map(b => b.id) } },
      },
      orderBy: { submitted_at: 'desc' },
    });
    const latestSubMap = new Map<string, typeof submissions[0]>();
    for (const sub of submissions) {
      if (!latestSubMap.has(sub.activity_block_id)) latestSubMap.set(sub.activity_block_id, sub);
    }

    const blocksResolved = await Promise.all(unit.blocks.map(async (block) => {
      const isConsolidationQuiz =
        block.block_type === 'consolidation' &&
        ((block.config_json as Record<string, unknown> | null)?.consolidationType ?? 'quiz') === 'quiz';

      if (!block.activity && (block.block_type === 'activity' || block.block_type === 'exam' || isConsolidationQuiz)) {
        const cfg = block.config_json as Record<string, unknown> | null;
        const quizId = cfg?.quizId as string | undefined;
        if (quizId) {
          const quiz = await prisma.questionario.findUnique({
            where: { id: quizId },
            include: {
              questions: {
                orderBy: { sequence_order: 'asc' },
                include: { options: { orderBy: { sequence_order: 'asc' } } },
              },
            },
          });
          if (quiz) {
            (block as any).activity = {
              id: `virtual_${block.id}`,
              block_id: block.id,
              activity_type: (cfg?.activityType as string) ?? 'quiz',
              completion_criteria: 'submission',
              max_attempts: cfg?.maxAttempts ? Number(cfg.maxAttempts) : null,
              time_limit_minutes: cfg?.timeLimit ? Number(cfg.timeLimit) : null,
              passing_score: cfg?.passingScore ? Number(cfg.passingScore) : null,
              description: (cfg?.description as string) ?? null,
              quiz,
            };
          }
        }
      }
      return block;
    }));

    const getWindowEnd = (b: any): Date | null => {
      const cfg = (b.config_json ?? {}) as Record<string, unknown>;
      const windowMinutes = Number(cfg.joinWindowMinutes ?? 30);
      if (b.block_type === 'interaction' && b.interaction?.scheduled_at) {
        const s = new Date(b.interaction.scheduled_at);
        return new Date(s.getTime() + windowMinutes * 60000);
      }
      if (b.block_type === 'consolidation' && (cfg.consolidationType ?? 'quiz') === 'guided_stage' && b.consolidation?.scheduled_at) {
        const s = new Date(b.consolidation.scheduled_at);
        return new Date(s.getTime() + windowMinutes * 60000);
      }
      return null;
    };

    const now = new Date();

    const blocksNeedingAbsent = preview ? [] : blocksResolved.filter(b => {
      const windowEnd = getWindowEnd(b);
      if (!windowEnd || now <= windowEnd) return false;
      const p = progressMap.get(b.id);
      return !p?.is_completed && p?.status !== 'absent';
    });

    if (blocksNeedingAbsent.length > 0) {
      await Promise.all(blocksNeedingAbsent.map(b =>
        prisma.progressoBloco.upsert({
          where: { block_id_student_id: { block_id: b.id, student_id: studentId } },
          update: { status: 'absent' },
          create: { block_id: b.id, student_id: studentId, status: 'absent', is_completed: false, started_at: now },
        })
      ));
      const refreshed = await prisma.progressoBloco.findMany({
        where: { block_id: { in: blocksNeedingAbsent.map(b => b.id) }, student_id: studentId },
      });
      for (const p of refreshed) progressMap.set(p.block_id, p);
    }

    const server = unit.course.discord_server?.is_active ? unit.course.discord_server : null;

    // nota final dos blocos de avaliação (blocos escolhidos, pesos e fórmula), calculada no servidor
    const evaluationResults = new Map(await Promise.all(
      blocksResolved
        .filter(b => b.block_type === 'evaluation' && !preview)
        .map(async b => [b.id, await evaluateForStudent(prisma, b, studentId)] as const),
    ));

    const blocksWithStatus = blocksResolved.map((block, index) => {
      const progress = progressMap.get(block.id);
      const isCompleted = progress?.is_completed ?? false;
      const isAbsent = !isCompleted && progress?.status === 'absent';

      let isAvailable = true;
      for (let i = 0; i < index && !preview; i++) {
        const prev = blocksResolved[i];
        const pp = progressMap.get(prev.id);
        const prevDone = pp?.is_completed || pp?.status === 'absent';
        if (prev.is_required && !prevDone) {
          isAvailable = false;
          break;
        }
      }

      const activityId = (block as any).activity?.id;
      const latestSub = activityId ? latestSubMap.get(activityId) : null;
      const attemptsDone = activityId
        ? submissions.filter(s => s.activity_block_id === activityId).length
        : 0;

      const discordUrl = blockChannelUrl(
        server?.discord_guild_id,
        (block as any).interaction?.channel?.discord_channel_id ?? (block as any).consolidation?.channel?.discord_channel_id,
      );

      return {
        ...block,
        student_status: isCompleted ? 'completed' : isAbsent ? 'absent' : isAvailable ? 'available' : 'locked',
        attempts_done: attemptsDone,
        latest_score: latestSub ? Number(latestSub.score) : null,
        latest_passed: latestSub?.is_approved ?? null,
        evaluation_result: evaluationResults.get(block.id) ?? null,
        // link direto do canal no Discord (interação e revisão guiada com canal criado)
        discord_url: discordUrl,
        // bloco do Discord sem canal (o professor trocou ou desvinculou o servidor): o aluno vê um aviso no lugar do botão
        discord_unavailable: isDiscordBlock(block) && !discordUrl,
      };
    });

    res.json({ ...unit, blocks: blocksWithStatus, preview });
  } catch {
    res.status(500).json({ error: 'Failed to fetch unit' });
  }
});

router.get('/discord-membership/:courseId', async (req: Request, res: Response) => {
  const studentId = (req as AuthRequest).user!.id;
  try {
    const user = await prisma.usuario.findUnique({
      where: { id: studentId },
      select: { discord_id: true },
    });
    if (!user?.discord_id) return res.json({ inServer: false, reason: 'no_discord_id' });

    const server = await prisma.servidorDiscord.findUnique({
      where: { course_id: req.params.courseId },
      select: { discord_guild_id: true, is_active: true, discord_invite_url: true },
    });
    if (!server?.is_active) return res.json({ inServer: false, reason: 'no_server' });

    try {
      const guild = await discordClient.guilds.fetch(server.discord_guild_id);
      await guild.members.fetch(user.discord_id);
      return res.json({ inServer: true });
    } catch {
      return res.json({ inServer: false, invite_url: server.discord_invite_url });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message ?? 'Failed to check membership' });
  }
});

// O estudante sai do curso: a matrícula fica como "left" (o progresso é guardado) e ele volta pelo mesmo código de convite.
// Quem foi removido pelo professor ("removed") não sai nem volta por aqui: só o professor restaura.
router.post('/courses/:id/leave', async (req: Request, res: Response) => {
  const studentId = (req as AuthRequest).user!.id;
  const courseId = req.params.id as string;
  try {
    if (await isCourseTeacher(prisma, courseId, studentId)) {
      return res.status(403).json({ code: 'own_course', error: 'Você é o professor deste curso.' });
    }
    const key = { course_id_student_id: { course_id: courseId, student_id: studentId } };
    const enrollment = await prisma.matricula.findUnique({ where: key });
    if (!enrollment) return res.status(404).json({ code: 'not_enrolled', error: 'Você não faz parte deste curso.' });
    if (enrollment.status === 'removed') {
      return res.status(403).json({ code: 'removed', error: 'O professor removeu você deste curso. Fale com ele para voltar.' });
    }
    if (enrollment.status === 'active') await prisma.matricula.update({ where: key, data: { status: 'left' } });

    // tira também o acesso aos canais do Discord (melhor esforço, não atrasa a resposta)
    revokeStudentDiscordAccess(prisma, courseId, studentId, { isReady: isBotReady, removeOverwrite: removeMemberOverwrite })
      .catch((err) => console.warn('[leave] revogar acesso falhou:', err?.message ?? err));

    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to leave course' });
  }
});

router.post('/discord-leave/:courseId', async (req: Request, res: Response) => {
  const studentId = (req as AuthRequest).user!.id;
  try {
    const user = await prisma.usuario.findUnique({
      where: { id: studentId },
      select: { discord_id: true },
    });
    if (!user?.discord_id) return res.status(400).json({ error: 'No Discord account linked' });

    const server = await prisma.servidorDiscord.findUnique({
      where: { course_id: req.params.courseId },
      select: { discord_guild_id: true },
    });
    if (!server) return res.status(404).json({ error: 'No server linked' });

    try {
      const guild = await discordClient.guilds.fetch(server.discord_guild_id);
      const member = await guild.members.fetch(user.discord_id);
      await member.kick('Student left course server via platform');
    } catch {
      // member may have already left
    }

    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message ?? 'Failed to leave server' });
  }
});

router.post('/units/:id/sync-discord', async (req: Request, res: Response) => {
  const studentId = (req as AuthRequest).user!.id;
  try {
    await syncUnitDiscordAccess(req.params.id as string, studentId);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: 'Sync failed', detail: err?.message });
  }
});

router.post('/blocks/:id/complete', async (req: Request, res: Response) => {
  const studentId = (req as AuthRequest).user!.id;
  try {
    const block = await assertBlockAccess(prisma, req.params.id as string, studentId);

    await prisma.progressoBloco.upsert({
      where: { block_id_student_id: { block_id: block.id, student_id: studentId } },
      update: { is_completed: true, status: 'completed', completed_at: new Date() },
      create: {
        block_id: block.id, student_id: studentId,
        status: 'completed', is_completed: true,
        started_at: new Date(), completed_at: new Date(),
      },
    });

    await recalculateEvaluationBlocks(prisma, block.unit_id, studentId);

    syncUnitDiscordAccess(block.unit_id, studentId).catch(() => {});
    syncCourseCategoryAccess(block.unit_id, studentId).catch(() => {});

    res.json({ ok: true });
  } catch (err: any) {
    if (err instanceof AccessError) return res.status(err.status).json({ code: err.code, error: err.message });
    res.status(500).json({ error: 'Failed to complete block' });
  }
});

// Carrega o bloco com quiz; para consolidação por quiz cria a atividade na primeira vez (como antes).
async function loadQuizBlock(blockId: string) {
  const block = await prisma.bloco.findUnique({
    where: { id: blockId },
    include: {
      activity: { include: { quiz: { include: { questions: { include: { options: true } } } } } },
    },
  });
  if (!block) return null;

  if (!block.activity && block.block_type === 'consolidation') {
    const cfg = block.config_json as Record<string, unknown> | null;
    const consolidationType = (cfg?.consolidationType as string) ?? 'quiz';
    const quizId = cfg?.quizId as string | undefined;
    if (consolidationType === 'quiz' && quizId) {
      const data = {
        activity_type: 'quiz',
        quiz_id: quizId,
        max_attempts: cfg?.maxAttempts ? Number(cfg.maxAttempts) : null,
        time_limit_minutes: cfg?.timeLimit ? Number(cfg.timeLimit) : null,
        passing_score: cfg?.passingScore ? Number(cfg.passingScore) : null,
        description: null,
      };
      await prisma.blocoAtividade.upsert({ where: { block_id: block.id }, update: data, create: { block_id: block.id, ...data } });
      const reloaded = await prisma.bloco.findUnique({
        where: { id: block.id },
        include: { activity: { include: { quiz: { include: { questions: { include: { options: true } } } } } } },
      });
      if (reloaded) (block as any).activity = reloaded.activity;
    }
  }
  return block;
}

// Início (ou retomada) da tentativa: o servidor guarda o início e calcula o prazo
router.post('/blocks/:id/attempt', async (req: Request, res: Response) => {
  const studentId = (req as AuthRequest).user!.id;
  try {
    await assertBlockAccess(prisma, req.params.id as string, studentId);
    const block = await loadQuizBlock(req.params.id as string);
    if (!block) return res.status(404).json({ error: 'Block not found' });
    if (!block.activity?.quiz) return res.status(400).json({ error: 'No quiz on this block' });

    res.json(await startOrResumeAttempt(prisma, block, studentId));
  } catch (err: any) {
    if (err instanceof AccessError || err instanceof AttemptError) {
      return res.status(err.status).json({ code: err.code, error: err.message });
    }
    console.error(err);
    res.status(500).json({ error: 'Failed to start attempt' });
  }
});

router.post('/blocks/:id/quiz', async (req: Request, res: Response) => {
  const studentId = (req as AuthRequest).user!.id;
  const { answers } = req.body as { answers: { question_id: string; option_id: string }[] };

  try {
    await assertBlockAccess(prisma, req.params.id as string, studentId);
    const block = await loadQuizBlock(req.params.id as string);
    if (!block) return res.status(404).json({ error: 'Block not found' });

    if (!block.activity?.quiz) return res.status(400).json({ error: 'No quiz on this block' });

    const activityBlock = block.activity;
    const quiz = activityBlock.quiz!;

    const attemptCount = await prisma.submissao.count({
      where: { activity_block_id: activityBlock.id, student_id: studentId },
    });
    const maxAttempts = activityBlock.max_attempts ?? 9999;
    if (attemptCount >= maxAttempts) {
      return res.status(400).json({ error: 'Máximo de tentativas atingido' });
    }

    // quiz com tempo limite: o prazo vale no servidor, não no relógio do navegador
    const now = new Date();
    const limit = timeLimitMinutes(block);
    let openAttempt: Awaited<ReturnType<typeof findOpenAttempt>> = null;
    if (limit) {
      openAttempt = await findOpenAttempt(prisma, block.id, studentId);
      if (!openAttempt) {
        return res.status(409).json({ code: 'attempt_required', error: 'Inicie a tentativa antes de enviar as respostas' });
      }
      if (isPastDeadline(openAttempt.deadline_at, now)) {
        const attemptNumber = await expireAttempt(prisma, openAttempt, block, studentId);
        return res.status(409).json({ code: 'time_expired', error: 'O tempo acabou antes do envio. A tentativa foi encerrada com nota zero.', attempt_number: attemptNumber });
      }
    }

    const totalScore = quiz.questions.reduce((sum, q) => sum + Number(q.score), 0);
    let earnedScore = 0;

    // só vale resposta de questão deste quiz, com alternativa dessa questão, uma por questão
    const seen = new Set<string>();
    const responses = (Array.isArray(answers) ? answers : []).flatMap(({ question_id, option_id }) => {
      const question = quiz.questions.find(q => q.id === question_id);
      const option = question?.options.find(o => o.id === option_id);
      if (!question || !option || seen.has(question.id)) return [];
      seen.add(question.id);
      const correct = option.is_correct;
      if (correct) earnedScore += Number(question.score);
      return [{
        question_id: question.id,
        selected_option_id: option.id,
        is_correct: correct,
        score_obtained: correct ? Number(question.score) : 0,
        sequence_order: question.sequence_order,
      }];
    });
    const blankQuestions = quiz.questions.length - responses.length;

    const scorePercent = totalScore > 0 ? (earnedScore / totalScore) * 100 : 0;
    const passingScore = Number(activityBlock.passing_score ?? 0);
    const passed = passingScore > 0 ? scorePercent >= passingScore : true;

    await prisma.submissao.create({
      data: {
        activity_block_id: activityBlock.id,
        student_id: studentId,
        attempt_number: attemptCount + 1,
        score: earnedScore,
        is_approved: passed,
        quiz_responses: { create: responses },
      },
    });

    await prisma.progressoBloco.upsert({
      where: { block_id_student_id: { block_id: block.id, student_id: studentId } },
      update: {
        is_completed: passed,
        is_approved: passed,
        status: passed ? 'completed' : 'in_progress',
        ...(passed ? { completed_at: new Date() } : {}),
      },
      create: {
        block_id: block.id, student_id: studentId,
        status: passed ? 'completed' : 'in_progress',
        is_completed: passed, is_approved: passed,
        started_at: new Date(),
        ...(passed ? { completed_at: new Date() } : {}),
      },
    });

    if (openAttempt) {
      await prisma.tentativaQuiz.update({ where: { id: openAttempt.id }, data: { status: 'submitted', finished_at: new Date() } });
    }

    if (passed) await recalculateEvaluationBlocks(prisma, block.unit_id, studentId);

    if (passed) {
      syncUnitDiscordAccess(block.unit_id, studentId).catch(() => {});
      syncCourseCategoryAccess(block.unit_id, studentId).catch(() => {});
    }

    res.json({
      score: earnedScore,
      blank_questions: blankQuestions,
      total_score: totalScore,
      score_percent: Math.round(scorePercent),
      passed,
      attempt_number: attemptCount + 1,
      max_attempts: maxAttempts,
      responses: responses.map(r => ({ question_id: r.question_id, is_correct: r.is_correct })),
    });
  } catch (err: any) {
    if (err instanceof AccessError) return res.status(err.status).json({ code: err.code, error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Failed to submit quiz' });
  }
});

router.post('/blocks/:id/assignment', async (req: Request, res: Response) => {
  const studentId = (req as AuthRequest).user!.id;
  const { file_url, text_content, link_url, submission_type } = req.body as {
    file_url?: string;
    text_content?: string;
    link_url?: string;
    submission_type: string;
  };

  try {
    await assertBlockAccess(prisma, req.params.id as string, studentId);
    const contentError = validateSubmissionContent({ file_url, text_content, link_url });
    if (contentError) return res.status(400).json({ code: 'empty_submission', error: contentError });

    const block = await prisma.bloco.findUnique({
      where: { id: req.params.id },
      include: { activity: true },
    });
    if (!block) return res.status(404).json({ error: 'Block not found' });
    if (!block.activity) return res.status(400).json({ error: 'No activity on this block' });

    const activityBlock = block.activity;

    const attemptCount = await prisma.submissao.count({
      where: { activity_block_id: activityBlock.id, student_id: studentId },
    });

    await prisma.submissao.create({
      data: {
        activity_block_id: activityBlock.id,
        student_id: studentId,
        attempt_number: attemptCount + 1,
        submission_data: { file_url, text_content, link_url, submission_type },
      },
    });

    await prisma.progressoBloco.upsert({
      where: { block_id_student_id: { block_id: block.id, student_id: studentId } },
      update: { is_completed: true, status: 'completed', completed_at: new Date() },
      create: {
        block_id: block.id, student_id: studentId,
        status: 'completed', is_completed: true,
        started_at: new Date(), completed_at: new Date(),
      },
    });

    await recalculateEvaluationBlocks(prisma, block.unit_id, studentId);

    syncUnitDiscordAccess(block.unit_id, studentId).catch(() => {});
    syncCourseCategoryAccess(block.unit_id, studentId).catch(() => {});

    res.json({ ok: true, attempt_number: attemptCount + 1 });
  } catch (err: any) {
    if (err instanceof AccessError) return res.status(err.status).json({ code: err.code, error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Failed to submit assignment' });
  }
});

export default router;
