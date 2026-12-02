import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { getConfig } from '../shared/config';
import { api } from './routes/api';
import { menu } from './routes/menu';
import { forms, scheduler, triggers } from './routes/internal';

// Fails loudly at startup until every value in src/shared/config.ts is set.
getConfig();

const app = new Hono();
const internal = new Hono();

internal.route('/menu', menu);
internal.route('/triggers', triggers);
internal.route('/scheduler', scheduler);
internal.route('/form', forms);

app.route('/api', api);
app.route('/internal', internal);

serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
