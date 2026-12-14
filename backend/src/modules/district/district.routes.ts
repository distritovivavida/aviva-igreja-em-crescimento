import { Router } from 'express';
import { MembershipRole } from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { clearSessionCookie, getClientIp, requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requireAdmin, requirePrimaryAdmin } from '../../middleware/rbac.js';
import { sendInvitationEmail } from '../../services/email.js';
import { recordAuditLog } from '../../utils/audit.js';
import { generateSecureToken, hashToken, verifyPassword } from '../../utils/crypto.js';
import { isAllowedCorporateEmail, normalizeEmail } from '../../utils/normalize.js';
import { calculateTimeInDistrict } from '../../utils/timeInDistrict.js';
import {
  createInvitationSchema,
  transferDistrictSchema,
  updateDistrictSettingsSchema,
  updateMemberRoleSchema,
} from './district.schemas.js';

export const districtRouter = Router();

const INVITE_TTL_DAYS = 7;

function roleLabelPt(role: MembershipRole): string {
  switch (role) {
    case MembershipRole.PRIMARY_ADMIN:
      return 'Administrador principal (Pastor)';
    case MembershipRole.ADMIN:
      return 'Administrador';
    case MembershipRole.VIEWER:
      return 'Visualizador';
  }
}

districtRouter.use(requireAuth);

districtRouter.get('/', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const [activeChurchesCount, activeMembersCount] = await Promise.all([
      prisma.church.count({ where: { districtId: district.id, deletedAt: null } }),
      prisma.membership.count({ where: { districtId: district.id, active: true } }),
    ]);

    res.json({
      district: {
        id: district.id,
        name: district.name,
        association: district.association,
        systemName: district.systemName,
        initialYear: district.initialYear,
        pastorArrivalDate: district.pastorArrivalDate
          ? district.pastorArrivalDate.toISOString().slice(0, 10)
          : null,
        timeInDistrict: calculateTimeInDistrict(district.pastorArrivalDate),
        activeChurchesCount,
        activeMembersCount,
      },
    });
  } catch (err) {
    next(err);
  }
});

districtRouter.patch('/', requireAdmin, async (req, res, next) => {
  try {
    const input = updateDistrictSettingsSchema.parse(req.body);
    const { district, user } = req.auth!;

    const updated = await prisma.district.update({
      where: { id: district.id },
      data: {
        ...(input.systemName !== undefined ? { systemName: input.systemName } : {}),
        ...(input.initialYear !== undefined ? { initialYear: input.initialYear } : {}),
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'DISTRICT_SETTINGS_UPDATED',
      entityType: 'district',
      entityId: district.id,
      beforeData: { systemName: district.systemName, initialYear: district.initialYear },
      afterData: { systemName: updated.systemName, initialYear: updated.initialYear },
      ipAddress: getClientIp(req),
    });

    res.json({
      message: 'Configurações do distrito atualizadas.',
      district: {
        id: updated.id,
        name: updated.name,
        association: updated.association,
        systemName: updated.systemName,
        initialYear: updated.initialYear,
      },
    });
  } catch (err) {
    next(err);
  }
});

districtRouter.get('/users', requireAdmin, async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const now = new Date();

    const [memberships, invitations] = await Promise.all([
      prisma.membership.findMany({
        where: { districtId: district.id },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              avatarPath: true,
              active: true,
              anonymizedAt: true,
              createdAt: true,
            },
          },
        },
        orderBy: [{ active: 'desc' }, { createdAt: 'asc' }],
      }),
      prisma.invitation.findMany({
        where: {
          districtId: district.id,
          acceptedAt: null,
          revokedAt: null,
        },
        include: {
          invitedBy: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    res.json({
      members: memberships.map((m) => ({
        membershipId: m.id,
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        phone: m.user.phone,
        avatarUrl: m.user.avatarPath ? `/api/profile/avatar/${m.user.id}` : null,
        role: m.role,
        active: m.active,
        anonymized: Boolean(m.user.anonymizedAt),
        arrivalDate: m.arrivalDate ? m.arrivalDate.toISOString().slice(0, 10) : null,
        deactivatedAt: m.deactivatedAt ? m.deactivatedAt.toISOString() : null,
        createdAt: m.createdAt.toISOString(),
      })),
      invitations: invitations.map((inv) => ({
        id: inv.id,
        email: inv.email,
        name: inv.name,
        role: inv.role,
        isDistrictTransfer: inv.isDistrictTransfer,
        keepPreviousAsViewer: inv.keepPreviousAsViewer,
        invitedByName: inv.invitedBy.name,
        expired: inv.expiresAt <= now,
        expiresAt: inv.expiresAt.toISOString(),
        createdAt: inv.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

districtRouter.get('/users/:membershipId', requireAdmin, async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const membershipId = String(req.params.membershipId);
    const membership = await prisma.membership.findFirst({
      where: {
        id: membershipId,
        districtId: district.id,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            active: true,
          },
        },
      },
    });

    if (!membership) {
      throw new AppError(404, 'Usuário não encontrado neste distrito.', 'MEMBER_NOT_FOUND');
    }

    res.json({
      member: {
        membershipId: membership.id,
        userId: membership.user.id,
        name: membership.user.name,
        email: membership.user.email,
        phone: membership.user.phone,
        role: membership.role,
        active: membership.active,
      },
    });
  } catch (err) {
    next(err);
  }
});

districtRouter.post('/invitations', requireAdmin, async (req, res, next) => {
  try {
    const input = createInvitationSchema.parse(req.body);
    const { district, user, membership } = req.auth!;

    if (
      input.role === MembershipRole.ADMIN &&
      membership.role !== MembershipRole.PRIMARY_ADMIN
    ) {
      throw new AppError(
        403,
        'Apenas o administrador principal (pastor) pode convidar novos administradores.',
        'FORBIDDEN'
      );
    }

    const email = normalizeEmail(input.email);
    const existingUser = await prisma.user.findUnique({
      where: { email },
      include: { memberships: { where: { active: true } } },
    });

    if (existingUser && existingUser.memberships.length > 0) {
      const sameDistrict = existingUser.memberships.some((m) => m.districtId === district.id);
      throw new AppError(
        409,
        sameDistrict
          ? 'Este e-mail já está ativo neste distrito.'
          : 'Este e-mail já possui vínculo ativo em outro distrito. Cada usuário pode ter apenas um vínculo ativo por vez.',
        'USER_ALREADY_ACTIVE'
      );
    }

    const now = new Date();
    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);

    const invitation = await prisma.$transaction(async (tx) => {
      await tx.invitation.updateMany({
        where: {
          districtId: district.id,
          email,
          acceptedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      const created = await tx.invitation.create({
        data: {
          districtId: district.id,
          email,
          name: input.name?.trim() || null,
          role: input.role as MembershipRole,
          tokenHash,
          invitedById: user.id,
          expiresAt,
        },
      });

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'INVITATION_CREATED',
          entityType: 'invitation',
          entityId: created.id,
          afterData: { email, role: created.role, expiresAt: expiresAt.toISOString() },
          ipAddress: getClientIp(req),
        },
        tx
      );

      return created;
    });

    const inviteUrl = `${env.APP_URL}/aceitar-convite?token=${rawToken}`;
    await sendInvitationEmail({
      to: email,
      invitedByName: user.name,
      districtName: district.name,
      association: district.association,
      roleLabel: roleLabelPt(invitation.role),
      inviteUrl,
    });

    res.status(201).json({
      message: `Convite enviado para ${email} (válido por 7 dias).`,
      invitation: {
        id: invitation.id,
        email: invitation.email,
        name: invitation.name,
        role: invitation.role,
        expiresAt: invitation.expiresAt.toISOString(),
        inviteUrl,
      },
    });
  } catch (err) {
    next(err);
  }
});

districtRouter.post('/invitations/:id/resend', requireAdmin, async (req, res, next) => {
  try {
    const { district, user, membership } = req.auth!;
    const id = String(req.params.id);
    const existing = await prisma.invitation.findFirst({
      where: {
        id,
        districtId: district.id,
        acceptedAt: null,
        revokedAt: null,
      },
    });

    if (!existing) {
      throw new AppError(404, 'Convite pendente não encontrado.', 'INVITE_NOT_FOUND');
    }

    if (
      (existing.role !== MembershipRole.VIEWER || existing.isDistrictTransfer) &&
      membership.role !== MembershipRole.PRIMARY_ADMIN
    ) {
      throw new AppError(
        403,
        'Apenas o administrador principal pode reenviar este tipo de convite.',
        'FORBIDDEN'
      );
    }

    const now = new Date();
    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);

    await prisma.invitation.update({
      where: { id: existing.id },
      data: { tokenHash, expiresAt },
    });

    const inviteUrl = `${env.APP_URL}/aceitar-convite?token=${rawToken}`;
    await sendInvitationEmail({
      to: existing.email,
      invitedByName: user.name,
      districtName: district.name,
      association: district.association,
      roleLabel: roleLabelPt(existing.role),
      inviteUrl,
      isDistrictTransfer: existing.isDistrictTransfer,
    });

    res.json({
      message: `Convite reenviado para ${existing.email} com nova validade de 7 dias.`,
      inviteUrl,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

districtRouter.delete('/invitations/:id', requireAdmin, async (req, res, next) => {
  try {
    const { district, user, membership } = req.auth!;
    const id = String(req.params.id);
    const existing = await prisma.invitation.findFirst({
      where: {
        id,
        districtId: district.id,
        acceptedAt: null,
        revokedAt: null,
      },
    });

    if (!existing) {
      throw new AppError(404, 'Convite não encontrado.', 'INVITE_NOT_FOUND');
    }

    if (
      (existing.role !== MembershipRole.VIEWER || existing.isDistrictTransfer) &&
      membership.role !== MembershipRole.PRIMARY_ADMIN
    ) {
      throw new AppError(
        403,
        'Apenas o administrador principal pode cancelar este convite.',
        'FORBIDDEN'
      );
    }

    await prisma.invitation.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'INVITATION_REVOKED',
      entityType: 'invitation',
      entityId: existing.id,
      beforeData: { email: existing.email, role: existing.role },
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Convite cancelado com sucesso.' });
  } catch (err) {
    next(err);
  }
});

districtRouter.patch(
  '/users/:membershipId/role',
  requirePrimaryAdmin,
  async (req, res, next) => {
    try {
      const input = updateMemberRoleSchema.parse(req.body);
      const { district, user } = req.auth!;
      const membershipId = String(req.params.membershipId);

      const target = await prisma.membership.findFirst({
        where: {
          id: membershipId,
          districtId: district.id,
          active: true,
        },
        include: { user: true },
      });

      if (!target) {
        throw new AppError(404, 'Usuário ativo não encontrado neste distrito.', 'MEMBER_NOT_FOUND');
      }

      if (target.role === MembershipRole.PRIMARY_ADMIN) {
        throw new AppError(
          400,
          'O papel do administrador principal só pode ser alterado através da passagem de distrito.',
          'PRIMARY_ADMIN_PROTECTED'
        );
      }

      const oldRole = target.role;
      const updated = await prisma.membership.update({
        where: { id: target.id },
        data: { role: input.role as MembershipRole },
      });

      await recordAuditLog({
        districtId: district.id,
        userId: user.id,
        actorLabel: user.name,
        action: 'MEMBER_ROLE_UPDATED',
        entityType: 'membership',
        entityId: target.id,
        beforeData: { userName: target.user.name, role: oldRole },
        afterData: { userName: target.user.name, role: updated.role },
        ipAddress: getClientIp(req),
      });

      res.json({
        message: `Perfil de ${target.user.name} atualizado para ${roleLabelPt(updated.role)}.`,
        role: updated.role,
      });
    } catch (err) {
      next(err);
    }
  }
);

districtRouter.post('/users/:membershipId/deactivate', requireAdmin, async (req, res, next) => {
  try {
    const { district, user, membership: actorMembership } = req.auth!;
    const membershipId = String(req.params.membershipId);

    const target = await prisma.membership.findFirst({
      where: {
        id: membershipId,
        districtId: district.id,
        active: true,
      },
      include: { user: true },
    });

    if (!target) {
      throw new AppError(404, 'Usuário ativo não encontrado neste distrito.', 'MEMBER_NOT_FOUND');
    }

    if (target.role === MembershipRole.PRIMARY_ADMIN) {
      throw new AppError(
        400,
        'O administrador principal não pode ser removido sem antes transferir o papel.',
        'PRIMARY_ADMIN_PROTECTED'
      );
    }

    if (
      target.role === MembershipRole.ADMIN &&
      actorMembership.role !== MembershipRole.PRIMARY_ADMIN
    ) {
      throw new AppError(
        403,
        'Apenas o administrador principal (pastor) pode remover ou desativar outro administrador.',
        'FORBIDDEN'
      );
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.membership.update({
        where: { id: target.id },
        data: { active: false, deactivatedAt: now },
      });

      // Immediately cut off access by revoking all active sessions
      await tx.session.updateMany({
        where: { userId: target.userId, revokedAt: null },
        data: { revokedAt: now },
      });

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'MEMBER_DEACTIVATED',
          entityType: 'membership',
          entityId: target.id,
          beforeData: { userName: target.user.name, role: target.role, active: true },
          afterData: { userName: target.user.name, role: target.role, active: false },
          ipAddress: getClientIp(req),
        },
        tx
      );
    });

    res.json({
      message: `Acesso de ${target.user.name} encerrado imediatamente. Todo o histórico foi preservado.`,
    });
  } catch (err) {
    next(err);
  }
});

districtRouter.post('/users/:membershipId/reactivate', requireAdmin, async (req, res, next) => {
  try {
    const { district, user, membership: actorMembership } = req.auth!;
    const membershipId = String(req.params.membershipId);

    const target = await prisma.membership.findFirst({
      where: {
        id: membershipId,
        districtId: district.id,
        active: false,
      },
      include: { user: true },
    });

    if (!target) {
      throw new AppError(404, 'Usuário desativado não encontrado neste distrito.', 'MEMBER_NOT_FOUND');
    }

    if (target.user.anonymizedAt || !target.user.active) {
      throw new AppError(
        400,
        'Esta conta foi excluída/anonimizada via LGPD e não pode ser reativada.',
        'USER_ANONYMIZED'
      );
    }

    if (
      target.role !== MembershipRole.VIEWER &&
      actorMembership.role !== MembershipRole.PRIMARY_ADMIN
    ) {
      throw new AppError(
        403,
        'Apenas o administrador principal pode reativar um administrador.',
        'FORBIDDEN'
      );
    }

    const otherActive = await prisma.membership.findFirst({
      where: { userId: target.userId, active: true },
    });
    if (otherActive) {
      throw new AppError(
        409,
        'Este usuário já possui vínculo ativo em outro distrito.',
        'ALREADY_ACTIVE_ELSEWHERE'
      );
    }

    const nextRole =
      target.role === MembershipRole.PRIMARY_ADMIN ? MembershipRole.VIEWER : target.role;

    await prisma.membership.update({
      where: { id: target.id },
      data: { active: true, deactivatedAt: null, role: nextRole },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'MEMBER_REACTIVATED',
      entityType: 'membership',
      entityId: target.id,
      afterData: { userName: target.user.name, role: nextRole, active: true },
      ipAddress: getClientIp(req),
    });

    res.json({
      message: `Acesso de ${target.user.name} reativado como ${roleLabelPt(nextRole)}.`,
    });
  } catch (err) {
    next(err);
  }
});

districtRouter.post('/transfer', requirePrimaryAdmin, async (req, res, next) => {
  try {
    const input = transferDistrictSchema.parse(req.body);
    const { district, user, membership: currentPrimary } = req.auth!;

    const passwordOk = await verifyPassword(user.passwordHash, input.currentPassword);
    if (!passwordOk) {
      throw new AppError(401, 'Senha atual incorreta.', 'INVALID_PASSWORD');
    }

    const now = new Date();
    const effectiveArrival = input.arrivalDate
      ? new Date(`${input.arrivalDate}T00:00:00.000Z`)
      : now;

    if (input.mode === 'existing_member') {
      const target = await prisma.membership.findFirst({
        where: {
          id: input.targetMembershipId,
          districtId: district.id,
          active: true,
        },
        include: { user: true },
      });

      if (!target) {
        throw new AppError(404, 'Usuário selecionado não encontrado neste distrito.', 'MEMBER_NOT_FOUND');
      }

      if (target.id === currentPrimary.id) {
        throw new AppError(400, 'Selecione outro usuário para receber o distrito.', 'INVALID_TARGET');
      }

      await prisma.$transaction(async (tx) => {
        if (input.keepPreviousAsViewer) {
          await tx.membership.update({
            where: { id: currentPrimary.id },
            data: { role: MembershipRole.VIEWER },
          });
        } else {
          await tx.membership.update({
            where: { id: currentPrimary.id },
            data: { active: false, deactivatedAt: now },
          });
          await tx.session.updateMany({
            where: { userId: user.id, revokedAt: null },
            data: { revokedAt: now },
          });
        }

        await tx.membership.update({
          where: { id: target.id },
          data: {
            role: MembershipRole.PRIMARY_ADMIN,
            arrivalDate: effectiveArrival,
          },
        });

        await tx.district.update({
          where: { id: district.id },
          data: { pastorArrivalDate: effectiveArrival },
        });

        await recordAuditLog(
          {
            districtId: district.id,
            userId: user.id,
            actorLabel: user.name,
            action: 'DISTRICT_TRANSFERRED',
            entityType: 'district',
            entityId: district.id,
            beforeData: { primaryAdminId: user.id, primaryAdminName: user.name },
            afterData: {
              primaryAdminId: target.userId,
              primaryAdminName: target.user.name,
              keepPreviousAsViewer: input.keepPreviousAsViewer,
            },
            ipAddress: getClientIp(req),
          },
          tx
        );
      });

      if (!input.keepPreviousAsViewer) {
        clearSessionCookie(res);
      }

      res.json({
        mode: 'existing_member',
        accessRevoked: !input.keepPreviousAsViewer,
        message: input.keepPreviousAsViewer
          ? `Passagem de distrito concluída para ${target.user.name}. Seu perfil agora é Visualizador.`
          : `Passagem de distrito concluída para ${target.user.name}. Seu acesso foi encerrado conforme solicitado.`,
      });
      return;
    }

    // Mode: invite_email
    const email = normalizeEmail(input.newPastorEmail);
    if (!isAllowedCorporateEmail(email, env.allowedEmailDomains)) {
      throw new AppError(
        400,
        `O e-mail do novo pastor deve pertencer aos domínios corporativos permitidos (${env.allowedEmailDomains.join(', ')}).`,
        'DOMAIN_NOT_ALLOWED'
      );
    }

    const existingUser = await prisma.user.findUnique({
      where: { email },
      include: { memberships: { where: { active: true } } },
    });

    if (existingUser && existingUser.memberships.length > 0) {
      throw new AppError(
        409,
        'Este e-mail já possui vínculo ativo em um distrito. Se já faz parte deste distrito, selecione a opção "Transferir para usuário já cadastrado".',
        'USER_ALREADY_ACTIVE'
      );
    }

    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);

    const invitation = await prisma.$transaction(async (tx) => {
      await tx.invitation.updateMany({
        where: {
          districtId: district.id,
          isDistrictTransfer: true,
          acceptedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      const created = await tx.invitation.create({
        data: {
          districtId: district.id,
          email,
          name: input.newPastorName.trim(),
          role: MembershipRole.PRIMARY_ADMIN,
          isDistrictTransfer: true,
          keepPreviousAsViewer: input.keepPreviousAsViewer,
          arrivalDate: effectiveArrival,
          tokenHash,
          invitedById: user.id,
          expiresAt,
        },
      });

      await recordAuditLog(
        {
          districtId: district.id,
          userId: user.id,
          actorLabel: user.name,
          action: 'DISTRICT_TRANSFER_INVITED',
          entityType: 'invitation',
          entityId: created.id,
          afterData: {
            newPastorEmail: email,
            newPastorName: input.newPastorName.trim(),
            keepPreviousAsViewer: input.keepPreviousAsViewer,
          },
          ipAddress: getClientIp(req),
        },
        tx
      );

      return created;
    });

    const inviteUrl = `${env.APP_URL}/aceitar-convite?token=${rawToken}`;
    await sendInvitationEmail({
      to: email,
      invitedByName: user.name,
      districtName: district.name,
      association: district.association,
      roleLabel: roleLabelPt(MembershipRole.PRIMARY_ADMIN),
      inviteUrl,
      isDistrictTransfer: true,
    });

    res.status(201).json({
      mode: 'invite_email',
      accessRevoked: false,
      message: `Convite de passagem de distrito enviado para ${email} (válido por 7 dias). A transferência será concluída assim que o novo pastor aceitar o convite.`,
      invitation: {
        id: invitation.id,
        email: invitation.email,
        inviteUrl,
        expiresAt: invitation.expiresAt.toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});
