import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { REST, Routes } from 'discord.js';
import {
  client as discordClient,
  createLessonCategory,
  createDiscordTextChannel,
  createDiscordForumChannel,
  createDiscordVoiceChannel,
  createDiscordThreadChannel,
  createThreadInChannel,
  createForumWelcomePost,
  createDiscordScheduledEvent,
  createAnnouncementChannel,
  sendAnnouncementMessage,
  syncUnitDiscordAccess,
  isBotReady,
  syncCourseCategoryAccess,
  createPermanentInvite,
  findChannelsInCategory,
  setChannelOrder,
  getChannelParentId,
  deleteDiscordChannel,
  removeMemberOverwrite,
} from '../lib/discord-bot';
import { planCourseRevoke, revokeCourseDiscordAccess, planChannelCleanup, deleteCourseChannels } from '../lib/discord-access';
import { unlinkImpact, demoteDiscordLessons } from '../lib/discord-usage';
import { SyncError, syncCourseDiscord } from '../lib/discord-sync';
import { publishLessonChannels } from '../lib/lesson-publisher';
import { discordOps } from '../lib/discord-ops';
import { getPublishJob, startPublishJob } from '../lib/publish-jobs';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { ownsCourse, ownsUnit, requireTeacher } from '../middleware/ownership';

const router = Router();

router.use(authMiddleware);

router.get('/user-guilds', async (req: Request, res: Response) => {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  const user = await (await import('../lib/prisma')).prisma.usuario.findUnique({
    where: { id: userId },
    select: { discord_access_token: true, discord_token_expires: true },
  });

  if (!user?.discord_access_token) {
    return res.status(400).json({ error: 'No Discord access token — re-login required' });
  }

  if (user.discord_token_expires && new Date() > user.discord_token_expires) {
    return res.status(400).json({ error: 'Discord token expired — re-login required' });
  }

  try {
    const response = await fetch('https://discord.com/api/users/@me/guilds', {
      headers: { Authorization: `Bearer ${user.discord_access_token}` },
    });
    if (!response.ok) throw new Error(`Discord API ${response.status}`);

    const guilds = await response.json() as any[];
    const MANAGE_GUILD = 0x20;
    const filtered = guilds.filter(g => g.owner || (parseInt(g.permissions) & MANAGE_GUILD) !== 0);

    res.json(filtered.map(g => ({
      id: g.id,
      name: g.name,
      icon: g.icon
        ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=64`
        : null,
      owner: g.owner,
    })));
  } catch (err: any) {
    res.status(500).json({ error: err.message ?? 'Failed to fetch guilds' });
  }
});

router.get('/bot-status/:guildId', requireTeacher, async (req: Request, res: Response) => {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return res.json({ inGuild: false, hasCommunity: false });
  try {
    const rest = new REST().setToken(token);
    const guild = await rest.get(Routes.guild(req.params.guildId)) as any;
    const hasCommunity = (guild.features as string[]).includes('COMMUNITY');
    res.json({ inGuild: true, hasCommunity });
  } catch {
    res.json({ inGuild: false, hasCommunity: false });
  }
});

router.get('/channels/:guildId', requireTeacher, async (req: Request, res: Response) => {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return res.json([]);
  try {
    const rest = new REST().setToken(token);
    const channels = await rest.get(Routes.guildChannels(req.params.guildId)) as any[];
    const allowed = channels.filter((c) => [0, 2, 5].includes(c.type));
    res.json(allowed.map((c) => ({ id: c.id, name: c.name, type: c.type })));
  } catch {
    res.status(500).json({ error: 'Failed to fetch channels' });
  }
});

// A publicação roda em segundo plano (lib/publish-jobs.ts): a rota valida, inicia e responde 202; a tela consulta o andamento.
// Uma publicação por aula de cada vez evita canais duplicados (ex.: clique duplo).
router.post('/publish-lesson/:unitId', ownsUnit('unitId'), async (req: Request, res: Response) => {
  const unitId = req.params.unitId as string;
  try {
    const unit = await prisma.unidade.findUnique({
      where: { id: unitId },
      include: {
        course: { include: { discord_server: true } },
        blocks: { include: { interaction: { include: { channel: true } }, consolidation: { include: { channel: true } } } },
        announcement_channels: true,
      },
    });

    if (!unit) return res.status(404).json({ error: 'Unit not found' });
    if (!unit.course.discord_server) return res.status(400).json({ error: 'No Discord server linked to this course' });

    const newBlockTypes = req.body?.newBlockTypes ?? [];
    const started = startPublishJob(unitId, async () => {
      const { created, errors, skipped, channels, failures } = await publishLessonChannels({
        prisma,
        ops: discordOps,
        unit,
        newBlockTypes,
      });

      if (skipped) return { httpStatus: 200, body: { ok: true, created: 0, channels: [], failures: [] } };

      syncUnitDiscordAccess(unitId).catch((err: any) =>
        console.error('[publish-lesson] syncUnitDiscordAccess failed:', err?.message ?? err)
      );
      syncCourseCategoryAccess(unitId).catch((err: any) =>
        console.error('[publish-lesson] syncCourseCategoryAccess failed:', err?.message ?? err)
      );

      if (errors.length > 0) {
        // o que foi criado fica registrado; republicar tenta só o que faltou
        console.error('publish-lesson partial failure:', errors);
        return { httpStatus: 500, body: { error: errors[0], created, failed: errors.length, channels, failures } };
      }
      return { httpStatus: 200, body: { ok: true, created, channels, failures: [] } };
    });

    if (!started) return res.status(409).json({ error: 'A publicação desta aula já está em andamento' });
    res.status(202).json({ status: 'running' });
  } catch (err: any) {
    console.error('publish-lesson error:', err);
    res.status(500).json({ error: err.message ?? 'Failed to publish lesson channels' });
  }
});

// Andamento da publicação: running | done (com o resultado) | idle (nenhuma publicação recente conhecida)
router.get('/publish-lesson/:unitId/status', ownsUnit('unitId'), (req: Request, res: Response) => {
  const job = getPublishJob(req.params.unitId as string);
  if (!job) return res.json({ status: 'idle' });
  res.json({ status: job.status, httpStatus: job.httpStatus, body: job.body });
});

router.get('/server/:courseId', ownsCourse('courseId'), async (req: Request, res: Response) => {
  try {
    const server = await prisma.servidorDiscord.findUnique({
      where: { course_id: req.params.courseId },
      include: { channels: true },
    });
    if (!server) return res.status(404).json({ error: 'No server linked' });
    res.json(server);
  } catch {
    res.status(500).json({ error: 'Failed to fetch server' });
  }
});

// Sincronização manual do acesso dos estudantes aos canais (o mesmo que o /sync do bot, com resultado)
router.post('/server/:courseId/sync', async (req: Request, res: Response) => {
  try {
    const course = await prisma.curso.findUnique({ where: { id: req.params.courseId }, select: { teacher_id: true } });
    if (!course) return res.status(404).json({ error: 'Course not found' });
    if (course.teacher_id !== (req as AuthRequest).user!.id) return res.status(403).json({ error: 'Forbidden' });

    res.json(await syncCourseDiscord(prisma, req.params.courseId as string, {
      isReady: isBotReady,
      syncUnit: (unitId) => syncUnitDiscordAccess(unitId),
      syncCategory: (unitId) => syncCourseCategoryAccess(unitId),
    }));
  } catch (err) {
    if (err instanceof SyncError) return res.status(err.status).json({ code: err.code, error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Failed to sync Discord access' });
  }
});

router.post('/server/:courseId/regenerate-invite', ownsCourse('courseId'), async (req: Request, res: Response) => {
  try {
    const server = await prisma.servidorDiscord.findUnique({
      where: { course_id: req.params.courseId },
    });
    if (!server) return res.status(404).json({ error: 'No server linked' });

    // regerar tem de gerar um link diferente do atual
    const discord_invite_url = await createPermanentInvite(server.discord_guild_id, { unique: true });
    await prisma.servidorDiscord.update({
      where: { course_id: req.params.courseId },
      data: { discord_invite_url },
    });
    res.json({ discord_invite_url });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? 'Failed to generate invite' });
  }
});

router.post('/server', ownsCourse('course_id', { from: 'body' }), async (req: Request, res: Response) => {
  const { course_id, discord_guild_id, server_name } = req.body;
  const teacher_id = (req as any).user?.id;
  if (!course_id || !teacher_id || !discord_guild_id || !server_name) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  try {
    let discord_invite_url: string | undefined;
    try {
      discord_invite_url = await createPermanentInvite(discord_guild_id);
    } catch (err: any) {
      console.warn('[link-server] invite creation failed:', err?.message ?? err);
    }

    const server = await prisma.servidorDiscord.upsert({
      where: { course_id },
      update: { discord_guild_id, server_name, is_active: true, ...(discord_invite_url ? { discord_invite_url } : {}) },
      create: { course_id, teacher_id, discord_guild_id, server_name, discord_invite_url },
    });
    res.status(201).json(server);
  } catch {
    res.status(500).json({ error: 'Failed to link server' });
  }
});

router.get('/server/:courseId/unlink-impact', ownsCourse('courseId'), async (req: Request, res: Response) => {
  try {
    res.json(await unlinkImpact(prisma, req.params.courseId as string));
  } catch {
    res.status(500).json({ error: 'Failed to compute impact' });
  }
});

router.delete('/server/:courseId', ownsCourse('courseId'), async (req: Request, res: Response) => {
  const courseId = req.params.courseId as string;
  try {
    // os acessos dos estudantes são lidos antes: depois de apagar o servidor os canais somem do banco
    const plan = await planCourseRevoke(prisma, courseId);
    // opcional: apagar também, no servidor, o que a plataforma criou (canais e categorias das aulas)
    const cleanup = req.query.delete_channels === 'true' ? await planChannelCleanup(prisma, courseId) : null;
    await prisma.$transaction(async (tx) => {
      await tx.servidorDiscord.delete({ where: { course_id: courseId } });
      // aulas com blocos do Discord voltam a rascunho; as categorias eram do servidor antigo
      await demoteDiscordLessons(tx, courseId);
    });
    // o que será apagado não precisa de revogação de acesso
    const deletedIds = new Set([...(cleanup?.channelIds ?? []), ...(cleanup?.categoryIds ?? [])]);
    plan.targets = plan.targets.filter((id) => !deletedIds.has(id));
    (async () => {
      if (cleanup) await deleteCourseChannels(cleanup, { isReady: isBotReady, deleteChannel: deleteDiscordChannel });
      await revokeCourseDiscordAccess(plan, { isReady: isBotReady, removeOverwrite: removeMemberOverwrite });
    })().catch((err) => console.warn('[unlink] limpeza no Discord falhou:', err?.message ?? err));
    res.status(204).send();
  } catch {
    res.status(500).json({ error: 'Failed to unlink server' });
  }
});

export default router;
