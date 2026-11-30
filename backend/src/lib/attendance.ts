import type { Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

/** Quanto antes do horário marcado já vale entrar no canal. */
export const WINDOW_BEFORE_MS = 30 * 60 * 1000;
export const DEFAULT_JOIN_WINDOW_MINUTES = 30;

/** "Janela de entrada" configurada pelo professor no bloco (minutos depois do horário marcado). */
export function joinWindowMinutes(config: unknown): number {
  const value = Number((config as Record<string, unknown> | null)?.joinWindowMinutes);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_JOIN_WINDOW_MINUTES;
}

/** Entrar vale de 30 min antes até o fim da janela de entrada; sem horário marcado vale sempre. */
export function isWithinEventWindow(now: Date, scheduledAt: Date | null, windowMinutes = DEFAULT_JOIN_WINDOW_MINUTES): boolean {
  if (!scheduledAt) return true;
  const t = now.getTime();
  const s = scheduledAt.getTime();
  return t >= s - WINDOW_BEFORE_MS && t <= s + windowMinutes * 60_000;
}

/** Depois do fim da janela de entrada, quem não entrou está ausente (a mesma regra que libera os blocos seguintes). */
export function eventHasEnded(now: Date, scheduledAt: Date | null, windowMinutes = DEFAULT_JOIN_WINDOW_MINUTES): boolean {
  return !!scheduledAt && now.getTime() > scheduledAt.getTime() + windowMinutes * 60_000;
}

/** O bot registra a entrada do estudante no canal de voz do encontro. Entrar de novo não apaga a primeira entrada. */
export async function recordJoin(db: Db, blockId: string, studentId: string, now = new Date()): Promise<void> {
  const existing = await db.presencaBloco.findUnique({ where: { block_id_student_id: { block_id: blockId, student_id: studentId } } });
  if (!existing) {
    await db.presencaBloco.create({ data: { block_id: blockId, student_id: studentId, first_joined_at: now, open_since: now } });
  } else if (!existing.open_since) {
    await db.presencaBloco.update({ where: { id: existing.id }, data: { open_since: now, first_joined_at: existing.first_joined_at ?? now } });
  }
}

/** Ao sair do canal, soma o tempo da sessão aberta. Sair sem ter entrado (ou duas vezes) não faz nada. */
export async function recordLeave(db: Db, blockId: string, studentId: string, now = new Date()): Promise<void> {
  const existing = await db.presencaBloco.findUnique({ where: { block_id_student_id: { block_id: blockId, student_id: studentId } } });
  if (!existing?.open_since) return;
  const seconds = Math.max(0, Math.round((now.getTime() - existing.open_since.getTime()) / 1000));
  await db.presencaBloco.update({
    where: { id: existing.id },
    data: { open_since: null, last_left_at: now, total_seconds: existing.total_seconds + seconds },
  });
}

export type AttendanceStatus = 'present' | 'absent' | 'pending';

export function attendanceStatus(
  row: { manual_status: string | null; first_joined_at: Date | null } | null,
  scheduledAt: Date | null,
  now: Date,
  windowMinutes = DEFAULT_JOIN_WINDOW_MINUTES,
): AttendanceStatus {
  if (row?.manual_status === 'present') return 'present';
  if (row?.manual_status === 'absent') return 'absent';
  if (row?.first_joined_at) return 'present';
  return eventHasEnded(now, scheduledAt, windowMinutes) ? 'absent' : 'pending';
}

export interface AttendanceRow {
  student_id: string;
  name: string;
  email: string;
  status: AttendanceStatus;
  manual: boolean;
  first_joined_at: string | null;
  total_seconds: number;
}

export interface BlockAttendance {
  block: { id: string; title: string; unit_id: string; course_id: string };
  supported: boolean;
  scheduled_at: string | null;
  ended: boolean;
  join_window_minutes: number;
  rows: AttendanceRow[];
  summary: { total: number; present: number; absent: number; pending: number };
}

/** Presença do encontro de um bloco: todos os matriculados, com a situação de cada um. */
export async function getBlockAttendance(db: Db, blockId: string, now = new Date()): Promise<BlockAttendance | null> {
  const block = await db.bloco.findUnique({
    where: { id: blockId },
    include: { interaction: true, consolidation: true, unit: { select: { course_id: true } } },
  });
  if (!block) return null;

  // só encontros de voz têm presença: interação por voz e revisão guiada
  const voice = block.interaction?.interaction_type === 'voice';
  const guided = block.consolidation?.consolidation_type === 'guided_stage';
  const supported = voice || guided;
  const windowMinutes = joinWindowMinutes(block.config_json);
  const scheduledAt = (voice ? block.interaction?.scheduled_at : block.consolidation?.scheduled_at) ?? null;

  const enrollments = await db.matricula.findMany({
    where: { course_id: block.unit.course_id, status: 'active' },
    include: { student: { select: { id: true, name: true, email: true } } },
    orderBy: { student: { name: 'asc' } },
  });
  const records = await db.presencaBloco.findMany({ where: { block_id: blockId } });
  const byStudent = new Map(records.map((r) => [r.student_id, r]));

  const rows: AttendanceRow[] = enrollments.map((m) => {
    const rec = byStudent.get(m.student_id) ?? null;
    return {
      student_id: m.student.id,
      name: m.student.name,
      email: m.student.email,
      status: attendanceStatus(rec, scheduledAt, now, windowMinutes),
      manual: !!rec?.manual_status,
      first_joined_at: rec?.first_joined_at?.toISOString() ?? null,
      total_seconds: rec?.total_seconds ?? 0,
    };
  });

  const count = (s: AttendanceStatus) => rows.filter((r) => r.status === s).length;
  return {
    block: { id: block.id, title: block.title, unit_id: block.unit_id, course_id: block.unit.course_id },
    supported,
    scheduled_at: scheduledAt?.toISOString() ?? null,
    ended: eventHasEnded(now, scheduledAt, windowMinutes),
    join_window_minutes: windowMinutes,
    rows,
    summary: { total: rows.length, present: count('present'), absent: count('absent'), pending: count('pending') },
  };
}

/** Ajuste do professor: 'present', 'absent' ou null para voltar ao que o bot registrou. */
export async function setManualAttendance(
  db: Db,
  blockId: string,
  studentId: string,
  status: 'present' | 'absent' | null,
): Promise<void> {
  const key = { block_id_student_id: { block_id: blockId, student_id: studentId } };
  if (status === null) {
    const existing = await db.presencaBloco.findUnique({ where: key });
    if (!existing) return;
    // registro que existia só por causa do ajuste manual some junto com ele
    if (!existing.first_joined_at) await db.presencaBloco.delete({ where: key });
    else await db.presencaBloco.update({ where: key, data: { manual_status: null } });
    return;
  }
  await db.presencaBloco.upsert({
    where: key,
    update: { manual_status: status },
    create: { block_id: blockId, student_id: studentId, manual_status: status },
  });
}
