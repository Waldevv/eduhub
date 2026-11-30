/**
 * Testes da publicação de canais Discord (lib/lesson-publisher.ts).
 * O Discord é simulado em memória; o banco precisa ser o de teste (ver tests/auth.test.ts).
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '@prisma/client';
import type { DiscordOps, ChannelKind } from '../src/lib/lesson-publisher';
import { deleteUnitWithChannels } from '../src/lib/lesson-publisher';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:dev@localhost:5432/eduhub_test';
if (!/_test(\?|$)/.test(TEST_DB)) throw new Error('TEST_DATABASE_URL deve apontar para um banco que termine em _test');
process.env.DATABASE_URL = TEST_DB;

const DELAY = 100;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const slug = (n: string) => n.toLowerCase().replace(/\s+/g, '-');

interface FakeChannel { id: string; name: string; kind: ChannelKind | 'thread'; parent: string | null }

function makeFakeDiscord() {
  const channels: FakeChannel[] = [];
  const calls: string[] = [];
  const failOn = new Set<string>();
  const announcementLinks: string[] = [];
  let seq = 0;

  const add = async (op: string, name: string, kind: FakeChannel['kind'], parent: string | null) => {
    calls.push(op);
    await sleep(DELAY);
    if (failOn.has(op)) { failOn.delete(op); throw new Error(`falha simulada em ${op}`); }
    const ch = { id: `ch-${++seq}`, name, kind, parent };
    channels.push(ch);
    return ch.id;
  };

  const ops: DiscordOps = {
    createCategory: async (_g, name) => add('createCategory', name, 'text', null),
    channelParent: async (id) => channels.find((c) => c.id === id)?.parent ?? null,
    findInCategory: async (_g, cat, name, kind) =>
      channels.filter((c) => c.parent === cat && c.name === (kind === 'announcement' ? name : slug(name)) && c.kind === kind).map((c) => c.id),
    createText: (_g, cat, name) => add('createText', slug(name), 'text', cat),
    createForum: (_g, cat, name) => add('createForum', slug(name), 'forum', cat),
    createVoice: (_g, cat, name) => add('createVoice', slug(name), 'voice', cat),
    createThread: (_g, cat, name) => add('createThread', slug(name), 'thread', cat),
    createAnnouncement: (_g, cat, type) => add('createAnnouncement', type, 'announcement', cat),
    createScheduledEvent: async () => { calls.push('createScheduledEvent'); },
    createThreadInChannel: async () => { calls.push('createThreadInChannel'); },
    createForumWelcomePost: async () => { calls.push('createForumWelcomePost'); },
    sendAnnouncement: async (_c, _t, _u, link) => { calls.push('sendAnnouncement'); announcementLinks.push(link); },
    deleteChannel: async (id) => {
      calls.push('deleteChannel');
      if (failOn.has('deleteChannel')) { failOn.delete('deleteChannel'); throw new Error('falha simulada em deleteChannel'); }
      const i = channels.findIndex((c) => c.id === id);
      if (i >= 0) channels.splice(i, 1);
    },
    setOrder: async (_g, _c, ids) => { calls.push(`setOrder:${ids.join(',')}`); },
  };
  return { ops, channels, calls, failOn, announcementLinks };
}

describe('publicação de canais Discord', () => {
  let prisma: PrismaClient;
  let publish: typeof import('../src/lib/lesson-publisher').publishLessonChannels;
  let unitId: string;
  let fake: ReturnType<typeof makeFakeDiscord>;

  const loadUnit = () => prisma.unidade.findUnique({
    where: { id: unitId },
    include: {
      course: { include: { discord_server: true } },
      blocks: { orderBy: { sequence_order: 'asc' }, include: { interaction: { include: { channel: true } }, consolidation: { include: { channel: true } } } },
      announcement_channels: true,
    },
  });
  const run = async (p: any = prisma, newBlockTypes?: string[]) =>
    publish({ prisma: p, ops: fake.ops, unit: await loadUnit(), newBlockTypes });
  const addBlock = (title: string, block_type: string, config_json: any, sequence_order: number) =>
    prisma.bloco.create({ data: { unit_id: unitId, title, block_type, config_json, sequence_order } });

  before(async () => {
    prisma = (await import('../src/lib/prisma')).prisma;
    publish = (await import('../src/lib/lesson-publisher')).publishLessonChannels;
  });
  after(async () => {
    await prisma.curso.deleteMany();
    await prisma.usuario.deleteMany();
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.curso.deleteMany();
    await prisma.usuario.deleteMany();
    fake = makeFakeDiscord();
    const teacher = await prisma.usuario.create({ data: { name: 'Prof', email: 'prof@mail.test', role: 'teacher', profile_completed: true } });
    const course = await prisma.curso.create({ data: { teacher_id: teacher.id, title: 'Curso' } });
    await prisma.servidorDiscord.create({ data: { course_id: course.id, teacher_id: teacher.id, discord_guild_id: 'guild-1', server_name: 'Srv' } });
    const unit = await prisma.unidade.create({ data: { course_id: course.id, title: 'Aula 1', sequence_order: 1 } });
    unitId = unit.id;
  });

  it('não faz nada quando a aula não tem blocos que usem o Discord', async () => {
    await addBlock('Texto', 'exam', {}, 1);
    const r = await run();
    assert.equal(r.skipped, true);
    assert.deepEqual(fake.calls, []);
  });

  it('cria os canais em paralelo e registra cada um no banco', async () => {
    await addBlock('Bate papo', 'interaction', { interactionType: 'text', channelSource: 'new' }, 1);
    await addBlock('Forum', 'interaction', { interactionType: 'forum', channelSource: 'new' }, 2);
    await addBlock('Chamada', 'interaction', { interactionType: 'voice', channelSource: 'new' }, 3);
    await addBlock('Revisao', 'consolidation', { consolidationType: 'guided_stage' }, 4);
    await addBlock('Conteudo', 'content', {}, 5);
    await addBlock('Atividade', 'activity', {}, 6);

    const t0 = Date.now();
    const r = await run();
    const elapsed = Date.now() - t0;

    assert.deepEqual(r.errors, []);
    assert.equal(r.created, 6);
    assert.equal(r.channels.length, 6);
    assert.ok(r.channels.every((c) => c.status === 'created'));
    assert.deepEqual(r.failures, []);
    // categoria (1 espera) + 6 canais em paralelo (1 espera); em sequência seriam 7 esperas
    assert.ok(elapsed < DELAY * 4, `demorou ${elapsed}ms`);
    assert.equal(await prisma.canalDiscord.count(), 6);
    assert.equal(await prisma.blocoInteracao.count(), 3);
    assert.equal(await prisma.blocoConsolidacao.count(), 1);
    const unit = await prisma.unidade.findUnique({ where: { id: unitId } });
    assert.ok((unit as any).discord_category_id);
  });

  it('os avisos de conteúdo e atividade levam o link da própria aula', async () => {
    await addBlock('Conteudo', 'content', {}, 1);
    await addBlock('Atividade', 'activity', {}, 2);
    await run();
    const unit = await prisma.unidade.findUniqueOrThrow({ where: { id: unitId } });
    const expected = `${(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '')}/student/courses/${unit.course_id}/lessons/${unit.id}`;
    assert.deepEqual(fake.announcementLinks, [expected, expected]);
  });

  it('mantém a ordem dos blocos ao reordenar os canais', async () => {
    await addBlock('A', 'interaction', { interactionType: 'text', channelSource: 'new' }, 1);
    await addBlock('B', 'interaction', { interactionType: 'voice', channelSource: 'new' }, 2);
    await run();
    const order = fake.calls.find((c) => c.startsWith('setOrder:'))!.slice('setOrder:'.length).split(',');
    const nameOf = (id: string) => fake.channels.find((c) => c.id === id)!.name;
    assert.deepEqual(order.map(nameOf), ['a', 'b']);
  });

  it('republicar não duplica canais', async () => {
    await addBlock('Bate papo', 'interaction', { interactionType: 'text', channelSource: 'new' }, 1);
    await addBlock('Conteudo', 'content', {}, 2);
    await run();
    const total = fake.channels.length;
    await run();
    assert.equal(fake.channels.length, total);
    assert.equal(await prisma.canalDiscord.count(), 2);
  });

  it('em falha parcial mantém o que deu certo e a republicação cria só o que faltou', async () => {
    await addBlock('Bate papo', 'interaction', { interactionType: 'text', channelSource: 'new' }, 1);
    await addBlock('Forum', 'interaction', { interactionType: 'forum', channelSource: 'new' }, 2);
    fake.failOn.add('createForum');

    const first = await run();
    assert.equal(first.errors.length, 1);
    assert.equal(first.created, 1);
    assert.deepEqual(first.failures.map((f) => [f.label, f.kind]), [['Forum', 'interaction']]);
    assert.deepEqual(first.channels.map((c) => c.label), ['Bate papo']);
    assert.equal(await prisma.canalDiscord.count(), 1);

    const second = await run();
    assert.deepEqual(second.errors, []);
    assert.equal(second.created, 1);
    assert.equal(await prisma.canalDiscord.count(), 2);
    // categoria + texto + fórum: nenhum canal duplicado
    assert.equal(fake.channels.length, 3);
  });

  it('reaproveita canal órfão (existe no Discord, sem registro no banco)', async () => {
    await addBlock('Bate papo', 'interaction', { interactionType: 'text', channelSource: 'new' }, 1);
    const category = await fake.ops.createCategory('guild-1', 'cat');
    await prisma.unidade.update({ where: { id: unitId }, data: { discord_category_id: category } as any });
    const orphan = await fake.ops.createText('guild-1', category, 'Bate papo');
    fake.calls.length = 0;

    const r = await run();
    assert.deepEqual(r.errors, []);
    assert.equal(r.channels[0].status, 'reused');
    assert.ok(!fake.calls.includes('createText'), 'não deveria criar outro canal');
    const canal = await prisma.canalDiscord.findFirst();
    assert.equal(canal?.discord_channel_id, orphan);
  });

  it('dois blocos com o mesmo nome não disputam o mesmo canal órfão', async () => {
    await addBlock('Duvidas', 'interaction', { interactionType: 'text', channelSource: 'new' }, 1);
    await addBlock('Duvidas', 'interaction', { interactionType: 'text', channelSource: 'new' }, 2);
    const category = await fake.ops.createCategory('guild-1', 'cat');
    await prisma.unidade.update({ where: { id: unitId }, data: { discord_category_id: category } as any });
    await fake.ops.createText('guild-1', category, 'Duvidas');

    const r = await run();
    assert.deepEqual(r.errors, []);
    const ids = (await prisma.canalDiscord.findMany()).map((c) => c.discord_channel_id);
    assert.equal(new Set(ids).size, 2);
  });

  it('remove o canal criado quando a gravação no banco falha', async () => {
    await addBlock('Bate papo', 'interaction', { interactionType: 'text', channelSource: 'new' }, 1);
    const failingTx = new Proxy(prisma, {
      get: (target, key) => (key === '$transaction' ? () => Promise.reject(new Error('banco indisponível')) : (target as any)[key]),
    });
    const r = await run(failingTx);
    assert.equal(r.errors.length, 1);
    assert.equal(r.created, 0);
    assert.ok(fake.calls.includes('deleteChannel'));
    // só a categoria permanece; o canal do bloco foi removido
    assert.deepEqual(fake.channels.filter((c) => c.parent).map((c) => c.name), []);
  });

  it('não recria evento agendado em canal reaproveitado', async () => {
    await addBlock('Chamada', 'interaction', { interactionType: 'voice', channelSource: 'new', scheduledAt: '2030-01-01T10:00:00Z' }, 1);
    const category = await fake.ops.createCategory('guild-1', 'cat');
    await prisma.unidade.update({ where: { id: unitId }, data: { discord_category_id: category } as any });
    await fake.ops.createVoice('guild-1', category, 'Chamada', false);
    fake.calls.length = 0;
    await run();
    assert.ok(!fake.calls.includes('createScheduledEvent'));
  });
  describe('excluir unidade', () => {
    const remove = async () => deleteUnitWithChannels({ prisma, ops: fake.ops, unit: await loadUnit() });

    it('remove canais de interação, revisão guiada e aviso, a categoria e os registros', async () => {
      await addBlock('Bate papo', 'interaction', { interactionType: 'text', channelSource: 'new' }, 1);
      await addBlock('Revisao', 'consolidation', { consolidationType: 'guided_stage' }, 2);
      await addBlock('Conteudo', 'content', {}, 3);
      await run();
      assert.equal(fake.channels.length, 4); // categoria + 3 canais

      const r = await remove();
      assert.deepEqual(r.failures, []);
      assert.deepEqual(fake.channels, []);
      assert.equal(await prisma.unidade.count(), 0);
      assert.equal(await prisma.canalDiscord.count(), 0);
    });

    it('não remove canais pré-existentes escolhidos pelo professor', async () => {
      const mine = await fake.ops.createText('guild-1', 'outra-categoria', 'Canal do professor');
      await addBlock('Duvidas', 'interaction', { interactionType: 'text', channelSource: 'existing', existingChannelId: mine }, 1);
      await run();
      await remove();
      assert.ok(fake.channels.some((c) => c.id === mine));
    });

    it('exclui a unidade mesmo se o Discord falhar, e informa as falhas', async () => {
      await addBlock('Bate papo', 'interaction', { interactionType: 'text', channelSource: 'new' }, 1);
      await run();
      fake.failOn.add('deleteChannel');
      const r = await remove();
      assert.equal(r.failures.length, 1);
      assert.equal(await prisma.unidade.count(), 0);
      assert.equal(await prisma.canalDiscord.count(), 0);
    });
  });
});
