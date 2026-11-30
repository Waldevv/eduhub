/** Links entre site e Discord: canal direto, página da aula e texto dos avisos do bot. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { announcementText, blockChannelUrl, discordChannelUrl, lessonUrl } from '../src/lib/discord-links';

describe('links site <-> Discord', () => {
  it('link do canal e do servidor; sem servidor não há link', () => {
    assert.equal(discordChannelUrl('g1', 'c1'), 'https://discord.com/channels/g1/c1');
    assert.equal(discordChannelUrl('g1'), 'https://discord.com/channels/g1');
    assert.equal(discordChannelUrl(null, 'c1'), null);
    assert.equal(discordChannelUrl(undefined), null);
  });

  it('bloco sem canal não tem link (não vira o link do servidor)', () => {
    assert.equal(blockChannelUrl('g1', null), null);
    assert.equal(blockChannelUrl('g1', undefined), null);
    assert.equal(blockChannelUrl(undefined, 'c1'), null);
    assert.equal(blockChannelUrl('g1', 'c1'), 'https://discord.com/channels/g1/c1');
  });

  it('link da aula do estudante, sem barra duplicada', () => {
    assert.equal(lessonUrl('c1', 'u1', 'https://eduhub.site'), 'https://eduhub.site/student/courses/c1/lessons/u1');
    assert.equal(lessonUrl('c1', 'u1', 'https://eduhub.site/'), 'https://eduhub.site/student/courses/c1/lessons/u1');
  });

  it('os avisos usam o link da aula e, sem link, a página inicial', () => {
    const link = 'https://eduhub.site/student/courses/c1/lessons/u1';
    for (const group of ['content', 'activity']) {
      for (const update of [false, true]) assert.ok(announcementText(group, update, link)!.includes(link));
    }
    assert.ok(announcementText('content', false)!.includes((process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '')));
    assert.equal(announcementText('outro', false, link), null);
  });
});
