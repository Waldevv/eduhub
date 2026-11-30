/**
 * Permissões por dono: um professor (ou estudante) não lê nem altera curso, aulas, blocos, quizzes e servidor
 * Discord de outro professor. Banco: o de teste (ver tests/auth.test.ts).
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { PrismaClient } from '@prisma/client';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:dev@localhost:5432/eduhub_test';
if (!/_test(\?|$)/.test(TEST_DB)) throw new Error('TEST_DATABASE_URL deve apontar para um banco que termine em _test');
process.env.DATABASE_URL = TEST_DB;
process.env.JWT_SECRET = 'test-secret';

describe('permissões por dono', () => {
  let server: Server;
  let base: string;
  let prisma: PrismaClient;
  let jwt: typeof import('jsonwebtoken');
  let owner: string;
  let intruder: string;
  let student: string;
  let ids: { course: string; unit: string; block: string; quiz: string; question: string; option: string };

  const tok = (id: string, role: string) => jwt.sign({ id, role, profile_completed: true }, process.env.JWT_SECRET!);
  const as = (who: string, role = 'teacher') => (method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok(who, role)}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  before(async () => {
    const express = (await import('express')).default;
    jwt = (await import('jsonwebtoken')).default;
    prisma = (await import('../src/lib/prisma')).prisma;
    const app = express();
    app.use(express.json());
    app.use('/api/units', (await import('../src/routes/units')).default);
    app.use('/api/blocks', (await import('../src/routes/blocks')).default);
    app.use('/api/quizzes', (await import('../src/routes/quizzes')).default);
    app.use('/api/discord', (await import('../src/routes/discord')).default);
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
    const mk = (name: string, role: string) => prisma.usuario.create({ data: { name, email: `${name}@mail.test`, role, profile_completed: true } });
    owner = (await mk('dono', 'teacher')).id;
    intruder = (await mk('intruso', 'teacher')).id;
    student = (await mk('aluno', 'student')).id;
    const course = await prisma.curso.create({ data: { teacher_id: owner, title: 'Curso' } });
    const unit = await prisma.unidade.create({ data: { course_id: course.id, title: 'Aula', sequence_order: 1 } });
    const block = await prisma.bloco.create({ data: { unit_id: unit.id, title: 'Bloco', block_type: 'content', sequence_order: 1 } });
    const quiz = await prisma.questionario.create({ data: { title: 'Quiz', created_by: owner } });
    const question = await prisma.questaoQuestionario.create({ data: { quiz_id: quiz.id, statement: 'Q', sequence_order: 1, score: 1 } });
    const option = await prisma.opcaoQuestionario.create({ data: { question_id: question.id, option_text: 'a', is_correct: true, sequence_order: 1 } });
    ids = { course: course.id, unit: unit.id, block: block.id, quiz: quiz.id, question: question.id, option: option.id };
  });

  it('o dono continua tendo acesso', async () => {
    const call = as(owner);
    assert.equal((await call('GET', `/api/units/course/${ids.course}`)).status, 200);
    assert.equal((await call('GET', `/api/units/${ids.unit}`)).status, 200);
    assert.equal((await call('PATCH', `/api/units/${ids.unit}`, { title: 'Novo' })).status, 200);
    assert.equal((await call('GET', `/api/blocks/unit/${ids.unit}`)).status, 200);
    assert.equal((await call('PATCH', `/api/blocks/${ids.block}`, { title: 'Novo' })).status, 200);
    assert.equal((await call('POST', '/api/units', { course_id: ids.course, title: 'Outra' })).status, 201);
    assert.equal((await call('POST', '/api/blocks', { unit_id: ids.unit, title: 'B2', block_type: 'content' })).status, 201);
    assert.equal((await call('GET', `/api/quizzes/${ids.quiz}`)).status, 200);
    assert.equal((await call('PATCH', `/api/quizzes/options/${ids.option}`, { is_correct: false })).status, 200);
    assert.equal((await call('GET', `/api/discord/server/${ids.course}`)).status, 404); // sem servidor vinculado, mas autorizado
  });

  for (const [label, who, role] of [['outro professor', 'intruder', 'teacher'], ['estudante', 'student', 'student']] as const) {
    it(`${label} não lê nem altera nada do dono`, async () => {
      const call = as(who === 'intruder' ? intruder : student, role);
      const denied: [string, string, unknown?][] = [
        ['GET', `/api/units/course/${ids.course}`],
        ['GET', `/api/units/${ids.unit}`],
        ['POST', '/api/units', { course_id: ids.course, title: 'X' }],
        ['PATCH', `/api/units/${ids.unit}`, { title: 'X' }],
        ['PUT', `/api/units/${ids.unit}/structure`, { blocks: [] }],
        ['DELETE', `/api/units/${ids.unit}`],
        ['PATCH', '/api/units/reorder', { items: [{ id: ids.unit, sequence_order: 5 }] }],
        ['GET', `/api/blocks/unit/${ids.unit}`],
        ['POST', '/api/blocks', { unit_id: ids.unit, title: 'X', block_type: 'content' }],
        ['PATCH', `/api/blocks/${ids.block}`, { title: 'X' }],
        ['DELETE', `/api/blocks/${ids.block}`],
        ['PATCH', '/api/blocks/reorder', [{ id: ids.block, sequence_order: 5 }]],
        ['GET', `/api/quizzes/${ids.quiz}`],
        ['PATCH', `/api/quizzes/${ids.quiz}`, { title: 'X' }],
        ['DELETE', `/api/quizzes/${ids.quiz}`],
        ['POST', `/api/quizzes/${ids.quiz}/questions`, { statement: 'X' }],
        ['PATCH', `/api/quizzes/questions/${ids.question}`, { statement: 'X' }],
        ['DELETE', `/api/quizzes/questions/${ids.question}`],
        ['PATCH', `/api/quizzes/${ids.quiz}/questions/reorder`, { items: [{ id: ids.question, sequence_order: 3 }] }],
        ['POST', `/api/quizzes/questions/${ids.question}/options`, { option_text: 'X' }],
        ['PATCH', `/api/quizzes/options/${ids.option}`, { is_correct: false }],
        ['DELETE', `/api/quizzes/options/${ids.option}`],
        ['GET', `/api/discord/server/${ids.course}`],
        ['DELETE', `/api/discord/server/${ids.course}`],
        ['POST', `/api/discord/server/${ids.course}/regenerate-invite`],
        ['POST', `/api/discord/server/${ids.course}/sync`],
        ['POST', '/api/discord/server', { course_id: ids.course, discord_guild_id: 'g', server_name: 'S' }],
        ['POST', `/api/discord/publish-lesson/${ids.unit}`, {}],
        ['GET', `/api/discord/publish-lesson/${ids.unit}/status`],
      ];
      for (const [method, path, body] of denied) {
        const res = await call(method, path, body);
        assert.equal(res.status, 403, `${method} ${path} devolveu ${res.status}`);
      }
      // nada mudou
      assert.equal((await prisma.unidade.findUniqueOrThrow({ where: { id: ids.unit } })).title, 'Aula');
      assert.equal(await prisma.bloco.count(), 1);
      assert.equal(await prisma.questionario.count(), 1);
      assert.equal(await prisma.opcaoQuestionario.count(), 1);
      assert.equal((await prisma.opcaoQuestionario.findFirstOrThrow()).is_correct, true);
    });
  }

  it('estudante não consulta o Discord por rotas soltas', async () => {
    const call = as(student, 'student');
    assert.equal((await call('GET', '/api/discord/bot-status/123')).status, 403);
    assert.equal((await call('GET', '/api/discord/channels/123')).status, 403);
  });

  it('o andamento da publicação só é visível ao dono e começa ocioso', async () => {
    const own = await as(owner)('GET', `/api/discord/publish-lesson/${ids.unit}/status`);
    assert.equal(own.status, 200);
    assert.deepEqual(await own.json(), { status: 'idle' });
    assert.equal((await as(intruder)('GET', `/api/discord/publish-lesson/${ids.unit}/status`)).status, 403);
    // sem servidor Discord a publicação é recusada na hora, sem iniciar nada em segundo plano
    assert.equal((await as(owner)('POST', `/api/discord/publish-lesson/${ids.unit}`, {})).status, 400);
    assert.deepEqual(await (await as(owner)('GET', `/api/discord/publish-lesson/${ids.unit}/status`)).json(), { status: 'idle' });
  });

  it('recursos que não existem respondem 404; excluir de novo continua sendo idempotente', async () => {
    const call = as(owner);
    assert.equal((await call('GET', '/api/units/nao-existe')).status, 404);
    assert.equal((await call('GET', '/api/quizzes/nao-existe')).status, 404);
    assert.equal((await call('DELETE', '/api/blocks/nao-existe')).status, 204);
    assert.equal((await call('DELETE', '/api/units/nao-existe')).status, 204);
    assert.equal((await call('POST', '/api/units', {})).status, 400);
  });

  it('reordenar com um id de outro professor misturado é recusado por inteiro', async () => {
    const otherCourse = await prisma.curso.create({ data: { teacher_id: intruder, title: 'Dele' } });
    const otherUnit = await prisma.unidade.create({ data: { course_id: otherCourse.id, title: 'Dele', sequence_order: 1 } });
    const res = await as(owner)('PATCH', '/api/units/reorder', {
      items: [{ id: ids.unit, sequence_order: 9 }, { id: otherUnit.id, sequence_order: 9 }],
    });
    assert.equal(res.status, 403);
    assert.equal((await prisma.unidade.findUniqueOrThrow({ where: { id: ids.unit } })).sequence_order, 1);

    // questão de outro quiz no meio da lista do quiz do dono
    const otherQuiz = await prisma.questionario.create({ data: { title: 'Dele', created_by: intruder } });
    const otherQuestion = await prisma.questaoQuestionario.create({ data: { quiz_id: otherQuiz.id, statement: 'Q', sequence_order: 1, score: 1 } });
    const bad = await as(owner)('PATCH', `/api/quizzes/${ids.quiz}/questions/reorder`, {
      items: [{ id: ids.question, sequence_order: 4 }, { id: otherQuestion.id, sequence_order: 4 }],
    });
    assert.equal(bad.status, 400);
    assert.equal((await prisma.questaoQuestionario.findUniqueOrThrow({ where: { id: otherQuestion.id } })).sequence_order, 1);
  });
});
