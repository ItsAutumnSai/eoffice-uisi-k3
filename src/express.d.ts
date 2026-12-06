import type { SessionUser } from './types.ts';

declare global {
  namespace Express {
    interface Request {
      /** Set by the authenticate middleware on every /api route behind it. */
      user: SessionUser;
    }
  }
}

export {};
