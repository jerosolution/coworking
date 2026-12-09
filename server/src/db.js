import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../data');
fs.mkdirSync(dataDir, { recursive: true });

const dbPath = path.join(dataDir, 'coworking.db');

let DatabaseDriver;
try {
  const sqliteMod = await import('node:sqlite');
  DatabaseDriver = sqliteMod.DatabaseSync;
} catch {
  const betterSqliteMod = await import('better-sqlite3');
  DatabaseDriver = betterSqliteMod.default;
}

export const db = new DatabaseDriver(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      company_name TEXT NOT NULL DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS spaces (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      short_description TEXT NOT NULL,
      description TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 1,
      area_sqm INTEGER NOT NULL DEFAULT 12,
      floor_zone TEXT NOT NULL DEFAULT 'Planta 1',
      price_hour REAL NOT NULL DEFAULT 0,
      price_day REAL NOT NULL DEFAULT 0,
      price_month REAL NOT NULL DEFAULT 0,
      booking_mode TEXT NOT NULL DEFAULT 'hybrid',
      amenities_json TEXT NOT NULL DEFAULT '[]',
      images_json TEXT NOT NULL DEFAULT '[]',
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      price REAL NOT NULL,
      billing_period TEXT NOT NULL,
      description TEXT NOT NULL,
      features_json TEXT NOT NULL DEFAULT '[]',
      is_highlighted INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS amenities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Infraestructura',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS testimonials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL,
      company TEXT NOT NULL,
      quote TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS faqs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_code TEXT NOT NULL UNIQUE,
      space_id INTEGER REFERENCES spaces(id) ON DELETE SET NULL,
      plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      customer_phone TEXT NOT NULL DEFAULT '',
      company_name TEXT NOT NULL DEFAULT '',
      booking_type TEXT NOT NULL DEFAULT 'daily',
      booking_date TEXT NOT NULL,
      start_time TEXT NOT NULL DEFAULT '09:00',
      end_time TEXT NOT NULL DEFAULT '18:00',
      guests INTEGER NOT NULL DEFAULT 1,
      total_price REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      notes TEXT NOT NULL DEFAULT '',
      admin_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS blocked_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      space_id INTEGER NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      block_date TEXT NOT NULL,
      start_time TEXT NOT NULL DEFAULT '00:00',
      end_time TEXT NOT NULL DEFAULT '23:59',
      reason TEXT NOT NULL DEFAULT 'Mantenimiento',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS inquiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      interest TEXT NOT NULL DEFAULT 'Visita guiada',
      preferred_date TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new',
      admin_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT DEFAULT (datetime('now'))
    );
  `);

  runMigrations();
  seedInitialData();
}

function tryExec(sql) {
  try {
    db.exec(sql);
  } catch {
    // Column already exists
  }
}

function runOnceMigration(id, fn) {
  const already = db.prepare('SELECT id FROM schema_migrations WHERE id = ?').get(id);
  if (already) return;
  fn();
  db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').run(id);
}

function runMigrations() {
  tryExec(`ALTER TABLE spaces ADD COLUMN min_duration_minutes INTEGER NOT NULL DEFAULT 0`);
  tryExec(`ALTER TABLE spaces ADD COLUMN max_duration_minutes INTEGER NOT NULL DEFAULT 0`);
  tryExec(`ALTER TABLE spaces ADD COLUMN slot_interval_minutes INTEGER NOT NULL DEFAULT 0`);
  tryExec(`ALTER TABLE spaces ADD COLUMN custom_durations_json TEXT NOT NULL DEFAULT '[]'`);
  tryExec(`ALTER TABLE spaces ADD COLUMN simultaneous_units INTEGER NOT NULL DEFAULT 1`);
  tryExec(`UPDATE spaces SET simultaneous_units = 12 WHERE category = 'escritorio_flexible' AND simultaneous_units = 1`);

  tryExec(`ALTER TABLE bookings ADD COLUMN end_date TEXT NOT NULL DEFAULT ''`);
  tryExec(`ALTER TABLE bookings ADD COLUMN duration_minutes INTEGER NOT NULL DEFAULT 60`);
  tryExec(`ALTER TABLE bookings ADD COLUMN duration_units INTEGER NOT NULL DEFAULT 1`);
  tryExec(`ALTER TABLE bookings ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL`);
  tryExec(`ALTER TABLE bookings ADD COLUMN unit_number INTEGER NOT NULL DEFAULT 1`);
  tryExec(`ALTER TABLE bookings ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'online'`);
  tryExec(`ALTER TABLE bookings ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'pending'`);
  tryExec(`ALTER TABLE bookings ADD COLUMN payment_reference TEXT NOT NULL DEFAULT ''`);
  tryExec(`ALTER TABLE bookings ADD COLUMN payment_receipt_url TEXT NOT NULL DEFAULT ''`);
  tryExec(`ALTER TABLE bookings ADD COLUMN confirmation_email_status TEXT NOT NULL DEFAULT 'pending'`);

  // Asegurar cupos reales múltiples en escritorios dedicados y oficinas para visualización de unidades en tiempo real
  tryExec(`UPDATE spaces SET simultaneous_units = 6 WHERE slug = 'estudio-silencioso-roble' AND simultaneous_units <= 1`);
  tryExec(`UPDATE spaces SET simultaneous_units = 3 WHERE slug = 'oficina-atelier-4' AND simultaneous_units <= 1`);
  tryExec(`UPDATE spaces SET simultaneous_units = 2 WHERE slug = 'oficina-estudio-6' AND simultaneous_units <= 1`);
  tryExec(`UPDATE spaces SET simultaneous_units = 2 WHERE slug = 'sala-taller-patio' AND simultaneous_units <= 1`);

  // Habilitar tarifas por hora, día y mes en todos los espacios para que cualquier espacio permita reservar por horas, días o meses
  tryExec(`UPDATE spaces SET price_hour = 5 WHERE slug = 'mesa-lounge-norte' AND price_hour = 0`);
  tryExec(`UPDATE spaces SET price_hour = 8, price_day = 28 WHERE slug = 'estudio-silencioso-roble' AND price_hour = 0`);
  tryExec(`UPDATE spaces SET price_hour = 24 WHERE slug = 'oficina-atelier-4' AND price_hour = 0`);
  tryExec(`UPDATE spaces SET price_hour = 34 WHERE slug = 'oficina-estudio-6' AND price_hour = 0`);
  tryExec(`UPDATE spaces SET price_month = 1400 WHERE slug = 'sala-directorio-travertino' AND price_month = 0`);
  tryExec(`UPDATE spaces SET price_month = 850 WHERE slug = 'sala-taller-patio' AND price_month = 0`);

  tryExec(`UPDATE bookings SET end_date = date(booking_date, '+30 days') WHERE booking_type = 'monthly' AND (end_date = '' OR end_date = booking_date)`);

  try {
    const dedicatedHasBooking = db.prepare('SELECT COUNT(*) as c FROM bookings WHERE space_id = 2').get().c;
    if (dedicatedHasBooking === 0) {
      const today = new Date().toISOString().slice(0, 10);
      const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
      db.prepare(`
        INSERT INTO bookings (
          reference_code, space_id, unit_number, customer_name, customer_email, customer_phone,
          company_name, booking_type, booking_date, end_date, start_time, end_time,
          duration_minutes, duration_units, guests, total_price, status, notes
        ) VALUES ('CW-1045', 2, 2, 'Martín Etcheverry', 'martin@product.uy', '+598 91 440 210', 'Remoto', 'monthly', ?, ?, '08:00', '20:00', 720, 1, 1, 260, 'confirmed', 'Puesto fijo #2')
      `).run(today, nextMonth);
    }
  } catch {
    // ignore
  }

  // Migración de limpieza de textos ejecutada UNA SOLA VEZ para no sobrescribir nunca cambios del Admin
  runOnceMigration('2026_11_30_clean_default_copy_v1', () => {
    try {
      db.prepare(`UPDATE site_settings SET value_json = ? WHERE key = 'brand'`).run(
        JSON.stringify({
          name: 'Espacio Coworking',
          monogram: 'CW',
          tagline: '',
          city: 'Montevideo',
          address: 'Av. Principal 482, Piso 2',
          phone: '+598 2915 4420',
          whatsapp: '+598 99 412 830',
          email: 'info@coworking.com',
          hoursWeekday: 'Lun a Vie · 08:00 a 20:30',
          hoursWeekend: 'Sáb · 09:30 a 14:00',
          mapUrl: 'https://maps.google.com',
          currencySymbol: '$',
          currencyCode: 'USD',
          themePreset: 'caliza'
        })
      );

      db.prepare(`UPDATE site_settings SET value_json = ? WHERE key = 'hero'`).run(
        JSON.stringify({
          eyebrow: '',
          title: 'Alquiler de oficinas, salas y escritorios.',
          subtitle: 'Reserva por hora, por día o por mes.',
          primaryCta: 'Ver espacios',
          secondaryCta: 'Contacto',
          imageUrl: '/images/hero-lounge.jpg',
          imageCaption: '',
          statusNote: ''
        })
      );

      db.prepare(`UPDATE site_settings SET value_json = ? WHERE key = 'about'`).run(
        JSON.stringify({
          eyebrow: '',
          title: 'Instalaciones',
          paragraphs: [
            'Dos plantas con oficinas privadas, salas de reunión equipadas, escritorios fijos y compartidos, cabinas para llamadas y cocina.'
          ],
          imageUrl: '/images/quiet-desk.jpg',
          highlights: [
            { label: 'Superficie', value: '540 m²' },
            { label: 'Internet', value: 'Fibra 1 Gbps' },
            { label: 'Cabinas', value: '6 cabinas privadas' },
            { label: 'Horario recepción', value: '08:30 a 19:00' }
          ]
        })
      );

      db.prepare(`UPDATE site_settings SET value_json = ? WHERE key = 'sections'`).run(
        JSON.stringify({
          showSpaces: true,
          showLiveCalendar: true,
          showPlans: true,
          showAbout: true,
          showAmenities: true,
          showTestimonials: false,
          showFaqs: true,
          showTourForm: true
        })
      );

      db.prepare(`UPDATE site_settings SET value_json = ? WHERE key = 'footer'`).run(
        JSON.stringify({
          note: 'Alquiler de oficinas privadas, salas de reunión y escritorios.',
          instagramUrl: '',
          linkedinUrl: ''
        })
      );

      const cleanSpaces = [
        ['mesa-lounge-norte', 'Escritorios Compartidos', 'Puesto en mesa compartida con enchufe individual y wifi.', 'Acceso a mesas compartidas, cabinas para llamadas y cocina.'],
        ['estudio-silencioso-roble', 'Escritorio Fijo', 'Puesto individual fijo con cajonera con llave y acceso 24/7.', 'Puesto fijo reservado con cajonera, acceso 24/7 y 6 horas mensuales de sala de reunión.'],
        ['oficina-atelier-4', 'Oficina Privada (4 personas)', 'Oficina cerrada para 4 personas con pizarra y climatización.', 'Oficina privada equipada para 4 personas con cerradura propia, limpieza y gastos incluidos.'],
        ['oficina-estudio-6', 'Oficina Privada (6 personas)', 'Oficina cerrada para 6 personas con mobiliario completo.', 'Oficina privada amplia para 6 personas con acceso 24/7 y 18 horas de sala de reunión.'],
        ['sala-directorio-travertino', 'Sala de Reuniones Grande', 'Sala para 8 personas con pantalla HDMI y cámara.', 'Sala de reuniones para 8 personas con pantalla, videollamada, pizarra y café.'],
        ['sala-taller-patio', 'Sala de Reuniones Chica', 'Sala para 4 personas con monitor y pizarra.', 'Sala para reuniones de hasta 4 personas, entrevistas o trabajo en equipo.']
      ];
      const upSpace = db.prepare(`UPDATE spaces SET name = ?, short_description = ?, description = ? WHERE slug = ?`);
      for (const cs of cleanSpaces) {
        upSpace.run(cs[1], cs[2], cs[3], cs[0]);
      }

      db.prepare(`UPDATE plans SET subtitle = '', description = '' WHERE subtitle LIKE '%compromiso%' OR subtitle LIKE '%híbrida%' OR subtitle LIKE '%puesto fijo%' OR subtitle LIKE '%Equipos%'`).run();

      db.prepare(`UPDATE admins SET email = 'admin@coworking.com' WHERE email = 'admin@ateliermesa.uy'`).run();
    } catch {
      // ignore migration error
    }
  });
}

function upsertSettingIfMissing(key, value) {
  const existing = db.prepare('SELECT key FROM site_settings WHERE key = ?').get(key);
  if (!existing) {
    db.prepare('INSERT INTO site_settings (key, value_json) VALUES (?, ?)').run(key, JSON.stringify(value));
  }
}

function seedInitialData() {
  const adminCount = db.prepare('SELECT COUNT(*) as total FROM admins').get().total;
  if (adminCount === 0) {
    db.prepare('INSERT INTO admins (name, email, password_hash) VALUES (?, ?, ?)').run(
      'Administración',
      'admin@coworking.com',
      hashPassword('Coworking2026!')
    );
  }

  const userCount = db.prepare('SELECT COUNT(*) as total FROM users').get().total;
  if (userCount === 0) {
    const info = db
      .prepare('INSERT INTO users (name, email, password_hash, phone, company_name) VALUES (?, ?, ?, ?, ?)')
      .run('Valentina Sosa', 'cliente@coworking.com', hashPassword('Cliente2026!'), '+598 98 320 114', 'Estudio Ver');
    try {
      db.prepare('UPDATE bookings SET user_id = ?, customer_email = ? WHERE id = 1').run(
        info.lastInsertRowid,
        'cliente@coworking.com'
      );
    } catch {
      // ignore if booking 1 does not exist
    }
  }

  upsertSettingIfMissing('brand', {
    name: 'Espacio Coworking',
    monogram: 'CW',
    tagline: 'Oficinas, salas y escritorios',
    city: 'Centro · Montevideo',
    address: 'Av. Principal 482, Piso 2',
    phone: '+598 2915 4420',
    whatsapp: '+598 99 412 830',
    email: 'info@coworking.com',
    hoursWeekday: 'Lunes a viernes · 08:00 a 20:30',
    hoursWeekend: 'Sábados · 09:30 a 14:00',
    mapUrl: 'https://maps.google.com',
    currencySymbol: '$',
    currencyCode: 'USD',
    themePreset: 'caliza'
  });

  upsertSettingIfMissing('hero', {
    eyebrow: 'Alquiler de espacios · Pases por día, hora y mes',
    title: 'Un espacio sereno, con luz natural, pensado para trabajar en serio.',
    subtitle: 'Escritorios amplios en madera de roble, oficinas privadas con aislamiento acústico y salas de directorio listas para recibir clientes. Sin permanencias forzadas ni letra chica.',
    primaryCta: 'Explorar espacios',
    secondaryCta: 'Agendar visita',
    imageUrl: '/images/hero-lounge.jpg',
    imageCaption: 'Nave principal · Segundo piso sobre calle Sarandí',
    statusNote: 'Disponibilidad inmediata esta semana'
  });

  upsertSettingIfMissing('about', {
    eyebrow: 'Arquitectura y criterio',
    title: 'Menos ruido visual, mejores mesas y café bien preparado.',
    paragraphs: [
      'Recuperamos una planta luminosa de principios de siglo conservando sus ventanales altos, carpintería de roble y pisos calcáreos. En lugar de saturar el lugar de puestos apretados, priorizamos metros reales entre escritorios y acústica cuidada.',
      'Todo el edificio opera con acceso autónomo por código, fibra óptica simétrica con doble respaldo y cocina equipada para quienes pasan el día completo.'
    ],
    imageUrl: '/images/quiet-desk.jpg',
    highlights: [
      { label: 'Superficie total', value: '540 m² en dos plantas' },
      { label: 'Conectividad', value: '1 Gbps simétrico + failover' },
      { label: 'Cabinas privadas', value: '6 cabinas insonorizadas' },
      { label: 'Recepción', value: 'Lun a Vie de 08:30 a 19:00' }
    ]
  });

  upsertSettingIfMissing('sections', {
    showSpaces: true,
    showLiveCalendar: true,
    showPlans: true,
    showAbout: true,
    showAmenities: true,
    showTestimonials: true,
    showFaqs: true,
    showTourForm: true
  });

  upsertSettingIfMissing('bookingRules', {
    openTime: '08:00',
    closeTime: '20:00',
    slotIntervalMinutes: 30,
    minDurationMinutes: 60,
    maxDurationMinutes: 480,
    bufferMinutes: 0,
    allowedDurationsMinutes: [30, 60, 90, 120, 180, 240, 360, 480],
    minDays: 1,
    maxDays: 20,
    minMonths: 1,
    maxMonths: 12,
    openDays: [1, 2, 3, 4, 5, 6]
  });

  upsertSettingIfMissing('footer', {
    note: 'Edificio sin barreras arquitectónicas, estacionamiento para bicicletas en planta baja y visitas guiadas todos los días hábiles.',
    instagramUrl: 'https://instagram.com',
    linkedinUrl: 'https://linkedin.com'
  });

  const spaceCount = db.prepare('SELECT COUNT(*) as total FROM spaces').get().total;
  if (spaceCount === 0) {
    const insertSpace = db.prepare(`
      INSERT INTO spaces (
        slug, name, category, short_description, description,
        capacity, area_sqm, floor_zone, price_hour, price_day, price_month,
        booking_mode, amenities_json, images_json, is_featured, is_active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    const seedSpaces = [
      [
        'mesa-lounge-norte',
        'Mesas Compartidas · Ala Norte',
        'escritorio_flexible',
        'Puestos amplios junto a los ventanales principales, ideales para jornadas focalizadas.',
        'Acceso a las mesas comunitarias de roble macizo con tomas individuales empotradas, iluminación regulable y acceso libre a cabinas telefónicas para llamadas cortas.',
        1, 120, 'Planta 2 · Frente',
        0, 18, 165,
        'daily',
        ['Fibra 1 Gbps', 'Café de especialidad', 'Cabinas telefónicas', 'Acceso 08:00–20:30'],
        ['/images/hero-lounge.jpg', '/images/quiet-desk.jpg'],
        1, 1
      ],
      [
        'estudio-silencioso-roble',
        'Escritorio Dedicado · Zona Silencio',
        'escritorio_fijo',
        'Tu puesto fijo con cajonera con llave, monitor opcional y acceso 24/7.',
        'Pensado para profesionales independientes o remotos que prefieren dejar su equipo armado. Incluye domicilio comercial, taquilla personal y 6 horas mensuales de sala de reunión.',
        1, 6, 'Planta 2 · Patio interno',
        0, 0, 260,
        'monthly',
        ['Acceso 24/7', 'Cajonera con llave', '6h de sala incluidas', 'Domicilio comercial'],
        ['/images/quiet-desk.jpg'],
        1, 2
      ],
      [
        'oficina-atelier-4',
        'Oficina Privada · Atelier 4',
        'oficina_privada',
        'Despacho cerrado en vidrio acústico para equipos de hasta 4 personas.',
        'Oficina privada luminosa equipada con cuatro escritorios ergonómicos, pizarra de vidrio templado, cerradura inteligente y climatización independiente.',
        4, 22, 'Planta 3 · Esquina',
        0, 85, 890,
        'hybrid',
        ['Cerradura digital', 'Climatización propia', '12h de sala incluidas', 'Limpieza diaria'],
        ['/images/private-office.jpg'],
        1, 3
      ],
      [
        'oficina-estudio-6',
        'Oficina Privada · Estudio 6',
        'oficina_privada',
        'Suite de trabajo amplia para equipos de 5 a 6 integrantes con mesa auxiliar.',
        'Espacio privado con doble orientación de luz natural, mobiliario completo, espacio de guardado y acceso ilimitado a áreas comunes y cocina.',
        6, 34, 'Planta 3 · Frente',
        0, 120, 1290,
        'hybrid',
        ['Acceso 24/7', 'Mesa auxiliar', '18h de sala incluidas', 'Recepción de paquetería'],
        ['/images/private-office.jpg', '/images/hero-lounge.jpg'],
        0, 4
      ],
      [
        'sala-directorio-travertino',
        'Sala de Directorio · Travertino',
        'sala_reunion',
        'Sala formal para presentaciones con clientes, talleres o sesiones de equipo.',
        'Equipada con mesa ovalada para 8 personas, pantalla 4K con conexión inalámbrica y HDMI, cámara gran angular para videollamadas híbridas y servicio de agua y café.',
        8, 28, 'Planta 2 · Centro',
        32, 190, 0,
        'hourly',
        ['Pantalla 4K + cámara', 'Café y agua incluidos', 'Aislación acústica', 'Reserva por hora'],
        ['/images/meeting-room.jpg'],
        1, 5
      ],
      [
        'sala-taller-patio',
        'Sala de Trabajo · Patio',
        'sala_reunion',
        'Sala compacta para entrevistas, mentorías o reuniones de hasta 4 personas.',
        'Ambiente cálido y reservado junto al patio interior con luz natural filtrada, ideal para sesiones 1 a 1, entrevistas o jornadas breves de trabajo en dupla.',
        4, 15, 'Planta 2 · Fondo',
        20, 110, 0,
        'hourly',
        ['Monitor 32" USB-C', 'Pizarra blanca', 'Luz natural', 'Reserva inmediata'],
        ['/images/meeting-room.jpg', '/images/private-office.jpg'],
        0, 6
      ]
    ];

    for (const s of seedSpaces) {
      insertSpace.run(
        s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7],
        s[8], s[9], s[10], s[11], JSON.stringify(s[12]), JSON.stringify(s[13]), s[14], s[15]
      );
    }
  }

  const planCount = db.prepare('SELECT COUNT(*) as total FROM plans').get().total;
  if (planCount === 0) {
    const insertPlan = db.prepare(`
      INSERT INTO plans (name, subtitle, price, billing_period, description, features_json, is_highlighted, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const seedPlans = [
      [
        'Pase Diario',
        'Sin compromiso · Pago por jornada',
        18, 'por día',
        'Para quienes visitan la ciudad o necesitan un cambio de aire productivo por un día.',
        ['Acceso de 08:00 a 20:30', 'Escritorio en zona compartida', 'Café filtrado y té incluidos', 'Uso de cabinas para llamadas'],
        0, 1
      ],
      [
        'Membresía Flexible',
        'Ideal para modalidad híbrida',
        165, 'por mes',
        'Acceso ilimitado de lunes a viernes a todas las mesas abiertas, livings y terrazas.',
        ['Acceso en horario extendido', '2 horas mensuales de sala de reunión', 'Impresiones y escáner incluidos', 'Descuento del 20% en salas extra'],
        0, 2
      ],
      [
        'Escritorio Dedicado',
        'Tu puesto fijo todos los días',
        260, 'por mes',
        'Un escritorio asignado exclusivamente para vos en nuestra zona silenciosa.',
        ['Acceso 24/7 con llave digital', 'Cajonera personal con cerradura', '6 horas mensuales de sala de reunión', 'Recepción de correspondencia y paquetes'],
        1, 3
      ],
      [
        'Oficina Privada',
        'Equipos de 2 a 8 personas',
        890, 'desde / mes',
        'Espacios cerrados listos para entrar a trabajar hoy mismo con gastos incluidos.',
        ['Acceso 24/7 para todo el equipo', 'Limpieza, luz y fibra dedicadas', '12 a 18 horas de directorio al mes', 'Facturación empresarial mensual'],
        0, 4
      ]
    ];
    for (const p of seedPlans) {
      insertPlan.run(p[0], p[1], p[2], p[3], p[4], JSON.stringify(p[5]), p[6], p[7]);
    }
  }

  const amenityCount = db.prepare('SELECT COUNT(*) as total FROM amenities').get().total;
  if (amenityCount === 0) {
    const insertAmenity = db.prepare('INSERT INTO amenities (title, description, category, sort_order) VALUES (?, ?, ?, ?)');
    const seedAmenities = [
      ['Fibra óptica dual', 'Red simétrica de 1 Gbps con balanceo automático y Wi-Fi 6E en cada sector.', 'Conectividad', 1],
      ['Cabinas acústicas', 'Seis cabinas individuales ventiladas para llamadas y videollamadas sin eco.', 'Acústica', 2],
      ['Barra de café y cocina', 'Espresso de especialidad molido al momento, infusiones, heladera y vajilla completa.', 'Hospitalidad', 3],
      ['Acceso autónomo 24/7', 'Ingreso con código personal o tarjeta para planes dedicados y oficinas privadas.', 'Operación', 4],
      ['Domicilio comercial', 'Recepción de envíos, mensajería y soporte administrativo en horario laboral.', 'Servicios', 5],
      ['Bicicletero y duchas', 'Estacionamiento interno para bicicletas y vestuario con ducha en planta baja.', 'Movilidad', 6]
    ];
    for (const a of seedAmenities) {
      insertAmenity.run(a[0], a[1], a[2], a[3]);
    }
  }

  const testimonialCount = db.prepare('SELECT COUNT(*) as total FROM testimonials').get().total;
  if (testimonialCount === 0) {
    const insertT = db.prepare('INSERT INTO testimonials (author_name, author_role, company, quote, sort_order) VALUES (?, ?, ?, ?, ?)');
    insertT.run(
      'Lucía Fernández',
      'Socia directora',
      'Estudio Norte Arquitectura',
      'Buscábamos un lugar que no pareciera una oficina corporativa fría ni un café ruidoso. Acá recibimos clientes con total tranquilidad y la acústica de las salas es impecable.',
      1
    );
    insertT.run(
      'Martín Etcheverry',
      'Ingeniero de producto',
      'Trabajo remoto',
      'La luz natural de la mañana y saber que siempre tengo mi escritorio armado con buen internet cambiaron por completo mi rutina semanal.',
      2
    );
    insertT.run(
      'Carolina Méndez',
      'Consultora legal',
      'Méndez & Asociados',
      'Empezamos con pases diarios y terminamos alquilando una oficina para cuatro personas. La flexibilidad de ajustar espacio sin trámites eternos vale muchísimo.',
      3
    );
  }

  const faqCount = db.prepare('SELECT COUNT(*) as total FROM faqs').get().total;
  if (faqCount === 0) {
    const insertFaq = db.prepare('INSERT INTO faqs (question, answer, sort_order) VALUES (?, ?, ?)');
    insertFaq.run(
      '¿Puedo conocer el espacio antes de contratar un plan?',
      'Sí. Coordinamos visitas guiadas de 15 minutos de lunes a viernes entre las 09:30 y las 18:00. También podés probar la dinámica contratando un Pase Diario sin compromiso.',
      1
    );
    insertFaq.run(
      '¿Hay contratos de permanencia mínima?',
      'No. Las membresías mensuales funcionan mes a mes con aviso previo de 15 días. Las oficinas privadas tienen un mínimo sugerido de un mes calendario.',
      2
    );
    insertFaq.run(
      '¿Las salas de reunión se pueden alquilar sin ser miembro?',
      'Sí, cualquier persona o empresa puede reservar la Sala Travertino o la Sala Patio por hora o por jornada completa directamente desde esta web.',
      3
    );
    insertFaq.run(
      '¿Qué incluye exactamente la tarifa mensual?',
      'Incluye electricidad, climatización, limpieza diaria, internet de alta velocidad, café e infusiones, acceso a cocina, recepción de paquetería e impuestos del edificio.',
      4
    );
  }

  const bookingCount = db.prepare('SELECT COUNT(*) as total FROM bookings').get().total;
  if (bookingCount === 0) {
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const insertB = db.prepare(`
      INSERT INTO bookings (
        reference_code, space_id, customer_name, customer_email, customer_phone,
        company_name, booking_type, booking_date, start_time, end_time,
        guests, total_price, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertB.run('AM-1042', 5, 'Valentina Sosa', 'valentina@estudiover.uy', '+598 98 320 114', 'Estudio Ver', 'hourly', today, '10:00', '12:00', 6, 64, 'confirmed', 'Necesitan adaptador HDMI');
    insertB.run('AM-1043', 1, 'Nicolás Pereira', 'nicolas@pereiradev.com', '+598 99 110 245', 'Freelance', 'daily', today, '09:00', '18:00', 1, 18, 'confirmed', '');
    insertB.run('AM-1044', 3, 'Agustina Bastos', 'abastos@kinetica.uy', '+598 94 781 900', 'Kinética Lab', 'monthly', tomorrow, '09:00', '18:00', 4, 890, 'pending', 'Consulta por ingreso el día 1');
  }
}

export const DEFAULT_PAYMENT_SETTINGS = {
  senderEmail: 'info@agenxu.com',
  senderName: 'Espacio Coworking',
  adminNotificationEmail: 'info@agenxu.com',
  bankName: 'Banco República (BROU)',
  accountHolder: 'Espacio Coworking S.A.',
  accountNumber: '001552489-00001',
  accountCurrency: 'USD / UYU',
  transferInstructions: 'Realizá la transferencia por el monto total y subí la foto o captura del comprobante.'
};

export function getAllSettings() {
  const rows = db.prepare('SELECT key, value_json FROM site_settings').all();
  const result = {};
  for (const row of rows) {
    try {
      result[row.key] = JSON.parse(row.value_json);
    } catch {
      result[row.key] = row.value_json;
    }
  }
  result.paymentSettings = {
    ...DEFAULT_PAYMENT_SETTINGS,
    ...(result.paymentSettings || {})
  };
  return result;
}
