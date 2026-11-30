/**
 * Testes da sincronização manual do Discord (resultado para o professor, bot fora do ar, curso sem servidor).
 * Banco: o de teste (ver tests/auth.test.ts). O bot é substituído por um falso.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '@prisma/client';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:dev@localhost:5432/eduhub_test';
if (!/_test(\?|$)/.test(TEST_DB)) throw new Error('TEST_DATABASE_URL deve apontar para um banco que termine em _test');
process.env.DATABASE_URL = TEST_DB;

describe('sincronização manual do Discord', () => {
  let prisma: PrismaClient;
  let sync: typeof import('../src/lib/discord-sync');
  let courseId: string;
  let teacherId: string;
  let calls: string[];

  const deps = (ready = true) => ({
    isReady: () => ready,
    syncUnit: async (id: string) => { calls.push(`unit:${id}`); },
    syncCategory: async (id: string) => { calls.push(`category:${id}`); },
  });

  before(async () => {
    prisma = (await import('../src/lib/prisma')).prisma;
    sync = await import('../src/lib/discord-sync');
  });
  after(async () => {
    await prisma.curso.deleteMany();
    await prisma.usuario.deleteMany();
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    calls = [];
    await prisma.curso.deleteMany();
    await prisma.usuario.deleteMany();
    const teacher = await prisma.usuario.create({ data: { name: 'Prof', email: 'p@mail.test', role: 'teacher', profile_completed: true } });
    const course = await prisma.curso.create({ data: { teacher_id: teacher.id, title: 'Curso' } });
    courseId = course.id;
    teacherId = teacher.id;
  });

  const link = (active = true) =>
    prisma.servidorDiscord.create({ data: { course_id: courseId, teacher_id: teacherId, discord_guild_id: 'g1', server_name: 'Servidor', is_active: active } });
  const student = async (name: string, discord_id: string | null, status = 'active') => {
    const u = await prisma.usuario.create({ data: { name, email: `${name}@mail.test`, role: 'student', profile_completed: true, discord_id } });
    await prisma.matricula.create({ data: { course_id: courseId, student_id: u.id, status } });
  };

  it('sem servidor vinculado ou desativado: 404 e nada é sincronizado', async () => {
    await assert.rejects(sync.syncCourseDiscord(prisma, courseId, deps()), (e: any) => e.status === 404 && e.code === 'no_server');
    await link(false);
    await assert.rejects(sync.syncCourseDiscord(prisma, courseId, deps()), (e: any) => e.code === 'no_server');
    assert.deepEqual(calls, []);
  });

  it('bot fora do ar: 503 e nada é sincronizado', async () => {
    await link();
    await assert.rejects(sync.syncCourseDiscord(prisma, courseId, deps(false)), (e: any) => e.status === 503 && e.code === 'bot_offline');
    assert.deepEqual(calls, []);
  });

  it('sincroniza só as aulas publicadas, em ordem, e a categoria uma vez', async () => {
    await link();
    const u1 = await prisma.unidade.create({ data: { course_id: courseId, title: 'A', sequence_order: 1, is_published: true, status: 'published' } });
    await prisma.unidade.create({ data: { course_id: courseId, title: 'Rascunho', sequence_order: 2, is_published: false, status: 'draft' } });
    const u3 = await prisma.unidade.create({ data: { course_id: courseId, title: 'C', sequence_order: 3, is_published: true, status: 'published' } });
    const result = await sync.syncCourseDiscord(prisma, courseId, deps());
    assert.equal(result.synced_units, 2);
    assert.deepEqual(calls, [`unit:${u1.id}`, `unit:${u3.id}`, `category:${u1.id}`]);
  });

  it('informa quem tem e quem não tem Discord vinculado, ignorando removidos', async () => {
    await link();
    await student('Ana', 'd-1');
    await student('Beto', null);
    await student('Caio', null, 'removed');
    const result = await sync.syncCourseDiscord(prisma, courseId, deps());
    assert.equal(result.students_with_discord, 1);
    assert.deepEqual(result.students_without_discord, ['Beto']);
    assert.equal(result.synced_units, 0);
  });
});
