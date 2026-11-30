/**
 * Testes de "Gerenciar Alunos": remover e restaurar estudante, convite não reabre matrícula removida,
 * novo código de convite e permissões. Banco: o de teste (ver tests/auth.test.ts).
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { PrismaClient } from '@prisma/client';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:dev@localhost:5432/eduhub_test';
if (!/_test(\?|$)/.test(TEST_DB)) throw new Error('TEST_DATABASE_URL deve apontar para um banco que termine em _test');
process.env.DATABASE_URL = TEST_DB;
process.env.JWT_SECRET = 'test-secret';

describe('gerenciar alunos', () => {
  let server: Server;
  let base: string;
  let prisma: PrismaClient;
  let jwt: typeof import('jsonwebtoken');
  let teacherId: string;
  let otherTeacherId: string;
  let studentId: string;
  let courseId: string;

  const tok = (id: string, role: string) => jwt.sign({ id, role, profile_completed: true }, process.env.JWT_SECRET!);
  const call = (method: string, path: string, who: string, role = 'teacher') =>
    fetch(base + path, { method, headers: { Authorization: `Bearer ${tok(who, role)}` } });
  const status = async () => (await prisma.matricula.findFirstOrThrow({ where: { student_id: studentId } })).status;

  before(async () => {
    const express = (await import('express')).default;
    jwt = (await import('jsonwebtoken')).default;
    prisma = (await import('../src/lib/prisma')).prisma;
    const app = express();
    app.use(express.json());
    app.use('/api/courses', (await import('../src/routes/courses')).default);
    app.use('/api/student', (await import('../src/routes/student')).default);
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
    teacherId = (await prisma.usuario.create({ data: { name: 'Prof', email: 'p@mail.test', role: 'teacher', profile_completed: true } })).id;
    otherTeacherId = (await prisma.usuario.create({ data: { name: 'Outro', email: 'o@mail.test', role: 'teacher', profile_completed: true } })).id;
    studentId = (await prisma.usuario.create({ data: { name: 'Ana', email: 'a@mail.test', role: 'student', profile_completed: true } })).id;
    const course = await prisma.curso.create({ data: { teacher_id: teacherId, title: 'Curso', invite_code: 'ABC123' } });
    courseId = course.id;
    await prisma.matricula.create({ data: { course_id: courseId, student_id: studentId } });
  });

  it('remover tira o estudante do curso, bloqueia o acesso e guarda o progresso', async () => {
    const unit = await prisma.unidade.create({ data: { course_id: courseId, title: 'U', sequence_order: 1, is_published: true, status: 'published' } });
    const block = await prisma.bloco.create({ data: { unit_id: unit.id, title: 'B', block_type: 'content', sequence_order: 1 } });
    await prisma.progressoBloco.create({ data: { block_id: block.id, student_id: studentId, status: 'completed', is_completed: true } });

    assert.equal((await call('GET', `/api/student/courses/${courseId}`, studentId, 'student')).status, 200);
    assert.equal((await call('DELETE', `/api/courses/${courseId}/students/${studentId}`, teacherId)).status, 204);
    assert.equal(await status(), 'removed');

    assert.equal((await call('GET', `/api/student/courses/${courseId}`, studentId, 'student')).status, 403);
    assert.equal((await call('GET', `/api/student/units/${unit.id}`, studentId, 'student')).status, 403);
    assert.equal(await prisma.progressoBloco.count(), 1, 'progresso fica guardado');

    const removed = (await (await call('GET', `/api/courses/${courseId}/students/removed`, teacherId)).json()) as any[];
    assert.deepEqual(removed.map((s) => s.name), ['Ana']);
  });

  it('remover duas vezes não dá erro', async () => {
    await call('DELETE', `/api/courses/${courseId}/students/${studentId}`, teacherId);
    assert.equal((await call('DELETE', `/api/courses/${courseId}/students/${studentId}`, teacherId)).status, 204);
  });

  it('o convite não reabre a matrícula de quem foi removido; só o professor restaura', async () => {
    await call('DELETE', `/api/courses/${courseId}/students/${studentId}`, teacherId);
    const join = await call('POST', '/api/courses/join/ABC123', studentId, 'student');
    assert.equal(join.status, 403);
    assert.equal(((await join.json()) as any).code, 'removed');
    assert.equal(await status(), 'removed');

    assert.equal((await call('POST', `/api/courses/${courseId}/students/${studentId}/restore`, teacherId)).status, 200);
    assert.equal(await status(), 'active');
    assert.equal((await call('GET', `/api/student/courses/${courseId}`, studentId, 'student')).status, 200);
  });

  it('novo código de convite invalida o antigo', async () => {
    const res = await call('POST', `/api/courses/${courseId}/invite/regenerate`, teacherId);
    const { invite_code } = (await res.json()) as any;
    assert.match(invite_code, /^[A-Z0-9]{6}$/);
    assert.notEqual(invite_code, 'ABC123');
    assert.equal((await call('GET', '/api/courses/join/ABC123', studentId, 'student')).status, 404);
    assert.equal((await call('GET', `/api/courses/join/${invite_code}`, studentId, 'student')).status, 200);
  });

  it('só o professor do curso mexe nos alunos e no convite', async () => {
    assert.equal((await call('DELETE', `/api/courses/${courseId}/students/${studentId}`, otherTeacherId)).status, 403);
    assert.equal((await call('POST', `/api/courses/${courseId}/students/${studentId}/restore`, otherTeacherId)).status, 403);
    assert.equal((await call('POST', `/api/courses/${courseId}/invite/regenerate`, otherTeacherId)).status, 403);
    assert.equal((await call('GET', `/api/courses/${courseId}/students/removed`, otherTeacherId)).status, 403);
    assert.equal((await call('DELETE', `/api/courses/${courseId}/students/${otherTeacherId}`, teacherId)).status, 404);
    assert.equal(await status(), 'active');
  });

  describe('pré-visualização como estudante', () => {
    let unit1: string;
    let unit2: string;
    let block2: string;

    beforeEach(async () => {
      await prisma.matricula.deleteMany(); // o professor não está matriculado
      unit1 = (await prisma.unidade.create({ data: { course_id: courseId, title: 'U1', sequence_order: 1, is_published: true, status: 'published' } })).id;
      // a segunda aula é rascunho e a primeira não foi concluída: nada disso trava a pré-visualização
      unit2 = (await prisma.unidade.create({ data: { course_id: courseId, title: 'U2', sequence_order: 2, is_published: false, status: 'draft' } })).id;
      await prisma.bloco.create({ data: { unit_id: unit1, title: 'Leitura', block_type: 'content', sequence_order: 1, is_required: true } });
      block2 = (await prisma.bloco.create({ data: { unit_id: unit2, title: 'Texto', block_type: 'content', sequence_order: 1 } })).id;
      await prisma.bloco.create({ data: { unit_id: unit2, title: 'Depois', block_type: 'content', sequence_order: 2 } });
    });

    it('professor do curso vê o curso e as aulas (inclusive rascunho) sem travas e sem matrícula', async () => {
      const course = (await (await call('GET', `/api/student/courses/${courseId}`, teacherId, 'teacher')).json()) as any;
      assert.equal(course.preview, true);
      assert.deepEqual(course.units.map((u: any) => [u.title, u.is_locked]), [['U1', false], ['U2', false]]);

      const unit = (await (await call('GET', `/api/student/units/${unit2}`, teacherId, 'teacher')).json()) as any;
      assert.equal(unit.preview, true);
      assert.deepEqual(unit.blocks.map((b: any) => b.student_status), ['available', 'available']);
    });

    it('nada é gravado: nenhuma matrícula, progresso ou ausência é criada', async () => {
      await prisma.blocoInteracao.create({ data: { block_id: block2, interaction_type: 'voice', scheduled_at: new Date(Date.now() - 48 * 3600_000) } }).catch(() => {});
      await call('GET', `/api/student/units/${unit2}`, teacherId, 'teacher');
      assert.equal(await prisma.progressoBloco.count(), 0);
      assert.equal(await prisma.matricula.count(), 0);
    });

    it('ações são recusadas como somente leitura', async () => {
      const res = await call('POST', `/api/student/blocks/${block2}/complete`, teacherId, 'teacher');
      assert.equal(res.status, 403);
      assert.equal(((await res.json()) as any).code, 'preview_readonly');
      assert.equal(await prisma.progressoBloco.count(), 0);
    });

    it('outro professor e estudante de fora continuam sem acesso', async () => {
      assert.equal((await call('GET', `/api/student/courses/${courseId}`, otherTeacherId, 'teacher')).status, 403);
      assert.equal((await call('GET', `/api/student/units/${unit1}`, studentId, 'student')).status, 403); // matrícula apagada no setup
    });

    it('estudante matriculado não vê aulas em rascunho nem destrava nada', async () => {
      await prisma.matricula.create({ data: { course_id: courseId, student_id: studentId } });
      const course = (await (await call('GET', `/api/student/courses/${courseId}`, studentId, 'student')).json()) as any;
      assert.equal(course.preview, false);
      assert.deepEqual(course.units.map((u: any) => u.title), ['U1']);
    });
  });

  describe('estudante sai do curso', () => {
    it('sai, perde o acesso, o progresso fica guardado e volta pelo mesmo código de convite', async () => {
      const unit = await prisma.unidade.create({ data: { course_id: courseId, title: 'U', sequence_order: 1, is_published: true, status: 'published' } });
      const block = await prisma.bloco.create({ data: { unit_id: unit.id, title: 'B', block_type: 'content', sequence_order: 1 } });
      await prisma.progressoBloco.create({ data: { block_id: block.id, student_id: studentId, status: 'completed', is_completed: true } });

      assert.equal((await call('POST', `/api/student/courses/${courseId}/leave`, studentId, 'student')).status, 200);
      assert.equal(await status(), 'left');
      assert.equal((await call('GET', `/api/student/courses/${courseId}`, studentId, 'student')).status, 403);
      assert.deepEqual(await (await call('GET', '/api/student/courses', studentId, 'student')).json(), []);
      assert.equal(await prisma.progressoBloco.count(), 1, 'o progresso fica guardado');
      // quem saiu por conta própria não aparece como "removido" para o professor
      assert.deepEqual(await (await call('GET', `/api/courses/${courseId}/students/removed`, teacherId)).json(), []);

      // volta pelo mesmo código, sem o professor precisar fazer nada
      const join = await call('POST', '/api/courses/join/ABC123', studentId, 'student');
      assert.equal(join.status, 200);
      assert.equal(await status(), 'active');
      assert.equal((await call('GET', `/api/student/courses/${courseId}`, studentId, 'student')).status, 200);
      assert.equal(await prisma.progressoBloco.count(), 1);
      assert.equal(await prisma.matricula.count(), 1, 'a mesma matrícula é reaberta, sem duplicar');
    });

    it('sair duas vezes não dá erro', async () => {
      await call('POST', `/api/student/courses/${courseId}/leave`, studentId, 'student');
      assert.equal((await call('POST', `/api/student/courses/${courseId}/leave`, studentId, 'student')).status, 200);
      assert.equal(await status(), 'left');
    });

    it('quem foi removido pelo professor não "sai" nem volta: continua removido', async () => {
      await call('DELETE', `/api/courses/${courseId}/students/${studentId}`, teacherId);
      const res = await call('POST', `/api/student/courses/${courseId}/leave`, studentId, 'student');
      assert.equal(res.status, 403);
      assert.equal(((await res.json()) as any).code, 'removed');
      assert.equal(await status(), 'removed');
    });

    it('quem não está no curso recebe 404 e o professor do curso não pode "sair" dele', async () => {
      const other = (await prisma.usuario.create({ data: { name: 'Beto', email: 'b@mail.test', role: 'student', profile_completed: true } })).id;
      assert.equal((await call('POST', `/api/student/courses/${courseId}/leave`, other, 'student')).status, 404);
      const own = await call('POST', `/api/student/courses/${courseId}/leave`, teacherId, 'teacher');
      assert.equal(own.status, 403);
      assert.equal(((await own.json()) as any).code, 'own_course');
    });
  });
});
