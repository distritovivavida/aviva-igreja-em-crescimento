import type { Response } from 'express';
import { AssignmentTargetType, ConversationTargetType } from '@prisma/client';
import { prisma } from '../../db/prisma.js';

interface SseClient {
  userId: string;
  conversationId: string;
  res: Response;
}

const sseClients = new Set<SseClient>();

export function registerSseClient(client: SseClient) {
  sseClients.add(client);
  return () => {
    sseClients.delete(client);
  };
}

export function broadcastToConversation(
  conversationId: string,
  eventName: string,
  payload: unknown
) {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    if (client.conversationId === conversationId) {
      try {
        client.res.write(data);
      } catch {
        sseClients.delete(client);
      }
    }
  }
}

export function disconnectRemovedParticipant(conversationId: string, userId: string) {
  for (const client of sseClients) {
    if (client.conversationId === conversationId && client.userId === userId) {
      try {
        client.res.write(`event: revoked\ndata: {"reason":"removed"}\n\n`);
        client.res.end();
      } catch {
        // ignore
      }
      sseClients.delete(client);
    }
  }
}

/**
 * Computes the exact allowed participant IDs for an Action or IndicatorYear conversation:
 * - Creator of the Action / conversation
 * - Responsible user of the Action (if any)
 * - Users currently tagged via Assignment on that record
 * - Any admin who explicitly joined the conversation (joinedByAdmin = true)
 *
 * When a user is untagged from the record, they are immediately removed from
 * conversation_participants and any active SSE stream is closed.
 */
export async function syncConversationParticipantsForAction(
  districtId: string,
  actionId: string
): Promise<void> {
  const [action, conversation] = await Promise.all([
    prisma.action.findFirst({
      where: { id: actionId, districtId },
      include: { assignments: { select: { userId: true } } },
    }),
    prisma.conversation.findUnique({
      where: { actionId },
      include: { participants: true },
    }),
  ]);

  if (!action || !conversation) return;

  const expectedUserIds = new Set<string>([action.createdById]);
  if (action.responsibleUserId) expectedUserIds.add(action.responsibleUserId);
  for (const a of action.assignments) expectedUserIds.add(a.userId);
  for (const p of conversation.participants) {
    if (p.joinedByAdmin) expectedUserIds.add(p.userId);
  }

  const currentIds = new Set(conversation.participants.map((p) => p.userId));

  // Add newly tagged users
  for (const uid of expectedUserIds) {
    if (!currentIds.has(uid)) {
      await prisma.conversationParticipant
        .create({
          data: {
            districtId,
            conversationId: conversation.id,
            userId: uid,
            joinedByAdmin: false,
          },
        })
        .catch(() => undefined);
    }
  }

  // Remove untagged users immediately
  for (const uid of currentIds) {
    if (!expectedUserIds.has(uid)) {
      await prisma.conversationParticipant.deleteMany({
        where: { conversationId: conversation.id, userId: uid },
      });
      disconnectRemovedParticipant(conversation.id, uid);
    }
  }
}

export async function syncConversationParticipantsForIndicatorYear(
  districtId: string,
  indicatorYearId: string
): Promise<void> {
  const [assignments, conversation] = await Promise.all([
    prisma.assignment.findMany({
      where: {
        districtId,
        targetType: AssignmentTargetType.INDICATOR_YEAR,
        indicatorYearId,
      },
      select: { userId: true },
    }),
    prisma.conversation.findUnique({
      where: { indicatorYearId },
      include: { participants: true },
    }),
  ]);

  if (!conversation) return;

  const expectedUserIds = new Set<string>([conversation.createdById]);
  for (const a of assignments) expectedUserIds.add(a.userId);
  for (const p of conversation.participants) {
    if (p.joinedByAdmin) expectedUserIds.add(p.userId);
  }

  const currentIds = new Set(conversation.participants.map((p) => p.userId));

  for (const uid of expectedUserIds) {
    if (!currentIds.has(uid)) {
      await prisma.conversationParticipant
        .create({
          data: {
            districtId,
            conversationId: conversation.id,
            userId: uid,
            joinedByAdmin: false,
          },
        })
        .catch(() => undefined);
    }
  }

  for (const uid of currentIds) {
    if (!expectedUserIds.has(uid)) {
      await prisma.conversationParticipant.deleteMany({
        where: { conversationId: conversation.id, userId: uid },
      });
      disconnectRemovedParticipant(conversation.id, uid);
    }
  }
}

export async function ensureConversationForTarget(params: {
  districtId: string;
  targetType: ConversationTargetType;
  targetId: string;
  requesterId: string;
}): Promise<{
  conversationId: string;
  isParticipant: boolean;
  contextLabel: string;
  linkUrl: string;
} | null> {
  if (params.targetType === ConversationTargetType.ACTION) {
    const action = await prisma.action.findFirst({
      where: { id: params.targetId, districtId: params.districtId, deletedAt: null },
      include: {
        indicatorYear: { include: { indicator: { include: { pillar: true } } } },
        assignments: { select: { userId: true } },
      },
    });
    if (!action) return null;

    const contextLabel = `${action.title} (${action.indicatorYear.indicator.name})`;
    const linkUrl = `/indicadores/${action.indicatorYear.indicator.pillar.code}/${action.indicatorYear.indicatorId}/ano/${action.indicatorYear.yearIndex}`;

    let conv = await prisma.conversation.findUnique({
      where: { actionId: action.id },
      include: { participants: true },
    });

    const naturalMemberIds = new Set<string>([action.createdById]);
    if (action.responsibleUserId) naturalMemberIds.add(action.responsibleUserId);
    for (const a of action.assignments) naturalMemberIds.add(a.userId);

    if (!conv) {
      if (!naturalMemberIds.has(params.requesterId)) {
        // Do NOT create conversation or reveal messages to a non-participant!
        return { conversationId: '', isParticipant: false, contextLabel, linkUrl };
      }
      conv = await prisma.conversation.create({
        data: {
          districtId: params.districtId,
          targetType: ConversationTargetType.ACTION,
          actionId: action.id,
          createdById: action.createdById,
          participants: {
            create: Array.from(naturalMemberIds).map((userId) => ({
              districtId: params.districtId,
              userId,
              joinedByAdmin: false,
            })),
          },
        },
        include: { participants: true },
      });
    }

    const isParticipant = conv.participants.some((p) => p.userId === params.requesterId);
    return { conversationId: conv.id, isParticipant, contextLabel, linkUrl };
  }

  // INDICATOR_YEAR
  const iy = await prisma.indicatorYear.findFirst({
    where: { id: params.targetId, districtId: params.districtId },
    include: {
      indicator: { include: { pillar: true } },
      assignments: { select: { userId: true } },
    },
  });
  if (!iy) return null;

  const contextLabel = `${iy.indicator.name} — Ano ${iy.yearIndex} (${iy.calendarYear})`;
  const linkUrl = `/indicadores/${iy.indicator.pillar.code}/${iy.indicatorId}/ano/${iy.yearIndex}`;

  let conv = await prisma.conversation.findUnique({
    where: { indicatorYearId: iy.id },
    include: { participants: true },
  });

  const assignedIds = new Set(iy.assignments.map((a) => a.userId));

  if (!conv) {
    if (!assignedIds.has(params.requesterId)) {
      return { conversationId: '', isParticipant: false, contextLabel, linkUrl };
    }
    conv = await prisma.conversation.create({
      data: {
        districtId: params.districtId,
        targetType: ConversationTargetType.INDICATOR_YEAR,
        indicatorYearId: iy.id,
        createdById: params.requesterId,
        participants: {
          create: Array.from(new Set([params.requesterId, ...assignedIds])).map((userId) => ({
            districtId: params.districtId,
            userId,
            joinedByAdmin: false,
          })),
        },
      },
      include: { participants: true },
    });
  }

  const isParticipant = conv.participants.some((p) => p.userId === params.requesterId);
  return { conversationId: conv.id, isParticipant, contextLabel, linkUrl };
}
