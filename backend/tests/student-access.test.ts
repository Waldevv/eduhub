/**
 * Testes do acesso do estudante no servidor: aula travada, bloco travado, matrícula e envio de entrega.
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

describe('acesso do estudante', () => {
  let server: Server;
  let base: string;
  let prisma: PrismaClient;
  let jwt: typeof import('jsonwebtoken');
  let teacherId: string;
  let studentId: string;
  let outsiderId: string;
  let courseId: string;

  const tok = (id: string) => jwt.sign({ id, role: 'student', profile_completed: true }, process.env.JWT_SECRET!);
  const call = (method: string, path: string, body?: unknown, as = studentId) =>
    fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok(as)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
  const status = async (method: string, path: string, body?: unknown, as = studentId) => (await call(method, path, body, as)).status;
  const codeOf = async (res: Response) => ((await res.json()) as any).code;

  const mkUnit = (order: number, extra: Record<string, unknown> = {}) =>
    prisma.unidade.create({ data: { course_id: courseId, title: `Aula ${order}`, sequence_order: order, is_published: true, status: 'published', ...extra } });
  const mkBlock = (unit_id: string, title: string, order: number, extra: Record<string, unknown> = {}) =>
    prisma.bloco.create({ data: { unit_id, title, block_type: 'content', sequence_order: order, ...extra } as any });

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
    await prisma.usuario.deleteMany();
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.curso.deleteMany();
    await prisma.usuario.deleteMany();
    const mk = (email: string, role: string) => prisma.usuario.create({ data: { name: email, email, role, profile_completed: true } });
    teacherId = (await mk('prof@mail.test', 'teacher')).id;
    studentId = (await mk('aluno@mail.test', 'student')).id;
    outsiderId = (await mk('fora@mail.test', 'student')).id;
    courseId = (await prisma.curso.create({ data: { teacher_id: teacherId, title: 'Curso' } })).id;
    await prisma.matricula.create({ data: { course_id: courseId, student_id: studentId } });
  });

  describe('aula travada', () => {
    it('nega o acesso direto à aula enquanto a anterior não foi concluída', async () => {
      const u1 = await mkUnit(1);
      const u2 = await mkUnit(2);
      await mkBlock(u1.id, 'A', 1);
      await mkBlock(u2.id, 'B', 1);

      assert.equal(await status('GET', `/api/student/units/${u1.id}`), 200);
      const locked = await call('GET', `/api/student/units/${u2.id}`);
      assert.equal(locked.status, 403);
      assert.equal(await codeOf(locked), 'unit_locked');
    });

    it('também nega agir sobre blocos de uma aula travada', async () => {
      const u1 = await mkUnit(1);
      const u2 = await mkUnit(2);
      await mkBlock(u1.id, 'A', 1);
      const b = await mkBlock(u2.id, 'B', 1);
      const res = await call('POST', `/api/student/blocks/${b.id}/complete`);
      assert.equal(res.status, 403);
      assert.equal(await codeOf(res), 'unit_locked');
      assert.equal(await prisma.progressoBloco.count(), 0);
    });

    it('libera a aula seguinte depois de concluir a anterior', async () => {
      const u1 = await mkUnit(1);
      const u2 = await mkUnit(2);
      const a = await mkBlock(u1.id, 'A', 1);
      const b = await mkBlock(u2.id, 'B', 1);
      assert.equal(await status('POST', `/api/student/blocks/${a.id}/complete`), 200);
      assert.equal(await status('GET', `/api/student/units/${u2.id}`), 200);
      assert.equal(await status('POST', `/api/student/blocks/${b.id}/complete`), 200);
    });

    it('aula não publicada não conta na ordem e o bloco dela não é acessível', async () => {
      const draft = await mkUnit(1, { is_published: false, status: 'draft' });
      const blk = await mkBlock(draft.id, 'A', 1);
      assert.equal(await status('POST', `/api/student/blocks/${blk.id}/complete`), 403);
    });
  });

  describe('matrícula', () => {
    it('quem não está matriculado não acessa a aula nem conclui blocos', async () => {
      const u1 = await mkUnit(1);
      const a = await mkBlock(u1.id, 'A', 1);
      assert.equal(await status('GET', `/api/student/units/${u1.id}`, undefined, outsiderId), 403);
      assert.equal(await status('POST', `/api/student/blocks/${a.id}/complete`, undefined, outsiderId), 403);
      assert.equal(await prisma.progressoBloco.count(), 0);
    });

    it('matrícula removida também perde o acesso', async () => {
      const u1 = await mkUnit(1);
      const a = await mkBlock(u1.id, 'A', 1);
      await prisma.matricula.updateMany({ data: { status: 'removed' } });
      assert.equal(await status('POST', `/api/student/blocks/${a.id}/complete`), 403);
    });
  });

  describe('bloco travado dentro da aula', () => {
    it('exige concluir os blocos obrigatórios anteriores', async () => {
      const u1 = await mkUnit(1);
      const x = await mkBlock(u1.id, 'X', 1, { is_required: true });
      const y = await mkBlock(u1.id, 'Y', 2);
      const res = await call('POST', `/api/student/blocks/${y.id}/complete`);
      assert.equal(res.status, 403);
      assert.equal(await codeOf(res), 'block_locked');
      assert.equal(await status('POST', `/api/student/blocks/${x.id}/complete`), 200);
      assert.equal(await status('POST', `/api/student/blocks/${y.id}/complete`), 200);
    });

    it('bloco anterior não obrigatório não trava o seguinte', async () => {
      const u1 = await mkUnit(1);
      await mkBlock(u1.id, 'X', 1, { is_required: false });
      const y = await mkBlock(u1.id, 'Y', 2);
      assert.equal(await status('POST', `/api/student/blocks/${y.id}/complete`), 200);
    });
  });

  describe('envio de entrega', () => {
    const assignmentBlock = async () => {
      const u1 = await mkUnit(1);
      const block = await mkBlock(u1.id, 'Tarefa', 1, { block_type: 'activity' });
      await prisma.blocoAtividade.create({ data: { block_id: block.id, activity_type: 'assignment' } });
      return block;
    };
    const send = (blockId: string, body: Record<string, unknown>) =>
      call('POST', `/api/student/blocks/${blockId}/assignment`, { submission_type: 'text', ...body });

    it('exige arquivo, texto ou link', async () => {
      const block = await assignmentBlock();
      const empty = await send(block.id, { text_content: '   ' });
      assert.equal(empty.status, 400);
      assert.equal(await codeOf(empty), 'empty_submission');
      assert.equal(await prisma.submissao.count(), 0);
      assert.equal(await prisma.progressoBloco.count(), 0);
    });

    it('recusa link inválido', async () => {
      const block = await assignmentBlock();
      assert.equal((await send(block.id, { link_url: 'javascript:alert(1)' })).status, 400);
    });

    it('aceita texto, link ou arquivo e conclui o bloco', async () => {
      const block = await assignmentBlock();
      assert.equal((await send(block.id, { text_content: 'Minha resposta' })).status, 200);
      assert.equal((await send(block.id, { link_url: 'https://exemplo.test/trabalho' })).status, 200);
      assert.equal((await send(block.id, { file_url: 'https://arquivos.test/a.pdf' })).status, 200);
      assert.equal(await prisma.submissao.count(), 3);
      assert.equal((await prisma.progressoBloco.findFirst())?.is_completed, true);
    });
  });
});
