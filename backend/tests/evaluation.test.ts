/**
 * Testes da avaliação composta: validação da configuração, fórmula personalizada (sem eval) e cálculo da nota final.
 * Banco: o de teste (ver tests/auth.test.ts).
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { PrismaClient } from '@prisma/client';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:dev@localhost:5432/eduhub_test';
if (!/_test(\?|$)/.test(TEST_DB)) throw new Error('TEST_DATABASE_URL deve apontar para um banco que termine em _test');
process.env.DATABASE_URL = TEST_DB;

describe('avaliação composta', () => {
  let prisma: PrismaClient;
  let ev: typeof import('../src/lib/evaluation');

  before(async () => {
    prisma = (await import('../src/lib/prisma')).prisma;
    ev = await import('../src/lib/evaluation');
  });
  after(async () => {
    await prisma.curso.deleteMany();
    await prisma.usuario.deleteMany();
    await prisma.$disconnect();
  });

  describe('configuração', () => {
    it('aceita configurações válidas e rejeita tipo desconhecido', () => {
      assert.equal(ev.validateEvaluationConfig({ evaluationType: 'simple_average', selectedBlocks: ['a'] }), null);
      assert.ok(ev.validateEvaluationConfig({ evaluationType: 'magica' }));
    });

    it('pesos: não negativos, soma maior que zero', () => {
      const base = { evaluationType: 'weighted_average', selectedBlocks: ['a', 'b'] };
      assert.equal(ev.validateEvaluationConfig({ ...base, weights: { a: 2, b: 1 } }), null);
      assert.ok(ev.validateEvaluationConfig({ ...base, weights: { a: 0, b: 0 } }));
      assert.ok(ev.validateEvaluationConfig({ ...base, weights: { a: -1, b: 2 } }));
      assert.ok(ev.validateEvaluationConfig({ ...base, weights: { a: 'x', b: 2 } }));
    });

    it('fórmula: valida sintaxe, variáveis existentes e caracteres permitidos', () => {
      const base = { evaluationType: 'custom', selectedBlocks: ['a', 'b'] };
      assert.equal(ev.validateEvaluationConfig({ ...base, customFormula: '(B1 + B2) / 2 * 0.7' }), null);
      assert.ok(ev.validateEvaluationConfig({ ...base, customFormula: '' }));
      assert.ok(ev.validateEvaluationConfig({ ...base, customFormula: 'B1 +' }));
      assert.ok(ev.validateEvaluationConfig({ ...base, customFormula: '(B1 + B2' }));
      assert.ok(ev.validateEvaluationConfig({ ...base, customFormula: 'B3' }), 'B3 não existe com 2 blocos');
      assert.ok(ev.validateEvaluationConfig({ ...base, customFormula: 'process.exit()' }));
      assert.ok(ev.validateEvaluationConfig({ ...base, customFormula: 'constructor' }));
      assert.ok(ev.validateEvaluationConfig({ ...base, customFormula: 'B1 '.repeat(200) }), 'fórmula longa demais');
    });
  });

  describe('cálculo', () => {
    const items = [
      { id: 'a', points: 8, max: 10 },
      { id: 'b', points: 50, max: 100 },
    ];

    it('média simples em %', () => {
      assert.equal(ev.computeEvaluationScore({ evaluationType: 'simple_average' }, items), 65);
    });
    it('média ponderada divide pela soma dos pesos', () => {
      // (80*3 + 50*1) / 4 = 72.5
      assert.equal(ev.computeEvaluationScore({ evaluationType: 'weighted_average', weights: { a: 3, b: 1 } }, items), 72.5);
      // peso ausente vale 1
      assert.equal(ev.computeEvaluationScore({ evaluationType: 'weighted_average', weights: { a: 1 } }, items), 65);
    });
    it('soma em pontos', () => {
      assert.equal(ev.computeEvaluationScore({ evaluationType: 'sum' }, items), 58);
    });
    it('fórmula respeita precedência, parênteses, vírgula decimal e sinal', () => {
      const f = (formula: string) => ev.computeEvaluationScore({ evaluationType: 'custom', customFormula: formula }, items);
      assert.equal(f('B1 + B2 * 2'), 108);
      assert.equal(f('(B1 + B2) * 2'), 116);
      assert.equal(f('b1 * 0,5'), 4);
      assert.equal(f('-B1 + 10'), 2);
      assert.equal(f('(B1 + B2) / 2'), 29);
    });
    it('fórmula com divisão por zero falha em vez de gerar Infinity', () => {
      assert.throws(() => ev.computeEvaluationScore({ evaluationType: 'custom', customFormula: 'B1 / (B2 - 50)' }, items));
    });
  });

  describe('recálculo no banco', () => {
    let studentId: string;
    let unitId: string;
    let blocks: { quiz: string; task: string; evalId: string };

    beforeEach(async () => {
      await prisma.curso.deleteMany();
      await prisma.usuario.deleteMany();
      const teacher = await prisma.usuario.create({ data: { name: 'Prof', email: 'p@mail.test', role: 'teacher', profile_completed: true } });
      studentId = (await prisma.usuario.create({ data: { name: 'Al', email: 'a@mail.test', role: 'student', profile_completed: true } })).id;
      const course = await prisma.curso.create({ data: { teacher_id: teacher.id, title: 'C' } });
      const unit = await prisma.unidade.create({ data: { course_id: course.id, title: 'U', sequence_order: 1, is_published: true, status: 'published' } });
      unitId = unit.id;

      const quizDef = await prisma.questionario.create({ data: { title: 'Q', created_by: teacher.id } });
      await prisma.questaoQuestionario.create({ data: { quiz_id: quizDef.id, statement: 'q', sequence_order: 1, score: 10 } });
      const quiz = await prisma.bloco.create({ data: { unit_id: unit.id, title: 'Quiz', block_type: 'activity', sequence_order: 1 } });
      const quizAct = await prisma.blocoAtividade.create({ data: { block_id: quiz.id, activity_type: 'quiz', quiz_id: quizDef.id } });
      const task = await prisma.bloco.create({ data: { unit_id: unit.id, title: 'Tarefa', block_type: 'activity', sequence_order: 2 } });
      const taskAct = await prisma.blocoAtividade.create({ data: { block_id: task.id, activity_type: 'assignment', max_score: 100 } });
      const evalBlock = await prisma.bloco.create({
        data: {
          unit_id: unit.id, title: 'Nota', block_type: 'evaluation', sequence_order: 3,
          config_json: { evaluationType: 'weighted_average', selectedBlocks: [quiz.id, task.id], weights: { [quiz.id]: 1, [task.id]: 3 }, passingScore: 70 },
        },
      });
      blocks = { quiz: quiz.id, task: task.id, evalId: evalBlock.id };

      await prisma.submissao.create({ data: { activity_block_id: quizAct.id, student_id: studentId, attempt_number: 1, score: 10 } });
      await prisma.submissao.create({ data: { activity_block_id: taskAct.id, student_id: studentId, attempt_number: 1 } });
      for (const id of [quiz.id, task.id]) {
        await prisma.progressoBloco.create({ data: { block_id: id, student_id: studentId, status: 'completed', is_completed: true } });
      }
    });

    const evalProgress = () => prisma.progressoBloco.findFirst({ where: { block_id: blocks.evalId, student_id: studentId } });

    it('espera a correção do professor antes de calcular', async () => {
      await ev.recalculateEvaluationBlocks(prisma, unitId, studentId);
      assert.equal(await evalProgress(), null);
    });

    it('depois de corrigida, usa pesos sobre a % de cada bloco e define aprovação', async () => {
      // quiz 100% (peso 1) + tarefa 60% (peso 3) = 70 -> aprovado com mínimo 70
      await prisma.submissao.updateMany({ where: { score: null }, data: { score: 60, graded_at: new Date(), is_approved: true } });
      await ev.recalculateEvaluationBlocks(prisma, unitId, studentId);
      assert.equal((await evalProgress())?.is_approved, true);

      await prisma.submissao.updateMany({ where: { score: 60 }, data: { score: 50 } });
      await ev.recalculateEvaluationBlocks(prisma, unitId, studentId);
      assert.equal((await evalProgress())?.is_approved, false); // 62,5 < 70
    });

    it('o resultado informa a nota final, a unidade e quanto falta', async () => {
      const evalBlock = await prisma.bloco.findFirstOrThrow({ where: { id: blocks.evalId } });
      let result = await ev.evaluateForStudent(prisma, evalBlock, studentId);
      assert.deepEqual(result, { status: 'waiting', done: 1, total: 2 }); // tarefa entregue, ainda sem correção

      await prisma.submissao.updateMany({ where: { score: null }, data: { score: 60, graded_at: new Date() } });
      result = await ev.evaluateForStudent(prisma, evalBlock, studentId);
      assert.deepEqual(result, { status: 'ready', score: 70, unit: 'percent', passing_score: 70, passed: true });

      await prisma.bloco.update({ where: { id: blocks.evalId }, data: { config_json: { evaluationType: 'sum', selectedBlocks: [blocks.quiz, blocks.task] } } });
      const sum = await ev.evaluateForStudent(prisma, await prisma.bloco.findFirstOrThrow({ where: { id: blocks.evalId } }), studentId);
      assert.deepEqual(sum, { status: 'ready', score: 70, unit: 'points', passing_score: 60, passed: true }); // 10 + 60
    });

    it('configuração inválida salva por outro caminho não calcula nada', async () => {
      await prisma.submissao.updateMany({ where: { score: null }, data: { score: 100, graded_at: new Date() } });
      await prisma.bloco.update({ where: { id: blocks.evalId }, data: { config_json: { evaluationType: 'custom', selectedBlocks: [blocks.quiz], customFormula: 'B2' } } });
      await ev.recalculateEvaluationBlocks(prisma, unitId, studentId);
      assert.equal(await evalProgress(), null);
    });
  });
});
