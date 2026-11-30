import type { PrismaClient } from '@prisma/client';
import { lessonUrl } from './discord-links';

/**
 * Publicação dos canais Discord de uma aula.
 *
 * - Os canais são criados em paralelo (a criação sequencial dominava o tempo da publicação).
 * - Cada canal é gravado no banco logo após ser criado (em transação com o vínculo ao bloco); se a gravação
 *   falhar, o canal criado é removido do Discord.
 * - Republicar é seguro: canais órfãos (criados no Discord mas sem registro no banco) são reaproveitados
 *   em vez de duplicados, e uma falha parcial mantém o que deu certo.
 */

export type ChannelKind = 'text' | 'forum' | 'voice' | 'announcement';

export interface DiscordOps {
  createCategory(guildId: string, name: string): Promise<string>;
  channelParent(channelId: string): Promise<string | null>;
  /** Canais da categoria que batem com o nome/tipo esperado (candidatos a reaproveitamento). */
  findInCategory(guildId: string, categoryId: string, name: string, kind: ChannelKind): Promise<string[]>;
  createText(guildId: string, categoryId: string, name: string): Promise<string>;
  createForum(guildId: string, categoryId: string, name: string): Promise<string>;
  createVoice(guildId: string, categoryId: string, name: string, stage: boolean): Promise<string>;
  createThread(guildId: string, categoryId: string, name: string, initialMessage?: string, topicName?: string): Promise<string>;
  createAnnouncement(guildId: string, categoryId: string, blockType: string): Promise<string>;
  createScheduledEvent(guildId: string, channelId: string, name: string, at: Date, description?: string): Promise<void>;
  createThreadInChannel(channelId: string, name: string, initialMessage?: string, topicName?: string): Promise<void>;
  createForumWelcomePost(channelId: string): Promise<void>;
  sendAnnouncement(channelId: string, blockType: string, isUpdate: boolean, lessonLink: string): Promise<void>;
  deleteChannel(channelId: string): Promise<void>;
  /** Reordena os canais da categoria (melhor esforço). */
  setOrder(guildId: string, categoryId: string, orderedIds: string[]): Promise<void>;
}

export const ANNOUNCEMENT_BLOCK_TYPES = ['content', 'activity'];

export interface PublishedChannel {
  /** nome do bloco (ou tipo de aviso) a que o canal pertence */
  label: string;
  kind: 'interaction' | 'guided_stage' | 'announcement';
  status: 'created' | 'reused';
}

export interface PublishFailure {
  label: string;
  kind: PublishedChannel['kind'];
  message: string;
}

export interface PublishResult {
  created: number;
  errors: string[];
  /** canais registrados nesta publicação (criados agora ou reaproveitados) */
  channels: PublishedChannel[];
  /** itens que falharam; republicar tenta só eles */
  failures: PublishFailure[];
  /** true quando não havia nada a publicar no Discord */
  skipped?: boolean;
}

interface Task {
  label: string;
  kind: PublishedChannel['kind'];
  /** Devolve o id do canal dentro da categoria (para ordenar) ou null. */
  run: () => Promise<string | null>;
}

export async function publishLessonChannels(opts: {
  prisma: PrismaClient;
  ops: DiscordOps;
  unit: any; // unidade com course.discord_server, blocks (interaction/consolidation + channel) e announcement_channels
  newBlockTypes?: string[];
}): Promise<PublishResult> {
  const { prisma, ops, unit } = opts;
  const guildId: string = unit.course.discord_server.discord_guild_id;
  const serverId: string = unit.course.discord_server.id;
  const newBlockTypes = opts.newBlockTypes ?? [];

  const interactionBlocks = unit.blocks.filter((b: any) => b.block_type === 'interaction');
  const guidedBlocks = unit.blocks.filter(
    (b: any) => b.block_type === 'consolidation' && (b.config_json as any)?.consolidationType === 'guided_stage',
  );
  const announcementBlockTypes: string[] = [...new Set<string>(
    unit.blocks.filter((b: any) => ANNOUNCEMENT_BLOCK_TYPES.includes(b.block_type)).map((b: any) => b.block_type),
  )];

  const pendingInteraction = interactionBlocks.filter((b: any) => {
    const cfg = b.config_json as any;
    return cfg?.interactionType && !b.interaction?.channel_id;
  });
  const pendingGuided = guidedBlocks.filter((b: any) => !b.consolidation?.channel_id);
  const existingAnnouncementTypes = new Set(unit.announcement_channels.map((c: any) => c.block_type_group));

  const hasNewInteractionChannels = pendingInteraction.some((b: any) => (b.config_json as any).channelSource === 'new');
  const nothingToDo = !hasNewInteractionChannels && pendingGuided.length === 0 && announcementBlockTypes.length === 0
    && !pendingInteraction.some((b: any) => (b.config_json as any).channelSource === 'existing');
  if (nothingToDo) return { created: 0, errors: [], channels: [], failures: [], skipped: true };

  // ---- categoria da aula ----
  let categoryId: string | null = unit.discord_category_id ?? null;
  if (!categoryId) {
    const known = interactionBlocks.find((b: any) => b.interaction?.channel?.discord_channel_id)?.interaction.channel.discord_channel_id
      ?? unit.announcement_channels[0]?.discord_channel_id;
    if (known) {
      try { categoryId = await ops.channelParent(known); } catch { /* canal removido: cria categoria nova */ }
    }
  }
  if (!categoryId) {
    categoryId = await ops.createCategory(guildId, `📂 | ${unit.title}`);
    await prisma.unidade.update({ where: { id: unit.id }, data: { discord_category_id: categoryId } as any });
  }
  const category = categoryId;
  const lessonLink = lessonUrl(unit.course_id, unit.id);

  // canais já registrados para esta aula não podem ser "reaproveitados" por outro bloco
  const claimed = new Set<string>([
    ...unit.blocks.flatMap((b: any) => [b.interaction?.channel?.discord_channel_id, b.consolidation?.channel?.discord_channel_id]),
    ...unit.announcement_channels.map((c: any) => c.discord_channel_id),
  ].filter(Boolean));

  async function reuseOrCreate(
    kind: ChannelKind, name: string, create: () => Promise<string>,
  ): Promise<{ id: string; reused: boolean }> {
    const candidates = await ops.findInCategory(guildId, category, name, kind).catch(() => [] as string[]);
    const free = candidates.find((id) => !claimed.has(id));
    if (free) {
      claimed.add(free);
      return { id: free, reused: true };
    }
    const id = await create();
    claimed.add(id);
    return { id, reused: false };
  }

  let created = 0;
  const tasks: Task[] = [];
  const channels: PublishedChannel[] = [];
  const report = (label: string, kind: PublishedChannel['kind'], reused: boolean) =>
    channels.push({ label, kind, status: reused ? 'reused' : 'created' });

  // ---- blocos de interação ----
  for (const block of pendingInteraction) {
    tasks.push({
      label: block.title,
      kind: 'interaction',
      run: async () => {
        const cfg = block.config_json as any;
        const channelName: string = cfg.channelName || block.title;
        let discordChannelId: string;
        let createdNow = false;
        let inCategory = true;
        let reused = false;

        if (cfg.channelSource === 'existing' && cfg.existingChannelId) {
          discordChannelId = cfg.existingChannelId;
          inCategory = false;
          if (cfg.interactionType === 'thread') await ops.createThreadInChannel(discordChannelId, channelName, cfg.initialMessage, cfg.topicName);
          if (cfg.interactionType === 'forum') await ops.createForumWelcomePost(discordChannelId).catch(() => {});
        } else {
          let result: { id: string; reused: boolean };
          switch (cfg.interactionType) {
            case 'forum':
              result = await reuseOrCreate('forum', channelName, () => ops.createForum(guildId, category, channelName));
              break;
            case 'voice':
              result = await reuseOrCreate('voice', channelName, () => ops.createVoice(guildId, category, channelName, cfg.callType === 'stage'));
              break;
            case 'thread': {
              const id = await ops.createThread(guildId, category, channelName, cfg.initialMessage, cfg.topicName);
              claimed.add(id);
              result = { id, reused: false };
              break;
            }
            default:
              result = await reuseOrCreate('text', channelName, () => ops.createText(guildId, category, channelName));
          }
          discordChannelId = result.id;
          reused = result.reused;
          createdNow = !result.reused;
          if (cfg.interactionType === 'voice' && cfg.scheduledAt && !reused) {
            await ops.createScheduledEvent(guildId, discordChannelId, channelName, new Date(cfg.scheduledAt), cfg.eventDescription)
              .catch((err: any) => console.warn('[voice] scheduled event creation failed:', err?.message ?? err));
          }
        }

        try {
          await prisma.$transaction(async (tx) => {
            const canal = await tx.canalDiscord.create({
              data: {
                server_id: serverId,
                discord_channel_id: discordChannelId,
                name: channelName,
                channel_type: cfg.interactionType,
                created_by_platform: cfg.channelSource !== 'existing',
                is_active: true,
              },
            });
            const common = {
              interaction_type: cfg.interactionType,
              completion_criteria: cfg.completionCriteria || 'access',
              title: channelName,
              initial_message: cfg.initialMessage || null,
              scheduled_at: cfg.scheduledAt ? new Date(cfg.scheduledAt) : null,
              channel_id: canal.id,
            };
            await tx.blocoInteracao.upsert({
              where: { block_id: block.id },
              update: common,
              create: { block_id: block.id, ...common },
            });
          });
        } catch (err) {
          if (createdNow) await ops.deleteChannel(discordChannelId).catch(() => {});
          throw err;
        }
        created++;
        report(block.title, 'interaction', reused);
        return inCategory ? discordChannelId : null;
      },
    });
  }

  // ---- revisão guiada (consolidação) ----
  for (const block of pendingGuided) {
    tasks.push({
      label: block.title,
      kind: 'guided_stage',
      run: async () => {
        const cfg = block.config_json as any;
        const channelName: string = cfg.channelName || block.title;
        const { id: discordChannelId, reused } = await reuseOrCreate(
          'voice', channelName, () => ops.createVoice(guildId, category, channelName, cfg.callType === 'stage'),
        );
        if (cfg.scheduledAt && !reused) {
          await ops.createScheduledEvent(guildId, discordChannelId, channelName, new Date(cfg.scheduledAt), cfg.eventDescription)
            .catch((err: any) => console.warn('[consolidation] scheduled event failed:', err?.message ?? err));
        }
        try {
          await prisma.$transaction(async (tx) => {
            const canal = await tx.canalDiscord.create({
              data: {
                server_id: serverId,
                discord_channel_id: discordChannelId,
                name: channelName,
                channel_type: cfg.callType === 'stage' ? 'stage' : 'voice',
                created_by_platform: true,
                is_active: true,
              },
            });
            const scheduled_at = cfg.scheduledAt ? new Date(cfg.scheduledAt) : null;
            await tx.blocoConsolidacao.upsert({
              where: { block_id: block.id },
              update: { channel_id: canal.id, consolidation_type: 'guided_stage', scheduled_at },
              create: { block_id: block.id, consolidation_type: 'guided_stage', scheduled_at, channel_id: canal.id },
            });
          });
        } catch (err) {
          if (!reused) await ops.deleteChannel(discordChannelId).catch(() => {});
          throw err;
        }
        created++;
        report(block.title, 'guided_stage', reused);
        return discordChannelId;
      },
    });
  }

  // ---- canais de aviso (conteúdo / atividade) ----
  for (const blockType of announcementBlockTypes) {
    tasks.push({
      label: blockType === 'content' ? 'Avisos de conteúdo' : blockType === 'activity' ? 'Avisos de atividade' : blockType,
      kind: 'announcement',
      run: async () => {
        if (existingAnnouncementTypes.has(blockType)) {
          if (newBlockTypes.includes(blockType)) {
            const existing = unit.announcement_channels.find((c: any) => c.block_type_group === blockType);
            if (existing) await ops.sendAnnouncement(existing.discord_channel_id, blockType, true, lessonLink);
          }
          return null;
        }
        const { id: discordChannelId, reused } = await reuseOrCreate(
          'announcement', blockType, () => ops.createAnnouncement(guildId, category, blockType),
        );
        try {
          await prisma.canalDiscord.create({
            data: {
              server_id: serverId,
              discord_channel_id: discordChannelId,
              name: blockType,
              channel_type: 'announcement',
              created_by_platform: true,
              is_active: true,
              unit_id: unit.id,
              block_type_group: blockType,
            } as any,
          });
        } catch (err) {
          if (!reused) await ops.deleteChannel(discordChannelId).catch(() => {});
          throw err;
        }
        if (!reused) await ops.sendAnnouncement(discordChannelId, blockType, false, lessonLink);
        created++;
        report(blockType === 'content' ? 'Avisos de conteúdo' : blockType === 'activity' ? 'Avisos de atividade' : blockType, 'announcement', reused);
        return discordChannelId;
      },
    });
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.run()));

  const failures: PublishFailure[] = settled.flatMap((s, i) =>
    s.status === 'rejected' ? [{ label: tasks[i].label, kind: tasks[i].kind, message: String(s.reason?.message ?? s.reason) }] : [],
  );
  const errors = failures.map((f) => f.message);

  // mantém a ordem dos blocos mesmo com a criação em paralelo
  const orderedIds = settled
    .map((s) => (s.status === 'fulfilled' ? s.value : null))
    .filter((id): id is string => !!id);
  if (orderedIds.length > 1) {
    await ops.setOrder(guildId, category, orderedIds).catch((err: any) =>
      console.warn('[publish-lesson] reorder failed:', err?.message ?? err));
  }

  return { created, errors, channels, failures };
}

export interface DeleteResult {
  /** canais/categoria que não puderam ser removidos do Discord (a unidade é excluída mesmo assim) */
  failures: string[];
}

/**
 * Exclui a unidade e os recursos que a plataforma criou para ela no Discord
 * (canais de interação, de revisão guiada, de aviso e a categoria), além dos registros de canal no banco.
 * Canais pré-existentes escolhidos pelo professor (created_by_platform = false) não são removidos.
 * Falhas no Discord são registradas e devolvidas, sem impedir a exclusão.
 */
export async function deleteUnitWithChannels(opts: {
  prisma: PrismaClient;
  ops: Pick<DiscordOps, 'deleteChannel' | 'channelParent'>;
  unit: any; // unidade com blocks (interaction/consolidation + channel) e announcement_channels
}): Promise<DeleteResult> {
  const { prisma, ops, unit } = opts;
  const failures: string[] = [];

  const channels: { id: string; discord_channel_id: string }[] = [
    ...unit.blocks.flatMap((b: any) => [b.interaction?.channel, b.consolidation?.channel]),
    ...unit.announcement_channels,
  ].filter((c: any) => c && c.created_by_platform);
  const unique = [...new Map(channels.map((c) => [c.id, c])).values()];

  let categoryId: string | null = unit.discord_category_id ?? null;
  if (!categoryId && unique.length > 0) {
    categoryId = await ops.channelParent(unique[0].discord_channel_id).catch(() => null);
  }

  for (const ch of unique) {
    try {
      await ops.deleteChannel(ch.discord_channel_id);
    } catch (err: any) {
      failures.push(`canal ${ch.discord_channel_id}: ${err?.message ?? err}`);
    }
  }
  if (categoryId) {
    try {
      await ops.deleteChannel(categoryId);
    } catch (err: any) {
      failures.push(`categoria ${categoryId}: ${err?.message ?? err}`);
    }
  }
  if (failures.length > 0) console.warn(`[delete-unit] ${unit.id}: falhas ao limpar o Discord:`, failures);

  // blocos (e seus vínculos) saem junto da unidade; depois removemos os registros de canal que ficariam soltos
  await prisma.unidade.delete({ where: { id: unit.id } });
  if (unique.length > 0) {
    await prisma.canalDiscord.deleteMany({ where: { id: { in: unique.map((c) => c.id) } } });
  }
  return { failures };
}
