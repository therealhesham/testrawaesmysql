import type { NextApiRequest, NextApiResponse } from 'next';

const ALLOWED_HOST_SUFFIXES = [
  '.digitaloceanspaces.com',
  'rawaes.com',
  'localhost',
  '127.0.0.1',
];

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl) {
    return res.status(400).json({ error: 'Missing url' });
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return res.status(400).json({ error: 'Invalid protocol' });
    }
    const host = parsed.hostname.toLowerCase();
    const isAllowed = ALLOWED_HOST_SUFFIXES.some(
      (suffix) => host === suffix.replace(/^\./, '') || host.endsWith(suffix)
    );
    if (!isAllowed) {
      return res.status(403).json({ error: 'Host not allowed' });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    let upstream: Response;
    try {
      upstream = await fetch(rawUrl, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: 'Failed to fetch image' });
    }

    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    const arrayBuffer = await upstream.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString('base64');
    return res.status(200).json({ dataUrl: `data:${contentType};base64,${base64}` });
  } catch (err) {
    console.error('proxy-image error:', err);
    return res.status(500).json({ error: 'Image proxy error' });
  }
}
