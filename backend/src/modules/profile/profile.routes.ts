import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { AuthTokenType, MembershipRole, ThemePreference } from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import {
  clearSessionCookie,
  getClientIp,
  requireAuth,
} from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { sendEmailChangeConfirmation } from '../../services/email.js';
import { recordAuditLog } from '../../utils/audit.js';
import {
  generateSecureToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../../utils/crypto.js';
import { normalizeEmail } from '../../utils/normalize.js';
import { serializeSessionUser } from '../auth/auth.routes.js';
import {
  changePasswordSchema,
  confirmEmailChangeSchema,
  lgpdDeleteSchema,
  requestEmailChangeSchema,
  updateProfileSchema,
} from './profile.schemas.js';

export const profileRouter = Router();

const MAX_AVATAR_BYTES = 10 * 1024 * 1024; // 10 MB

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AVATAR_BYTES, files: 1 },
});

function detectImageExtension(buffer: Buffer): { ext: string; mime: string } | null {
  if (buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

// Public route (token-based) to confirm email change from link in new inbox
profileRouter.post('/confirm-email-change', async (req, res, next) => {
  try {
    const input = confirmEmailChangeSchema.parse(req.body);
    const tokenHash = hashToken(input.token);
    const now = new Date();

    const record = await prisma.authToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !record ||
      record.type !== AuthTokenType.EMAIL_CHANGE ||
      record.usedAt ||
      record.expiresAt <= now
    ) {
      throw new AppError(
        400,
        'Link de confirmação de novo e-mail inválido, já utilizado ou expirado.',
        'EMAIL_CHANGE_TOKEN_INVALID'
      );
    }

    const payload = record.payload as { newEmail?: string } | null;
    const newEmail = payload?.newEmail ? normalizeEmail(payload.newEmail) : '';
    if (!newEmail) {
      throw new AppError(400, 'Token de alteração de e-mail corrompido.', 'TOKEN_INVALID');
    }

    const emailInUse = await prisma.user.findUnique({ where: { email: newEmail } });
    if (emailInUse && emailInUse.id !== record.userId) {
      throw new AppError(
        409,
        'O novo endereço de e-mail já está em uso por outra conta.',
        'EMAIL_ALREADY_EXISTS'
      );
    }

    const oldEmail = record.user.email;

    await prisma.$transaction(async (tx) => {
      const updated = await tx.authToken.updateMany({
        where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (updated.count !== 1) {
        throw new AppError(400, 'Este link já foi utilizado ou expirou.', 'TOKEN_INVALID');
      }

      await tx.user.update({
        where: { id: record.userId },
        data: {
          email: newEmail,
          pendingEmail: null,
          emailVerifiedAt: now,
        },
      });

      const membership = await tx.membership.findFirst({
        where: { userId: record.userId, active: true },
      });

      await recordAuditLog(
        {
          districtId: membership?.districtId ?? null,
          userId: record.userId,
          actorLabel: record.user.name,
          action: 'USER_EMAIL_CHANGED',
          entityType: 'user',
          entityId: record.userId,
          beforeData: { email: oldEmail },
          afterData: { email: newEmail },
          ipAddress: getClientIp(req),
        },
        tx
      );
    });

    res.json({
      message: `E-mail atualizado com sucesso para ${newEmail}.`,
      email: newEmail,
    });
  } catch (err) {
    next(err);
  }
});

// All routes below require authenticated session
profileRouter.use(requireAuth);

profileRouter.get('/', (req, res) => {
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

profileRouter.patch('/', async (req, res, next) => {
  try {
    const input = updateProfileSchema.parse(req.body);
    const { user, membership, district, session } = req.auth!;

    if (input.arrivalDate !== undefined && membership.role !== MembershipRole.PRIMARY_ADMIN) {
      throw new AppError(
        403,
        'Apenas o pastor (administrador principal) pode alterar a data de chegada ao distrito.',
        'FORBIDDEN'
      );
    }

    const beforeData = {
      name: user.name,
      phone: user.phone,
      themePreference: user.themePreference,
      timezone: user.timezone,
      arrivalDate: membership.arrivalDate?.toISOString().slice(0, 10) ?? null,
    };

    const currentPrefs =
      typeof user.notificationPrefs === 'object' && user.notificationPrefs !== null
        ? (user.notificationPrefs as Record<string, unknown>)
        : {};

    const nextTheme = input.themePreference
      ? (input.themePreference.toUpperCase() as ThemePreference)
      : undefined;

    const nextArrivalDate = input.arrivalDate
      ? new Date(`${input.arrivalDate}T00:00:00.000Z`)
      : undefined;

    const updated = await prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: user.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
          ...(nextTheme !== undefined ? { themePreference: nextTheme } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
          ...(input.notificationPrefs !== undefined
            ? { notificationPrefs: { ...currentPrefs, ...input.notificationPrefs } }
            : {}),
        },
      });

      let updatedMembership = membership;
      let updatedDistrict = district;

      if (nextArrivalDate !== undefined) {
        updatedMembership = await tx.membership.update({
          where: { id: membership.id },
          data: { arrivalDate: nextArrivalDate },
        });
        updatedDistrict = await tx.district.update({
          where: { id: district.id },
          data: { pastorArrivalDate: nextArrivalDate },
        });
      }

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: updatedUser.name,
          action: 'PROFILE_UPDATED',
          entityType: 'user',
          entityId: user.id,
          beforeData,
          afterData: {
            name: updatedUser.name,
            phone: updatedUser.phone,
            themePreference: updatedUser.themePreference,
            timezone: updatedUser.timezone,
            arrivalDate: updatedMembership.arrivalDate?.toISOString().slice(0, 10) ?? null,
          },
          ipAddress: getClientIp(req),
        },
        tx
      );

      return { updatedUser, updatedMembership, updatedDistrict };
    });

    res.json(
      serializeSessionUser({
        user: updated.updatedUser,
        membership: updated.updatedMembership,
        district: updated.updatedDistrict,
        sessionId: session.id,
      })
    );
  } catch (err) {
    next(err);
  }
});

profileRouter.post('/email-change', async (req, res, next) => {
  try {
    const input = requestEmailChangeSchema.parse(req.body);
    const { user, district } = req.auth!;
    const newEmail = normalizeEmail(input.newEmail);

    if (newEmail === user.email) {
      throw new AppError(400, 'O novo e-mail informado já é o seu e-mail atual.', 'SAME_EMAIL');
    }

    const passwordOk = await verifyPassword(user.passwordHash, input.currentPassword);
    if (!passwordOk) {
      throw new AppError(401, 'Senha atual incorreta.', 'INVALID_PASSWORD');
    }

    const existing = await prisma.user.findUnique({ where: { email: newEmail } });
    if (existing) {
      throw new AppError(
        409,
        'Já existe outra conta cadastrada com este endereço de e-mail.',
        'EMAIL_ALREADY_EXISTS'
      );
    }

    const now = new Date();
    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(now.getTime() + 60 * 60 * 1000); // 60 minutes

    await prisma.$transaction(async (tx) => {
      await tx.authToken.updateMany({
        where: { userId: user.id, type: AuthTokenType.EMAIL_CHANGE, usedAt: null },
        data: { usedAt: now },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { pendingEmail: newEmail },
      });

      await tx.authToken.create({
        data: {
          userId: user.id,
          type: AuthTokenType.EMAIL_CHANGE,
          tokenHash,
          payload: { newEmail },
          expiresAt,
        },
      });

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'EMAIL_CHANGE_REQUESTED',
          entityType: 'user',
          entityId: user.id,
          afterData: { pendingEmail: newEmail },
          ipAddress: getClientIp(req),
        },
        tx
      );
    });

    await sendEmailChangeConfirmation({
      to: newEmail,
      name: user.name,
      confirmUrl: `${env.APP_URL}/confirmar-email?tipo=alteracao&token=${rawToken}`,
    });

    res.json({
      message: `Enviamos um link de confirmação para ${newEmail}. A alteração só será concluída após a confirmação.`,
      pendingEmail: newEmail,
    });
  } catch (err) {
    next(err);
  }
});

profileRouter.post('/change-password', async (req, res, next) => {
  try {
    const input = changePasswordSchema.parse(req.body);
    const { user, district } = req.auth!;

    const passwordOk = await verifyPassword(user.passwordHash, input.currentPassword);
    if (!passwordOk) {
      throw new AppError(401, 'A senha atual informada está incorreta.', 'INVALID_PASSWORD');
    }

    const newHash = await hashPassword(input.newPassword);
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: newHash,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });

      // Rule: changing password ends ALL active sessions
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'PASSWORD_CHANGED',
          entityType: 'user',
          entityId: user.id,
          ipAddress: getClientIp(req),
        },
        tx
      );
    });

    clearSessionCookie(res);
    res.json({
      message:
        'Senha alterada com sucesso! Por segurança, todas as sessões foram encerradas. Faça login novamente.',
    });
  } catch (err) {
    next(err);
  }
});

profileRouter.post('/avatar', avatarUpload.single('avatar'), async (req, res, next) => {
  try {
    const { user, district } = req.auth!;
    const file = req.file;
    if (!file) {
      throw new AppError(400, 'Selecione uma imagem (PNG, JPG ou WebP) de até 10 MB.', 'FILE_REQUIRED');
    }

    const detected = detectImageExtension(file.buffer);
    if (!detected) {
      throw new AppError(
        400,
        'Formato de imagem não suportado. Envie apenas arquivos PNG, JPG ou WebP válidos.',
        'INVALID_IMAGE_TYPE'
      );
    }

    const avatarsDir = path.join(env.storageRoot, 'avatars');
    await fs.mkdir(avatarsDir, { recursive: true });

    const filename = `${user.id}-${crypto.randomUUID()}.${detected.ext}`;
    const relativePath = path.join('avatars', filename);
    const fullPath = path.join(env.storageRoot, relativePath);

    await fs.writeFile(fullPath, file.buffer);

    const oldAvatarPath = user.avatarPath;

    await prisma.user.update({
      where: { id: user.id },
      data: { avatarPath: relativePath },
    });

    if (oldAvatarPath) {
      const oldFull = path.resolve(env.storageRoot, oldAvatarPath);
      if (oldFull.startsWith(avatarsDir)) {
        await fs.unlink(oldFull).catch(() => undefined);
      }
    }

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'AVATAR_UPDATED',
      entityType: 'user',
      entityId: user.id,
      ipAddress: getClientIp(req),
    });

    res.json({
      message: 'Foto de perfil atualizada com sucesso.',
      avatarUrl: `/api/profile/avatar/${user.id}?v=${Date.now()}`,
    });
  } catch (err) {
    next(err);
  }
});

profileRouter.delete('/avatar', async (req, res, next) => {
  try {
    const { user, district } = req.auth!;
    if (user.avatarPath) {
      const avatarsDir = path.join(env.storageRoot, 'avatars');
      const fullPath = path.resolve(env.storageRoot, user.avatarPath);
      if (fullPath.startsWith(avatarsDir)) {
        await fs.unlink(fullPath).catch(() => undefined);
      }
      await prisma.user.update({
        where: { id: user.id },
        data: { avatarPath: null },
      });

      await recordAuditLog({
        districtId: district.id,
        userId: user.id,
        actorLabel: user.name,
        action: 'AVATAR_REMOVED',
        entityType: 'user',
        entityId: user.id,
        ipAddress: getClientIp(req),
      });
    }

    res.json({ message: 'Foto de perfil removida.' });
  } catch (err) {
    next(err);
  }
});

profileRouter.get('/avatar/:userId', async (req, res, next) => {
  try {
    const { user, district } = req.auth!;
    const targetUserId = req.params.userId;

    // Authorization check: requester must be the same user OR share the same active district
    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: {
        memberships: {
          where: { districtId: district.id, active: true },
          take: 1,
        },
      },
    });

    if (!target || !target.avatarPath || (target.id !== user.id && target.memberships.length === 0)) {
      throw new AppError(404, 'Foto não encontrada.', 'AVATAR_NOT_FOUND');
    }

    const avatarsDir = path.resolve(env.storageRoot, 'avatars');
    const fullPath = path.resolve(env.storageRoot, target.avatarPath);
    if (!fullPath.startsWith(avatarsDir)) {
      throw new AppError(404, 'Foto não encontrada.', 'AVATAR_NOT_FOUND');
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';

    const data = await fs.readFile(fullPath).catch(() => null);
    if (!data) {
      throw new AppError(404, 'Foto não encontrada.', 'AVATAR_NOT_FOUND');
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(data);
  } catch (err) {
    next(err);
  }
});

profileRouter.get('/sessions', async (req, res, next) => {
  try {
    const { user, session: currentSession } = req.auth!;
    const now = new Date();

    const sessions = await prisma.session.findMany({
      where: {
        userId: user.id,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { lastUsedAt: 'desc' },
    });

    res.json({
      sessions: sessions.map((s) => ({
        id: s.id,
        isCurrent: s.id === currentSession.id,
        userAgent: s.userAgent || 'Navegador desconhecido',
        ipAddress: s.ipAddress || 'Não informado',
        createdAt: s.createdAt.toISOString(),
        lastUsedAt: s.lastUsedAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

profileRouter.delete('/sessions/:sessionId', async (req, res, next) => {
  try {
    const { user, session: currentSession, district } = req.auth!;
    const sessionId = req.params.sessionId;
    const now = new Date();

    const target = await prisma.session.findFirst({
      where: { id: sessionId, userId: user.id, revokedAt: null },
    });

    if (!target) {
      throw new AppError(404, 'Sessão não encontrada.', 'SESSION_NOT_FOUND');
    }

    await prisma.session.update({
      where: { id: target.id },
      data: { revokedAt: now },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'SESSION_REVOKED',
      entityType: 'session',
      entityId: target.id,
      ipAddress: getClientIp(req),
    });

    const revokedCurrent = target.id === currentSession.id;
    if (revokedCurrent) {
      clearSessionCookie(res);
    }

    res.json({
      message: 'Sessão encerrada com sucesso.',
      revokedCurrent,
    });
  } catch (err) {
    next(err);
  }
});

profileRouter.post('/sessions/revoke-all', async (req, res, next) => {
  try {
    const { user, district } = req.auth!;
    const now = new Date();

    const result = await prisma.session.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'ALL_SESSIONS_REVOKED',
      entityType: 'user',
      entityId: user.id,
      afterData: { revokedCount: result.count },
      ipAddress: getClientIp(req),
    });

    clearSessionCookie(res);
    res.json({
      message: 'Todas as sessões foram encerradas em todos os dispositivos.',
      revokedCount: result.count,
    });
  } catch (err) {
    next(err);
  }
});

profileRouter.get('/lgpd-export', async (req, res, next) => {
  try {
    const { user, membership, district } = req.auth!;
    const sessions = await prisma.session.findMany({
      where: { userId: user.id },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        lastUsedAt: true,
        revokedAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const payload = {
      exportedAt: new Date().toISOString(),
      lgpdNotice:
        'Exportação de dados pessoais conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018).',
      personalData: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        themePreference: user.themePreference,
        timezone: user.timezone,
        notificationPrefs: user.notificationPrefs,
        emailVerifiedAt: user.emailVerifiedAt,
        lgpdConsentAt: user.lgpdConsentAt,
        lgpdConsentVersion: user.lgpdConsentVersion,
        createdAt: user.createdAt,
      },
      districtMembership: {
        districtName: district.name,
        association: district.association,
        role: membership.role,
        arrivalDate: membership.arrivalDate,
        active: membership.active,
      },
      recentSessions: sessions,
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="meus-dados-lgpd.json"');
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) {
    next(err);
  }
});

profileRouter.post('/lgpd-delete', async (req, res, next) => {
  try {
    const input = lgpdDeleteSchema.parse(req.body);
    const { user, membership, district } = req.auth!;

    if (membership.role === MembershipRole.PRIMARY_ADMIN) {
      throw new AppError(
        400,
        'O administrador principal (pastor) não pode excluir ou remover sua conta sem antes transferir o distrito para outro pastor.',
        'PRIMARY_ADMIN_CANNOT_DELETE'
      );
    }

    const passwordOk = await verifyPassword(user.passwordHash, input.currentPassword);
    if (!passwordOk) {
      throw new AppError(401, 'Senha atual incorreta.', 'INVALID_PASSWORD');
    }

    const now = new Date();
    const anonymizedEmail = `anonimizado-${user.id}@removido.local`;
    const randomReplacementHash = await hashPassword(generateSecureToken(24));

    if (user.avatarPath) {
      const avatarsDir = path.resolve(env.storageRoot, 'avatars');
      const fullPath = path.resolve(env.storageRoot, user.avatarPath);
      if (fullPath.startsWith(avatarsDir)) {
        await fs.unlink(fullPath).catch(() => undefined);
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          name: 'Usuário removido',
          email: anonymizedEmail,
          pendingEmail: null,
          phone: null,
          avatarPath: null,
          passwordHash: randomReplacementHash,
          active: false,
          anonymizedAt: now,
        },
      });

      await tx.membership.updateMany({
        where: { userId: user.id, active: true },
        data: { active: false, deactivatedAt: now },
      });

      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });

      await tx.auditLog.updateMany({
        where: { userId: user.id },
        data: { actorLabel: 'Usuário anonimizado (LGPD)', ipAddress: null },
      });

      await recordAuditLog(
        {
          districtId: district.id,
          userId: null,
          actorLabel: 'Usuário anonimizado (LGPD)',
          action: 'LGPD_DATA_ANONYMIZED',
          entityType: 'user',
          entityId: user.id,
        },
        tx
      );
    });

    clearSessionCookie(res);
    res.json({
      message:
        'Seus dados pessoais foram excluídos e sua autoria no histórico foi anonimizada conforme a LGPD.',
    });
  } catch (err) {
    next(err);
  }
});
