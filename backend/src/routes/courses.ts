import { Router, Request, Response } from 'express';
import { randomInt } from 'node:crypto';
import { prisma } from '../lib/prisma';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { syncUnitDiscordAccess, syncCourseCategoryAccess, isBotReady, removeMemberOverwrite } from '../lib/discord-bot';
import { revokeStudentDiscordAccess } from '../lib/discord-access';

const router = Router();

// Convite encerrado: curso arquivado ou com a data de fim já passada (vale até o fim do dia)
function inviteExpired(course: { status: string; end_date: Date | null }): boolean {
  if (course.status === 'archived') return true;
  if (!course.end_date) return false;
  const endOfDay = new Date(course.end_date);
  endOfDay.setHours(23, 59, 59, 999);
  return endOfDay.getTime() < Date.now();
}

// o código de convite dá acesso ao curso: usa gerador criptográfico (não Math.random)
const INVITE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function generateInviteCode(): string {
  return Array.from({ length: 6 }, () => INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)]).join('');
}

router.get('/join/:code', async (req: Request, res: Response) => {
  try {
    const course = await prisma.curso.findUnique({
      where: { invite_code: req.params.code.toUpperCase() },
      include: {
        teacher: { select: { id: true, name: true, avatar: true } },
        _count: { select: { enrollments: true } },
      },
    });
    if (!course) return res.status(404).json({ code: 'invalid', error: 'Código de convite inválido' });
    if (inviteExpired(course)) return res.status(410).json({ code: 'expired', error: 'Este convite expirou' });
    res.json({
      id: course.id,
      title: course.title,
      description: course.description,
      category: course.category,
      objectives: course.objectives,
      start_date: course.start_date,
      end_date: course.end_date,
      status: course.status,
      invite_code: course.invite_code,
      teacher: course.teacher,
      enrollments: course._count.enrollments,
    });
  } catch {
    res.status(500).json({ error: 'Falha ao buscar curso' });
  }
});

router.post('/join/:code', authMiddleware, async (req: Request, res: Response) => {
  const studentId = (req as AuthRequest).user!.id;
  try {
    const course = await prisma.curso.findUnique({
      where: { invite_code: req.params.code.toUpperCase() },
    });
    if (!course) return res.status(404).json({ code: 'invalid', error: 'Código de convite inválido' });
    if (inviteExpired(course)) return res.status(410).json({ code: 'expired', error: 'Este convite expirou' });
    if (course.teacher_id === studentId) {
      return res.status(403).json({ code: 'own_course', error: 'Você é o professor deste curso' });
    }

    const existing = await prisma.matricula.findUnique({
      where: { course_id_student_id: { course_id: course.id, student_id: studentId } },
    });
    if (existing && existing.status === 'active') {
      return res.status(409).json({ code: 'already_enrolled', error: 'Você já faz parte deste curso', course_id: course.id });
    }
    // quem o professor removeu só volta se o professor restaurar; o convite não reabre a matrícula
    if (existing && existing.status === 'removed') {
      return res.status(403).json({ code: 'removed', error: 'O professor removeu você deste curso. Fale com ele para voltar.' });
    }

    const enrollment = await prisma.matricula.upsert({
      where: { course_id_student_id: { course_id: course.id, student_id: studentId } },
      update: { status: 'active' },
      create: { course_id: course.id, student_id: studentId },
    });

    prisma.unidade.findMany({ where: { course_id: course.id, is_published: true }, select: { id: true } })
      .then((units) => {
        units.forEach((u) => syncUnitDiscordAccess(u.id, studentId).catch(() => {}));
        if (units.length > 0) syncCourseCategoryAccess(units[0].id, studentId).catch(() => {});
      })
      .catch(() => {});

    res.json({ ok: true, enrollment, course_id: course.id });
  } catch {
    res.status(500).json({ error: 'Falha ao entrar no curso' });
  }
});

router.get('/', authMiddleware, async (req: Request, res: Response) => {
  try {
    const courses = await prisma.curso.findMany({
      where: { teacher_id: (req as AuthRequest).user!.id },
      include: { _count: { select: { units: true, enrollments: true } } },
      orderBy: { created_at: 'desc' },
    });
    res.json(courses);
  } catch {
    res.status(500).json({ error: 'Failed to fetch courses' });
  }
});

router.get('/:id', authMiddleware, async (req: Request, res: Response) => {
  try {
    const course = await prisma.curso.findUnique({
      where: { id: req.params.id },
      include: {
        units: { orderBy: { sequence_order: 'asc' } },
        _count: { select: { enrollments: true } },
      },
    });
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacher_id !== (req as AuthRequest).user!.id) return res.status(403).json({ error: 'Forbidden' });
    res.json(course);
  } catch {
    res.status(500).json({ error: 'Failed to fetch course' });
  }
});

router.post('/', authMiddleware, async (req: Request, res: Response) => {
  const { title, description, category, objectives, start_date, end_date } = req.body;
  const teacher_id = (req as AuthRequest).user!.id;
  try {
    let invite_code = generateInviteCode();
    while (await prisma.curso.findUnique({ where: { invite_code } })) {
      invite_code = generateInviteCode();
    }
    const course = await prisma.curso.create({
      data: {
        title, description, category, objectives, teacher_id, invite_code,
        start_date: start_date ? new Date(start_date) : null,
        end_date: end_date ? new Date(end_date) : null,
      },
    });
    res.status(201).json(course);
  } catch {
    res.status(500).json({ error: 'Failed to create course' });
  }
});

router.patch('/:id', authMiddleware, async (req: Request, res: Response) => {
  const { title, description, category, objectives, start_date, end_date, status } = req.body;
  try {
    const existing = await prisma.curso.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Course not found' });
    if (existing.teacher_id !== (req as AuthRequest).user!.id) return res.status(403).json({ error: 'Forbidden' });

    const course = await prisma.curso.update({
      where: { id: req.params.id },
      data: {
        title, description, category, objectives, status,
        start_date: start_date ? new Date(start_date) : undefined,
        end_date: end_date !== undefined ? (end_date ? new Date(end_date) : null) : undefined,
      },
    });
    res.json(course);
  } catch {
    res.status(500).json({ error: 'Failed to update course' });
  }
});

router.delete('/:id', authMiddleware, async (req: Request, res: Response) => {
  try {
    const existing = await prisma.curso.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Course not found' });
    if (existing.teacher_id !== (req as AuthRequest).user!.id) return res.status(403).json({ error: 'Forbidden' });

    await prisma.curso.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch {
    res.status(500).json({ error: 'Failed to delete course' });
  }
});


/** Curso do professor logado: devolve o curso ou responde 404/403. */
async function ownCourse(req: Request, res: Response) {
  const course = await prisma.curso.findUnique({ where: { id: req.params.id as string } });
  if (!course) { res.status(404).json({ error: 'Course not found' }); return null; }
  if (course.teacher_id !== (req as AuthRequest).user!.id) { res.status(403).json({ error: 'Forbidden' }); return null; }
  return course;
}

// Estudantes removidos do curso (o progresso fica guardado para o caso de o professor restaurar)
router.get('/:id/students/removed', authMiddleware, async (req: Request, res: Response) => {
  try {
    const course = await ownCourse(req, res);
    if (!course) return;
    const removed = await prisma.matricula.findMany({
      where: { course_id: course.id, status: 'removed' },
      include: { student: { select: { id: true, name: true, email: true } } },
      orderBy: { student: { name: 'asc' } },
    });
    res.json(removed.map((m) => m.student));
  } catch {
    res.status(500).json({ error: 'Failed to list removed students' });
  }
});

router.delete('/:id/students/:studentId', authMiddleware, async (req: Request, res: Response) => {
  try {
    const course = await ownCourse(req, res);
    if (!course) return;
    const key = { course_id_student_id: { course_id: course.id, student_id: req.params.studentId as string } };
    const enrollment = await prisma.matricula.findUnique({ where: key });
    if (!enrollment) return res.status(404).json({ error: 'Student not enrolled in this course' });
    if (enrollment.status !== 'removed') await prisma.matricula.update({ where: key, data: { status: 'removed' } });

    // tira também o acesso aos canais do Discord (melhor esforço, não atrasa a resposta)
    revokeStudentDiscordAccess(prisma, course.id, enrollment.student_id, { isReady: isBotReady, removeOverwrite: removeMemberOverwrite })
      .catch((err) => console.warn('[revoke] falhou:', err?.message ?? err));

    res.status(204).send();
  } catch {
    res.status(500).json({ error: 'Failed to remove student' });
  }
});

router.post('/:id/students/:studentId/restore', authMiddleware, async (req: Request, res: Response) => {
  try {
    const course = await ownCourse(req, res);
    if (!course) return;
    const studentId = req.params.studentId as string;
    const key = { course_id_student_id: { course_id: course.id, student_id: studentId } };
    const enrollment = await prisma.matricula.findUnique({ where: key });
    if (!enrollment) return res.status(404).json({ error: 'Student not enrolled in this course' });
    await prisma.matricula.update({ where: key, data: { status: 'active' } });

    prisma.unidade.findMany({ where: { course_id: course.id, is_published: true }, select: { id: true } })
      .then((units) => {
        units.forEach((u) => syncUnitDiscordAccess(u.id, studentId).catch(() => {}));
        if (units.length > 0) syncCourseCategoryAccess(units[0].id, studentId).catch(() => {});
      })
      .catch(() => {});

    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to restore student' });
  }
});

// Novo código de convite: o antigo deixa de funcionar
router.post('/:id/invite/regenerate', authMiddleware, async (req: Request, res: Response) => {
  try {
    const course = await ownCourse(req, res);
    if (!course) return;
    let invite_code = generateInviteCode();
    while (await prisma.curso.findUnique({ where: { invite_code } })) invite_code = generateInviteCode();
    await prisma.curso.update({ where: { id: course.id }, data: { invite_code } });
    res.json({ invite_code });
  } catch {
    res.status(500).json({ error: 'Failed to regenerate invite code' });
  }
});

export default router;
