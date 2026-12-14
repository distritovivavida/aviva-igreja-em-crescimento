import { z } from 'zod';
import { dateOnlySchema } from '../auth/auth.schemas.js';

export const updateDistrictSettingsSchema = z.object({
  systemName: z
    .string()
    .trim()
    .min(2, 'Informe um nome válido para o sistema.')
    .max(80)
    .optional(),
  initialYear: z.coerce
    .number()
    .int('Informe um ano válido.')
    .min(2020, 'O ano inicial deve ser a partir de 2020.')
    .max(2100, 'O ano inicial deve ser até 2100.')
    .optional(),
});

export const createInvitationSchema = z.object({
  email: z.string().trim().email('Informe um e-mail válido.').max(255),
  name: z.string().trim().max(120).optional().or(z.literal('')),
  role: z.enum(['VIEWER', 'ADMIN']).default('VIEWER'),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(['VIEWER', 'ADMIN']),
});

export const transferDistrictSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('existing_member'),
    targetMembershipId: z.string().uuid('Selecione um usuário válido do distrito.'),
    arrivalDate: dateOnlySchema.optional(),
    keepPreviousAsViewer: z.boolean().default(false),
    currentPassword: z.string().min(1, 'Informe sua senha atual para confirmar.'),
  }),
  z.object({
    mode: z.literal('invite_email'),
    newPastorEmail: z.string().trim().email('Informe o e-mail corporativo do novo pastor.').max(255),
    newPastorName: z.string().trim().min(3, 'Informe o nome do novo pastor.').max(120),
    arrivalDate: dateOnlySchema.optional(),
    keepPreviousAsViewer: z.boolean().default(false),
    currentPassword: z.string().min(1, 'Informe sua senha atual para confirmar.'),
  }),
]);
