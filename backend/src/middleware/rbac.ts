import type { Request, Response, NextFunction } from 'express';
import { MembershipRole } from '@prisma/client';
import { AppError } from './errorHandler.js';

export function requireRoles(...allowed: MembershipRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      next(new AppError(401, 'Autenticação necessária.', 'UNAUTHORIZED'));
      return;
    }

    if (!allowed.includes(req.auth.membership.role)) {
      next(
        new AppError(
          403,
          'Você não tem permissão para realizar esta operação.',
          'FORBIDDEN'
        )
      );
      return;
    }

    next();
  };
}

export const requireAdmin = requireRoles(MembershipRole.PRIMARY_ADMIN, MembershipRole.ADMIN);
export const requirePrimaryAdmin = requireRoles(MembershipRole.PRIMARY_ADMIN);
