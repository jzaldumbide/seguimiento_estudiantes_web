import crypto from 'node:crypto';

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function sha256Buffer(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

export function timingSafeCompare(a, b) {
  return crypto.timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

export class AuthService {
  constructor(config) {
    this.adminEmail = config.adminEmail;
    this.adminPassword = config.adminPassword;
    this.sessionSecret = config.sessionSecret;
    this.isProduction = config.isProduction;
  }

  get cookieName() {
    // Use __Host- prefix in HTTPS production per Modern Web Security guidance.
    return this.isProduction
      ? '__Host-seguimiento_admin'
      : 'seguimiento_admin';
  }

  isConfigured() {
    return Boolean(this.adminPassword && this.adminPassword.length >= 4);
  }

  verifyCredentials(email, password) {
    if (!this.isConfigured()) return false;
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = String(password || '').trim();
    return (
      timingSafeCompare(cleanEmail, this.adminEmail) &&
      timingSafeCompare(cleanPass, this.adminPassword)
    );
  }

  createSessionToken(email) {
    const now = Date.now();
    const payload = Buffer.from(
      JSON.stringify({
        email,
        role: 'admin',
        iat: now,
        exp: now + SESSION_TTL_MS,
      }),
    ).toString('base64url');

    const signature = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(payload)
      .digest('base64url');

    return `${payload}.${signature}`;
  }

  verifySessionToken(token) {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;

    const [payloadB64, sigB64] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(payloadB64)
      .digest('base64url');

    if (!timingSafeCompare(sigB64, expectedSig)) return null;

    try {
      const payload = JSON.parse(
        Buffer.from(payloadB64, 'base64url').toString('utf8'),
      );
      if (!payload || payload.role !== 'admin') return null;
      if (typeof payload.exp !== 'number' || Date.now() > payload.exp) {
        return null;
      }
      return payload;
    } catch {
      return null;
    }
  }

  cookieOptions() {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.isProduction,
      path: '/',
      maxAge: SESSION_TTL_MS,
    };
  }

  getSessionFromRequest(req) {
    const token = req.cookies?.[this.cookieName];
    return this.verifySessionToken(token);
  }

  requireAdminMiddleware() {
    return (req, res, next) => {
      const session = this.getSessionFromRequest(req);
      if (!session) {
        return res.status(401).json({
          error: 'Acceso restringido. Inicia sesión como docente administrador.',
        });
      }
      req.adminSession = session;
      return next();
    };
  }
}
