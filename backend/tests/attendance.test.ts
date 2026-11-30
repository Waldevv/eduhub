/**
 * Testes de presença/ausência em encontros de voz: registro de entrada/saída, janela do encontro,
 * ausência calculada, ajuste manual do professor e permissões.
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

const H = 60 * 60 * 1000;

describe('presença em encontros de voz', () => {
  let server: Server;
  let base: string;
  let prisma: PrismaClient;
  let jwt: typeof import('jsonwebtoken');
  let att: typeof import('../src/lib/attendance');
  let teacherId: string;
  let otherTeacherId: string;
  let students: { ana: string; beto: string };
  let blockId: string;
  let textBlockId: string;

  const tok = (id: string, role = 'teacher') => jwt.sign({ id, role, profile_completed: true }, process.env.JWT_SECRET!);
  const call = (method: string, path: string, who: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok(who)}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const json = async (res: Response) => (await res.json()) as any;

  const setup = async (scheduledAt: Date | null) => {
    teacherId = (await prisma.usuario.create({ data: { name: 'Prof', email: 'p@mail.test', role: 'teacher', profile_completed: true } })).id;
    otherTeacherId = (await prisma.usuario.create({ data: { name: 'Outro', email: 'o@mail.test', role: 'teacher', profile_completed: true } })).id;
    const ana = await prisma.usuario.create({ data: { name: 'Ana', email: 'ana@mail.test', role: 'student', profile_completed: true } });
    const beto = await prisma.usuario.create({ data: { name: 'Beto', email: 'beto@mail.test', role: 'student', profile_completed: true } });
    students = { ana: ana.id, beto: beto.id };
    const course = await prisma.curso.create({ data: { teacher_id: teacherId, title: 'Curso' } });
    for (const s of [ana, beto]) await prisma.matricula.create({ data: { course_id: course.id, student_id: s.id } });
    const unit = await prisma.unidade.create({ data: { course_id: course.id, title: 'Aula', sequence_order: 1, is_published: true, status: 'published' } });
    const block = await prisma.bloco.create({ data: { unit_id: unit.id, title: 'Encontro', block_type: 'interaction', sequence_order: 1 } });
    blockId = block.id;
    await prisma.blocoInteracao.create({ data: { block_id: block.id, interaction_type: 'voice', scheduled_at: scheduledAt } });
    textBlockId = (await prisma.bloco.create({ data: { unit_id: unit.id, title: 'Texto', block_type: 'content', sequence_order: 2 } })).id;
  };

  before(async () => {
    const express = (await import('express')).default;
    jwt = (await import('jsonwebtoken')).default;
    prisma = (await import('../src/lib/prisma')).prisma;
    att = await import('../src/lib/attendance');
    const router = (await import('../src/routes/teacher')).default;
    const app = express();
    app.use(express.json());
    app.use('/api/teacher', router);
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
  });

  describe('janela do encontro', () => {
    it('vale de 30 min antes até o fim da janela de entrada do bloco; sem horário vale sempre', () => {
      const s = new Date('2026-12-01T21:00:00Z');
      const min = 60_000;
      assert.equal(att.isWithinEventWindow(new Date(s.getTime() - 45 * min), s), false);
      assert.equal(att.isWithinEventWindow(new Date(s.getTime() - 20 * min), s), true);
      assert.equal(att.isWithinEventWindow(new Date(s.getTime() + 29 * min), s), true); // padrão: 30 min
      assert.equal(att.isWithinEventWindow(new Date(s.getTime() + 31 * min), s), false);
      assert.equal(att.isWithinEventWindow(new Date(s.getTime() + 31 * min), s, 60), true); // janela de 60 min
      assert.equal(att.isWithinEventWindow(new Date(), null), true);
    });

    it('a janela vem da configuração do bloco, com 30 min como padrão', () => {
      assert.equal(att.joinWindowMinutes({ joinWindowMinutes: 45 }), 45);
      assert.equal(att.joinWindowMinutes({}), 30);
      assert.equal(att.joinWindowMinutes(null), 30);
      assert.equal(att.joinWindowMinutes({ joinWindowMinutes: -5 }), 30);
    });

    it('ausente só depois do fim da janela', () => {
      const s = new Date('2026-12-01T21:00:00Z');
      assert.equal(att.attendanceStatus(null, s, new Date(s.getTime() + 20 * 60_000)), 'pending');
      assert.equal(att.attendanceStatus(null, s, new Date(s.getTime() + 40 * 60_000)), 'absent');
      assert.equal(att.attendanceStatus(null, s, new Date(s.getTime() + 40 * 60_000), 60), 'pending');
    });
  });

  describe('registro do bot', () => {
    beforeEach(() => setup(null));

    it('soma o tempo das sessões e mantém a primeira entrada', async () => {
      const t0 = new Date('2026-12-01T20:00:00Z');
      await att.recordJoin(prisma, blockId, students.ana, t0);
      await att.recordLeave(prisma, blockId, students.ana, new Date(t0.getTime() + 600_000));
      await att.recordJoin(prisma, blockId, students.ana, new Date(t0.getTime() + 1_200_000));
      await att.recordLeave(prisma, blockId, students.ana, new Date(t0.getTime() + 1_500_000));
      const rec = await prisma.presencaBloco.findFirstOrThrow({ where: { student_id: students.ana } });
      assert.equal(rec.total_seconds, 900);
      assert.equal(rec.first_joined_at?.toISOString(), t0.toISOString());
      assert.equal(rec.open_since, null);
    });

    it('entrar duas vezes seguidas ou sair sem entrar não quebra nem duplica', async () => {
      await att.recordLeave(prisma, blockId, students.ana); // sem registro
      await att.recordJoin(prisma, blockId, students.ana);
      await att.recordJoin(prisma, blockId, students.ana);
      assert.equal(await prisma.presencaBloco.count(), 1);
    });
  });

  describe('API do professor', () => {
    it('encontro futuro: ninguém está ausente ainda', async () => {
      await setup(new Date(Date.now() + 48 * H));
      const body = await json(await call('GET', `/api/teacher/blocks/${blockId}/attendance`, teacherId));
      assert.equal(body.supported, true);
      assert.deepEqual(body.summary, { total: 2, present: 0, absent: 0, pending: 2 });
    });

    it('encontro encerrado: quem entrou está presente e quem não entrou, ausente', async () => {
      await setup(new Date(Date.now() - 48 * H));
      await att.recordJoin(prisma, blockId, students.ana, new Date(Date.now() - 47 * H));
      const body = await json(await call('GET', `/api/teacher/blocks/${blockId}/attendance`, teacherId));
      assert.equal(body.ended, true);
      assert.deepEqual(body.summary, { total: 2, present: 1, absent: 1, pending: 0 });
      assert.equal(body.rows.find((r: any) => r.name === 'Ana').status, 'present');
      assert.equal(body.rows.find((r: any) => r.name === 'Beto').status, 'absent');
    });

    it('ajuste manual vale mais que o bot e pode ser desfeito', async () => {
      await setup(new Date(Date.now() - 48 * H));
      let body = await json(await call('PUT', `/api/teacher/blocks/${blockId}/attendance/${students.beto}`, teacherId, { status: 'present' }));
      assert.equal(body.rows.find((r: any) => r.name === 'Beto').status, 'present');
      assert.equal(body.rows.find((r: any) => r.name === 'Beto').manual, true);

      body = await json(await call('PUT', `/api/teacher/blocks/${blockId}/attendance/${students.beto}`, teacherId, { status: null }));
      assert.equal(body.rows.find((r: any) => r.name === 'Beto').status, 'absent');
      assert.equal(await prisma.presencaBloco.count(), 0);

      await att.recordJoin(prisma, blockId, students.ana, new Date(Date.now() - 47 * H));
      body = await json(await call('PUT', `/api/teacher/blocks/${blockId}/attendance/${students.ana}`, teacherId, { status: 'absent' }));
      assert.equal(body.rows.find((r: any) => r.name === 'Ana').status, 'absent');
    });

    it('recusa status inválido, bloco sem presença, estudante de fora e professor de outro curso', async () => {
      await setup(new Date(Date.now() - 48 * H));
      assert.equal((await call('PUT', `/api/teacher/blocks/${blockId}/attendance/${students.ana}`, teacherId, { status: 'talvez' })).status, 400);
      assert.equal((await call('PUT', `/api/teacher/blocks/${textBlockId}/attendance/${students.ana}`, teacherId, { status: 'present' })).status, 400);
      assert.equal((await call('PUT', `/api/teacher/blocks/${blockId}/attendance/${otherTeacherId}`, teacherId, { status: 'present' })).status, 404);
      assert.equal((await call('GET', `/api/teacher/blocks/${blockId}/attendance`, otherTeacherId)).status, 403);
      assert.equal((await call('PUT', `/api/teacher/blocks/${blockId}/attendance/${students.ana}`, otherTeacherId, { status: 'present' })).status, 403);
      assert.equal((await call('GET', `/api/teacher/blocks/nao-existe/attendance`, teacherId)).status, 404);
    });

    it('estudante removido do curso não entra na lista de presença', async () => {
      await setup(new Date(Date.now() - 48 * H));
      await prisma.matricula.updateMany({ where: { student_id: students.beto }, data: { status: 'removed' } });
      const body = await json(await call('GET', `/api/teacher/blocks/${blockId}/attendance`, teacherId));
      assert.deepEqual(body.rows.map((r: any) => r.name), ['Ana']);
    });

    it('bloco que não é encontro de voz informa que não tem presença', async () => {
      await setup(null);
      const body = await json(await call('GET', `/api/teacher/blocks/${textBlockId}/attendance`, teacherId));
      assert.equal(body.supported, false);
    });
  });
});
