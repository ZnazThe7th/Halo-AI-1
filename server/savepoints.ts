/** Manual snapshots an owner can return to. */
import type { Express } from 'express';
import { currentEmail, type AuthDeps } from './auth.js';
import type { Db } from './db.js';
import { HttpError, route } from './http.js';

const SUMMARY = 'id,label,snapshot_version,device_type,device_name,created_at';

function parseDeviceFromUA(userAgent: string): { deviceType: string; deviceName: string } {
  const ua = userAgent.toLowerCase();
  let deviceType = 'desktop';
  if (/mobile|android|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(ua)) {
    deviceType = /ipad|tablet/i.test(ua) ? 'tablet' : 'mobile';
  }
  let browser = 'Browser';
  if (ua.includes('edg/') || ua.includes('edge/')) browser = 'Edge';
  else if (ua.includes('chrome') && !ua.includes('chromium')) browser = 'Chrome';
  else if (ua.includes('firefox')) browser = 'Firefox';
  else if (ua.includes('safari') && !ua.includes('chrome')) browser = 'Safari';
  else if (ua.includes('opera') || ua.includes('opr/')) browser = 'Opera';
  let os = '';
  if (ua.includes('windows')) os = 'Windows';
  else if (ua.includes('mac os')) os = 'macOS';
  else if (ua.includes('linux') && !ua.includes('android')) os = 'Linux';
  else if (ua.includes('android')) os = 'Android';
  else if (ua.includes('iphone')) os = 'iPhone';
  else if (ua.includes('ipad')) os = 'iPad';
  const deviceName = os ? `${browser} ${os}` : browser;
  return { deviceType, deviceName };
}

async function upsertDevice(db: Db, email: string, fingerprint: string, device: { deviceType: string; deviceName: string }): Promise<string> {
  const { data, error } = await db.client.from('devices').upsert({
    user_email: email, device_fingerprint: fingerprint, device_type: device.deviceType, device_name: device.deviceName, last_seen_at: new Date().toISOString(),
  }, { onConflict: 'user_email,device_fingerprint' }).select('id');
  if (error) throw error;
  return data[0].id;
}

export function savepointRoutes(app: Express, deps: AuthDeps): void {
  const { db } = deps;

  app.post('/api/savepoints', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const { label, snapshot, snapshotVersion } = req.body ?? {};
    if (!snapshot) throw new HttpError(400, 'Snapshot data required');
    const device = parseDeviceFromUA(String(req.headers['user-agent'] ?? ''));
    const fingerprint = String(req.headers['x-device-fingerprint'] ?? '').slice(0, 100);
    const { data, error } = await db().client.from('savepoints').insert({
      user_email: email, device_id: fingerprint ? await upsertDevice(db(), email, fingerprint, device) : null,
      label: String(label || `Save Point - ${new Date().toLocaleString()}`).slice(0, 200),
      snapshot_json: snapshot, snapshot_version: Number(snapshotVersion) || 1, device_type: device.deviceType, device_name: device.deviceName,
    }).select(SUMMARY).single();
    if (error) throw error;
    res.status(201).json(data);
  }));

  app.get('/api/savepoints', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const { data, error } = await db().client.from('savepoints').select(SUMMARY).eq('user_email', email).order('created_at', { ascending: false }).limit(50);
    if (error) throw error;
    res.json(data);
  }));

  app.get('/api/savepoints/:id', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const found = await db().one('savepoints', '*', { id: req.params.id, user_email: email });
    if (!found) throw new HttpError(404, 'Save point not found');
    res.json(found);
  }));

  app.delete('/api/savepoints/:id', route(async (req, res) => {
    const email = await currentEmail(req, deps);
    const { error } = await db().client.from('savepoints').delete().eq('id', req.params.id).eq('user_email', email);
    if (error) throw error;
    res.json({ success: true });
  }));
}
