import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { AuthTokenType, MembershipRole } from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import {
  clearSessionCookie,
  getClientIp,
  requireAuth,
  setSessionCookie,
} from '../../middleware/auth.js';
import { ensureCsrfCookie } from '../../middleware/csrf.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  sendPasswordResetEmail,
  sendVerificationEmail,
} from '../../services/email.js';
import { recordAuditLog } from '../../utils/audit.js';
import {
  generateSecureToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../../utils/crypto.js';
import {
  isAllowedCorporateEmail,
  normalizeEmail,
  normalizeTextKey,
} from '../../utils/normalize.js';
import { calculateTimeInDistrict } from '../../utils/timeInDistrict.js';
import {
  acceptInviteSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from './auth.schemas.js';

export const authRouter = Router();

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
const PASSWORD_RESET_MINUTES = 30;
const EMAIL_VERIFY_HOURS = 24;

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Muitas tentativas em sequência. Aguarde alguns minutos e tente novamente.',
    code: 'RATE_LIMITED',
  },
});

export function serializeSessionUser(params: {
  user: {
    id: string;
    name: string;
    email: string;
    pendingEmail: string | null;
    phone: string | null;
    avatarPath: string | null;
    themePreference: string;
    timezone: string;
    notificationPrefs: unknown;
    lgpdConsentAt: Date;
    lgpdConsentVersion: string;
    createdAt: Date;
  };
  membership: {
    id: string;
    role: MembershipRole;
    arrivalDate: Date | null;
  };
  district: {
    id: string;
    name: string;
    association: string;
    systemName: string;
    initialYear: number;
    pastorArrivalDate: Date | null;
  };
  sessionId?: string;
}) {
  const effectiveArrivalDate = params.membership.arrivalDate ?? params.district.pastorArrivalDate;
  return {
    user: {
      id: params.user.id,
      name: params.user.name,
      email: params.user.email,
      pendingEmail: params.user.pendingEmail,
      phone: params.user.phone,
      hasAvatar: Boolean(params.user.avatarPath),
      avatarUrl: params.user.avatarPath ? `/api/profile/avatar/${params.user.id}` : null,
      themePreference: params.user.themePreference.toLowerCase() as 'light' | 'dark' | 'system',
      timezone: params.user.timezone,
      notificationPrefs: params.user.notificationPrefs,
      lgpdConsentAt: params.user.lgpdConsentAt.toISOString(),
      lgpdConsentVersion: params.user.lgpdConsentVersion,
      createdAt: params.user.createdAt.toISOString(),
    },
    membership: {
      id: params.membership.id,
      role: params.membership.role,
      arrivalDate: effectiveArrivalDate ? effectiveArrivalDate.toISOString().slice(0, 10) : null,
      timeInDistrict: calculateTimeInDistrict(effectiveArrivalDate),
    },
    district: {
      id: params.district.id,
      name: params.district.name,
      association: params.district.association,
      systemName: params.district.systemName,
      initialYear: params.district.initialYear,
    },
    ...(params.sessionId ? { sessionId: params.sessionId } : {}),
  };
}

authRouter.get('/csrf', (req, res) => {
  const csrfToken = ensureCsrfCookie(req, res);
  res.json({ csrfToken });
});

// Login automático (SSO) vindo do sistema Viva Vida (exclusivo para Pastor e Anciãos)
authRouter.get('/sso', async (req, res) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const rawRedirect = typeof req.query.redirect === 'string' ? req.query.redirect.trim() : '/';
    const safeRedirect =
      rawRedirect.startsWith('/') && !rawRedirect.startsWith('//') ? rawRedirect : '/';

    const parts = token.split('.');
    if (parts.length !== 2) {
      res.redirect('/entrar?erro=sso_invalido');
      return;
    }
    const [payloadB64, sigHex] = parts;
    const expectedSig = crypto
      .createHmac('sha256', env.ssoSecret)
      .update(payloadB64)
      .digest('hex');

    const sigBuf = Buffer.from(sigHex, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      res.redirect('/entrar?erro=sso_assinatura');
      return;
    }

    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      email?: string;
      name?: string;
      role?: string;
      exp?: number;
    };

    if (!decoded.email || !decoded.exp || Date.now() > decoded.exp) {
      res.redirect('/entrar?erro=sso_expirado');
      return;
    }

    const email = normalizeEmail(decoded.email);
    const now = new Date();
    let user = await prisma.user.findUnique({
      where: { email },
      include: {
        memberships: {
          where: { active: true },
          include: { district: true },
          take: 1,
        },
      },
    });

    if (!user) {
      const district = await prisma.district.findFirst({ orderBy: { createdAt: 'asc' } });
      if (!district) {
        res.redirect('/entrar');
        return;
      }
      const randomPwdHash = await hashPassword(generateSecureToken(24));
      user = await prisma.user.create({
        data: {
          name: (decoded.name || email.split('@')[0] || 'Liderança').trim(),
          email,
          passwordHash: randomPwdHash,
          timezone: env.DEFAULT_TIMEZONE,
          emailVerifiedAt: now,
          lgpdConsentAt: now,
          lgpdConsentVersion: '1.0',
          active: true,
          memberships: {
            create: {
              districtId: district.id,
              role:
                decoded.role === 'pastor'
                  ? MembershipRole.PRIMARY_ADMIN
                  : MembershipRole.ADMIN,
              active: true,
            },
          },
        },
        include: {
          memberships: {
            where: { active: true },
            include: { district: true },
            take: 1,
          },
        },
      });
    } else if (!user.active || !user.emailVerifiedAt || user.memberships.length === 0) {
      const district = await prisma.district.findFirst({ orderBy: { createdAt: 'asc' } });
      if (district) {
        await prisma.user.update({
          where: { id: user.id },
          data: { active: true, emailVerifiedAt: user.emailVerifiedAt ?? now },
        });
        if (user.memberships.length === 0) {
          await prisma.membership.create({
            data: {
              userId: user.id,
              districtId: district.id,
              role:
                decoded.role === 'pastor'
                  ? MembershipRole.PRIMARY_ADMIN
                  : MembershipRole.ADMIN,
              active: true,
            },
          });
        }
      }
    }

    const rawSessionToken = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
    await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(rawSessionToken),
        userAgent: req.get('user-agent')?.slice(0, 250) || 'Viva Vida SSO',
        ipAddress: getClientIp(req),
        expiresAt,
      },
    });

    setSessionCookie(res, rawSessionToken, expiresAt);
    ensureCsrfCookie(req, res);
    res.redirect(safeRedirect);
  } catch (err) {
    console.error('[GET /api/auth/sso]', err);
    res.redirect('/entrar?erro=sso_erro');
  }
});

authRouter.post('/register', authLimiter, async (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);
    const email = normalizeEmail(input.email);
    const association = (input.association || env.DEFAULT_ASSOCIATION).trim();
    const districtName = input.districtName.trim();

    if (!isAllowedCorporateEmail(email, env.allowedEmailDomains)) {
      throw new AppError(
        400,
        `Para criar um novo distrito, use um e-mail corporativo (${env.allowedEmailDomains.join(', ')}). Convidados podem usar qualquer e-mail através do link de convite.`,
        'DOMAIN_NOT_ALLOWED'
      );
    }

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw new AppError(
        409,
        'Já existe uma conta cadastrada com este e-mail. Tente entrar ou redefinir sua senha.',
        'EMAIL_ALREADY_EXISTS'
      );
    }

    const nameNormalized = normalizeTextKey(districtName);
    const associationNormalized = normalizeTextKey(association);
    const existingDistrict = await prisma.district.findUnique({
      where: {
        nameNormalized_associationNormalized: {
          nameNormalized,
          associationNormalized,
        },
      },
    });

    if (existingDistrict) {
      throw new AppError(
        409,
        `O distrito "${districtName}" já está cadastrado na associação "${association}". Solicite um convite ao pastor ou administrador responsável.`,
        'DISTRICT_ALREADY_EXISTS'
      );
    }

    const passwordHash = await hashPassword(input.password);
    const arrivalDate = new Date(`${input.arrivalDate}T00:00:00.000Z`);
    const rawVerifyToken = generateSecureToken(32);
    const verifyTokenHash = hashToken(rawVerifyToken);
    const verifyExpiresAt = new Date(Date.now() + EMAIL_VERIFY_HOURS * 60 * 60 * 1000);
    const now = new Date();
    const ipAddress = getClientIp(req);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: input.name.trim(),
          email,
          passwordHash,
          timezone: env.DEFAULT_TIMEZONE,
          lgpdConsentAt: now,
          lgpdConsentVersion: '1.0',
          notificationPrefs: {
            system: true,
            email: true,
            push: true,
            whatsapp: false,
            auto7DaysBefore: true,
            auto1DayBefore: true,
            autoOverdue: true,
            autoRedGoal: true,
            autoStaleGoal30Days: true,
            autoWeeklySummary: true,
          },
        },
      });

      const district = await tx.district.create({
        data: {
          name: districtName,
          nameNormalized,
          association,
          associationNormalized,
          systemName: env.APP_NAME,
          initialYear: env.DEFAULT_INITIAL_YEAR,
          pastorArrivalDate: arrivalDate,
        },
      });

      await tx.membership.create({
        data: {
          userId: user.id,
          districtId: district.id,
          role: MembershipRole.PRIMARY_ADMIN,
          arrivalDate,
          active: true,
        },
      });

      await tx.authToken.create({
        data: {
          userId: user.id,
          type: AuthTokenType.EMAIL_VERIFY,
          tokenHash: verifyTokenHash,
          expiresAt: verifyExpiresAt,
        },
      });

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'DISTRICT_AND_PASTOR_REGISTERED',
          entityType: 'district',
          entityId: district.id,
          afterData: {
            districtName: district.name,
            association: district.association,
            arrivalDate: input.arrivalDate,
          },
          ipAddress,
        },
        tx
      );

      return { user, district };
    });

    const verifyUrl = `${env.APP_URL}/confirmar-email?token=${rawVerifyToken}`;
    await sendVerificationEmail({
      to: created.user.email,
      name: created.user.name,
      verifyUrl,
    });

    res.status(201).json({
      message:
        'Conta e distrito criados com sucesso! Enviamos um link de confirmação para o seu e-mail. Confirme antes do primeiro acesso.',
      email: created.user.email,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/verify-email', async (req, res, next) => {
  try {
    const input = verifyEmailSchema.parse(req.body);
    const tokenHash = hashToken(input.token);
    const now = new Date();

    const record = await prisma.authToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !record ||
      record.type !== AuthTokenType.EMAIL_VERIFY ||
      record.usedAt ||
      record.expiresAt <= now
    ) {
      throw new AppError(
        400,
        'Link de confirmação inválido, já utilizado ou expirado. Solicite um novo link.',
        'TOKEN_INVALID'
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.authToken.update({
        where: { id: record.id },
        data: { usedAt: now },
      });

      await tx.user.update({
        where: { id: record.userId },
        data: { emailVerifiedAt: record.user.emailVerifiedAt ?? now },
      });

      const membership = await tx.membership.findFirst({
        where: { userId: record.userId, active: true },
      });

      await recordAuditLog(
        {
          districtId: membership?.districtId ?? null,
          userId: record.userId,
          actorLabel: record.user.name,
          action: 'EMAIL_VERIFIED',
          entityType: 'user',
          entityId: record.userId,
          ipAddress: getClientIp(req),
        },
        tx
      );
    });

    res.json({
      message: 'E-mail confirmado com sucesso! Agora você já pode entrar no sistema.',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/resend-verification', authLimiter, async (req, res, next) => {
  try {
    const input = resendVerificationSchema.parse(req.body);
    const email = normalizeEmail(input.email);
    const user = await prisma.user.findUnique({ where: { email } });

    if (user && user.active && !user.emailVerifiedAt) {
      const now = new Date();
      const rawToken = generateSecureToken(32);
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(now.getTime() + EMAIL_VERIFY_HOURS * 60 * 60 * 1000);

      await prisma.$transaction([
        prisma.authToken.updateMany({
          where: { userId: user.id, type: AuthTokenType.EMAIL_VERIFY, usedAt: null },
          data: { usedAt: now },
        }),
        prisma.authToken.create({
          data: {
            userId: user.id,
            type: AuthTokenType.EMAIL_VERIFY,
            tokenHash,
            expiresAt,
          },
        }),
      ]);

      await sendVerificationEmail({
        to: user.email,
        name: user.name,
        verifyUrl: `${env.APP_URL}/confirmar-email?token=${rawToken}`,
      });
    }

    res.json({
      message:
        'Se o e-mail estiver cadastrado e ainda não confirmado, enviaremos um novo link de confirmação.',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authLimiter, async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);
    const email = normalizeEmail(input.email);
    const now = new Date();

    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        memberships: {
          where: { active: true },
          include: { district: true },
          take: 1,
        },
      },
    });

    if (!user) {
      throw new AppError(401, 'E-mail ou senha inválidos.', 'INVALID_CREDENTIALS');
    }

    if (user.lockedUntil && user.lockedUntil > now) {
      const minutesLeft = Math.max(1, Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60000));
      throw new AppError(
        429,
        `Acesso temporariamente bloqueado após tentativas repetidas. Tente novamente em cerca de ${minutesLeft} minuto(s).`,
        'ACCOUNT_LOCKED',
        { lockedUntil: user.lockedUntil.toISOString() }
      );
    }

    const validPassword = await verifyPassword(user.passwordHash, input.password);
    if (!validPassword) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      const lockedUntil = shouldLock
        ? new Date(now.getTime() + LOCKOUT_MINUTES * 60 * 1000)
        : null;

      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil,
        },
      });

      if (shouldLock) {
        throw new AppError(
          429,
          `Muitas tentativas incorretas. Conta bloqueada por ${LOCKOUT_MINUTES} minutos por segurança.`,
          'ACCOUNT_LOCKED',
          { lockedUntil: lockedUntil!.toISOString() }
        );
      }

      throw new AppError(401, 'E-mail ou senha inválidos.', 'INVALID_CREDENTIALS');
    }

    if (!user.emailVerifiedAt) {
      throw new AppError(
        403,
        'Confirme seu e-mail antes do primeiro acesso. Verifique sua caixa de entrada ou solicite um novo link.',
        'EMAIL_NOT_VERIFIED'
      );
    }

    const activeMembership = user.memberships[0];
    if (!user.active || !activeMembership) {
      throw new AppError(
        403,
        'Seu acesso a este distrito está desativado. Contate o administrador.',
        'ACCOUNT_INACTIVE'
      );
    }

    const rawSessionToken = generateSecureToken(32);
    const sessionTokenHash = hashToken(rawSessionToken);
    const expiresAt = new Date(now.getTime() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
    const ipAddress = getClientIp(req);
    const userAgent = (req.get('user-agent') || 'Navegador desconhecido').slice(0, 300);

    const session = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });

      const createdSession = await tx.session.create({
        data: {
          userId: user.id,
          tokenHash: sessionTokenHash,
          ipAddress,
          userAgent,
          expiresAt,
          lastUsedAt: now,
        },
      });

      await recordAuditLog(
        {
          districtId: activeMembership.districtId,
          userId: user.id,
          actorLabel: user.name,
          action: 'USER_LOGIN',
          entityType: 'session',
          entityId: createdSession.id,
          ipAddress,
        },
        tx
      );

      return createdSession;
    });

    setSessionCookie(res, rawSessionToken, expiresAt);
    ensureCsrfCookie(req, res);

    res.json(
      serializeSessionUser({
        user,
        membership: activeMembership,
        district: activeMembership.district,
        sessionId: session.id,
      })
    );
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', requireAuth, async (req, res, next) => {
  try {
    const { session, user, district } = req.auth!;
    const now = new Date();

    await prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: now },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'USER_LOGOUT',
      entityType: 'session',
      entityId: session.id,
      ipAddress: getClientIp(req),
    });

    clearSessionCookie(res);
    res.json({ message: 'Sessão encerrada com sucesso.' });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, (req, res) => {
  const { user, membership, district, session } = req.auth!;
  res.json(
    serializeSessionUser({
      user,
      membership,
      district,
      sessionId: session.id,
    })
  );
});

authRouter.post('/forgot-password', authLimiter, async (req, res, next) => {
  try {
    const input = forgotPasswordSchema.parse(req.body);
    const email = normalizeEmail(input.email);
    const user = await prisma.user.findUnique({ where: { email } });

    if (user && user.active) {
      const now = new Date();
      const rawToken = generateSecureToken(32);
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(now.getTime() + PASSWORD_RESET_MINUTES * 60 * 1000);

      await prisma.$transaction([
        prisma.authToken.updateMany({
          where: {
            userId: user.id,
            type: AuthTokenType.PASSWORD_RESET,
            usedAt: null,
          },
          data: { usedAt: now },
        }),
        prisma.authToken.create({
          data: {
            userId: user.id,
            type: AuthTokenType.PASSWORD_RESET,
            tokenHash,
            expiresAt,
          },
        }),
      ]);

      await sendPasswordResetEmail({
        to: user.email,
        name: user.name,
        resetUrl: `${env.APP_URL}/redefinir-senha?token=${rawToken}`,
      });
    }

    // Generic response to avoid disclosing whether the e-mail exists
    res.json({
      message:
        'Se o e-mail estiver cadastrado, enviaremos um link de uso único válido por 30 minutos para redefinir sua senha.',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', authLimiter, async (req, res, next) => {
  try {
    const input = resetPasswordSchema.parse(req.body);
    const tokenHash = hashToken(input.token);
    const now = new Date();

    const record = await prisma.authToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !record ||
      record.type !== AuthTokenType.PASSWORD_RESET ||
      record.usedAt ||
      record.expiresAt <= now
    ) {
      throw new AppError(
        400,
        'Este link de redefinição de senha é inválido, já foi utilizado ou expirou.',
        'RESET_TOKEN_INVALID'
      );
    }

    const newPasswordHash = await hashPassword(input.password);

    await prisma.$transaction(async (tx) => {
      // Atomic single-use check inside transaction
      const updatedToken = await tx.authToken.updateMany({
        where: {
          id: record.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });

      if (updatedToken.count !== 1) {
        throw new AppError(
          400,
          'Este link de redefinição de senha já foi utilizado ou expirou.',
          'RESET_TOKEN_INVALID'
        );
      }

      await tx.user.update({
        where: { id: record.userId },
        data: {
          passwordHash: newPasswordHash,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });

      // Revoke ALL active sessions when password is changed
      await tx.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: now },
      });

      const membership = await tx.membership.findFirst({
        where: { userId: record.userId, active: true },
      });

      await recordAuditLog(
        {
          districtId: membership?.districtId ?? null,
          userId: record.userId,
          actorLabel: record.user.name,
          action: 'PASSWORD_RESET_COMPLETED',
          entityType: 'user',
          entityId: record.userId,
          ipAddress: getClientIp(req),
        },
        tx
      );
    });

    clearSessionCookie(res);
    res.json({
      message:
        'Senha redefinida com sucesso! Todas as sessões anteriores foram encerradas. Faça login com sua nova senha.',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/invitations/:token', async (req, res, next) => {
  try {
    const rawToken = req.params.token?.trim();
    if (!rawToken || rawToken.length < 16) {
      throw new AppError(404, 'Convite não encontrado ou inválido.', 'INVITE_INVALID');
    }

    const tokenHash = hashToken(rawToken);
    const now = new Date();

    const invitation = await prisma.invitation.findUnique({
      where: { tokenHash },
      include: {
        district: { select: { name: true, association: true } },
        invitedBy: { select: { name: true } },
      },
    });

    if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt <= now) {
      throw new AppError(
        400,
        'Este convite é inválido, foi cancelado, já foi utilizado ou expirou (validade de 7 dias).',
        'INVITE_INVALID'
      );
    }

    res.json({
      email: invitation.email,
      name: invitation.name,
      role: invitation.role,
      isDistrictTransfer: invitation.isDistrictTransfer,
      keepPreviousAsViewer: invitation.keepPreviousAsViewer,
      districtName: invitation.district.name,
      association: invitation.district.association,
      invitedByName: invitation.invitedBy.name,
      expiresAt: invitation.expiresAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/accept-invite', authLimiter, async (req, res, next) => {
  try {
    const input = acceptInviteSchema.parse(req.body);
    const tokenHash = hashToken(input.token);
    const now = new Date();

    const invitation = await prisma.invitation.findUnique({
      where: { tokenHash },
      include: { district: true },
    });

    if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt <= now) {
      throw new AppError(
        400,
        'Este convite é inválido, foi cancelado, já foi utilizado ou expirou.',
        'INVITE_INVALID'
      );
    }

    const email = normalizeEmail(invitation.email);
    const existingUser = await prisma.user.findUnique({
      where: { email },
      include: { memberships: { where: { active: true } } },
    });

    if (existingUser && existingUser.memberships.length > 0) {
      throw new AppError(
        409,
        'Este e-mail já possui um vínculo ativo em um distrito. Cada usuário pode ter apenas um vínculo ativo por vez.',
        'ALREADY_HAS_ACTIVE_MEMBERSHIP'
      );
    }

    const passwordHash = await hashPassword(input.password);
    const ipAddress = getClientIp(req);

    await prisma.$transaction(async (tx) => {
      const updatedInvite = await tx.invitation.updateMany({
        where: {
          id: invitation.id,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { acceptedAt: now },
      });

      if (updatedInvite.count !== 1) {
        throw new AppError(400, 'Este convite não está mais disponível.', 'INVITE_INVALID');
      }

      const user = existingUser
        ? await tx.user.update({
            where: { id: existingUser.id },
            data: {
              name: input.name.trim(),
              phone: input.phone?.trim() || null,
              passwordHash,
              emailVerifiedAt: existingUser.emailVerifiedAt ?? now,
              active: true,
              lgpdConsentAt: now,
              lgpdConsentVersion: '1.0',
            },
          })
        : await tx.user.create({
            data: {
              name: input.name.trim(),
              email,
              phone: input.phone?.trim() || null,
              passwordHash,
              emailVerifiedAt: now,
              timezone: env.DEFAULT_TIMEZONE,
              lgpdConsentAt: now,
              lgpdConsentVersion: '1.0',
              notificationPrefs: {
                system: true,
                email: true,
                push: true,
                whatsapp: false,
                auto7DaysBefore: true,
                auto1DayBefore: true,
                autoOverdue: true,
                autoRedGoal: true,
                autoStaleGoal30Days: true,
                autoWeeklySummary: true,
              },
            },
          });

      if (invitation.isDistrictTransfer) {
        const previousPrimary = await tx.membership.findFirst({
          where: {
            districtId: invitation.districtId,
            role: MembershipRole.PRIMARY_ADMIN,
            active: true,
          },
          include: { user: true },
        });

        if (previousPrimary && previousPrimary.userId !== user.id) {
          if (invitation.keepPreviousAsViewer) {
            await tx.membership.update({
              where: { id: previousPrimary.id },
              data: { role: MembershipRole.VIEWER },
            });
          } else {
            await tx.membership.update({
              where: { id: previousPrimary.id },
              data: { active: false, deactivatedAt: now },
            });
            await tx.session.updateMany({
              where: { userId: previousPrimary.userId, revokedAt: null },
              data: { revokedAt: now },
            });
          }
        }

        const effectiveArrival = invitation.arrivalDate ?? now;
        await tx.membership.create({
          data: {
            userId: user.id,
            districtId: invitation.districtId,
            role: MembershipRole.PRIMARY_ADMIN,
            arrivalDate: effectiveArrival,
            active: true,
          },
        });

        await tx.district.update({
          where: { id: invitation.districtId },
          data: { pastorArrivalDate: effectiveArrival },
        });

        await recordAuditLog(
          {
            districtId: invitation.districtId,
            userId: user.id,
            actorLabel: user.name,
            action: 'DISTRICT_TRANSFER_COMPLETED',
            entityType: 'district',
            entityId: invitation.districtId,
            afterData: {
              newPastorId: user.id,
              newPastorEmail: email,
              keepPreviousAsViewer: invitation.keepPreviousAsViewer,
            },
            ipAddress,
          },
          tx
        );
      } else {
        await tx.membership.create({
          data: {
            userId: user.id,
            districtId: invitation.districtId,
            role: invitation.role,
            active: true,
          },
        });

        await recordAuditLog(
          {
            districtId: invitation.districtId,
            userId: user.id,
            actorLabel: user.name,
            action: 'INVITATION_ACCEPTED',
            entityType: 'invitation',
            entityId: invitation.id,
            afterData: { role: invitation.role, email },
            ipAddress,
          },
          tx
        );
      }
    });

    res.status(201).json({
      message: `Convite aceito com sucesso! Agora você faz parte do distrito ${invitation.district.name}. Faça login para acessar.`,
    });
  } catch (err) {
    next(err);
  }
});
