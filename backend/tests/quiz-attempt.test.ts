/**
 * Testes do tempo de quiz/exame guardado no servidor (início, prazo, envio fora do prazo, respostas inválidas).
 * Banco: o de teste (ver tests/auth.test.ts).
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { PrismaClient } from '@prisma/client';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:dev@localhost:5432/eduhub_test';
if (!/_test(\?|$)/.test(TEST_DB)) throw new Error('TEST_DATABASE_URL deve apontar para um banco que termine em _test');
process.env.DATABASE_URL = TEST_DB;
process.env.JWT_SECRET = 'test-secret';

describe('tentativas de quiz', () => {
  let server: Server;
  let base: string;
  let prisma: PrismaClient;
  let jwt: typeof import('jsonwebtoken');
  let studentId: string;
  let blockId: string;
  let activityId: string;
  let q1: { id: string; right: string; wrong: string };
  let q2: { id: string; right: string; wrong: string };

  const tok = (id: string) => jwt.sign({ id, role: 'student', profile_completed: true }, process.env.JWT_SECRET!);
  const call = (method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok(studentId)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as any;
  const start = () => call('POST', `/api/student/blocks/${blockId}/attempt`);
  const submit = (answers: unknown) => call('POST', `/api/student/blocks/${blockId}/quiz`, { answers });
  const fullAnswers = () => [{ question_id: q1.id, option_id: q1.right }, { question_id: q2.id, option_id: q2.wrong }];

  const mkQuestion = async (quizId: string, order: number) => {
    const q = await prisma.questaoQuestionario.create({ data: { quiz_id: quizId, statement: `Q${order}`, sequence_order: order, score: 5 } });
    const right = await prisma.opcaoQuestionario.create({ data: { question_id: q.id, option_text: 'certa', is_correct: true, sequence_order: 1 } });
    const wrong = await prisma.opcaoQuestionario.create({ data: { question_id: q.id, option_text: 'errada', is_correct: false, sequence_order: 2 } });
    return { id: q.id, right: right.id, wrong: wrong.id };
  };

  const setup = async (activity: Record<string, unknown>) => {
    const teacher = await prisma.usuario.create({ data: { name: 'Prof', email: 'prof@mail.test', role: 'teacher', profile_completed: true } });
    studentId = (await prisma.usuario.create({ data: { name: 'Aluno', email: 'aluno@mail.test', role: 'student', profile_completed: true } })).id;
    const course = await prisma.curso.create({ data: { teacher_id: teacher.id, title: 'Curso' } });
    await prisma.matricula.create({ data: { course_id: course.id, student_id: studentId } });
    const unit = await prisma.unidade.create({ data: { course_id: course.id, title: 'Aula', sequence_order: 1, is_published: true, status: 'published' } });
    const quiz = await prisma.questionario.create({ data: { title: 'Quiz', created_by: teacher.id } });
    q1 = await mkQuestion(quiz.id, 1);
    q2 = await mkQuestion(quiz.id, 2);
    const block = await prisma.bloco.create({ data: { unit_id: unit.id, title: 'Exame', block_type: 'exam', sequence_order: 1 } });
    blockId = block.id;
    activityId = (await prisma.blocoAtividade.create({ data: { block_id: block.id, activity_type: 'quiz', quiz_id: quiz.id, ...activity } })).id;
  };

  before(async () => {
    const express = (await import('express')).default;
    jwt = (await import('jsonwebtoken')).default;
    prisma = (await import('../src/lib/prisma')).prisma;
    const router = (await import('../src/routes/student')).default;
    const app = express();
    app.use(express.json());
    app.use('/api/student', router);
    await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await prisma.curso.deleteMany();
    await prisma.questionario.deleteMany();
    await prisma.usuario.deleteMany();
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.curso.deleteMany();
    await prisma.questionario.deleteMany();
    await prisma.usuario.deleteMany();
  });

  describe('quiz com tempo limite', () => {
    beforeEach(() => setup({ time_limit_minutes: 10, max_attempts: 2 }));

    it('abre a tentativa com o prazo calculado no servidor e retoma a mesma ao chamar de novo', async () => {
      const first = await json(await start());
      const deadline = new Date(first.deadline_at).getTime();
      const startedAt = new Date(first.started_at).getTime();
      assert.equal(deadline - startedAt, 10 * 60000);
      assert.ok(first.server_now);
      assert.equal(first.time_limit_minutes, 10);

      const again = await json(await start());
      assert.equal(again.attempt_id, first.attempt_id);
      assert.equal(again.deadline_at, first.deadline_at);
      assert.equal(await prisma.tentativaQuiz.count(), 1);
    });

    it('não aceita envio sem tentativa aberta', async () => {
      const res = await submit(fullAnswers());
      assert.equal(res.status, 409);
      assert.equal((await json(res)).code, 'attempt_required');
      assert.equal(await prisma.submissao.count(), 0);
    });

    it('envio dentro do prazo grava a nota, informa as questões em branco e fecha a tentativa', async () => {
      await start();
      const res = await submit([{ question_id: q1.id, option_id: q1.right }]);
      assert.equal(res.status, 200);
      const body = await json(res);
      assert.equal(body.score, 5);
      assert.equal(body.blank_questions, 1);
      assert.equal((await prisma.tentativaQuiz.findFirst())?.status, 'submitted');
      assert.equal(await prisma.submissao.count(), 1);
    });

    it('envio depois do prazo (com a folga) é recusado e a tentativa fecha com nota zero', async () => {
      await start();
      await prisma.tentativaQuiz.updateMany({ data: { deadline_at: new Date(Date.now() - 5 * 60000) } });
      const res = await submit(fullAnswers());
      assert.equal(res.status, 409);
      const body = await json(res);
      assert.equal(body.code, 'time_expired');
      assert.equal(body.attempt_number, 1);
      const sub = await prisma.submissao.findFirst();
      assert.equal(Number(sub?.score), 0);
      assert.equal(sub?.is_late, true);
      assert.equal((await prisma.tentativaQuiz.findFirst())?.status, 'expired');
      assert.notEqual((await prisma.progressoBloco.findFirst())?.is_completed, true);
    });

    it('a folga de 30 segundos deixa passar o envio automático do navegador', async () => {
      await start();
      await prisma.tentativaQuiz.updateMany({ data: { deadline_at: new Date(Date.now() - 10 * 1000) } });
      assert.equal((await submit(fullAnswers())).status, 200);
    });

    it('tentativa abandonada depois do prazo conta como usada ao reabrir', async () => {
      await start();
      await prisma.tentativaQuiz.updateMany({ data: { deadline_at: new Date(Date.now() - 5 * 60000) } });
      const second = await json(await start()); // expira a antiga (tentativa 1 usada) e abre uma nova
      assert.ok(second.attempt_id);
      assert.equal(await prisma.submissao.count(), 1);
      assert.equal(await prisma.tentativaQuiz.count({ where: { status: 'expired' } }), 1);
      assert.equal(await prisma.tentativaQuiz.count({ where: { status: 'open' } }), 1);
    });

    it('respeita o máximo de tentativas', async () => {
      for (let i = 0; i < 2; i++) {
        await start();
        assert.equal((await submit(fullAnswers())).status, 200);
      }
      const res = await start();
      assert.equal(res.status, 409);
      assert.equal((await json(res)).code, 'no_attempts_left');
    });

    it('ignora respostas de questões ou alternativas que não pertencem ao quiz', async () => {
      await start();
      const res = await submit([
        { question_id: 'nao-existe', option_id: 'x' },
        { question_id: q1.id, option_id: q2.right }, // alternativa de outra questão
        { question_id: q2.id, option_id: q2.right },
        { question_id: q2.id, option_id: q2.wrong }, // repetida: vale só a primeira
      ]);
      assert.equal(res.status, 200);
      const body = await json(res);
      assert.equal(body.score, 5);
      assert.equal(body.blank_questions, 1);
      assert.equal(await prisma.respostaQuestionario.count(), 1);
    });

    it('não abre tentativa em aula travada ou sem matrícula', async () => {
      await prisma.matricula.deleteMany();
      assert.equal((await start()).status, 403);
    });
  });

  describe('quiz sem tempo limite', () => {
    beforeEach(() => setup({}));

    it('continua enviando sem abrir tentativa', async () => {
      const res = await submit(fullAnswers());
      assert.equal(res.status, 200);
      assert.equal(await prisma.tentativaQuiz.count(), 0);
    });

    it('abrir tentativa não define prazo', async () => {
      const info = await json(await start());
      assert.equal(info.deadline_at, null);
      assert.equal(info.time_limit_minutes, null);
    });
  });
});
