import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';

if (
  process.env.NODE_ENV === 'production'
  && process.platform === 'linux'
  && process.arch === 'x64'
  && !process.env.PRISMA_QUERY_ENGINE_LIBRARY
) {
  // The standalone release ships its OpenSSL 3 engine. Hosts that also have an
  // older libssl can otherwise make Prisma resolve an engine outside the bundle.
  const bundledEngine = join(
    process.cwd(),
    'node_modules', '.prisma', 'client', 'libquery_engine-debian-openssl-3.0.x.so.node',
  );
  if (existsSync(bundledEngine)) process.env.PRISMA_QUERY_ENGINE_LIBRARY = bundledEngine;
}

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

export const prisma = globalForPrisma.prisma || new PrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

