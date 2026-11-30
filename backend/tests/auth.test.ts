/**
 * Testes das rotas de autenticação (Google, Discord e vínculo do Discord).
 *
 * Discord e Google são simulados (fetch interceptado); o banco é real, mas precisa ser um banco de teste.
 *
 * Preparar o banco (uma vez):
 *   createdb eduhub_test   (ou CREATE DATABASE eduhub_test)
 *   DATABASE_URL=<url do eduhub_test> npx prisma db push
 * Rodar:
 *   npm test
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { PrismaClient } from '@prisma/client';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:dev@localhost:5432/eduhub_test';
if (!/_test(\?|$)/.test(TEST_DB)) throw new Error('TEST_DATABASE_URL deve apontar para um banco que termine em _test');

process.env.DATABASE_URL = TEST_DB;
process.env.JWT_SECRET = 'test-secret';
process.env.FRONTEND_URL = 'http://front.test';
process.env.DISCORD_CLIENT_ID = 'discord-client';
process.env.DISCORD_CLIENT_SECRET = 'discord-secret';
process.env.DISCORD_REDIRECT_URI = 'http://api.test/api/auth/discord/callback';
process.env.GOOGLE_CLIENT_ID = 'google-client';
process.env.GOOGLE_CLIENT_SECRET = 'google-secret';
process.env.GOOGLE_REDIRECT_URI = 'http://api.test/api/auth/google/callback';

const FRONT = process.env.FRONTEND_URL;

// ---- simulação de Discord e Google ----
let discordProfile: any = {};
let googleProfile: any = {};
const realFetch = globalThis.fetch;

globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(typeof input === 'string' ? input : input.url ?? input);
  const json = (body: any) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (url === 'https://discord.com/api/oauth2/token') return json({ access_token: 'discord-token', expires_in: 3600 });
  if (url === 'https://discord.com/api/users/@me') return json(discordProfile);
  if (url === 'https://oauth2.googleapis.com/token') return json({ access_token: 'google-token' });
  if (url === 'https://openidconnect.googleapis.com/v1/userinfo') return json(googleProfile);
  return realFetch(input, init);
}) as typeof fetch;

describe('rotas de autenticação', () => {
  let server: Server;
  let base: string;
  let prisma: PrismaClient;
  let jwt: typeof import('jsonwebtoken');

  const get = (path: string) => fetch(base + path, { redirect: 'manual' });
  const send = (method: string, path: string, token?: string, body?: unknown) =>
    fetch(base + path, {
      method,
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  const loc = (res: Response) => res.headers.get('location') ?? '';
  const tokenFor = (id: string) => jwt.sign({ id, role: 'teacher', profile_completed: true }, process.env.JWT_SECRET!);
  const mkUser = (data: Record<string, unknown>) =>
    prisma.usuario.create({ data: { name: 'Teste', role: 'teacher', profile_completed: true, ...data } as any });
  const linkState = (uid: string, returnTo = '/courses') =>
    jwt.sign({ purpose: 'discord_link', uid, returnTo }, process.env.JWT_SECRET!, { expiresIn: '10m' });
  const googleState = () => jwt.sign({ purpose: 'google_oauth' }, process.env.JWT_SECRET!, { expiresIn: '10m' });

  before(async () => {
    const express = (await import('express')).default;
    jwt = (await import('jsonwebtoken')).default;
    prisma = (await import('../src/lib/prisma')).prisma;
    const authRouter = (await import('../src/routes/auth')).default;
    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRouter);
    await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.curso.deleteMany();
    await prisma.usuario.deleteMany();
    discordProfile = { id: 'd-1', username: 'disc', global_name: 'Disc User', email: 'disc@mail.test', verified: true, avatar: null };
    googleProfile = { sub: 'g-1', email: 'Pessoa@Mail.test', email_verified: true, name: 'Pessoa Google', picture: 'https://lh3.googleusercontent.com/x' };
  });

  describe('vínculo do Discord (POST /discord/link)', () => {
    it('exige autenticação', async () => {
      assert.equal((await send('POST', '/api/auth/discord/link')).status, 401);
    });

    it('devolve a URL do Discord com state assinado e returnTo seguro', async () => {
      const user = await mkUser({ email: 'a@mail.test', google_id: 'g-a' });
      const res = await send('POST', '/api/auth/discord/link', tokenFor(user.id), { returnTo: '//evil.com' });
      assert.equal(res.status, 200);
      const { url } = await res.json() as { url: string };
      const u = new URL(url);
      assert.equal(u.origin + u.pathname, 'https://discord.com/api/oauth2/authorize');
      const state = jwt.verify(u.searchParams.get('state')!, process.env.JWT_SECRET!) as any;
      assert.equal(state.uid, user.id);
      assert.equal(state.purpose, 'discord_link');
      assert.equal(state.returnTo, '/');
    });

    it('mantém returnTo quando é um caminho interno', async () => {
      const user = await mkUser({ email: 'a@mail.test', google_id: 'g-a' });
      const res = await send('POST', '/api/auth/discord/link', tokenFor(user.id), { returnTo: '/lessons/1/configure' });
      const { url } = await res.json() as { url: string };
      const state = jwt.verify(new URL(url).searchParams.get('state')!, process.env.JWT_SECRET!) as any;
      assert.equal(state.returnTo, '/lessons/1/configure');
    });
  });

  describe('callback do Discord em modo vínculo', () => {
    it('vincula o Discord ao usuário logado sem criar outra conta', async () => {
      const user = await mkUser({ email: 'a@mail.test', google_id: 'g-a' });
      const res = await get(`/api/auth/discord/callback?code=x&state=${linkState(user.id)}`);
      assert.equal(loc(res), `${FRONT}/courses?discord=linked`);
      const updated = await prisma.usuario.findUnique({ where: { id: user.id } });
      assert.equal(updated?.discord_id, 'd-1');
      assert.equal(updated?.discord_access_token, 'discord-token');
      assert.equal(await prisma.usuario.count(), 1);
    });

    it('recusa quando o Discord já pertence a outro usuário', async () => {
      const owner = await mkUser({ email: 'dono@mail.test', discord_id: 'd-1' });
      const user = await mkUser({ email: 'a@mail.test', google_id: 'g-a' });
      const res = await get(`/api/auth/discord/callback?code=x&state=${linkState(user.id)}`);
      assert.equal(loc(res), `${FRONT}/courses?discord=conflict`);
      assert.equal((await prisma.usuario.findUnique({ where: { id: user.id } }))?.discord_id, null);
      assert.equal((await prisma.usuario.findUnique({ where: { id: owner.id } }))?.discord_id, 'd-1');
    });

    it('permite revincular o mesmo Discord ao mesmo usuário', async () => {
      const user = await mkUser({ email: 'a@mail.test', google_id: 'g-a', discord_id: 'd-1' });
      const res = await get(`/api/auth/discord/callback?code=x&state=${linkState(user.id)}`);
      assert.equal(loc(res), `${FRONT}/courses?discord=linked`);
    });

    it('volta com cancelled quando o usuário nega a autorização (sem code)', async () => {
      const user = await mkUser({ email: 'a@mail.test', google_id: 'g-a' });
      const res = await get(`/api/auth/discord/callback?state=${linkState(user.id)}`);
      assert.equal(loc(res), `${FRONT}/courses?discord=cancelled`);
    });

    it('rejeita state inválido', async () => {
      const res = await get('/api/auth/discord/callback?code=x&state=lixo');
      assert.equal(loc(res), `${FRONT}/login?error=oauth_failed`);
    });

    it('ignora state de outro propósito e segue como login comum', async () => {
      const res = await get(`/api/auth/discord/callback?code=x&state=${googleState()}`);
      assert.match(loc(res), /\/auth\/callback\?token=/);
    });
  });

  describe('desvincular o Discord (DELETE /discord/link)', () => {
    it('remove discord_id e token quando há Google', async () => {
      const user = await mkUser({ email: 'a@mail.test', google_id: 'g-a', discord_id: 'd-1', discord_access_token: 't' });
      const res = await send('DELETE', '/api/auth/discord/link', tokenFor(user.id));
      assert.equal(res.status, 200);
      const updated = await prisma.usuario.findUnique({ where: { id: user.id } });
      assert.equal(updated?.discord_id, null);
      assert.equal(updated?.discord_access_token, null);
    });

    it('bloqueia quando o Discord é a única forma de entrar', async () => {
      const user = await mkUser({ email: 'a@mail.test', discord_id: 'd-1' });
      const res = await send('DELETE', '/api/auth/discord/link', tokenFor(user.id));
      assert.equal(res.status, 400);
      assert.equal((await prisma.usuario.findUnique({ where: { id: user.id } }))?.discord_id, 'd-1');
    });
  });

  describe('login com Discord', () => {
    it('usa o e-mail do Discord quando verificado', async () => {
      const res = await get('/api/auth/discord/callback?code=x');
      assert.match(loc(res), /\/auth\/callback\?token=/);
      const user = await prisma.usuario.findUnique({ where: { discord_id: 'd-1' } });
      assert.equal(user?.email, 'disc@mail.test');
    });

    it('não confia no e-mail não verificado do Discord', async () => {
      discordProfile.verified = false;
      await get('/api/auth/discord/callback?code=x');
      const user = await prisma.usuario.findUnique({ where: { discord_id: 'd-1' } });
      assert.equal(user?.email, 'd-1@discord.user');
    });
  });

  describe('login com Google', () => {
    it('GET /google redireciona com client_id, escopos e state', async () => {
      const res = await get('/api/auth/google');
      const u = new URL(loc(res));
      assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
      assert.equal(u.searchParams.get('client_id'), 'google-client');
      assert.equal(u.searchParams.get('scope'), 'openid email profile');
      assert.ok(jwt.verify(u.searchParams.get('state')!, process.env.JWT_SECRET!));
    });

    it('cria conta nova com e-mail em minúsculas e perfil pendente', async () => {
      const res = await get(`/api/auth/google/callback?code=x&state=${googleState()}`);
      assert.match(loc(res), new RegExp(`^${FRONT}/auth/callback\\?token=`));
      const user = await prisma.usuario.findUnique({ where: { google_id: 'g-1' } });
      assert.equal(user?.email, 'pessoa@mail.test');
      assert.equal(user?.role, 'pending');
      assert.equal(user?.profile_completed, false);
      assert.equal(user?.discord_id, null);
    });

    it('entra na mesma conta em logins seguintes', async () => {
      await get(`/api/auth/google/callback?code=x&state=${googleState()}`);
      await get(`/api/auth/google/callback?code=x&state=${googleState()}`);
      assert.equal(await prisma.usuario.count(), 1);
    });

    it('vincula ao usuário existente com o mesmo e-mail verificado', async () => {
      const existing = await mkUser({ email: 'pessoa@mail.test', discord_id: 'd-9', avatar: 'old.png' });
      const res = await get(`/api/auth/google/callback?code=x&state=${googleState()}`);
      assert.match(loc(res), /\/auth\/callback\?token=/);
      const updated = await prisma.usuario.findUnique({ where: { id: existing.id } });
      assert.equal(updated?.google_id, 'g-1');
      assert.equal(updated?.discord_id, 'd-9');
      assert.equal(updated?.avatar, 'old.png');
      assert.equal(await prisma.usuario.count(), 1);
    });

    it('recusa e-mail não verificado e não cria conta', async () => {
      googleProfile.email_verified = false;
      const res = await get(`/api/auth/google/callback?code=x&state=${googleState()}`);
      assert.equal(loc(res), `${FRONT}/login?error=email_not_verified`);
      assert.equal(await prisma.usuario.count(), 0);
    });

    it('sinaliza conflito quando o e-mail já tem outro Google vinculado', async () => {
      await mkUser({ email: 'pessoa@mail.test', google_id: 'g-outro' });
      const res = await get(`/api/auth/google/callback?code=x&state=${googleState()}`);
      assert.equal(loc(res), `${FRONT}/login?error=account_conflict`);
    });

    it('rejeita state inválido ou de outro propósito', async () => {
      assert.equal(loc(await get('/api/auth/google/callback?code=x&state=lixo')), `${FRONT}/login?error=oauth_failed`);
      const wrong = jwt.sign({ purpose: 'discord_link' }, process.env.JWT_SECRET!);
      assert.equal(loc(await get(`/api/auth/google/callback?code=x&state=${wrong}`)), `${FRONT}/login?error=oauth_failed`);
    });

    it('volta ao login quando o usuário nega a autorização', async () => {
      assert.equal(loc(await get('/api/auth/google/callback?error=access_denied')), `${FRONT}/login?error=no_code`);
    });
  });

  describe('GET /me', () => {
    it('não expõe hash de senha nem token do Discord', async () => {
      const user = await mkUser({ email: 'a@mail.test', password_hash: 'hash', discord_id: 'd-1', discord_access_token: 'segredo' });
      const body = await (await send('GET', '/api/auth/me', tokenFor(user.id))).json() as Record<string, unknown>;
      assert.equal(body.id, user.id);
      for (const key of ['password_hash', 'discord_access_token', 'discord_token_expires']) {
        assert.ok(!(key in body), `${key} não deveria ser retornado`);
      }
    });
  });
});
