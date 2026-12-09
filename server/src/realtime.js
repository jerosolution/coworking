import { getClientIp } from './security.js';

const clients = new Set();
const perIpCount = new Map();
const MAX_GLOBAL_SSE = 300;
const MAX_PER_IP_SSE = 6;

export function eventsHandler(req, res) {
  const ip = getClientIp(req);
  const ipCount = perIpCount.get(ip) || 0;
  if (clients.size >= MAX_GLOBAL_SSE || ipCount >= MAX_PER_IP_SSE) {
    return res.status(429).json({ error: 'Límite de conexiones en tiempo real alcanzado.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`data: ${JSON.stringify({ type: 'connected', ts: Date.now() })}\n\n`);
  clients.add(res);
  perIpCount.set(ip, ipCount + 1);

  let cleaned = false;
  function cleanup() {
    if (cleaned) return;
    cleaned = true;
    clearInterval(heartbeat);
    clients.delete(res);
    const nextCount = (perIpCount.get(ip) || 1) - 1;
    if (nextCount <= 0) perIpCount.delete(ip);
    else perIpCount.set(ip, nextCount);
  }

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      cleanup();
    }
  }, 20000);

  req.on('close', cleanup);
}

export function broadcastEvent(type, payload = {}) {
  const message = `data: ${JSON.stringify({ type, payload, ts: Date.now() })}\n\n`;
  for (const client of clients) {
    try {
      client.write(message);
    } catch {
      clients.delete(client);
    }
  }
}
