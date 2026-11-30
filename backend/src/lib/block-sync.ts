import type { Prisma, PrismaClient } from '@prisma/client';
import { createDiscordScheduledEvent } from './discord-bot';

type Db = PrismaClient | Prisma.TransactionClient;

interface BlockRef {
  id: string;
  block_type: string;
  title: string;
}

/**
 * Mantém as tabelas específicas de cada tipo (atividade, quiz de consolidação) em sincronia com o config_json do bloco.
 * Só mexe no banco; efeitos no Discord ficam em `applyScheduledEvents`.
 */
export async function syncBlockChildren(db: Db, block: BlockRef, config_json: unknown): Promise<void> {
  if (!config_json) return;
  const cfg = config_json as Record<string, unknown>;

  if (block.block_type === 'activity' || block.block_type === 'exam') {
    const activityType = (cfg.activityType as string) || 'quiz';
    const quizId = activityType === 'quiz' ? (cfg.quizId as string | null) ?? null : null;
    const maxAttempts = cfg.maxAttempts ? Number(cfg.maxAttempts) : null;
    const timeLimitMinutes = cfg.timeLimit ? Number(cfg.timeLimit) : null;
    const passingScore = cfg.passingScore ? Number(cfg.passingScore) : null;
    const description = (cfg.description as string | null) ?? null;

    await db.blocoAtividade.upsert({
      where: { block_id: block.id },
      update: { activity_type: activityType, quiz_id: quizId, max_attempts: maxAttempts, time_limit_minutes: timeLimitMinutes, passing_score: passingScore, description },
      create: { block_id: block.id, activity_type: activityType, quiz_id: quizId, max_attempts: maxAttempts, time_limit_minutes: timeLimitMinutes, passing_score: passingScore, description },
    });
  }

  if (block.block_type === 'consolidation') {
    const consolidationType = (cfg.consolidationType as string) ?? 'quiz';
    if (consolidationType === 'quiz' && cfg.quizId) {
      const data = {
        activity_type: 'quiz',
        quiz_id: cfg.quizId as string,
        max_attempts: cfg.maxAttempts ? Number(cfg.maxAttempts) : null,
        time_limit_minutes: cfg.timeLimit ? Number(cfg.timeLimit) : null,
        passing_score: cfg.passingScore ? Number(cfg.passingScore) : null,
        description: null,
      };
      await db.blocoAtividade.upsert({
        where: { block_id: block.id },
        update: data,
        create: { block_id: block.id, ...data },
      });
    } else {
      await db.blocoAtividade.deleteMany({ where: { block_id: block.id } });
    }
  }
}

/**
 * Cria no Discord o evento agendado de blocos que já têm canal publicado (interação e revisão guiada).
 * Melhor esforço: falhas são registradas e não interrompem quem chamou.
 */
export async function applyScheduledEvents(db: Db, block: BlockRef, config_json: unknown): Promise<void> {
  if (!config_json) return;
  const cfg = config_json as Record<string, unknown>;
  const scheduledAt = cfg.scheduledAt as string | undefined;
  if (!scheduledAt || !(new Date(scheduledAt) > new Date())) return;

  if (block.block_type === 'interaction') {
    const inter = await db.blocoInteracao.findUnique({
      where: { block_id: block.id },
      include: { channel: { include: { server: true } } },
    });
    if (inter?.channel?.server) {
      try {
        await createDiscordScheduledEvent(
          inter.channel.server.discord_guild_id,
          inter.channel.discord_channel_id,
          (cfg.channelName as string) || block.title,
          new Date(scheduledAt),
          cfg.eventDescription as string | undefined,
        );
        await db.blocoInteracao.update({ where: { block_id: block.id }, data: { scheduled_at: new Date(scheduledAt) } });
      } catch (err: any) {
        console.warn('[block-sync] interaction event creation failed:', err?.message);
      }
    }
  }

  if (block.block_type === 'consolidation' && (cfg.consolidationType ?? '') === 'guided_stage') {
    const cons = await db.blocoConsolidacao.findUnique({
      where: { block_id: block.id },
      include: { channel: { include: { server: true } } },
    });
    if (cons?.channel?.server) {
      try {
        await createDiscordScheduledEvent(
          cons.channel.server.discord_guild_id,
          cons.channel.discord_channel_id,
          (cfg.channelName as string) || block.title,
          new Date(scheduledAt),
          cfg.eventDescription as string | undefined,
        );
        await db.blocoConsolidacao.update({ where: { block_id: block.id }, data: { scheduled_at: new Date(scheduledAt) } });
      } catch (err: any) {
        console.warn('[block-sync] consolidation event creation failed:', err?.message);
      }
    }
  }
}
