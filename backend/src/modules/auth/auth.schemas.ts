import { z } from 'zod';

export const passwordSchema = z
  .string()
  .min(10, 'A senha deve ter no mínimo 10 caracteres.')
  .max(128, 'A senha deve ter no máximo 128 caracteres.');

export const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe uma data válida.')
  .refine((val) => {
    const parsed = new Date(`${val}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(val);
  }, 'Informe uma data válida.');

export const registerSchema = z
  .object({
    name: z.string().trim().min(3, 'Informe seu nome completo.').max(120),
    email: z.string().trim().email('Informe um e-mail válido.').max(255),
    password: passwordSchema,
    passwordConfirmation: z.string(),
    districtName: z.string().trim().min(2, 'Informe o nome do distrito.').max(120),
    association: z.string().trim().min(2, 'Informe a associação.').max(120).optional(),
    arrivalDate: dateOnlySchema,
    acceptPrivacyPolicy: z.literal(true, {
      errorMap: () => ({ message: 'É necessário aceitar a política de privacidade.' }),
    }),
  })
  .refine((data) => data.password === data.passwordConfirmation, {
    message: 'As senhas não coincidem.',
    path: ['passwordConfirmation'],
  });

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16, 'Token de confirmação inválido.'),
});

export const resendVerificationSchema = z.object({
  email: z.string().trim().email('Informe um e-mail válido.'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Informe um e-mail válido.'),
  password: z.string().min(1, 'Informe sua senha.'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Informe um e-mail válido.'),
});

export const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(16, 'Link de redefinição inválido.'),
    password: passwordSchema,
    passwordConfirmation: z.string(),
  })
  .refine((data) => data.password === data.passwordConfirmation, {
    message: 'As senhas não coincidem.',
    path: ['passwordConfirmation'],
  });

export const acceptInviteSchema = z
  .object({
    token: z.string().trim().min(16, 'Convite inválido.'),
    name: z.string().trim().min(3, 'Informe seu nome completo.').max(120),
    phone: z.string().trim().max(30).optional().or(z.literal('')),
    password: passwordSchema,
    passwordConfirmation: z.string(),
    acceptPrivacyPolicy: z.literal(true, {
      errorMap: () => ({ message: 'É necessário aceitar a política de privacidade.' }),
    }),
  })
  .refine((data) => data.password === data.passwordConfirmation, {
    message: 'As senhas não coincidem.',
    path: ['passwordConfirmation'],
  });
