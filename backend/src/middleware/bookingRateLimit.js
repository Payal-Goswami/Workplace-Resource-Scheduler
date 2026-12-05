import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

export const bookingAndCancelRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || ipKeyGenerator(req.ip),
  message: { error: 'Too many booking requests. Please try again later.' },
});

export const adminWriteRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || ipKeyGenerator(req.ip),
  skip: (req) => req.method === 'GET',
  message: { error: 'Too many admin changes. Please try again shortly.' },
});

export const adminReadRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 240,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || ipKeyGenerator(req.ip),
  skip: (req) => req.method !== 'GET',
  message: { error: 'Too many admin reads. Please try again shortly.' },
});
