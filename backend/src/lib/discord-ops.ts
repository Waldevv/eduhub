import {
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
  findChannelsInCategory,
  setChannelOrder,
  getChannelParentId,
  deleteDiscordChannel,
} from './discord-bot';
import type { DiscordOps } from './lesson-publisher';

/** Implementação real (discord.js) das operações usadas pela publicação/exclusão de aulas. */
export const discordOps: DiscordOps = {
  createCategory: createLessonCategory,
  channelParent: getChannelParentId,
  findInCategory: findChannelsInCategory,
  createText: createDiscordTextChannel,
  createForum: createDiscordForumChannel,
  createVoice: createDiscordVoiceChannel,
  createThread: createDiscordThreadChannel,
  createAnnouncement: createAnnouncementChannel,
  createScheduledEvent: createDiscordScheduledEvent,
  createThreadInChannel,
  createForumWelcomePost,
  sendAnnouncement: sendAnnouncementMessage,
  deleteChannel: deleteDiscordChannel,
  setOrder: setChannelOrder,
};
