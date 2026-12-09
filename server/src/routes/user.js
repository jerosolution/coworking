import express from 'express';
import { db } from '../db.js';
import { hashPassword, requireUser, signToken, verifyPassword } from '../auth.js';
import { broadcastEvent } from '../realtime.js';
import { createRateLimiter, passwordVersion } from '../security.js';

const router = express.Router();

const userAuthLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 12,
  message: 'Demasiados intentos. Esperá unos minutos antes de volver a intentar.'
});

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone || '',
    company_name: row.company_name || '',
    created_at: row.created_at
  };
}

router.post('/register', userAuthLimiter, (req, res) => {
  const { name, email, password, phone = '', company_name = '', claim_reference_code = '' } = req.body || {};
  if (!name?.trim() || !email?.trim() || !password) {
    return res.status(400).json({ error: 'Nombre, email y contraseña son obligatorios.' });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(cleanEmail);
  if (existing) {
    return res.status(409).json({ error: 'Ya existe una cuenta registrada con ese email.' });
  }

  const pwdHash = hashPassword(password);
  const info = db
    .prepare(
      `INSERT INTO users (name, email, password_hash, phone, company_name)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(name.trim(), cleanEmail, pwdHash, phone.trim(), company_name.trim());

  const userId = Number(info.lastInsertRowid);

  // Solo vincular una reserva de invitado si aporta el código de referencia exacto de su reserva recién creada
  const cleanRef = String(claim_reference_code || '').trim();
  if (cleanRef) {
    db.prepare(
      'UPDATE bookings SET user_id = ? WHERE user_id IS NULL AND reference_code = ? AND LOWER(customer_email) = ?'
    ).run(userId, cleanRef, cleanEmail);
  }

  const user = sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userId));
  const token = signToken({
    id: user.id,
    email: user.email,
    name: user.name,
    role: 'user',
    pwdv: passwordVersion(pwdHash)
  });

  res.status(201).json({ token, user });
});

router.post('/login', userAuthLimiter, (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Ingresá tu email y contraseña.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const row = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(cleanEmail);
  if (!row || !verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Email o contraseña incorrectos.' });
  }

  const user = sanitizeUser(row);
  const token = signToken({
    id: user.id,
    email: user.email,
    name: user.name,
    role: 'user',
    pwdv: passwordVersion(row.password_hash)
  });
  res.json({ token, user });
});

router.use(requireUser);

router.get('/me', (req, res) => {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!row) {
    return res.status(404).json({ error: 'Usuario no encontrado.' });
  }

  const user = sanitizeUser(row);

  const bookings = db
    .prepare(
      `SELECT b.*,
              s.name as space_name, s.category as space_category, s.floor_zone as space_floor, s.images_json as space_images_json,
              p.name as plan_name, p.billing_period as plan_period
       FROM bookings b
       LEFT JOIN spaces s ON s.id = b.space_id
       LEFT JOIN plans p ON p.id = b.plan_id
       WHERE b.user_id = ?
       ORDER BY b.booking_date DESC, b.start_time DESC, b.id DESC`
    )
    .all(user.id)
    .map((b) => {
      let cover = '/images/hero-lounge.jpg';
      try {
        const imgs = JSON.parse(b.space_images_json || '[]');
        if (imgs[0]) cover = imgs[0];
      } catch {
        // ignore
      }
      return { ...b, space_cover: cover };
    });

  const stats = {
    totalBookings: bookings.length,
    activeBookings: bookings.filter((b) => b.status === 'pending' || b.status === 'confirmed').length,
    completedBookings: bookings.filter((b) => b.status === 'completed').length,
    paidBookings: bookings.filter((b) => b.payment_status === 'paid' && b.status !== 'cancelled').length,
    pendingReviewBookings: bookings.filter((b) => b.payment_status === 'pending_review' && b.status !== 'cancelled').length,
    totalInvested: bookings
      .filter((b) => b.status !== 'cancelled')
      .reduce((acc, b) => acc + Number(b.total_price || 0), 0)
  };

  res.json({ user, bookings, stats });
});

router.put('/profile', (req, res) => {
  const { name, phone, company_name, currentPassword, newPassword } = req.body || {};
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'Usuario no encontrado.' });

  let nextHash = row.password_hash;
  if (newPassword) {
    if (!currentPassword || !verifyPassword(currentPassword, row.password_hash)) {
      return res.status(400).json({ error: 'La contraseña actual no es correcta.' });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
    }
    nextHash = hashPassword(newPassword);
  }

  const nextName = name?.trim() || row.name;
  const nextPhone = phone !== undefined ? phone.trim() : row.phone;
  const nextCompany = company_name !== undefined ? company_name.trim() : row.company_name;

  db.prepare('UPDATE users SET name = ?, phone = ?, company_name = ?, password_hash = ? WHERE id = ?').run(
    nextName,
    nextPhone,
    nextCompany,
    nextHash,
    row.id
  );

  const updated = sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(row.id));
  const token = signToken({
    id: updated.id,
    email: updated.email,
    name: updated.name,
    role: 'user',
    pwdv: passwordVersion(nextHash)
  });
  res.json({ user: updated, token });
});

router.post('/bookings/:id/cancel', (req, res) => {
  const bookingId = Number(req.params.id);
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'Usuario no encontrado.' });

  const booking = db
    .prepare('SELECT * FROM bookings WHERE id = ? AND user_id = ?')
    .get(bookingId, row.id);

  if (!booking) {
    return res.status(404).json({ error: 'Reserva no encontrada en tu historial.' });
  }

  if (booking.status === 'cancelled' || booking.status === 'completed') {
    return res.status(400).json({ error: 'Esta reserva ya no puede cancelarse.' });
  }

  db.prepare(`UPDATE bookings SET status = 'cancelled' WHERE id = ?`).run(bookingId);
  const updated = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);

  broadcastEvent('calendar_updated', {
    action: 'user_booking_cancelled',
    spaceId: updated.space_id,
    date: updated.booking_date
  });

  res.json({ booking: updated });
});

router.post('/bookings/:id/receipt', (req, res) => {
  const bookingId = Number(req.params.id);
  const { payment_receipt_url = '' } = req.body || {};
  const cleanUrl = typeof payment_receipt_url === 'string' ? payment_receipt_url.trim().split('?')[0] : '';
  const validReceipt =
    /^\/api\/receipts\/receipt-[0-9]+-[a-z0-9-]+\.(jpg|jpeg|png|webp|avif)$/.test(cleanUrl) ||
    /^\/uploads\/receipt-[0-9]+-[a-z0-9-]+\.(jpg|jpeg|png|webp|avif)$/.test(cleanUrl);
  if (!validReceipt) {
    return res.status(400).json({ error: 'Debés subir una foto válida del comprobante.' });
  }

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!row) return res.status(404).json({ error: 'Usuario no encontrado.' });

  const booking = db
    .prepare('SELECT * FROM bookings WHERE id = ? AND user_id = ?')
    .get(bookingId, row.id);

  if (!booking) {
    return res.status(404).json({ error: 'Reserva no encontrada en tu historial.' });
  }

  if (booking.status === 'cancelled' || booking.payment_status === 'paid') {
    return res.status(400).json({ error: 'Esta reserva ya no requiere comprobante.' });
  }

  db.prepare(
    `UPDATE bookings
     SET payment_method = 'transfer', payment_status = 'pending_review', payment_receipt_url = ?
     WHERE id = ?`
  ).run(cleanUrl, bookingId);

  const updated = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  broadcastEvent('calendar_updated', {
    action: 'user_receipt_uploaded',
    spaceId: updated.space_id,
    date: updated.booking_date
  });

  res.json({ booking: updated });
});

export default router;
