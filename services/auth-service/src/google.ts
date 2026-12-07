// Google sign-in (OpenID Connect, authorization code flow).
//   GET /api/auth/google           -> redirects to Google's consent screen
//   GET /api/auth/google/callback  -> verifies the ID token, then redirects to /#/sso?token=...
import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { loginWithEmail } from './login.ts';
import { config } from '@eoffice/shared/config.ts';
import { HttpError } from '@eoffice/shared/errors.ts';

const STATE_COOKIE = 'eoffice_oauth_state';
const { clientId, clientSecret, redirectUri, allowedDomains } = config.google;

export const googleEnabled = Boolean(clientId && clientSecret && redirectUri);
const client = googleEnabled ? new OAuth2Client(clientId, clientSecret, redirectUri) : null;
const secureCookie = redirectUri.startsWith('https://');

function readCookie(req: Request, name: string): string | null {
  for (const part of (req.get('cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

function stateCookie(value: string, maxAgeSeconds: number): string {
  return [
    `${STATE_COOKIE}=${value}`,
    'Path=/api/auth/google',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
    secureCookie ? 'Secure' : '',
  ].filter(Boolean).join('; ');
}

// The frontend reads the result from the URL fragment, which never reaches any server log.
function finish(res: Response, params: Record<string, string>) {
  res.set('Set-Cookie', stateCookie('', 0));
  res.redirect(`/#/sso?${new URLSearchParams(params)}`);
}

// An allowed domain also admits its subdomains: "uisi.ac.id" accepts @uisi.ac.id and
// @student.uisi.ac.id, but not look-alikes such as @fakeuisi.ac.id or @uisi.ac.id.evil.com.
export function domainAllowed(email: string, domains: string[] = allowedDomains): boolean {
  if (!domains.length) return true;
  const domain = email.split('@').pop()?.toLowerCase() ?? '';
  return domains.some((d) => domain === d || domain.endsWith(`.${d}`));
}

export const googleRouter = Router();

googleRouter.get('/', (_req, res) => {
  if (!googleEnabled) return finish(res, { error: 'Masuk dengan Google belum dikonfigurasi di server.' });
  const state = crypto.randomBytes(24).toString('base64url');
  res.set('Set-Cookie', stateCookie(state, 600));
  const url = client!.generateAuthUrl({
    scope: ['openid', 'email', 'profile'],
    state,
    prompt: 'select_account',
    // No `hd` hint: it limits the account picker to one exact domain, which hides
    // subdomain accounts such as @student.uisi.ac.id. The callback checks the domain.
  });
  res.redirect(url);
});

googleRouter.get('/callback', async (req, res) => {
  try {
    if (!googleEnabled) throw new HttpError(404, 'Masuk dengan Google belum dikonfigurasi di server.');
    if (req.query.error) throw new HttpError(400, 'Masuk dengan Google dibatalkan.');
    const expected = readCookie(req, STATE_COOKIE);
    if (!expected || typeof req.query.state !== 'string' || req.query.state !== expected) {
      throw new HttpError(400, 'Sesi masuk Google kedaluwarsa. Silakan coba lagi.');
    }
    if (typeof req.query.code !== 'string') throw new HttpError(400, 'Respons Google tidak valid.');

    const { tokens } = await client!.getToken(req.query.code);
    if (!tokens.id_token) throw new HttpError(400, 'Respons Google tidak valid.');
    const ticket = await client!.verifyIdToken({ idToken: tokens.id_token, audience: clientId });
    const { email, email_verified: verified } = ticket.getPayload() ?? {};
    if (!email || !verified) throw new HttpError(403, 'Email akun Google belum terverifikasi.');
    if (!domainAllowed(email)) {
      throw new HttpError(403, `Gunakan akun Google UISI (${allowedDomains.map((d) => `@${d} atau @*.${d}`).join(', ')}).`);
    }

    const { token } = await loginWithEmail(email.toLowerCase());
    finish(res, { token });
  } catch (err) {
    if (!(err instanceof HttpError)) console.error('Google sign-in failed:', err);
    finish(res, { error: err instanceof HttpError ? err.message : 'Gagal masuk dengan Google. Silakan coba lagi.' });
  }
});
