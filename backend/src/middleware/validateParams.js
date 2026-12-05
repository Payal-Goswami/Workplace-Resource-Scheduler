import { z } from 'zod';

export const idParamSchema = z.object({
  id: z.string().uuid(),
});

export const teamMemberParamsSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
});

export function validateParams(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.params);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid route parameters',
        details: parsed.error.flatten(),
      });
    }

    return next();
  };
}
