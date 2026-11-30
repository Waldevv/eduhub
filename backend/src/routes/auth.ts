import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import jwt from 'jsonwebtoken';
import { authMiddleware, AuthRequest } from '../middleware/auth';

const router = Router();

const CLIENT_ID = () => process.env.DISCORD_CLIENT_ID!;
const CLIENT_SECRET = () => process.env.DISCORD_CLIENT_SECRET!;
const REDIRECT_URI = () => process.env.DISCORD_REDIRECT_URI || 'http://localhost:3001/api/auth/discord/callback';
const FRONTEND_URL = () => process.env.FRONTEND_URL || 'http://localhost:3000';
const JWT_SECRET = () => process.env.JWT_SECRET!;

const GOOGLE_CLIENT_ID = () => process.env.GOOGLE_CLIENT_ID!;
const GOOGLE_CLIENT_SECRET = () => process.env.GOOGLE_CLIENT_SECRET!;
const GOOGLE_REDIRECT_URI = () => process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3001/api/auth/google/callback';

function makeToken(user: { id: string; discord_id: string | null; role: string; profile_completed: boolean }) {
  return jwt.sign(
    { id: user.id, discord_id: user.discord_id, role: user.role, profile_completed: user.profile_completed },
    JWT_SECRET(),
    { expiresIn: '7d' }
  );
}

// Retorna a URL de autorização do Discord para vincular a conta ao usuário já logado
router.post('/discord/link', authMiddleware, (req: AuthRequest, res: Response) => {
  const { returnTo } = req.body as { returnTo?: string };
  // só caminhos internos, para não virar redirecionamento aberto
  const safeReturn = typeof returnTo === 'string' && /^\/(?!\/)/.test(returnTo) ? returnTo : '/';
  const state = jwt.sign(
    { purpose: 'discord_link', uid: req.user!.id, returnTo: safeReturn },
    JWT_SECRET(),
    { expiresIn: '10m' }
  );
  const params = new URLSearchParams({
    client_id: CLIENT_ID(),
    redirect_uri: REDIRECT_URI(),
    response_type: 'code',
    scope: 'identify email guilds',
    state,
  });
  res.json({ url: `https://discord.com/api/oauth2/authorize?${params}` });
});

// Remove o vínculo com o Discord (só se houver outra forma de entrar na conta)
router.delete('/discord/link', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.usuario.findUnique({ where: { id: req.user!.id } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!user.google_id) {
      return res.status(400).json({ error: 'Vincule outra forma de login antes de desconectar o Discord' });
    }
    await prisma.usuario.update({
      where: { id: user.id },
      data: { discord_id: null, discord_access_token: null, discord_token_expires: null },
    });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Falha ao desconectar o Discord' });
  }
});

router.get('/discord', (_req: Request, res: Response) => {
  const params = new URLSearchParams({
    client_id: CLIENT_ID(),
    redirect_uri: REDIRECT_URI(),
    response_type: 'code',
    scope: 'identify email guilds',
  });
  res.redirect(`https://discord.com/api/oauth2/authorize?${params}`);
});

router.get('/discord/callback', async (req: Request, res: Response) => {
  const { code, state } = req.query;

  // Modo vínculo: o state assinado identifica o usuário já logado
  let link: { uid: string; returnTo: string } | null = null;
  if (state) {
    try {
      const decoded = jwt.verify(String(state), JWT_SECRET()) as any;
      if (decoded.purpose === 'discord_link') link = { uid: decoded.uid, returnTo: decoded.returnTo || '/' };
    } catch {
      return res.redirect(`${FRONTEND_URL()}/login?error=oauth_failed`);
    }
  }
  const linkRedirect = (result: string) => {
    const base = `${FRONTEND_URL()}${link!.returnTo}`;
    return res.redirect(`${base}${base.includes('?') ? '&' : '?'}discord=${result}`);
  };

  if (!code) return link ? linkRedirect('cancelled') : res.redirect(`${FRONTEND_URL()}/login?error=no_code`);

  try {
    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: CLIENT_ID(),
        client_secret: CLIENT_SECRET(),
        grant_type: 'authorization_code',
        code: code as string,
        redirect_uri: REDIRECT_URI(),
      }),
    });
    const tokenData = await tokenRes.json() as any;
    if (!tokenData.access_token) throw new Error('No access token');

    const userRes = await fetch('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const discordUser = await userRes.json() as any;

    const avatar = discordUser.avatar
      ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.png`
      : null;

    // Só confiamos no e-mail do Discord se ele estiver verificado (evita vínculo indevido com contas Google)
    const discordEmail = discordUser.email && discordUser.verified ? discordUser.email : null;

    const tokenExpires = tokenData.expires_in
      ? new Date(Date.now() + tokenData.expires_in * 1000)
      : null;

    if (link) {
      const owner = await prisma.usuario.findUnique({ where: { discord_id: discordUser.id } });
      if (owner && owner.id !== link.uid) return linkRedirect('conflict');
      await prisma.usuario.update({
        where: { id: link.uid },
        data: {
          discord_id: discordUser.id,
          discord_access_token: tokenData.access_token,
          ...(tokenExpires ? { discord_token_expires: tokenExpires } : {}),
        },
      });
      return linkRedirect('linked');
    }

    const user = await prisma.usuario.upsert({
      where: { discord_id: discordUser.id },
      update: {
        ...(discordEmail ? { email: discordEmail } : {}),
        avatar,
        discord_access_token: tokenData.access_token,
        ...(tokenExpires ? { discord_token_expires: tokenExpires } : {}),
      },
      create: {
        discord_id: discordUser.id,
        name: discordUser.global_name || discordUser.username,
        email: discordEmail || `${discordUser.id}@discord.user`,
        avatar,
        role: 'pending',
        profile_completed: false,
        discord_access_token: tokenData.access_token,
        ...(tokenExpires ? { discord_token_expires: tokenExpires } : {}),
      },
    });

    const token = makeToken(user);
    res.redirect(`${FRONTEND_URL()}/auth/callback?token=${token}`);
  } catch (err: any) {
    console.error('Discord OAuth error:', err.message);
    if (link) return linkRedirect('error');
    res.redirect(`${FRONTEND_URL()}/login?error=oauth_failed`);
  }
});

router.get('/google', (_req: Request, res: Response) => {
  const state = jwt.sign({ purpose: 'google_oauth' }, JWT_SECRET(), { expiresIn: '10m' });
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID(),
    redirect_uri: GOOGLE_REDIRECT_URI(),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});

router.get('/google/callback', async (req: Request, res: Response) => {
  const { code, state, error } = req.query;
  if (error || !code) return res.redirect(`${FRONTEND_URL()}/login?error=no_code`);

  try {
    const decoded = jwt.verify(String(state), JWT_SECRET()) as any;
    if (decoded.purpose !== 'google_oauth') throw new Error('Invalid state');

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID(),
        client_secret: GOOGLE_CLIENT_SECRET(),
        grant_type: 'authorization_code',
        code: code as string,
        redirect_uri: GOOGLE_REDIRECT_URI(),
      }),
    });
    const tokenData = await tokenRes.json() as any;
    if (!tokenData.access_token) throw new Error('No access token');

    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const info = await infoRes.json() as any;
    if (!info.sub || !info.email) throw new Error('Incomplete Google profile');
    if (!info.email_verified) return res.redirect(`${FRONTEND_URL()}/login?error=email_not_verified`);

    const email = String(info.email).toLowerCase();
    const avatar = info.picture || null;

    // 1) já vinculado ao Google; 2) mesmo e-mail verificado (vincula); 3) conta nova
    let user = await prisma.usuario.findUnique({ where: { google_id: info.sub } });
    if (!user) {
      const byEmail = await prisma.usuario.findUnique({ where: { email } });
      if (byEmail && byEmail.google_id && byEmail.google_id !== info.sub) {
        return res.redirect(`${FRONTEND_URL()}/login?error=account_conflict`);
      }
      user = byEmail
        ? await prisma.usuario.update({
            where: { id: byEmail.id },
            data: { google_id: info.sub, avatar: byEmail.avatar ?? avatar },
          })
        : await prisma.usuario.create({
            data: {
              google_id: info.sub,
              name: info.name || email.split('@')[0],
              email,
              avatar,
              role: 'pending',
              profile_completed: false,
            },
          });
    }

    const token = makeToken(user);
    res.redirect(`${FRONTEND_URL()}/auth/callback?token=${token}`);
  } catch (err: any) {
    console.error('Google OAuth error:', err.message);
    res.redirect(`${FRONTEND_URL()}/login?error=oauth_failed`);
  }
});

router.post('/complete-profile', authMiddleware, async (req: AuthRequest, res: Response) => {
  const { role, name, birth_date, gender } = req.body as {
    role: 'teacher' | 'student';
    name?: string;
    birth_date?: string;
    gender?: string;
  };
  if (role !== 'teacher' && role !== 'student') {
    return res.status(400).json({ error: 'Papel inválido' });
  }
  try {
    const user = await prisma.usuario.update({
      where: { id: req.user!.id },
      data: {
        role,
        profile_completed: true,
        ...(name?.trim() ? { name: name.trim() } : {}),
        ...(birth_date ? { birth_date: new Date(birth_date) } : {}),
        ...(gender ? { gender } : {}),
      },
    });
    const token = makeToken(user);
    res.json({ token });
  } catch {
    res.status(500).json({ error: 'Falha ao completar perfil' });
  }
});

router.get('/me', authMiddleware, async (req: AuthRequest, res: Response) => {
  const user = await prisma.usuario.findUnique({ where: { id: req.user!.id } });
  if (!user) return res.status(404).json({ error: 'User not found' });
  const { password_hash, discord_access_token, discord_token_expires, ...safeUser } = user;
  res.json(safeUser);
});

export default router;
