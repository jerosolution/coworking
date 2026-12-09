import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';
import { passwordVersion } from './security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../data');
fs.mkdirSync(dataDir, { recursive: true });

function loadOrCreateSecret() {
  if (process.env.COWORKING_JWT_SECRET && process.env.COWORKING_JWT_SECRET.length >= 16) {
    return process.env.COWORKING_JWT_SECRET;
  }
  const secretFile = path.join(dataDir, '.jwt_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(48).toString('hex');
  }
}

const TOKEN_SECRET = loadOrCreateSecret();
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 días

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash).split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function signToken(payload) {
  const body = {
    ...payload,
    exp: Date.now() + TOKEN_TTL_MS
  };
  const encoded = Buffer.from(JSON.stringify(body)).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function signReceiptPreviewToken(filename) {
  const exp = Date.now() + 30 * 60 * 1000; // 30 min preview
  const payload = `${filename}.${exp}`;
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(`rcpt:${payload}`).digest('base64url');
  return `${exp}.${sig}`;
}

export function verifyReceiptPreviewToken(filename, token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [expStr, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(`rcpt:${filename}.${exp}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function extractBearerOrQueryToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) return authHeader.slice(7).trim();
  if (typeof req.query?.token === 'string' && req.query.token.trim()) return req.query.token.trim();
  return '';
}

export function verifyAdminToken(token) {
  const decoded = verifyToken(token);
  if (!decoded || decoded.role !== 'admin' || !decoded.id) return null;
  const row = db.prepare('SELECT id, email, name, password_hash FROM admins WHERE id = ?').get(decoded.id);
  if (!row) return null;
  if (decoded.pwdv && decoded.pwdv !== passwordVersion(row.password_hash)) return null;
  return { id: row.id, email: row.email, name: row.name, role: 'admin' };
}

export function verifyUserToken(token) {
  const decoded = verifyToken(token);
  if (!decoded || decoded.role !== 'user' || !decoded.id) return null;
  const row = db.prepare('SELECT id, email, name, password_hash FROM users WHERE id = ?').get(decoded.id);
  if (!row) return null;
  if (decoded.pwdv && decoded.pwdv !== passwordVersion(row.password_hash)) return null;
  return { id: row.id, email: row.email, name: row.name, role: 'user' };
}

export function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const admin = verifyAdminToken(token);
  if (!admin) {
    return res.status(401).json({ error: 'Sesión de administrador expirada o no autorizada.' });
  }
  req.admin = admin;
  next();
}

export function requireUser(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const user = verifyUserToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Iniciá sesión en tu cuenta para continuar.' });
  }
  req.user = user;
  next();
}

export function optionalUser(req, _res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const user = verifyUserToken(token);
  if (user) {
    req.user = user;
  }
  next();
}
