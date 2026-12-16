import { Router } from 'express';
import { q, cq, now, type Conn } from '../db';
import { requireAuth } from '../auth';
import { HttpError, isUuid, str, uuid } from '../util';

export const filesRouter = Router();

const MAX = 2 * 1024 * 1024; // 2 MB after base64 decode (clients shrink images first)
const OK_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

function parseDataUrl(dataUrl: string) {
  const m = /^data:([a-z/+.-]+);base64,(.+)$/i.exec(dataUrl);
  if (!m) throw new HttpError(400, 'Expected a base64 data URL');
  const mime = m[1].toLowerCase();
  if (!OK_MIME.includes(mime)) throw new HttpError(400, 'Only JPG, PNG, WEBP or GIF images');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > MAX) throw new HttpError(413, 'Image too large (max 2 MB)');
  return { mime, buf };
}

/** Used inside sync transactions (payment screenshots taken offline arrive as data URLs). */
export async function saveDataUrl(c: Conn, dataUrl: string, purpose: string): Promise<string> {
  const { mime, buf } = parseDataUrl(dataUrl);
  const id = uuid();
  await cq(c, 'INSERT INTO files (id, mime, size, purpose, data, created_at) VALUES (?,?,?,?,?,?)', [id, mime, buf.length, purpose, buf, now()]);
  return id;
}

filesRouter.post('/files', requireAuth, async (req, res) => {
  if (req.user!.role === 'owner') throw new HttpError(403, 'The owner account is read-only');
  const { mime, buf } = parseDataUrl(String(req.body?.data || ''));
  const id = uuid();
  await q('INSERT INTO files (id, mime, size, purpose, data, created_at) VALUES (?,?,?,?,?,?)',
    [id, mime, buf.length, str(req.body?.purpose, 30) || null, buf, now()]);
  res.json({ id, url: `/api/files/${id}` });
});

// Public so <img> tags work without headers; ids are random UUIDs. Files never change, so cache forever.
filesRouter.get('/files/:id', async (req, res) => {
  const id = req.params.id;
  if (!isUuid(id)) throw new HttpError(404, 'Not found');
  const f = (await q('SELECT mime, data FROM files WHERE id = ?', [id]))[0];
  if (!f) throw new HttpError(404, 'Not found');
  res.setHeader('Content-Type', f.mime);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.end(f.data);
});
