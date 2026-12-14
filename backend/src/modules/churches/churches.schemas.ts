import { z } from 'zod';

export const createChurchSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome da igreja ou grupo.').max(140),
  type: z.enum(['CHURCH', 'GROUP']).default('CHURCH'),
  city: z.string().trim().min(2, 'Informe a cidade.').max(120),
  address: z.string().trim().max(240).optional().or(z.literal('')),
  leaders: z.string().trim().max(300).optional().or(z.literal('')),
  memberCount: z.coerce
    .number()
    .int('Informe um número inteiro de membros.')
    .min(0, 'O total de membros não pode ser negativo.')
    .max(50000)
    .default(0),
});

export const updateChurchSchema = createChurchSchema.partial();
