/**
 * Testes das rotas do professor: estudantes em risco (calculado no servidor) e correção de entregas.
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

const DAY = 24 * 60 * 60 * 1000;

describe('rotas do professor', () => {
  let server: Server;
  let base: string;
  let prisma: PrismaClient;
  let jwt: typeof import('jsonwebtoken');
  let teacherId: string;
  let otherTeacherId: string;
  let courseId: string;
  let unitId: string;

  const tok = (id: string) => jwt.sign({ id, role: 'teacher', profile_completed: true }, process.env.JWT_SECRET!);
  const call = (method: string, path: string, body?: unknown, as = teacherId) =>
    fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok(as)}` },
      body: body ? JSON.stringify(body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as any;

  const mkUser = (email: string, role = 'student') => prisma.usuario.create({ data: { name: email.split('@')[0], email, role, profile_completed: true } });
  const enroll = (studentId: string) => prisma.matricula.create({ data: { course_id: courseId, student_id: studentId } });

  before(async () => {
    const express = (await import('express')).default;
    jwt = (await import('jsonwebtoken')).default;
    prisma = (await import('../src/lib/prisma')).prisma;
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
    teacherId = (await mkUser('prof@mail.test', 'teacher')).id;
    otherTeacherId = (await mkUser('outro@mail.test', 'teacher')).id;
    courseId = (await prisma.curso.create({ data: { teacher_id: teacherId, title: 'Curso' } })).id;
    unitId = (await prisma.unidade.create({ data: { course_id: courseId, title: 'Aula', sequence_order: 1, is_published: true, status: 'published' } })).id;
  });

  describe('estudantes em risco', () => {
    const progress = async (blockIds: string[], studentId: string, daysAgo: number) => {
      const when = new Date(Date.now() - daysAgo * DAY);
      await prisma.progressoBloco.createMany({
        data: blockIds.map((block_id) => ({ block_id, student_id: studentId, is_completed: true, status: 'completed', started_at: when, completed_at: when })),
      });
    };

    const scenario = async () => {
      const blocks = await Promise.all([1, 2, 3, 4, 5].map((i) =>
        prisma.bloco.create({ data: { unit_id: unitId, title: `B${i}`, block_type: 'content', sequence_order: i } })));
      const ids = blocks.map((b) => b.id);
      const mk = async (name: string) => { const u = await mkUser(`${name}@mail.test`); await enroll(u.id); return u.id; };
      const notStarted = await mk('naoiniciou');
      const done = await mk('concluiu');
      const stalled = await mk('parado');
      const active = await mk('ativo');
      await progress(ids, done, 0);
      await progress(ids.slice(0, 2), stalled, 5); // 40% e sem atividade há 5 dias
      await progress(ids.slice(0, 2), active, 0); // 40% mas ativo hoje
      return { notStarted, done, stalled, active };
    };

    it('marca como em risco quem não iniciou ou está parado com pouco progresso, e explica o motivo', async () => {
      const s = await scenario();
      const body = await json(await call('GET', `/api/teacher/units/${unitId}/progress`));
      const byId = new Map<string, any>(body.students.map((st: any) => [st.id, st]));

      assert.equal(byId.get(s.notStarted).risk.is_at_risk, true);
      assert.equal(byId.get(s.notStarted).risk.reason, 'Ainda não iniciou');
      assert.equal(byId.get(s.stalled).risk.is_at_risk, true);
      assert.match(byId.get(s.stalled).risk.reason, /Sem atividade há 5 dias e menos de 50% concluído/);
      assert.equal(byId.get(s.done).risk.is_at_risk, false);
      assert.equal(byId.get(s.done).risk.reason, null);
      assert.equal(byId.get(s.active).risk.is_at_risk, false);
    });

    it('devolve o resumo com as contagens', async () => {
      await scenario();
      const { summary } = await json(await call('GET', `/api/teacher/units/${unitId}/progress`));
      assert.deepEqual(summary, { total: 4, completed: 1, in_progress: 2, not_started: 1, at_risk: 2 });
    });

    it('filtra no servidor por ?status=at_risk sem alterar o resumo', async () => {
      const s = await scenario();
      const body = await json(await call('GET', `/api/teacher/units/${unitId}/progress?status=at_risk`));
      assert.deepEqual(body.students.map((st: any) => st.id).sort(), [s.notStarted, s.stalled].sort());
      assert.equal(body.summary.total, 4);

      const completed = await json(await call('GET', `/api/teacher/units/${unitId}/progress?status=completed`));
      assert.deepEqual(completed.students.map((st: any) => st.id), [s.done]);
    });

    it('o painel do curso também traz o risco e o resumo', async () => {
      const s = await scenario();
      const body = await json(await call('GET', `/api/teacher/courses/${courseId}/students-progress`));
      const risky = body.students.filter((st: any) => st.risk.is_at_risk).map((st: any) => st.id).sort();
      assert.deepEqual(risky, [s.notStarted, s.stalled].sort());
      assert.equal(body.summary.at_risk, 2);
    });

    it('só o professor do curso acessa', async () => {
      assert.equal((await call('GET', `/api/teacher/units/${unitId}/progress`, undefined, otherTeacherId)).status, 403);
    });
  });

  describe('dados da aula publicada', () => {
    it('conta quem acessou e quem concluiu cada bloco e lista os pré-requisitos', async () => {
      const b1 = await prisma.bloco.create({ data: { unit_id: unitId, title: 'Leitura', block_type: 'content', sequence_order: 1, is_required: true } });
      const b2 = await prisma.bloco.create({ data: { unit_id: unitId, title: 'Atividade', block_type: 'activity', sequence_order: 2 } });
      const s1 = await mkUser('a@mail.test');
      const s2 = await mkUser('b@mail.test');
      await enroll(s1.id);
      await enroll(s2.id);
      await prisma.progressoBloco.createMany({ data: [
        { block_id: b1.id, student_id: s1.id, is_completed: true, status: 'completed' },
        { block_id: b1.id, student_id: s2.id, is_completed: false, status: 'in_progress' },
        { block_id: b2.id, student_id: s1.id, is_completed: false, status: 'in_progress' },
      ] });

      const body = await json(await call('GET', `/api/teacher/units/${unitId}/progress`));
      const [leitura, atividade] = body.blocks;
      assert.deepEqual([leitura.students_accessed, leitura.students_completed, leitura.requires], [2, 1, []]);
      assert.deepEqual([atividade.students_accessed, atividade.students_completed, atividade.requires], [1, 0, ['Leitura']]);
      assert.equal(body.unit.is_published, true);
      assert.equal(body.course.title, 'Curso');
      assert.equal(body.discord, null);
      assert.equal(atividade.discord_url, null);
    });

    it('devolve o link direto do canal e do servidor quando há Discord vinculado', async () => {
      const server = await prisma.servidorDiscord.create({
        data: { course_id: courseId, teacher_id: teacherId, discord_guild_id: 'guild-9', server_name: 'Srv', discord_invite_url: 'https://discord.gg/abc' },
      });
      const canal = await prisma.canalDiscord.create({
        data: { server_id: server.id, discord_channel_id: 'chan-7', name: 'duvidas', channel_type: 'text', is_active: true },
      });
      const block = await prisma.bloco.create({ data: { unit_id: unitId, title: 'Debate', block_type: 'interaction', sequence_order: 1 } });
      await prisma.blocoInteracao.create({ data: { block_id: block.id, interaction_type: 'text', channel_id: canal.id } });

      const body = await json(await call('GET', `/api/teacher/units/${unitId}/progress`));
      assert.equal(body.blocks[0].discord_url, 'https://discord.com/channels/guild-9/chan-7');
      assert.deepEqual(body.discord, { server_url: 'https://discord.com/channels/guild-9', invite_url: 'https://discord.gg/abc' });
    });
  });

  describe('correção de entregas', () => {
    let studentId: string;
    let blockId: string;
    let submissionId: string;

    beforeEach(async () => {
      studentId = (await mkUser('aluno@mail.test')).id;
      await enroll(studentId);
      const block = await prisma.bloco.create({ data: { unit_id: unitId, title: 'Tarefa', block_type: 'activity', sequence_order: 1 } });
      blockId = block.id;
      const activity = await prisma.blocoAtividade.create({ data: { block_id: blockId, activity_type: 'assignment', max_score: 10 } });
      submissionId = (await prisma.submissao.create({ data: { activity_block_id: activity.id, student_id: studentId, submission_data: { text_content: 'resposta' } } })).id;
      await prisma.progressoBloco.create({ data: { block_id: blockId, student_id: studentId, is_completed: true, status: 'completed', started_at: new Date(), completed_at: new Date() } });
    });

    const grade = (body: Record<string, unknown>, as = teacherId) => call('POST', `/api/teacher/submissions/${submissionId}/grade`, body, as);
    const progressOf = () => prisma.progressoBloco.findFirst({ where: { block_id: blockId, student_id: studentId } });

    it('aprovar grava nota e feedback e conclui o bloco', async () => {
      await prisma.progressoBloco.deleteMany();
      const res = await grade({ score: 8.5, is_approved: true, feedback_text: '  Muito bom  ' });
      assert.equal(res.status, 200);
      assert.deepEqual(await json(res), { ok: true, status: 'completed', is_approved: true, score: 8.5 });
      const sub = await prisma.submissao.findUnique({ where: { id: submissionId } });
      assert.equal(Number(sub?.score), 8.5);
      assert.equal(sub?.feedback_text, 'Muito bom');
      assert.equal(sub?.graded_by, teacherId);
      const p = await progressOf();
      assert.equal(p?.is_completed, true);
      assert.equal(p?.status, 'completed');
    });

    it('reprovar devolve o bloco para pendente, para o estudante reenviar', async () => {
      const res = await grade({ score: 3, is_approved: false, feedback_text: 'Refaça' });
      assert.equal((await json(res)).status, 'in_progress');
      const p = await progressOf();
      assert.equal(p?.is_completed, false);
      assert.equal(p?.is_approved, false);
      assert.equal(p?.status, 'in_progress');
    });

    it('recusa nota fora do intervalo ou que não é número', async () => {
      for (const score of [-1, 11, 'abc', null, '']) {
        const res = await grade({ score, is_approved: true });
        assert.equal(res.status, 400, `score ${String(score)}`);
        assert.equal((await json(res)).code, 'invalid_grade');
      }
      assert.equal((await prisma.submissao.findUnique({ where: { id: submissionId } }))?.graded_by, null);
    });

    it('exige informar se foi aprovada e limita o tamanho do feedback', async () => {
      assert.equal((await grade({ score: 5 })).status, 400);
      assert.equal((await grade({ score: 5, is_approved: 'sim' })).status, 400);
      assert.equal((await grade({ score: 5, is_approved: true, feedback_text: 'x'.repeat(2001) })).status, 400);
    });

    it('nota igual ao máximo é aceita e só o professor do curso corrige', async () => {
      assert.equal((await grade({ score: 10, is_approved: true })).status, 200);
      assert.equal((await grade({ score: 5, is_approved: true }, otherTeacherId)).status, 403);
    });

    it('nota manual segue o mesmo intervalo e exige estudante matriculado', async () => {
      const manual = (score: unknown, student = studentId) =>
        call('POST', `/api/teacher/blocks/${blockId}/students/${student}/grade`, { score });
      assert.equal((await manual(7)).status, 200);
      assert.equal((await manual(11)).status, 400);
      assert.equal((await manual('x')).status, 400);
      const stranger = await mkUser('fora@mail.test');
      assert.equal((await manual(5, stranger.id)).status, 404);
    });
  });
});
