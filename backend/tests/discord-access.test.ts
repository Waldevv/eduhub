/**
 * Remoção de estudante: retirada das permissões individuais nos canais e categorias do Discord.
 * Banco: o de teste (ver tests/auth.test.ts). O bot é substituído por um falso.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '@prisma/client';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:dev@localhost:5432/eduhub_test';
if (!/_test(\?|$)/.test(TEST_DB)) throw new Error('TEST_DATABASE_URL deve apontar para um banco que termine em _test');
process.env.DATABASE_URL = TEST_DB;

describe('retirar acesso do Discord de quem foi removido', () => {
  let prisma: PrismaClient;
  let access: typeof import('../src/lib/discord-access');
  let courseId: string;
  let studentId: string;
  let calls: string[];

  const deps = (ready = true, failOn: string[] = []) => ({
    isReady: () => ready,
    removeOverwrite: async (channelId: string, discordId: string) => {
      if (failOn.includes(channelId)) throw new Error('falha simulada');
      calls.push(`${channelId}:${discordId}`);
    },
  });

  before(async () => {
    prisma = (await import('../src/lib/prisma')).prisma;
    access = await import('../src/lib/discord-access');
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
    studentId = (await prisma.usuario.create({ data: { name: 'Ana', email: 'a@mail.test', role: 'student', profile_completed: true, discord_id: 'd-ana' } })).id;
    const server = await prisma.servidorDiscord.create({ data: { course_id: courseId, teacher_id: teacher.id, discord_guild_id: 'g1', server_name: 'S' } });
    await prisma.canalDiscord.create({ data: { server_id: server.id, discord_channel_id: 'ch-1', name: 'debate', channel_type: 'text' } });
    await prisma.canalDiscord.create({ data: { server_id: server.id, discord_channel_id: 'ch-2', name: 'chamada', channel_type: 'voice' } });
    await prisma.unidade.create({ data: { course_id: courseId, title: 'A', sequence_order: 1, discord_category_id: 'cat-1' } as any });
    await prisma.unidade.create({ data: { course_id: courseId, title: 'B (sem categoria)', sequence_order: 2 } });
  });

  it('retira a permissão do estudante nas categorias das aulas e em todos os canais do servidor', async () => {
    const result = await access.revokeStudentDiscordAccess(prisma, courseId, studentId, deps());
    assert.deepEqual(result, { attempted: true, channels: 3, failures: 0 });
    assert.deepEqual(calls.sort(), ['cat-1:d-ana', 'ch-1:d-ana', 'ch-2:d-ana']);
  });

  it('uma falha em um canal não impede os outros e é contada', async () => {
    const result = await access.revokeStudentDiscordAccess(prisma, courseId, studentId, deps(true, ['ch-1']));
    assert.deepEqual(result, { attempted: true, channels: 3, failures: 1 });
    assert.deepEqual(calls.sort(), ['cat-1:d-ana', 'ch-2:d-ana']);
  });

  it('não faz nada sem Discord vinculado, sem servidor ativo ou com o bot fora do ar', async () => {
    assert.equal((await access.revokeStudentDiscordAccess(prisma, courseId, studentId, deps(false))).attempted, false);

    await prisma.servidorDiscord.updateMany({ data: { is_active: false } });
    assert.equal((await access.revokeStudentDiscordAccess(prisma, courseId, studentId, deps())).attempted, false);
    await prisma.servidorDiscord.updateMany({ data: { is_active: true } });

    await prisma.usuario.update({ where: { id: studentId }, data: { discord_id: null } });
    assert.equal((await access.revokeStudentDiscordAccess(prisma, courseId, studentId, deps())).attempted, false);

    await prisma.servidorDiscord.deleteMany();
    assert.equal((await access.revokeStudentDiscordAccess(prisma, courseId, studentId, deps())).attempted, false);
    assert.deepEqual(calls, []);
  });

  describe('desvincular o servidor do curso', () => {
    it('o plano reúne os canais, as categorias e só os estudantes ativos com Discord; a revogação percorre todos', async () => {
      const removed = await prisma.usuario.create({ data: { name: 'Bia', email: 'b@mail.test', role: 'student', profile_completed: true, discord_id: 'd-bia' } });
      await prisma.matricula.create({ data: { course_id: courseId, student_id: studentId, status: 'active' } });
      await prisma.matricula.create({ data: { course_id: courseId, student_id: removed.id, status: 'removed' } });

      const plan = await access.planCourseRevoke(prisma, courseId);
      assert.deepEqual(plan.targets.sort(), ['cat-1', 'ch-1', 'ch-2']);
      assert.deepEqual(plan.discordIds, ['d-ana']);

      const result = await access.revokeCourseDiscordAccess(plan, deps(true, ['ch-1']));
      assert.deepEqual(result, { attempted: true, channels: 3, failures: 1 });
      assert.deepEqual(calls.sort(), ['cat-1:d-ana', 'ch-2:d-ana']);
      assert.equal((await access.revokeCourseDiscordAccess(plan, deps(false))).attempted, false);
    });

    it('o impacto conta aulas publicadas com blocos do Discord e estudantes ativos', async () => {
      const { unlinkImpact } = await import('../src/lib/discord-usage');
      assert.deepEqual(await unlinkImpact(prisma, courseId), { linked: true, lessons: 0, discordBlocks: 0, students: 0 });

      const unit = await prisma.unidade.findFirstOrThrow({ where: { course_id: courseId, title: 'A' } });
      await prisma.unidade.update({ where: { id: unit.id }, data: { is_published: true } });
      await prisma.bloco.create({ data: { unit_id: unit.id, title: 'Debate', block_type: 'interaction', sequence_order: 1 } });
      await prisma.bloco.create({ data: { unit_id: unit.id, title: 'Texto', block_type: 'content', sequence_order: 2 } });
      await prisma.matricula.create({ data: { course_id: courseId, student_id: studentId, status: 'active' } });
      assert.deepEqual(await unlinkImpact(prisma, courseId), { linked: true, lessons: 1, discordBlocks: 1, students: 1 });

      await prisma.servidorDiscord.deleteMany();
      assert.equal((await unlinkImpact(prisma, courseId)).linked, false);
    });

    it('desvincular rebaixa a rascunho só as aulas publicadas com blocos do Discord e zera as categorias', async () => {
      const { demoteDiscordLessons } = await import('../src/lib/discord-usage');
      const withDiscord = await prisma.unidade.findFirstOrThrow({ where: { course_id: courseId, title: 'A' } });
      const plain = await prisma.unidade.findFirstOrThrow({ where: { course_id: courseId, title: 'B (sem categoria)' } });
      await prisma.unidade.updateMany({ where: { course_id: courseId }, data: { is_published: true, status: 'published' } });
      await prisma.bloco.create({ data: { unit_id: withDiscord.id, title: 'Debate', block_type: 'interaction', sequence_order: 1 } });
      await prisma.bloco.create({ data: { unit_id: plain.id, title: 'Texto', block_type: 'content', sequence_order: 1 } });

      const ids = await demoteDiscordLessons(prisma, courseId);
      assert.deepEqual(ids, [withDiscord.id]);

      const a = await prisma.unidade.findUniqueOrThrow({ where: { id: withDiscord.id } });
      assert.deepEqual([a.is_published, a.status, a.needs_republish, a.discord_category_id], [false, 'draft', true, null]);
      const b = await prisma.unidade.findUniqueOrThrow({ where: { id: plain.id } });
      assert.deepEqual([b.is_published, b.status, b.needs_republish], [true, 'published', false]);
    });

    it('aula com bloco do Discord só publica em curso com servidor ativo', async () => {
      const { discordPublishBlocker } = await import('../src/lib/discord-usage');
      const unit = await prisma.unidade.findFirstOrThrow({ where: { course_id: courseId, title: 'A' } });
      const plain = await prisma.unidade.findFirstOrThrow({ where: { course_id: courseId, title: 'B (sem categoria)' } });
      await prisma.bloco.create({ data: { unit_id: unit.id, title: 'Debate', block_type: 'interaction', sequence_order: 1 } });

      assert.equal(await discordPublishBlocker(prisma, unit.id), null);

      await prisma.servidorDiscord.updateMany({ data: { is_active: false } });
      assert.match((await discordPublishBlocker(prisma, unit.id)) ?? '', /Vincule um servidor/);
      assert.equal(await discordPublishBlocker(prisma, plain.id), null);

      await prisma.servidorDiscord.deleteMany();
      assert.match((await discordPublishBlocker(prisma, unit.id)) ?? '', /Vincule um servidor/);
    });

    it('a limpeza apaga só os canais criados pela plataforma e as categorias das aulas, canais primeiro', async () => {
      const server = await prisma.servidorDiscord.findFirstOrThrow({ where: { course_id: courseId } });
      await prisma.canalDiscord.create({ data: { server_id: server.id, discord_channel_id: 'ch-existente', name: 'meu canal', channel_type: 'text', created_by_platform: false } });
      await prisma.canalDiscord.updateMany({ where: { discord_channel_id: { in: ['ch-1', 'ch-2'] } }, data: { created_by_platform: true } });

      const plan = await access.planChannelCleanup(prisma, courseId);
      assert.deepEqual(plan.channelIds.sort(), ['ch-1', 'ch-2']);
      assert.deepEqual(plan.categoryIds, ['cat-1']);

      const deleted: string[] = [];
      const ok = (id: string) => { deleted.push(id); return Promise.resolve(); };
      const result = await access.deleteCourseChannels(plan, { isReady: () => true, deleteChannel: (id) => (id === 'ch-2' ? Promise.reject(new Error('x')) : ok(id)) });
      assert.deepEqual(result, { attempted: true, deleted: 2, failures: 1 });
      assert.deepEqual(deleted, ['ch-1', 'cat-1']);
      assert.equal((await access.deleteCourseChannels(plan, { isReady: () => false, deleteChannel: ok })).attempted, false);
    });
  });
});
