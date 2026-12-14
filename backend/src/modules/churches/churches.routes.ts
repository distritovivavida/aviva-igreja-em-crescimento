import { Router } from 'express';
import { ChurchType, MembershipRole } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { getClientIp, requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { recordAuditLog } from '../../utils/audit.js';
import { createChurchSchema, updateChurchSchema } from './churches.schemas.js';

export const churchesRouter = Router();

const TRASH_RETENTION_DAYS = 30;

churchesRouter.use(requireAuth);

function serializeChurch(church: {
  id: string;
  districtId: string;
  name: string;
  type: ChurchType;
  city: string;
  address: string | null;
  leaders: string | null;
  memberCount: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: church.id,
    name: church.name,
    type: church.type,
    city: church.city,
    address: church.address,
    leaders: church.leaders,
    memberCount: church.memberCount,
    deletedAt: church.deletedAt ? church.deletedAt.toISOString() : null,
    createdAt: church.createdAt.toISOString(),
    updatedAt: church.updatedAt.toISOString(),
  };
}

churchesRouter.get('/', async (req, res, next) => {
  try {
    const { district, membership } = req.auth!;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const typeFilter =
      req.query.type === 'CHURCH' || req.query.type === 'GROUP'
        ? (req.query.type as ChurchType)
        : undefined;
    const isAdmin = membership.role !== MembershipRole.VIEWER;
    const includeDeleted = isAdmin && req.query.includeDeleted === 'true';
    const trashCutoff = new Date(Date.now() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);

    const churches = await prisma.church.findMany({
      where: {
        districtId: district.id,
        ...(includeDeleted
          ? {
              OR: [{ deletedAt: null }, { deletedAt: { gte: trashCutoff } }],
            }
          : { deletedAt: null }),
        ...(typeFilter ? { type: typeFilter } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { city: { contains: search, mode: 'insensitive' } },
                { leaders: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ deletedAt: 'asc' }, { name: 'asc' }],
    });

    const activeChurches = churches.filter((c) => !c.deletedAt);
    const totalMembers = activeChurches.reduce((sum, c) => sum + c.memberCount, 0);

    res.json({
      churches: churches.map(serializeChurch),
      summary: {
        totalActive: activeChurches.length,
        totalChurches: activeChurches.filter((c) => c.type === ChurchType.CHURCH).length,
        totalGroups: activeChurches.filter((c) => c.type === ChurchType.GROUP).length,
        totalMembers,
      },
    });
  } catch (err) {
    next(err);
  }
});

churchesRouter.get('/:id', async (req, res, next) => {
  try {
    const { district } = req.auth!;
    const id = String(req.params.id);
    const church = await prisma.church.findFirst({
      where: {
        id,
        districtId: district.id,
      },
    });

    if (!church) {
      throw new AppError(404, 'Igreja ou grupo não encontrado.', 'CHURCH_NOT_FOUND');
    }

    res.json({ church: serializeChurch(church) });
  } catch (err) {
    next(err);
  }
});

churchesRouter.post('/', requireAdmin, async (req, res, next) => {
  try {
    const input = createChurchSchema.parse(req.body);
    const { district, user } = req.auth!;

    const created = await prisma.church.create({
      data: {
        districtId: district.id,
        name: input.name,
        type: input.type as ChurchType,
        city: input.city,
        address: input.address?.trim() || null,
        leaders: input.leaders?.trim() || null,
        memberCount: input.memberCount,
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'CHURCH_CREATED',
      entityType: 'church',
      entityId: created.id,
      afterData: {
        name: created.name,
        type: created.type,
        city: created.city,
        memberCount: created.memberCount,
      },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ church: serializeChurch(created) });
  } catch (err) {
    next(err);
  }
});

churchesRouter.patch('/:id', requireAdmin, async (req, res, next) => {
  try {
    const input = updateChurchSchema.parse(req.body);
    const { district, user } = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.church.findFirst({
      where: {
        id,
        districtId: district.id,
        deletedAt: null,
      },
    });

    if (!existing) {
      throw new AppError(404, 'Igreja ou grupo não encontrado.', 'CHURCH_NOT_FOUND');
    }

    const updated = await prisma.church.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.type !== undefined ? { type: input.type as ChurchType } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.address !== undefined ? { address: input.address.trim() || null } : {}),
        ...(input.leaders !== undefined ? { leaders: input.leaders.trim() || null } : {}),
        ...(input.memberCount !== undefined ? { memberCount: input.memberCount } : {}),
      },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'CHURCH_UPDATED',
      entityType: 'church',
      entityId: updated.id,
      beforeData: {
        name: existing.name,
        type: existing.type,
        city: existing.city,
        address: existing.address,
        leaders: existing.leaders,
        memberCount: existing.memberCount,
      },
      afterData: {
        name: updated.name,
        type: updated.type,
        city: updated.city,
        address: updated.address,
        leaders: updated.leaders,
        memberCount: updated.memberCount,
      },
      ipAddress: getClientIp(req),
    });

    res.json({ church: serializeChurch(updated) });
  } catch (err) {
    next(err);
  }
});

churchesRouter.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const id = String(req.params.id);
    const existing = await prisma.church.findFirst({
      where: {
        id,
        districtId: district.id,
        deletedAt: null,
      },
    });

    if (!existing) {
      throw new AppError(404, 'Igreja ou grupo não encontrado.', 'CHURCH_NOT_FOUND');
    }

    const now = new Date();
    await prisma.church.update({
      where: { id: existing.id },
      data: { deletedAt: now },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'CHURCH_MOVED_TO_TRASH',
      entityType: 'church',
      entityId: existing.id,
      beforeData: { name: existing.name, city: existing.city },
      ipAddress: getClientIp(req),
    });

    res.json({
      message: `"${existing.name}" foi enviada para a lixeira e poderá ser restaurada por 30 dias.`,
    });
  } catch (err) {
    next(err);
  }
});

churchesRouter.post('/:id/restore', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const id = String(req.params.id);
    const cutoff = new Date(Date.now() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);

    const existing = await prisma.church.findFirst({
      where: {
        id,
        districtId: district.id,
        deletedAt: { gte: cutoff },
      },
    });

    if (!existing) {
      throw new AppError(
        404,
        'Registro não encontrado na lixeira ou prazo de 30 dias expirado.',
        'CHURCH_NOT_FOUND'
      );
    }

    const restored = await prisma.church.update({
      where: { id: existing.id },
      data: { deletedAt: null },
    });

    await recordAuditLog({
      districtId: district.id,
      userId: user.id,
      actorLabel: user.name,
      action: 'CHURCH_RESTORED',
      entityType: 'church',
      entityId: restored.id,
      afterData: { name: restored.name },
      ipAddress: getClientIp(req),
    });

    res.json({
      message: `"${restored.name}" foi restaurada com sucesso.`,
      church: serializeChurch(restored),
    });
  } catch (err) {
    next(err);
  }
});
