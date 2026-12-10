import { z } from 'zod';

// Zod compiles its validators with `new Function` when the page allows it, and probes
// for that at first use. The Content-Security-Policy forbids eval ('self' scripts only):
// the probe fails safely but still reports a CSP violation. `jitless` skips both.
// Imported first in main.tsx so it applies before any schema is used.
z.config({ jitless: true });
