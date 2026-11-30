/**
 * Testes do convite para curso (GET/POST /api/courses/join/:code): inválido, expirado, já inscrito.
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

describe('convite para curso', () => {
  let server: Server;
  let base: string;
  let prisma: PrismaClient;
  let jwt: typeof import('jsonwebtoken');
  let teacherId: string;
  let studentId: string;

  const token = (id: string, role: string) => jwt.sign({ id, role, profile_completed: true }, process.env.JWT_SECRET!);
  const call = (method: string, path: string, auth?: string) =>
    fetch(base + path, { method, headers: auth ? { Authorization: `Bearer ${auth}` } : {} });
  const mkCourse = (code: string, extra: Record<string, unknown> = {}) =>
    prisma.curso.create({ data: { teacher_id: teacherId, title: `Curso ${code}`, invite_code: code, ...extra } as any });

  before(async () => {
    const express = (await import('express')).default;
    jwt = (await import('jsonwebtoken')).default;
    prisma = (await import('../src/lib/prisma')).prisma;
    const router = (await import('../src/routes/courses')).default;
    const app = express();
    app.use(express.json());
    app.use('/api/courses', router);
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
    teacherId = (await prisma.usuario.create({ data: { name: 'Prof', email: 'prof@mail.test', role: 'teacher', profile_completed: true } })).id;
    studentId = (await prisma.usuario.create({ data: { name: 'Aluno', email: 'aluno@mail.test', role: 'student', profile_completed: true } })).id;
  });

  it('código inexistente responde 404 com code invalid', async () => {
    const res = await call('GET', '/api/courses/join/NAOEXISTE');
    assert.equal(res.status, 404);
    assert.equal(((await res.json()) as any).code, 'invalid');
  });

  it('curso ativo devolve os dados públicos', async () => {
    await mkCourse('ABC123', { description: 'Descricao' });
    const res = await call('GET', '/api/courses/join/abc123');
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.title, 'Curso ABC123');
    assert.equal(body.enrollments, 0);
  });

  it('convite de curso com data de fim passada responde 410 expired', async () => {
    await mkCourse('OLD111', { end_date: new Date('2020-01-01') });
    const res = await call('GET', '/api/courses/join/OLD111');
    assert.equal(res.status, 410);
    assert.equal(((await res.json()) as any).code, 'expired');
  });

  it('data de fim hoje ainda vale (até o fim do dia)', async () => {
    await mkCourse('TODAY1', { end_date: new Date() });
    assert.equal((await call('GET', '/api/courses/join/TODAY1')).status, 200);
  });

  it('curso arquivado também expira', async () => {
    await mkCourse('ARQ111', { status: 'archived' });
    assert.equal((await call('GET', '/api/courses/join/ARQ111')).status, 410);
  });

  it('entrar exige login', async () => {
    await mkCourse('ABC123');
    assert.equal((await call('POST', '/api/courses/join/ABC123')).status, 401);
  });

  it('entrar cria a matrícula e entrar de novo responde 409 already_enrolled', async () => {
    const course = await mkCourse('ABC123');
    const first = await call('POST', '/api/courses/join/ABC123', token(studentId, 'student'));
    assert.equal(first.status, 200);
    assert.equal(((await first.json()) as any).course_id, course.id);

    const second = await call('POST', '/api/courses/join/ABC123', token(studentId, 'student'));
    assert.equal(second.status, 409);
    const body = (await second.json()) as any;
    assert.equal(body.code, 'already_enrolled');
    assert.equal(body.course_id, course.id);
    assert.equal(await prisma.matricula.count(), 1);
  });

  it('entrar em convite expirado responde 410 e não matricula', async () => {
    await mkCourse('OLD111', { end_date: new Date('2020-01-01') });
    const res = await call('POST', '/api/courses/join/OLD111', token(studentId, 'student'));
    assert.equal(res.status, 410);
    assert.equal(await prisma.matricula.count(), 0);
  });

  it('o professor não entra no próprio curso', async () => {
    await mkCourse('ABC123');
    const res = await call('POST', '/api/courses/join/ABC123', token(teacherId, 'teacher'));
    assert.equal(res.status, 403);
    assert.equal(((await res.json()) as any).code, 'own_course');
  });

  it('quem foi removido pelo professor não volta pelo convite (só o professor restaura)', async () => {
    const course = await mkCourse('ABC123');
    await prisma.matricula.create({ data: { course_id: course.id, student_id: studentId, status: 'removed' } });
    const res = await call('POST', '/api/courses/join/ABC123', token(studentId, 'student'));
    assert.equal(res.status, 403);
    assert.equal(((await res.json()) as any).code, 'removed');
    assert.equal((await prisma.matricula.findFirst())?.status, 'removed');
  });
});
