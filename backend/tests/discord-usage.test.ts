/**
 * Quais blocos "usam o Discord" (interação e revisão guiada) e a contagem na lista de aulas do curso.
 * Banco: o de teste (ver tests/auth.test.ts).
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { PrismaClient } from '@prisma/client';
import { countDiscordBlocks, isDiscordBlock } from '../src/lib/discord-usage';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:dev@localhost:5432/eduhub_test';
if (!/_test(\?|$)/.test(TEST_DB)) throw new Error('TEST_DATABASE_URL deve apontar para um banco que termine em _test');
process.env.DATABASE_URL = TEST_DB;
process.env.JWT_SECRET = 'test-secret';

describe('blocos que usam o Discord', () => {
  it('interação e revisão guiada contam; o resto não', () => {
    assert.equal(isDiscordBlock({ block_type: 'interaction' }), true);
    assert.equal(isDiscordBlock({ block_type: 'consolidation', config_json: { consolidationType: 'guided_stage' } }), true);
    assert.equal(isDiscordBlock({ block_type: 'consolidation', config_json: { consolidationType: 'quiz' } }), false);
    assert.equal(isDiscordBlock({ block_type: 'consolidation', config_json: { consolidationType: 'summary' } }), false);
    assert.equal(isDiscordBlock({ block_type: 'consolidation', config_json: null }), false);
    for (const type of ['content', 'activity', 'exam', 'evaluation']) assert.equal(isDiscordBlock({ block_type: type }), false);
    assert.equal(countDiscordBlocks([{ block_type: 'interaction' }, { block_type: 'content' }, { block_type: 'interaction' }]), 2);
  });

  describe('lista de aulas do curso', () => {
    let server: Server;
    let base: string;
    let prisma: PrismaClient;
    let teacherToken: string;
    let courseId: string;

    before(async () => {
      const express = (await import('express')).default;
      const jwt = (await import('jsonwebtoken')).default;
      prisma = (await import('../src/lib/prisma')).prisma;
      const app = express();
      app.use(express.json());
      app.use('/api/units', (await import('../src/routes/units')).default);
      await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
      base = `http://127.0.0.1:${(server.address() as any).port}`;
      await prisma.curso.deleteMany();
      await prisma.usuario.deleteMany();
      const teacher = await prisma.usuario.create({ data: { name: 'Prof', email: 'p@mail.test', role: 'teacher', profile_completed: true } });
      teacherToken = jwt.sign({ id: teacher.id, role: 'teacher', profile_completed: true }, process.env.JWT_SECRET!);
    });
    after(async () => {
      await new Promise((resolve) => server.close(resolve));
      await prisma.curso.deleteMany();
      await prisma.usuario.deleteMany();
      await prisma.$disconnect();
    });
    beforeEach(async () => {
      await prisma.curso.deleteMany();
      const teacher = await prisma.usuario.findFirstOrThrow();
      courseId = (await prisma.curso.create({ data: { teacher_id: teacher.id, title: 'Curso' } })).id;
    });

    it('informa quantos blocos de cada aula usam o Discord, sem devolver os blocos', async () => {
      const mkUnit = (n: number) => prisma.unidade.create({ data: { course_id: courseId, title: `Aula ${n}`, sequence_order: n } });
      const u1 = await mkUnit(1);
      const u2 = await mkUnit(2);
      const mk = (unit_id: string, n: number, block_type: string, config_json?: object) =>
        prisma.bloco.create({ data: { unit_id, title: `B${n}`, block_type, sequence_order: n, ...(config_json ? { config_json } : {}) } });
      await mk(u1.id, 1, 'interaction', { interactionType: 'text' });
      await mk(u1.id, 2, 'consolidation', { consolidationType: 'guided_stage' });
      await mk(u1.id, 3, 'consolidation', { consolidationType: 'quiz' });
      await mk(u1.id, 4, 'content');
      await mk(u2.id, 1, 'content');

      const res = await fetch(`${base}/api/units/course/${courseId}`, { headers: { Authorization: `Bearer ${teacherToken}` } });
      assert.equal(res.status, 200);
      const units = (await res.json()) as any[];
      assert.deepEqual(units.map((u) => [u.title, u.discord_blocks, u._count.blocks]), [['Aula 1', 2, 4], ['Aula 2', 0, 1]]);
      assert.equal(units[0].blocks, undefined);
    });
  });
});
