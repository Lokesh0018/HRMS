import crypto from 'crypto';

const isProd = process.env.NODE_ENV === 'production';

function resolveJwtSecret() {
  const fromEnv = process.env.JWT_SECRET;

  if (fromEnv && fromEnv.trim().length >= 32) {
    return fromEnv.trim();
  }

  if (isProd) {
    throw new Error(
      'FATAL: JWT_SECRET is missing or shorter than 32 characters in production. ' +
      'Set a long random JWT_SECRET in your Hostinger Node.js App "Environment Variables" panel.'
    );
  }

  console.warn(
    '⚠️  JWT_SECRET not set in environment — generating an ephemeral random key for this local process.'
  );
  return crypto.randomBytes(32).toString('hex');
}

export const JWT_SECRET = resolveJwtSecret();
export const IS_PRODUCTION = isProd;

