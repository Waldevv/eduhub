/** Links entre o site e o Discord, montados em um só lugar. */

export function frontendUrl(): string {
  return (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

/** Link direto de um canal (ou do servidor, sem canal). Nulo se faltar o servidor. */
export function discordChannelUrl(guildId: string | null | undefined, channelId?: string | null): string | null {
  if (!guildId) return null;
  return channelId ? `https://discord.com/channels/${guildId}/${channelId}` : `https://discord.com/channels/${guildId}`;
}

/** Link do canal de um bloco: só existe quando o bloco tem canal criado e o curso tem servidor. */
export function blockChannelUrl(guildId: string | null | undefined, channelId: string | null | undefined): string | null {
  return channelId ? discordChannelUrl(guildId, channelId) : null;
}

/** Página da aula para o estudante, usada nos avisos do bot. */
export function lessonUrl(courseId: string, unitId: string, base: string = frontendUrl()): string {
  return `${base.replace(/\/+$/, '')}/student/courses/${courseId}/lessons/${unitId}`;
}

// Avisos de aula: o link leva direto para a aula (ou, sem link, para a página inicial do site)
const ANNOUNCEMENT_MESSAGES: Record<string, { initial: (url: string) => string; update: (url: string) => string }> = {
  content: {
    initial: (url) => `📢 @everyone **Conteúdos disponíveis!** Novos materiais foram cadastrados nesta aula. Acesse a aula: ${url}`,
    update:  (url) => `📢 @everyone **Novos conteúdos adicionados!** Novos materiais foram adicionados à aula. Confira a aula: ${url}`,
  },
  activity: {
    initial: (url) => `📋 @everyone **Atividades disponíveis!** Atividades foram cadastradas nesta aula. Acesse a aula: ${url}`,
    update:  (url) => `📋 @everyone **Novas atividades adicionadas!** Novas atividades foram adicionadas à aula. Confira a aula: ${url}`,
  },
};

/** Texto do aviso de uma aula (exportado para teste). */
export function announcementText(blockTypeGroup: string, isUpdate: boolean, lessonLink?: string): string | null {
  const msgs = ANNOUNCEMENT_MESSAGES[blockTypeGroup];
  if (!msgs) return null;
  const url = lessonLink ?? frontendUrl();
  return isUpdate ? msgs.update(url) : msgs.initial(url);
}
