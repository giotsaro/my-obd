import { connect } from '../server/db.js';
import { createHandler } from '../server/handler.js';

/** Every /api/ address comes here (vercel.json). */
export default { fetch: createHandler(process.env, connect(process.env.POSTGRES_URL)) };
