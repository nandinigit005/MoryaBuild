import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().min(1).default('7d'),
  CORS_ORIGIN: z.string().url('CORS_ORIGIN must be an explicit URL'),
  AI_SERVICE_URL: z.string().url().optional(),
  LOCAL_LLM_URL: z.string().url().default('http://127.0.0.1:11434').refine((value) => {
    try {
      const parsedUrl = new URL(value);
      const hostname = parsedUrl.hostname.replace(/^\[|\]$/g, '');
      return ['http:', 'https:'].includes(parsedUrl.protocol) &&
        (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') &&
        !parsedUrl.username &&
        !parsedUrl.password;
    } catch {
      return false;
    }
  }, 'LOCAL_LLM_URL must point to a loopback host.'),
  LOCAL_LLM_MODEL: z.string().trim().min(1).default('qwen2.5:7b'),
  LOCAL_LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(45000),
  MORYA_UPI_ID: z.string().trim().min(3).optional(),
  UPLOAD_DIR: z.string().min(1).default('./uploads'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
  throw new Error(`Invalid backend environment configuration: ${details}`);
}

export const env = parsed.data;
export type AppEnv = typeof env;
