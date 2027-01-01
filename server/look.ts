/** Each sign-in's own look. Stored beside the business data but never part of it. */
import type { Express } from 'express';
import { isLook, type Look } from '../shared/look.js';
import { currentEmail, type AuthDeps } from './auth.js';
import { HttpError, route } from './http.js';

export function lookRoutes(app: Express, deps: AuthDeps): void {
  app.get('/api/look', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const row = await deps.db().one<{ look: Look | null }>('user_data', 'look', { email });
    res.json({ look: isLook(row?.look) ? row.look : null });
  }));

  app.put('/api/look', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    if (!isLook(req.body)) throw new HttpError(400, 'Choose one of the colors or designs on offer.');
    const { color, design } = req.body;
    const { error } = await deps.db().client.from('user_data').update({ look: { color, design } }).eq('email', email);
    if (error) throw error;
    res.json({ look: { color, design } });
  }));
}
