import type { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';

export interface AuditParams {
  districtId?: string | null;
  userId?: string | null;
  actorLabel?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeData?: Prisma.InputJsonValue | null;
  afterData?: Prisma.InputJsonValue | null;
  ipAddress?: string | null;
}

export async function recordAuditLog(
  params: AuditParams,
  tx: Prisma.TransactionClient | typeof prisma = prisma
) {
  await tx.auditLog.create({
    data: {
      districtId: params.districtId ?? null,
      userId: params.userId ?? null,
      actorLabel: params.actorLabel ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId ?? null,
      beforeData: params.beforeData ?? undefined,
      afterData: params.afterData ?? undefined,
      ipAddress: params.ipAddress ?? null,
    },
  });
}
