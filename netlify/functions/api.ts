import express from 'express';
import serverless from 'serverless-http';
import { createApiRouter } from '../../server/api-app.ts';

const app = express();
app.use(express.json({ limit: '100kb' }));

const apiRouter = createApiRouter({ enableSse: false, requireSupabase: true });

app.use('/.netlify/functions/api', apiRouter);
app.use('/api', apiRouter);

export const handler = serverless(app);
