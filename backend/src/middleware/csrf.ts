import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env.js';
import { generateSecureToken, safeEqual } from '../utils/crypto.js';
import { AppError } from './errorHandler.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function ensureCsrfCookie(req: Request, res: Response): string {
  const existing = req.cookies?.[env.CSRF_COOKIE_NAME];
  if (typeof existing === 'string' && existing.length >= 32) {
    return existing;
  }
  const token = generateSecureToken(24);
  res.cookie(env.CSRF_COOKIE_NAME, token, {
    httpOnly: false,
    secure: env.cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  return token;
}

export function csrfProtection(req: Request, _res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const cookieToken = req.cookies?.[env.CSRF_COOKIE_NAME];
  const headerToken = req.get('x-csrf-token');

  if (
    typeof cookieToken !== 'string' ||
    typeof headerToken !== 'string' ||
    cookieToken.length < 32 ||
    !safeEqual(cookieToken, headerToken)
  ) {
    next(
      new AppError(
        403,
        'Falha na verificação de segurança (CSRF). Recarregue a página e tente novamente.',
        'CSRF_INVALID'
      )
    );
    return;
  }

  next();
}
