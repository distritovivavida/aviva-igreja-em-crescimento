import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  AttachmentTargetType,
  ConversationTargetType,
  MembershipRole,
} from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { requireAdmin } from '../../middleware/rbac.js';
import { sendNewMessageNoticeEmail } from '../../services/email.js';
import { sendWebPushToUser } from '../../services/push.js';
import {
  broadcastToConversation,
  ensureConversationForTarget,
  registerSseClient,
} from './messages.service.js';

export const messagesRouter = Router();

const MAX_MSG_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MSG_MIMES = new Map<string, string>([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/webp', '.webp'],
  ['application/pdf', '.pdf'],
  ['text/plain', '.txt'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
]);

const uploadMsgAttachment = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MSG_FILE_BYTES, files: 1 },
});

const sendMessageSchema = z.object({
  body: z.string().trim().min(1, 'Digite uma mensagem.').max(4000),
  mentionedIds: z.array(z.string().uuid()).optional(),
});

const editMessageSchema = z.object({
  body: z.string().trim().min(1, 'A mensagem não pode ficar vazia.').max(4000),
});

messagesRouter.use(requireAuth);

async function requireConversationParticipant(
  districtId: string,
  conversationId: string,
  userId: string
) {
  const conv = await prisma.conversation.findFirst({
    where: { id: conversationId, districtId },
    include: {
      participants: {
        include: { user: { select: { id: true, name: true, email: true, notificationPrefs: true } } },
      },
      action: {
        include: { indicatorYear: { include: { indicator: { include: { pillar: true } } } } },
      },
      indicatorYear: {
        include: { indicator: { include: { pillar: true } } },
      },
    },
  });

  if (!conv) {
    throw new AppError(404, 'Conversa não encontrada.', 'CONVERSATION_NOT_FOUND');
  }

  const isParticipant = conv.participants.some((p) => p.userId === userId);
  if (!isParticipant) {
    throw new AppError(
      403,
      'Acesso negado: esta conversa é privada aos participantes marcados neste registro.',
      'NOT_A_PARTICIPANT'
    );
  }

  return conv;
}

function getConversationMeta(conv: {
  targetType: ConversationTargetType;
  action: {
    title: string;
    indicatorYear: {
      indicatorId: string;
      yearIndex: number;
      calendarYear: number;
      indicator: { name: string; pillar: { code: string; name: string } };
    };
  } | null;
  indicatorYear: {
    indicatorId: string;
    yearIndex: number;
    calendarYear: number;
    indicator: { name: string; pillar: { code: string; name: string } };
  } | null;
}) {
  if (conv.action) {
    const iy = conv.action.indicatorYear;
    return {
      title: conv.action.title,
      subtitle: `${iy.indicator.name} • Ano ${iy.yearIndex} (${iy.calendarYear})`,
      linkUrl: `/indicadores/${iy.indicator.pillar.code}/${iy.indicatorId}/ano/${iy.yearIndex}`,
    };
  }
  if (conv.indicatorYear) {
    const iy = conv.indicatorYear;
    return {
      title: `${iy.indicator.name} — Ano ${iy.yearIndex}`,
      subtitle: `${iy.indicator.pillar.name} • ${iy.calendarYear}`,
      linkUrl: `/indicadores/${iy.indicator.pillar.code}/${iy.indicatorId}/ano/${iy.yearIndex}`,
    };
  }
  return { title: 'Conversa', subtitle: '', linkUrl: '/' };
}

// List ONLY conversations where the logged-in user is a participant
messagesRouter.get('/conversations', async (req, res, next) => {
  try {
    const { district, user } = req.auth!;

    const conversations = await prisma.conversation.findMany({
      where: {
        districtId: district.id,
        participants: { some: { userId: user.id } },
      },
      include: {
        participants: {
          include: { user: { select: { id: true, name: true } } },
        },
        action: {
          include: { indicatorYear: { include: { indicator: { include: { pillar: true } } } } },
        },
        indicatorYear: {
          include: { indicator: { include: { pillar: true } } },
        },
        messages: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { sender: { select: { name: true } } },
        },
        reads: {
          where: { userId: user.id },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const items = await Promise.all(
      conversations.map(async (conv) => {
        const lastReadAt = conv.reads[0]?.lastReadAt ?? new Date(0);
        const unreadCount = await prisma.message.count({
          where: {
            conversationId: conv.id,
            deletedAt: null,
            senderId: { not: user.id },
            createdAt: { gt: lastReadAt },
          },
        });
        const meta = getConversationMeta(conv);
        const lastMsg = conv.messages[0] ?? null;

        return {
          id: conv.id,
          targetType: conv.targetType,
          actionId: conv.actionId,
          indicatorYearId: conv.indicatorYearId,
          title: meta.title,
          subtitle: meta.subtitle,
          linkUrl: meta.linkUrl,
          unreadCount,
          participants: conv.participants.map((p) => ({
            userId: p.userId,
            name: p.user.name,
            joinedByAdmin: p.joinedByAdmin,
          })),
          lastMessage: lastMsg
            ? {
                body: lastMsg.body,
                senderName: lastMsg.sender?.name ?? 'Sistema',
                isSystemNotice: lastMsg.isSystemNotice,
                createdAt: lastMsg.createdAt.toISOString(),
              }
            : null,
        };
      })
    );

    const totalUnread = items.reduce((sum, i) => sum + i.unreadCount, 0);
    res.json({ totalUnread, conversations: items });
  } catch (err) {
    next(err);
  }
});

// Resolve conversation for a specific target (ACTION or INDICATOR_YEAR)
messagesRouter.get('/target/:targetType/:targetId', async (req, res, next) => {
  try {
    const { district, user, membership } = req.auth!;
    const rawType = String(req.params.targetType).toUpperCase();
    if (rawType !== 'ACTION' && rawType !== 'INDICATOR_YEAR') {
      throw new AppError(400, 'Tipo de conversa inválido.', 'INVALID_TARGET_TYPE');
    }
    const targetId = String(req.params.targetId);

    const resolved = await ensureConversationForTarget({
      districtId: district.id,
      targetType: rawType as ConversationTargetType,
      targetId,
      requesterId: user.id,
    });

    if (!resolved) {
      throw new AppError(404, 'Registro não encontrado.', 'TARGET_NOT_FOUND');
    }

    if (!resolved.isParticipant) {
      const canAdminJoin = membership.role !== MembershipRole.VIEWER;
      throw new AppError(
        403,
        'Você não participa desta conversa. Apenas quem criou o registro e os usuários marcados podem lê-la.',
        'NOT_A_PARTICIPANT',
        { canAdminJoin, contextLabel: resolved.contextLabel }
      );
    }

    const conv = await requireConversationParticipant(
      district.id,
      resolved.conversationId,
      user.id
    );

    const messages = await prisma.message.findMany({
      where: { conversationId: conv.id, deletedAt: null },
      include: {
        sender: { select: { id: true, name: true } },
        attachments: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    await prisma.messageRead.upsert({
      where: { conversationId_userId: { conversationId: conv.id, userId: user.id } },
      update: { lastReadAt: new Date() },
      create: { conversationId: conv.id, userId: user.id, lastReadAt: new Date() },
    });

    res.json({
      conversation: {
        id: conv.id,
        ...getConversationMeta(conv),
        participants: conv.participants.map((p) => ({
          userId: p.userId,
          name: p.user.name,
          joinedByAdmin: p.joinedByAdmin,
        })),
      },
      messages: messages.map((m) => ({
        id: m.id,
        body: m.body,
        senderId: m.senderId,
        senderName: m.sender?.name ?? 'Sistema',
        isSystemNotice: m.isSystemNotice,
        mentionedIds: m.mentionedIds,
        editedAt: m.editedAt ? m.editedAt.toISOString() : null,
        createdAt: m.createdAt.toISOString(),
        attachments: m.attachments.map((att) => ({
          id: att.id,
          originalName: att.originalName,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          downloadUrl: `/api/messages/attachments/${att.id}`,
        })),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Explicit Admin Join -> MUST record a visible system notice inside the conversation!
messagesRouter.post('/target/:targetType/:targetId/join', requireAdmin, async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const rawType = String(req.params.targetType).toUpperCase();
    if (rawType !== 'ACTION' && rawType !== 'INDICATOR_YEAR') {
      throw new AppError(400, 'Tipo inválido.', 'INVALID_TARGET_TYPE');
    }
    const targetId = String(req.params.targetId);

    let conv =
      rawType === 'ACTION'
        ? await prisma.conversation.findFirst({ where: { actionId: targetId, districtId: district.id } })
        : await prisma.conversation.findFirst({
            where: { indicatorYearId: targetId, districtId: district.id },
          });

    if (!conv) {
      if (rawType === 'ACTION') {
        const action = await prisma.action.findFirst({
          where: { id: targetId, districtId: district.id, deletedAt: null },
          include: { assignments: { select: { userId: true } } },
        });
        if (!action) throw new AppError(404, 'Ação não encontrada.', 'ACTION_NOT_FOUND');

        const baseIds = new Set<string>([action.createdById]);
        if (action.responsibleUserId) baseIds.add(action.responsibleUserId);
        for (const a of action.assignments) baseIds.add(a.userId);

        conv = await prisma.conversation.create({
          data: {
            districtId: district.id,
            targetType: ConversationTargetType.ACTION,
            actionId: action.id,
            createdById: action.createdById,
            participants: {
              create: Array.from(baseIds).map((uid) => ({
                districtId: district.id,
                userId: uid,
                joinedByAdmin: false,
              })),
            },
          },
        });
      } else {
        const iy = await prisma.indicatorYear.findFirst({
          where: { id: targetId, districtId: district.id },
          include: { assignments: { select: { userId: true } } },
        });
        if (!iy) throw new AppError(404, 'Item/ano não encontrado.', 'INDICATOR_YEAR_NOT_FOUND');

        conv = await prisma.conversation.create({
          data: {
            districtId: district.id,
            targetType: ConversationTargetType.INDICATOR_YEAR,
            indicatorYearId: iy.id,
            createdById: user.id,
            participants: {
              create: iy.assignments.map((a) => ({
                districtId: district.id,
                userId: a.userId,
                joinedByAdmin: false,
              })),
            },
          },
        });
      }
    }

    const existingPart = await prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId: conv.id, userId: user.id } },
    });

    if (!existingPart) {
      const notice = await prisma.$transaction(async (tx) => {
        await tx.conversationParticipant.create({
          data: {
            districtId: district.id,
            conversationId: conv!.id,
            userId: user.id,
            joinedByAdmin: true,
          },
        });

        const msg = await tx.message.create({
          data: {
            districtId: district.id,
            conversationId: conv!.id,
            senderId: null,
            body: `${user.name} (Administrador) incluiu-se nesta conversa.`,
            isSystemNotice: true,
          },
        });

        await tx.conversation.update({
          where: { id: conv!.id },
          data: { updatedAt: new Date() },
        });

        return msg;
      });

      broadcastToConversation(conv.id, 'message', {
        id: notice.id,
        body: notice.body,
        senderId: null,
        senderName: 'Sistema',
        isSystemNotice: true,
        mentionedIds: [],
        editedAt: null,
        createdAt: notice.createdAt.toISOString(),
        attachments: [],
      });
    }

    res.json({
      message: 'Você entrou na conversa (um aviso visível foi registrado para os participantes).',
      conversationId: conv.id,
    });
  } catch (err) {
    next(err);
  }
});

// Get messages for a conversation by ID (participant-only!)
messagesRouter.get('/conversations/:id/messages', async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const conversationId = String(req.params.id);

    const conv = await requireConversationParticipant(district.id, conversationId, user.id);

    const messages = await prisma.message.findMany({
      where: { conversationId: conv.id, deletedAt: null },
      include: {
        sender: { select: { id: true, name: true } },
        attachments: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    await prisma.messageRead.upsert({
      where: { conversationId_userId: { conversationId: conv.id, userId: user.id } },
      update: { lastReadAt: new Date() },
      create: { conversationId: conv.id, userId: user.id, lastReadAt: new Date() },
    });

    res.json({
      conversation: {
        id: conv.id,
        ...getConversationMeta(conv),
        participants: conv.participants.map((p) => ({
          userId: p.userId,
          name: p.user.name,
          joinedByAdmin: p.joinedByAdmin,
        })),
      },
      messages: messages.map((m) => ({
        id: m.id,
        body: m.body,
        senderId: m.senderId,
        senderName: m.sender?.name ?? 'Sistema',
        isSystemNotice: m.isSystemNotice,
        mentionedIds: m.mentionedIds,
        editedAt: m.editedAt ? m.editedAt.toISOString() : null,
        createdAt: m.createdAt.toISOString(),
        attachments: m.attachments.map((att) => ({
          id: att.id,
          originalName: att.originalName,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          downloadUrl: `/api/messages/attachments/${att.id}`,
        })),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// SSE real-time stream (participant-only!)
messagesRouter.get('/conversations/:id/stream', async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const conversationId = String(req.params.id);

    await requireConversationParticipant(district.id, conversationId, user.id);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: {"conversationId":"${conversationId}"}\n\n`);

    const unregister = registerSseClient({ userId: user.id, conversationId, res });
    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        clearInterval(heartbeat);
        unregister();
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unregister();
    });
  } catch (err) {
    next(err);
  }
});

// Send message (participant-only; mentions restricted to participants; optional attachment; privacy-safe notifications)
messagesRouter.post(
  '/conversations/:id/messages',
  uploadMsgAttachment.single('file'),
  async (req, res, next) => {
    try {
      const { district, user } = req.auth!;
      const conversationId = String(req.params.id);

      const conv = await requireConversationParticipant(district.id, conversationId, user.id);

      const rawMentions =
        typeof req.body.mentionedIds === 'string'
          ? JSON.parse(req.body.mentionedIds)
          : req.body.mentionedIds;
      const input = sendMessageSchema.parse({
        body: req.body.body,
        mentionedIds: rawMentions,
      });

      const participantIds = new Set(conv.participants.map((p) => p.userId));
      const mentionedIds = (input.mentionedIds ?? []).filter((id) => participantIds.has(id));

      const file = req.file;
      let storedAttachment: {
        originalName: string;
        mimeType: string;
        sizeBytes: number;
        storagePath: string;
      } | null = null;

      if (file) {
        const ext = ALLOWED_MSG_MIMES.get(file.mimetype);
        if (!ext) {
          throw new AppError(
            400,
            'Tipo de anexo não permitido. Envie imagem (PNG, JPG, WebP), PDF, DOCX, XLSX ou TXT.',
            'INVALID_FILE_TYPE'
          );
        }
        const dir = path.join(env.storageRoot, 'attachments');
        await fs.mkdir(dir, { recursive: true });
        const fileName = `msg-${district.id.slice(0, 8)}-${crypto.randomUUID()}${ext}`;
        const rel = path.join('attachments', fileName);
        await fs.writeFile(path.join(env.storageRoot, rel), file.buffer);
        storedAttachment = {
          originalName: file.originalname.slice(0, 200),
          mimeType: file.mimetype,
          sizeBytes: file.size,
          storagePath: rel,
        };
      }

      const created = await prisma.$transaction(async (tx) => {
        const msg = await tx.message.create({
          data: {
            districtId: district.id,
            conversationId: conv.id,
            senderId: user.id,
            body: input.body,
            mentionedIds,
            ...(storedAttachment
              ? {
                  attachments: {
                    create: {
                      districtId: district.id,
                      targetType: AttachmentTargetType.MESSAGE,
                      originalName: storedAttachment.originalName,
                      mimeType: storedAttachment.mimeType,
                      sizeBytes: storedAttachment.sizeBytes,
                      storagePath: storedAttachment.storagePath,
                      uploadedById: user.id,
                    },
                  },
                }
              : {}),
          },
          include: { attachments: true },
        });

        await tx.conversation.update({
          where: { id: conv.id },
          data: { updatedAt: new Date() },
        });

        await tx.messageRead.upsert({
          where: { conversationId_userId: { conversationId: conv.id, userId: user.id } },
          update: { lastReadAt: new Date() },
          create: { conversationId: conv.id, userId: user.id, lastReadAt: new Date() },
        });

        return msg;
      });

      const payload = {
        id: created.id,
        body: created.body,
        senderId: user.id,
        senderName: user.name,
        isSystemNotice: false,
        mentionedIds: created.mentionedIds,
        editedAt: null,
        createdAt: created.createdAt.toISOString(),
        attachments: created.attachments.map((att) => ({
          id: att.id,
          originalName: att.originalName,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          downloadUrl: `/api/messages/attachments/${att.id}`,
        })),
      };

      broadcastToConversation(conv.id, 'message', payload);

      // Privacy rule: email & push inform there is a new message WITHOUT showing content!
      const meta = getConversationMeta(conv);
      for (const p of conv.participants) {
        if (p.userId === user.id) continue;
        const prefs =
          typeof p.user.notificationPrefs === 'object' && p.user.notificationPrefs !== null
            ? (p.user.notificationPrefs as Record<string, unknown>)
            : {};

        if (prefs.system !== false) {
          await prisma.notification.create({
            data: {
              districtId: district.id,
              userId: p.userId,
              kind: 'MESSAGE',
              title: 'Nova mensagem interna',
              body: `Há uma nova mensagem na conversa de "${meta.title}".`,
              linkUrl: `/mensagens?conversa=${conv.id}`,
            },
          });
        }
        if (prefs.email !== false) {
          await sendNewMessageNoticeEmail({
            to: p.user.email,
            name: p.user.name,
            contextLabel: meta.title,
            linkUrl: `${env.APP_URL}/mensagens?conversa=${conv.id}`,
          }).catch(() => undefined);
        }
        if (prefs.push !== false) {
          await sendWebPushToUser(p.userId, {
            title: 'Nova mensagem interna',
            body: `Há uma nova mensagem em "${meta.title}".`,
            url: `/mensagens?conversa=${conv.id}`,
          }).catch(() => undefined);
        }
      }

      res.status(201).json({ message: payload });
    } catch (err) {
      next(err);
    }
  }
);

// Edit own message
messagesRouter.patch('/:messageId', async (req, res, next) => {
  try {
    const input = editMessageSchema.parse(req.body);
    const { district, user } = req.auth!;
    const messageId = String(req.params.messageId);

    const existing = await prisma.message.findFirst({
      where: { id: messageId, districtId: district.id, deletedAt: null },
    });
    if (!existing) {
      throw new AppError(404, 'Mensagem não encontrada.', 'MESSAGE_NOT_FOUND');
    }

    await requireConversationParticipant(district.id, existing.conversationId, user.id);

    if (existing.senderId !== user.id || existing.isSystemNotice) {
      throw new AppError(403, 'Você só pode editar suas próprias mensagens.', 'FORBIDDEN');
    }

    const updated = await prisma.message.update({
      where: { id: existing.id },
      data: { body: input.body, editedAt: new Date() },
    });

    broadcastToConversation(existing.conversationId, 'message_edited', {
      id: updated.id,
      body: updated.body,
      editedAt: updated.editedAt?.toISOString() ?? null,
    });

    res.json({ message: updated });
  } catch (err) {
    next(err);
  }
});

// Delete own message
messagesRouter.delete('/:messageId', async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const messageId = String(req.params.messageId);

    const existing = await prisma.message.findFirst({
      where: { id: messageId, districtId: district.id, deletedAt: null },
    });
    if (!existing) {
      throw new AppError(404, 'Mensagem não encontrada.', 'MESSAGE_NOT_FOUND');
    }

    await requireConversationParticipant(district.id, existing.conversationId, user.id);

    if (existing.senderId !== user.id || existing.isSystemNotice) {
      throw new AppError(403, 'Você só pode excluir suas próprias mensagens.', 'FORBIDDEN');
    }

    await prisma.message.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });

    broadcastToConversation(existing.conversationId, 'message_deleted', { id: existing.id });
    res.json({ message: 'Mensagem excluída.' });
  } catch (err) {
    next(err);
  }
});

// Download private message attachment — STRICTLY checks conversation participation!
messagesRouter.get('/attachments/:attachmentId', async (req, res, next) => {
  try {
    const { district, user } = req.auth!;
    const attachmentId = String(req.params.attachmentId);

    const attachment = await prisma.attachment.findFirst({
      where: { id: attachmentId, districtId: district.id, targetType: AttachmentTargetType.MESSAGE },
      include: { message: true },
    });

    if (!attachment || !attachment.message) {
      throw new AppError(404, 'Anexo não encontrado.', 'ATTACHMENT_NOT_FOUND');
    }

    // Crucial security rule: validate conversation participation on every download!
    await requireConversationParticipant(district.id, attachment.message.conversationId, user.id);

    const root = path.resolve(env.storageRoot, 'attachments');
    const fullPath = path.resolve(env.storageRoot, attachment.storagePath);
    if (!fullPath.startsWith(root)) {
      throw new AppError(404, 'Anexo não encontrado.', 'ATTACHMENT_NOT_FOUND');
    }

    const data = await fs.readFile(fullPath).catch(() => null);
    if (!data) {
      throw new AppError(404, 'Arquivo não encontrado.', 'ATTACHMENT_NOT_FOUND');
    }

    const safeName = attachment.originalName.replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(data);
  } catch (err) {
    next(err);
  }
});
