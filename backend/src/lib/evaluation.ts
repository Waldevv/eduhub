import type { Prisma, PrismaClient } from '@prisma/client';
import { maxScoreForBlock } from './grading';

type Db = PrismaClient | Prisma.TransactionClient;

export const EVALUATION_TYPES = ['simple_average', 'weighted_average', 'sum', 'custom'] as const;
export type EvaluationType = (typeof EVALUATION_TYPES)[number];
export const MAX_FORMULA_LENGTH = 300;
const DEFAULT_PASSING_SCORE = 60;

// ---------------------------------------------------------------------------
// Fórmula personalizada: analisador próprio (sem eval/Function). Aceita números,
// B1, B2... (nota em pontos do N-ésimo bloco escolhido), + - * / e parênteses.
// ---------------------------------------------------------------------------

type Node =
  | { t: 'num'; v: number }
  | { t: 'var'; n: number }
  | { t: 'neg'; a: Node }
  | { t: 'bin'; op: '+' | '-' | '*' | '/'; a: Node; b: Node };

class FormulaError extends Error {}

function tokenize(src: string): string[] {
  const tokens: string[] = [];
  const re = /\s*(?:(\d+(?:[.,]\d+)?)|([Bb]\d+)|([-+*/()])|(\S))/y;
  let m: RegExpExecArray | null;
  while (re.lastIndex < src.length && (m = re.exec(src))) {
    if (m[4]) throw new FormulaError(`Caractere não permitido na fórmula: "${m[4]}"`);
    tokens.push((m[1] ?? m[2] ?? m[3]).replace(',', '.'));
  }
  return tokens;
}

export function parseFormula(src: string): Node {
  if (typeof src !== 'string' || !src.trim()) throw new FormulaError('Informe a fórmula.');
  if (src.length > MAX_FORMULA_LENGTH) throw new FormulaError(`A fórmula pode ter no máximo ${MAX_FORMULA_LENGTH} caracteres.`);
  const tokens = tokenize(src);
  let pos = 0;

  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function primary(): Node {
    const tk = next();
    if (tk === undefined) throw new FormulaError('A fórmula terminou antes do esperado.');
    if (tk === '(') {
      const inner = expr();
      if (next() !== ')') throw new FormulaError('Falta fechar um parêntese.');
      return inner;
    }
    if (tk === '-') return { t: 'neg', a: primary() };
    if (tk === '+') return primary();
    if (/^[Bb]\d+$/.test(tk)) {
      const n = Number(tk.slice(1));
      if (n < 1) throw new FormulaError('Os blocos começam em B1.');
      return { t: 'var', n };
    }
    if (/^\d/.test(tk)) return { t: 'num', v: Number(tk) };
    throw new FormulaError(`Símbolo inesperado na fórmula: "${tk}"`);
  }
  function term(): Node {
    let left = primary();
    while (peek() === '*' || peek() === '/') left = { t: 'bin', op: next() as '*' | '/', a: left, b: primary() };
    return left;
  }
  function expr(): Node {
    let left = term();
    while (peek() === '+' || peek() === '-') left = { t: 'bin', op: next() as '+' | '-', a: left, b: term() };
    return left;
  }

  const tree = expr();
  if (pos < tokens.length) throw new FormulaError(`Símbolo inesperado na fórmula: "${tokens[pos]}"`);
  return tree;
}

function evaluate(node: Node, vars: number[]): number {
  switch (node.t) {
    case 'num': return node.v;
    case 'var': {
      if (node.n > vars.length) throw new FormulaError(`B${node.n} não existe: a avaliação tem ${vars.length} bloco(s).`);
      return vars[node.n - 1];
    }
    case 'neg': return -evaluate(node.a, vars);
    case 'bin': {
      const a = evaluate(node.a, vars);
      const b = evaluate(node.b, vars);
      if (node.op === '+') return a + b;
      if (node.op === '-') return a - b;
      if (node.op === '*') return a * b;
      if (b === 0) throw new FormulaError('A fórmula divide por zero.');
      return a / b;
    }
  }
}

function maxVarIndex(node: Node): number {
  if (node.t === 'var') return node.n;
  if (node.t === 'neg') return maxVarIndex(node.a);
  if (node.t === 'bin') return Math.max(maxVarIndex(node.a), maxVarIndex(node.b));
  return 0;
}

// ---------------------------------------------------------------------------
// Validação da configuração (salvar bloco) e cálculo da nota
// ---------------------------------------------------------------------------

/** Devolve a mensagem do primeiro problema da configuração de um bloco de avaliação, ou null se estiver válida. */
export function validateEvaluationConfig(cfg: unknown): string | null {
  const c = (cfg && typeof cfg === 'object' ? cfg : {}) as Record<string, unknown>;
  const type = (c.evaluationType as string | undefined) ?? 'simple_average';
  if (!EVALUATION_TYPES.includes(type as EvaluationType)) return 'Tipo de avaliação inválido.';

  const selected = Array.isArray(c.selectedBlocks) ? (c.selectedBlocks as unknown[]) : [];
  if (selected.some((id) => typeof id !== 'string')) return 'Lista de blocos inválida.';
  if (new Set(selected).size !== selected.length) return 'Há blocos repetidos na avaliação.';

  if (c.passingScore !== undefined && c.passingScore !== null && c.passingScore !== '') {
    const p = Number(c.passingScore);
    if (!Number.isFinite(p) || p < 0) return 'A nota mínima precisa ser um número maior ou igual a zero.';
  }

  if (type === 'weighted_average') {
    const weights = (c.weights && typeof c.weights === 'object' ? c.weights : {}) as Record<string, unknown>;
    let total = 0;
    for (const id of selected as string[]) {
      const w = weights[id] === undefined ? 1 : Number(weights[id]);
      if (!Number.isFinite(w) || w < 0) return 'Os pesos precisam ser números maiores ou iguais a zero.';
      total += w;
    }
    if (selected.length > 0 && total <= 0) return 'A soma dos pesos precisa ser maior que zero.';
  }

  if (type === 'custom') {
    try {
      const tree = parseFormula(String(c.customFormula ?? ''));
      if (selected.length > 0 && maxVarIndex(tree) > selected.length) {
        return `A fórmula usa B${maxVarIndex(tree)}, mas só há ${selected.length} bloco(s) selecionado(s).`;
      }
    } catch (e) {
      if (e instanceof FormulaError) return e.message;
      throw e;
    }
  }
  return null;
}

export interface EvaluationItem {
  id: string;
  /** nota obtida em pontos */
  points: number;
  /** pontuação máxima do bloco */
  max: number;
}

/**
 * Nota final. Médias (simples e ponderada) são em % (0 a 100) para blocos de escalas diferentes poderem se misturar;
 * soma e fórmula personalizada trabalham em pontos.
 */
export function computeEvaluationScore(cfg: Record<string, unknown>, items: EvaluationItem[]): number {
  const type = (cfg.evaluationType as string | undefined) ?? 'simple_average';
  if (items.length === 0) return 0;
  const pct = (i: EvaluationItem) => (i.max > 0 ? (i.points / i.max) * 100 : 0);

  if (type === 'sum') return items.reduce((s, i) => s + i.points, 0);

  if (type === 'weighted_average') {
    const weights = (cfg.weights && typeof cfg.weights === 'object' ? cfg.weights : {}) as Record<string, unknown>;
    let total = 0;
    let acc = 0;
    for (const i of items) {
      const w = weights[i.id] === undefined ? 1 : Number(weights[i.id]);
      total += w;
      acc += pct(i) * w;
    }
    if (total <= 0) throw new FormulaError('A soma dos pesos precisa ser maior que zero.');
    return acc / total;
  }

  if (type === 'custom') {
    return evaluate(parseFormula(String(cfg.customFormula ?? '')), items.map((i) => i.points));
  }

  return items.reduce((s, i) => s + pct(i), 0) / items.length;
}

/** Pontuação máxima de um bloco-fonte: a soma das questões do quiz ou a máxima configurada. */
async function sourceMax(db: Db, block: { id: string; activity: { quiz_id: string | null } | null }): Promise<number> {
  if (block.activity?.quiz_id) {
    const agg = await db.questaoQuestionario.aggregate({ where: { quiz_id: block.activity.quiz_id }, _sum: { score: true } });
    const total = Number(agg._sum.score ?? 0);
    if (total > 0) return total;
  }
  return maxScoreForBlock(db, block.id);
}

export type EvaluationResult =
  | { status: 'ready'; score: number; unit: 'percent' | 'points'; passing_score: number; passed: boolean }
  /** falta concluir algum bloco escolhido ou o professor corrigir uma entrega */
  | { status: 'waiting'; done: number; total: number }
  /** sem blocos escolhidos ou configuração inválida */
  | { status: 'unavailable' };

export function evaluationUnit(cfg: Record<string, unknown>): 'percent' | 'points' {
  const type = (cfg.evaluationType as string | undefined) ?? 'simple_average';
  return type === 'sum' || type === 'custom' ? 'points' : 'percent';
}

/** Nota final do estudante num bloco de avaliação, com as mesmas regras usadas para aprovar. */
export async function evaluateForStudent(
  db: Db,
  evalBlock: { unit_id: string; config_json: unknown },
  studentId: string,
): Promise<EvaluationResult> {
  const cfg = (evalBlock.config_json as Record<string, unknown>) ?? {};
  const selectedIds = Array.isArray(cfg.selectedBlocks) ? (cfg.selectedBlocks as string[]) : [];
  if (selectedIds.length === 0 || validateEvaluationConfig(cfg)) return { status: 'unavailable' };

  // B1, B2... seguem a ordem dos blocos na aula, a mesma mostrada ao professor
  const sources = await db.bloco.findMany({
    where: { id: { in: selectedIds }, unit_id: evalBlock.unit_id },
    include: { activity: true },
    orderBy: { sequence_order: 'asc' },
  });
  if (sources.length !== selectedIds.length) return { status: 'unavailable' }; // algum bloco foi removido

  const progress = await db.progressoBloco.findMany({ where: { student_id: studentId, block_id: { in: selectedIds } } });
  const done = new Map(progress.map((p) => [p.block_id, p.is_completed]));
  const completed = selectedIds.filter((id) => done.get(id)).length;
  if (completed < selectedIds.length) return { status: 'waiting', done: completed, total: selectedIds.length };

  const items: EvaluationItem[] = [];
  let waitingGrade = false;
  for (const b of sources) {
    let points = 0;
    if (b.activity) {
      // melhor nota ou última, conforme a regra do bloco
      const subs = await db.submissao.findMany({
        where: { activity_block_id: b.activity.id, student_id: studentId },
        orderBy: { submitted_at: 'desc' },
      });
      // entrega de atividade avaliada pelo professor só entra na conta depois de corrigida
      if (b.activity.activity_type !== 'quiz' && subs.length > 0 && !subs.some((s) => s.graded_at)) waitingGrade = true;
      const scores = subs.filter((s) => b.activity!.activity_type === 'quiz' || s.graded_at).map((s) => Number(s.score ?? 0));
      if (scores.length > 0) points = b.activity.attempt_rule === 'last' ? scores[0] : Math.max(...scores);
    }
    items.push({ id: b.id, points, max: await sourceMax(db, b) });
  }
  if (waitingGrade) return { status: 'waiting', done: selectedIds.length - 1, total: selectedIds.length };

  let score: number;
  try {
    score = computeEvaluationScore(cfg, items);
  } catch (e) {
    if (e instanceof FormulaError) return { status: 'unavailable' };
    throw e;
  }
  const passingRaw = cfg.passingScore;
  const passing_score = passingRaw === undefined || passingRaw === null || passingRaw === '' ? DEFAULT_PASSING_SCORE : Number(passingRaw);
  return { status: 'ready', score, unit: evaluationUnit(cfg), passing_score, passed: score >= passing_score };
}

/**
 * Recalcula os blocos de avaliação da aula para um estudante: quando todos os blocos escolhidos estão concluídos
 * (e corrigidos), grava a aprovação no progresso do bloco de avaliação.
 */
export async function recalculateEvaluationBlocks(db: Db, unitId: string, studentId: string): Promise<void> {
  const evalBlocks = await db.bloco.findMany({
    where: { unit_id: unitId, block_type: 'evaluation', status: { not: 'disabled' } },
  });

  for (const evalBlock of evalBlocks) {
    const result = await evaluateForStudent(db, evalBlock, studentId);
    if (result.status !== 'ready') continue;
    await db.progressoBloco.upsert({
      where: { block_id_student_id: { block_id: evalBlock.id, student_id: studentId } },
      update: { is_completed: true, is_approved: result.passed, status: 'completed', completed_at: new Date() },
      create: {
        block_id: evalBlock.id, student_id: studentId,
        status: 'completed', is_completed: true, is_approved: result.passed,
        started_at: new Date(), completed_at: new Date(),
      },
    });
  }
}
