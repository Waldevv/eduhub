import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AuthRequest } from './auth';

/**
 * Permissões por dono: só o professor do curso mexe no curso, nas aulas e nos blocos, e só quem criou o quiz mexe nele.
 * Cada fábrica devolve um middleware que responde 404 (não existe) ou 403 (é de outro) antes do handler rodar.
 */

type Finder = (id: string) => Promise<{ owner: string | null } | null>;

const byCourse: Finder = async (id) => {
  const c = await prisma.curso.findUnique({ where: { id }, select: { teacher_id: true } });
  return c ? { owner: c.teacher_id } : null;
};
const byUnit: Finder = async (id) => {
  const u = await prisma.unidade.findUnique({ where: { id }, select: { course: { select: { teacher_id: true } } } });
  return u ? { owner: u.course.teacher_id } : null;
};
const byBlock: Finder = async (id) => {
  const b = await prisma.bloco.findUnique({ where: { id }, select: { unit: { select: { course: { select: { teacher_id: true } } } } } });
  return b ? { owner: b.unit.course.teacher_id } : null;
};
const byQuiz: Finder = async (id) => {
  const q = await prisma.questionario.findUnique({ where: { id }, select: { created_by: true } });
  return q ? { owner: q.created_by } : null;
};
const byQuestion: Finder = async (id) => {
  const q = await prisma.questaoQuestionario.findUnique({ where: { id }, select: { quiz: { select: { created_by: true } } } });
  return q ? { owner: q.quiz.created_by } : null;
};
const byOption: Finder = async (id) => {
  const o = await prisma.opcaoQuestionario.findUnique({ where: { id }, select: { question: { select: { quiz: { select: { created_by: true } } } } } });
  return o ? { owner: o.question.quiz.created_by } : null;
};

export interface GuardOptions {
  /** de onde vem o id: parâmetro da rota (padrão) ou campo do corpo */
  from?: 'params' | 'body';
  /** recurso que não existe segue adiante (ex.: excluir de novo algo já excluído) */
  missingOk?: boolean;
}

function guard(find: Finder, key: string, options: GuardOptions = {}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const raw = options.from === 'body' ? (req.body ?? {})[key] : req.params[key];
      if (typeof raw !== 'string' || !raw) return res.status(400).json({ error: `${key} é obrigatório` });
      const found = await find(raw);
      if (!found) return options.missingOk ? next() : res.status(404).json({ error: 'Not found' });
      if (found.owner !== (req as AuthRequest).user?.id) return res.status(403).json({ error: 'Forbidden' });
      next();
    } catch (err) {
      console.error('[ownership]', err);
      res.status(500).json({ error: 'Failed to check permission' });
    }
  };
}

export const ownsCourse = (key = 'courseId', o?: GuardOptions) => guard(byCourse, key, o);
export const ownsUnit = (key = 'unitId', o?: GuardOptions) => guard(byUnit, key, o);
export const ownsBlock = (key = 'id', o?: GuardOptions) => guard(byBlock, key, o);
export const ownsQuiz = (key = 'id', o?: GuardOptions) => guard(byQuiz, key, o);
export const ownsQuestion = (key = 'id', o?: GuardOptions) => guard(byQuestion, key, o);
export const ownsOption = (key = 'id', o?: GuardOptions) => guard(byOption, key, o);

/** Só professores (usado em rotas que consultam o Discord sem estarem presas a um curso). */
export function requireTeacher(req: Request, res: Response, next: NextFunction) {
  if ((req as AuthRequest).user?.role !== 'teacher') return res.status(403).json({ error: 'Forbidden' });
  next();
}

/** Garante que todos os ids da lista de reordenação pertencem ao professor logado. */
export function ownsAll(kind: 'unit' | 'block', pick: (req: Request) => unknown) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const items = pick(req);
      if (!Array.isArray(items)) return res.status(400).json({ error: 'Lista inválida' });
      const ids = [...new Set(items.map((i: any) => i?.id).filter((id: unknown): id is string => typeof id === 'string'))];
      if (ids.length !== items.length) return res.status(400).json({ error: 'Lista inválida' });
      const userId = (req as AuthRequest).user?.id;
      const owned = kind === 'unit'
        ? await prisma.unidade.count({ where: { id: { in: ids }, course: { teacher_id: userId } } })
        : await prisma.bloco.count({ where: { id: { in: ids }, unit: { course: { teacher_id: userId } } } });
      if (owned !== ids.length) return res.status(403).json({ error: 'Forbidden' });
      next();
    } catch (err) {
      console.error('[ownership]', err);
      res.status(500).json({ error: 'Failed to check permission' });
    }
  };
}
