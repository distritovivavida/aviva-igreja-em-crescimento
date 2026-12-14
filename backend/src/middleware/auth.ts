import type { Request, Response, NextFunction } from 'express';
import type { District, Membership, Session, User } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { hashToken } from '../utils/crypto.js';
import { AppError } from './errorHandler.js';

export interface AuthContext {
  user: User;
  session: Session;
  membership: Membership;
  district: District;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function setSessionCookie(res: Response, rawSessionToken: string, expiresAt: Date) {
  res.cookie(env.SESSION_COOKIE_NAME, rawSessionToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(env.SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax',
    path: '/',
  });
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const rawToken = req.cookies?.[env.SESSION_COOKIE_NAME];
    if (typeof rawToken !== 'string' || rawToken.length < 32) {
      throw new AppError(401, 'Sessão expirada ou não autenticada. Faça login novamente.', 'UNAUTHORIZED');
    }

    const tokenHash = hashToken(rawToken);
    const now = new Date();

    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            memberships: {
              where: { active: true },
              include: { district: true },
              take: 1,
            },
          },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt <= now) {
      clearSessionCookie(res);
      throw new AppError(401, 'Sessão expirada ou encerrada. Faça login novamente.', 'SESSION_INVALID');
    }

    const activeMembership = session.user.memberships[0];
    if (!session.user.active || !session.user.emailVerifiedAt || !activeMembership) {
      clearSessionCookie(res);
      throw new AppError(403, 'Seu acesso está inativo. Contate o administrador do distrito.', 'ACCESS_REVOKED');
    }

    // Throttle lastUsedAt updates to at most once every 5 minutes
    if (now.getTime() - session.lastUsedAt.getTime() > 5 * 60 * 1000) {
      await prisma.session.update({
        where: { id: session.id },
        data: { lastUsedAt: now },
      });
    }

    req.auth = {
      user: session.user,
      session,
      membership: activeMembership,
      district: activeMembership.district,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0 && env.TRUST_PROXY) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}
