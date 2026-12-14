import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Remove o parâmetro ?schema=aviva da DATABASE_URL para evitar que o Prisma
 * envie `SET search_path = aviva` no pool compartilhado do Supabase (PgBouncer 6543),
 * já que todos os models/enums usam explicitamente @@schema("aviva").
 */
function sanitizeDatabaseUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    u.searchParams.delete('schema');
    return u.toString();
  } catch {
    return raw.replace(/([?&])schema=[^&]*&?/g, '$1').replace(/[?&]$/, '');
  }
}

const sanitizedUrl = sanitizeDatabaseUrl(process.env.DATABASE_URL);

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(sanitizedUrl ? { datasources: { db: { url: sanitizedUrl } } } : {}),
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
