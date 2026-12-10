// Augment the global Express namespace — the intended extension point in express-serve-static-core.
// core.Request extends Express.Request, so these fields are available on all Express requests.
namespace Express {
  interface Request {
    /** Set by requireAuth / optionalAuth when the request carries a valid session. */
    auth?: {
      accountId: string;
      email: string;
      name: string | null;
    };
  }
}
