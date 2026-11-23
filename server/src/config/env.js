import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const nodeEnv = process.env.NODE_ENV ?? 'development';
const isProd = nodeEnv === 'production';

const DEV_ONLY_SECRET = 'dev-only-secret-change-me-dev-only-secret';

function readJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (isProd && (!secret || secret.length < 32)) {
    throw new Error('JWT_SECRET trebuie setat (minimum 32 de caractere) în producție.');
  }
  return secret || DEV_ONLY_SECRET;
}

/**
 * Configurația aplicației, citită o singură dată din variabilele de mediu.
 * Valorile implicite sunt doar pentru dezvoltare și teste.
 */
export const config = Object.freeze({
  env: nodeEnv,
  isProd,
  isTest: nodeEnv === 'test',
  port: Number(process.env.PORT ?? 3000),
  dbFile: process.env.DB_FILE ?? './data.sqlite',
  uploadDir: process.env.UPLOAD_DIR ?? './uploads',
  jwtSecret: readJwtSecret(),
  scanUrl: process.env.SCAN_URL ?? 'http://127.0.0.1:4000',
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  seedPassword: process.env.SEED_PASSWORD ?? 'Parola-Demo-2026!',
});
