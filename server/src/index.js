import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, initDatabase } from './db.js';
import {
  extractBearerOrQueryToken,
  verifyAdminToken,
  verifyReceiptPreviewToken,
  verifyUserToken
} from './auth.js';
import { securityHeaders } from './security.js';
import publicRoutes from './routes/public.js';
import adminRoutes from './routes/admin.js';
import userRoutes from './routes/user.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);

initDatabase();

const app = express();
app.disable('x-powered-by');
app.use(securityHeaders);

const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return cb(null, true);
      }
      return cb(new Error('Origen CORS no permitido.'));
    }
  })
);
app.use(express.json({ limit: '4mb' }));

const uploadsDir = path.resolve(__dirname, '../uploads');
const privateReceiptsDir = path.resolve(__dirname, '../private_receipts');
fs.mkdirSync(uploadsDir, { recursive: true });
fs.mkdirSync(privateReceiptsDir, { recursive: true });
app.use('/uploads', express.static(uploadsDir));

const RECEIPT_FILENAME_RE = /^receipt-[0-9]+-[a-z0-9-]+\.(jpg|jpeg|png|webp|avif)$/;

app.get('/api/receipts/:filename', (req, res) => {
  const filename = String(req.params.filename || '');
  if (!RECEIPT_FILENAME_RE.test(filename)) {
    return res.status(400).json({ error: 'Nombre de comprobante inválido.' });
  }

  const filePath = path.join(privateReceiptsDir, filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Comprobante no encontrado.' });
  }

  // 1. Token temporal de previsualización tras subir archivo
  const rt = typeof req.query?.rt === 'string' ? req.query.rt.trim() : '';
  if (rt && verifyReceiptPreviewToken(filename, rt)) {
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.sendFile(filePath);
  }

  // 2. Token de administrador o del cliente dueño de la reserva
  const token = extractBearerOrQueryToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Autenticación requerida para ver este comprobante.' });
  }

  const admin = verifyAdminToken(token);
  if (admin) {
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.sendFile(filePath);
  }

  const user = verifyUserToken(token);
  if (user) {
    const receiptPath = `/api/receipts/${filename}`;
    const owns = db
      .prepare('SELECT id FROM bookings WHERE user_id = ? AND payment_receipt_url = ? LIMIT 1')
      .get(user.id, receiptPath);
    if (owns) {
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.sendFile(filePath);
    }
  }

  return res.status(403).json({ error: 'No tenés permiso para acceder a este comprobante.' });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'coworking-api' });
});

app.use('/api/public', publicRoutes);
app.use('/api/user', userRoutes);
app.use('/api/admin', adminRoutes);

// Servir frontend compilado si existe client/dist
const clientDistDir = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  console.error('[server-error]', err);
  res.status(500).json({ error: 'Error interno del servidor.' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Coworking API escuchando en http://0.0.0.0:${PORT}`);
});
