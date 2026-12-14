import { z } from 'zod';
import { dateOnlySchema, passwordSchema } from '../auth/auth.schemas.js';

export const notificationPrefsSchema = z.object({
  system: z.boolean().default(true),
  email: z.boolean().default(true),
  push: z.boolean().default(true),
  whatsapp: z.boolean().default(false),
  auto7DaysBefore: z.boolean().default(true),
  auto1DayBefore: z.boolean().default(true),
  autoOverdue: z.boolean().default(true),
  autoRedGoal: z.boolean().default(true),
  autoStaleGoal30Days: z.boolean().default(true),
  autoWeeklySummary: z.boolean().default(true),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(3, 'Informe seu nome completo.').max(120).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  themePreference: z.enum(['light', 'dark', 'system']).optional(),
  timezone: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .refine((tz) => {
      try {
        Intl.DateTimeFormat(undefined, { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'Fuso horário inválido.')
    .optional(),
  arrivalDate: dateOnlySchema.optional(),
  notificationPrefs: notificationPrefsSchema.partial().optional(),
});

export const requestEmailChangeSchema = z.object({
  newEmail: z.string().trim().email('Informe um e-mail válido.').max(255),
  currentPassword: z.string().min(1, 'Informe sua senha atual para confirmar.'),
});

export const confirmEmailChangeSchema = z.object({
  token: z.string().trim().min(16, 'Token de confirmação inválido.'),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Informe sua senha atual.'),
    newPassword: passwordSchema,
    newPasswordConfirmation: z.string(),
  })
  .refine((data) => data.newPassword === data.newPasswordConfirmation, {
    message: 'As senhas não coincidem.',
    path: ['newPasswordConfirmation'],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: 'A nova senha deve ser diferente da senha atual.',
    path: ['newPassword'],
  });

export const lgpdDeleteSchema = z.object({
  currentPassword: z.string().min(1, 'Informe sua senha atual para confirmar.'),
  confirmText: z.literal('EXCLUIR', {
    errorMap: () => ({ message: 'Digite EXCLUIR para confirmar a exclusão dos seus dados.' }),
  }),
});
