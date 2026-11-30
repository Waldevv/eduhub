/**
 * Testes de gravação da estrutura da aula em uma transação (POST /api/units/structure e PUT /api/units/:id/structure).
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

describe('estrutura da aula', () => {
  let server: Server;
  let base: string;
  let prisma: PrismaClient;
  let jwt: typeof import('jsonwebtoken');
  let teacherId: string;
  let otherTeacherId: string;
  let courseId: string;

  const tok = (id: string) => jwt.sign({ id, role: 'teacher', profile_completed: true }, process.env.JWT_SECRET!);
  const call = (method: string, path: string, body?: unknown, as = teacherId) =>
    fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok(as)}` },
      body: body ? JSON.stringify(body) : undefined,
    });

  const create = async (blocks: unknown[] = [], extra: Record<string, unknown> = {}) => {
    const res = await call('POST', '/api/units/structure', { course_id: courseId, title: 'Aula 1', description: 'D', blocks, ...extra });
    return { status: res.status, body: (await res.json()) as any };
  };

  before(async () => {
    const express = (await import('express')).default;
    jwt = (await import('jsonwebtoken')).default;
    prisma = (await import('../src/lib/prisma')).prisma;
    const router = (await import('../src/routes/units')).default;
    const app = express();
    app.use(express.json());
    app.use('/api/units', router);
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
    teacherId = (await prisma.usuario.create({ data: { name: 'Prof', email: 'prof@mail.test', role: 'teacher', profile_completed: true } })).id;
    otherTeacherId = (await prisma.usuario.create({ data: { name: 'Outro', email: 'outro@mail.test', role: 'teacher', profile_completed: true } })).id;
    courseId = (await prisma.curso.create({ data: { teacher_id: teacherId, title: 'Curso' } })).id;
  });

  describe('criar aula com blocos', () => {
    it('cria a aula e os blocos na ordem enviada, devolvendo o mapa de ids', async () => {
      const { status, body } = await create([
        { id: 'tmp-1', title: 'Leitura', block_type: 'content', is_required: true, config_json: { contentType: 'text', text: 'oi' } },
        { id: 'tmp-2', title: 'Prova', block_type: 'exam', config_json: { activityType: 'link', externalUrl: 'https://x.test' } },
      ]);
      assert.equal(status, 201);
      assert.equal(body.blocks.length, 2);
      assert.deepEqual(body.blocks.map((b: any) => [b.title, b.sequence_order]), [['Leitura', 1], ['Prova', 2]]);
      assert.equal(body.idMap['tmp-1'], body.blocks[0].id);
      assert.equal(await prisma.unidade.count(), 1);
      assert.equal(await prisma.blocoAtividade.count(), 1);
    });

    it('cria aula sem blocos', async () => {
      const { status } = await create([]);
      assert.equal(status, 201);
      assert.equal(await prisma.bloco.count(), 0);
    });

    it('é atômico: tipo inválido em qualquer bloco não cria nada', async () => {
      const { status } = await create([
        { id: 'a', title: 'Ok', block_type: 'content' },
        { id: 'b', title: 'Ruim', block_type: 'inexistente' },
      ]);
      assert.equal(status, 400);
      assert.equal(await prisma.unidade.count(), 0);
      assert.equal(await prisma.bloco.count(), 0);
    });

    it('exige curso do próprio professor e título', async () => {
      const foreign = await fetch(base + '/api/units/structure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok(otherTeacherId)}` },
        body: JSON.stringify({ course_id: courseId, title: 'X', blocks: [] }),
      });
      assert.equal(foreign.status, 403);
      assert.equal((await call('POST', '/api/units/structure', { course_id: courseId, title: '  ', blocks: [] })).status, 400);
    });

    it('sincroniza o quiz da atividade na tabela própria', async () => {
      const quiz = await prisma.questionario.create({ data: { title: 'Quiz', created_by: teacherId } });
      await create([{ id: 't', title: 'Q', block_type: 'activity', config_json: { activityType: 'quiz', quizId: quiz.id, maxScore: 10 } }]);
      assert.equal((await prisma.blocoAtividade.findFirst())?.quiz_id, quiz.id);
    });
  });

  describe('salvar a edição da aula', () => {
    let unitId: string;
    let ids: Record<string, string>;

    beforeEach(async () => {
      const { body } = await create([
        { id: 'a', title: 'A', block_type: 'content', config_json: { text: 'a' } },
        { id: 'b', title: 'B', block_type: 'content', config_json: { text: 'b' } },
        { id: 'c', title: 'C', block_type: 'content', config_json: { text: 'c' } },
      ]);
      unitId = body.unit.id;
      ids = body.idMap;
    });

    const save = async (blocks: unknown[], extra: Record<string, unknown> = {}, as = teacherId) => {
      const res = await call('PUT', `/api/units/${unitId}/structure`, { blocks, ...extra }, as);
      return { status: res.status, body: (await res.json()) as any };
    };
    const titles = async () => (await prisma.bloco.findMany({ where: { unit_id: unitId }, orderBy: { sequence_order: 'asc' } })).map((b) => b.title);

    it('atualiza informações, reordena, edita, adiciona e remove em uma só gravação', async () => {
      const { status, body } = await save(
        [
          { id: ids.c, title: 'C editado', block_type: 'content', config_json: { text: 'novo' } },
          { id: 'novo', title: 'Novo', block_type: 'interaction', is_required: true, config_json: {} },
          { id: ids.a, title: 'A', block_type: 'content', enabled: false },
        ],
        { title: 'Aula renomeada', description: 'Nova descrição' },
      );
      assert.equal(status, 200);
      assert.deepEqual(await titles(), ['C editado', 'Novo', 'A']);
      assert.equal(body.unit.title, 'Aula renomeada');
      assert.notEqual(body.idMap['novo'], 'novo');
      const a = await prisma.bloco.findUnique({ where: { id: ids.a } });
      assert.equal(a?.status, 'disabled');
      assert.equal(await prisma.bloco.findUnique({ where: { id: ids.b } }), null);
    });

    it('mantém o config_json quando ele não é enviado', async () => {
      await save([{ id: ids.a, title: 'A2', block_type: 'content' }]);
      assert.deepEqual((await prisma.bloco.findUnique({ where: { id: ids.a } }))?.config_json, { text: 'a' });
    });

    it('é atômico: falha em um bloco desfaz todas as mudanças', async () => {
      const { status } = await save([
        { id: ids.a, title: 'Mudou', block_type: 'content' },
        { id: 'x', title: 'Invalido', block_type: 'nada' },
      ], { title: 'Outro título' });
      assert.equal(status, 400);
      assert.deepEqual(await titles(), ['A', 'B', 'C']);
      assert.equal((await prisma.unidade.findUnique({ where: { id: unitId } }))?.title, 'Aula 1');
    });

    it('avisa e não remove blocos com progresso de estudantes sem confirmação', async () => {
      const s1 = await prisma.usuario.create({ data: { name: 'E1', email: 'e1@mail.test', role: 'student', profile_completed: true } });
      const s2 = await prisma.usuario.create({ data: { name: 'E2', email: 'e2@mail.test', role: 'student', profile_completed: true } });
      await prisma.progressoBloco.createMany({ data: [
        { block_id: ids.b, student_id: s1.id, is_completed: true },
        { block_id: ids.b, student_id: s2.id },
      ] });

      const blocks = [{ id: ids.a, title: 'A', block_type: 'content' }, { id: ids.c, title: 'C', block_type: 'content' }];
      const denied = await save(blocks);
      assert.equal(denied.status, 409);
      assert.equal(denied.body.code, 'blocks_with_progress');
      assert.equal(denied.body.students, 2);
      assert.deepEqual(await titles(), ['A', 'B', 'C']);

      const forced = await save(blocks, { force: true });
      assert.equal(forced.status, 200);
      assert.deepEqual(await titles(), ['A', 'C']);
      assert.equal(await prisma.progressoBloco.count(), 0);
    });

    it('remover bloco sem progresso não pede confirmação', async () => {
      assert.equal((await save([{ id: ids.a, title: 'A', block_type: 'content' }])).status, 200);
      assert.deepEqual(await titles(), ['A']);
    });

    it('recusa bloco de outra aula', async () => {
      const other = await create([{ id: 'z', title: 'Z', block_type: 'content' }]);
      const { status } = await save([{ id: other.body.blocks[0].id, title: 'Z', block_type: 'content' }]);
      assert.equal(status, 400);
      assert.equal((await prisma.bloco.findUnique({ where: { id: other.body.blocks[0].id } }))?.unit_id, other.body.unit.id);
    });

    it('só o professor do curso pode salvar', async () => {
      const { status } = await save([{ id: ids.a, title: 'Invasor', block_type: 'content' }], {}, otherTeacherId);
      assert.equal(status, 403);
      assert.deepEqual(await titles(), ['A', 'B', 'C']);
    });

    it('rejeita título vazio e aula inexistente', async () => {
      assert.equal((await save([], { title: '   ' })).status, 400);
      const missing = await call('PUT', '/api/units/00000000-0000-0000-0000-000000000000/structure', { blocks: [] });
      assert.equal(missing.status, 404);
    });
  });
});
