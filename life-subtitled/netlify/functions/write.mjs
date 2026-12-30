// The address the site calls: /api/write. All the work is in server/writer.mjs.
import { handle } from '../../server/writer.mjs';
export default handle;
export const config = {
  path: '/api/write',
  // at most 12 calls in 3 minutes from one address. Opening the site is one call, making a movie is another.
  method: ['POST', 'GET'],
  rateLimit: { windowLimit: 12, windowSize: 180, aggregateBy: ['ip', 'domain'] },
};
