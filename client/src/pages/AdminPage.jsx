import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  Clock,
  FileText,
  Layers,
  Lock,
  LogOut,
  MessageSquare,
  Plus,
  Settings,
  Trash2,
  Upload
} from 'lucide-react';
import { api, formatDurationLabel, getToken, localTodayIso, setToken, subscribeRealtime } from '../api/client';

const TABS = [
  { id: 'bookings', label: 'Reservas y ocupación', icon: CalendarDays },
  { id: 'time-rules', label: 'Tiempos y calendario', icon: Clock },
  { id: 'spaces', label: 'Espacios y cupos', icon: Building2 },
  { id: 'plans', label: 'Planes y tarifas', icon: Layers },
  { id: 'cms', label: 'Contenido e identidad', icon: Settings },
  { id: 'editorial', label: 'Amenidades, citas y FAQ', icon: FileText },
  { id: 'inquiries', label: 'Visitas y mensajes', icon: MessageSquare },
  { id: 'security', label: 'Administrador', icon: Lock }
];

const STANDARD_DURATION_OPTIONS = [15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480, 600, 720];

const WEEKDAY_OPTIONS = [
  { day: 1, label: 'Lunes' },
  { day: 2, label: 'Martes' },
  { day: 3, label: 'Miércoles' },
  { day: 4, label: 'Jueves' },
  { day: 5, label: 'Viernes' },
  { day: 6, label: 'Sábado' },
  { day: 0, label: 'Domingo' }
];

const EMPTY_SPACE = {
  id: null,
  name: '',
  category: 'escritorio_flexible',
  short_description: '',
  description: '',
  capacity: 1,
  area_sqm: 14,
  floor_zone: 'Planta 2',
  price_hour: 10,
  price_day: 25,
  price_month: 220,
  booking_mode: 'hybrid',
  simultaneous_units: 4,
  slot_interval_minutes: 0,
  min_duration_minutes: 0,
  max_duration_minutes: 0,
  amenitiesText: 'Fibra 1 Gbps\nCafé incluido\nCabinas telefónicas',
  images: ['/images/hero-lounge.jpg'],
  is_featured: false,
  is_active: true,
  sort_order: 0
};

const EMPTY_PLAN = {
  id: null,
  name: '',
  subtitle: '',
  price: 150,
  billing_period: 'por mes',
  description: '',
  featuresText: 'Acceso de 08:00 a 20:30\nCafé e infusiones incluidos',
  is_highlighted: false,
  is_active: true,
  sort_order: 0
};

export default function AdminPage({ onExitAdmin, onPublicRefresh }) {
  const [token, setAuthToken] = useState(getToken());
  const [loginEmail, setLoginEmail] = useState('admin@coworking.com');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  const [tab, setTab] = useState('bookings');
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState({ type: '', text: '' });

  // Filtro y monitor en tiempo real de unidades en tab Reservas
  const [bookingFilter, setBookingFilter] = useState('all');
  const [inspectSpaceId, setInspectSpaceId] = useState('');
  const [inspectDate, setInspectDate] = useState(() => localTodayIso());
  const [inspectData, setInspectData] = useState(null);

  const [rulesDraft, setRulesDraft] = useState({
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
  const [customMinutesInput, setCustomMinutesInput] = useState('');

  const [manualBooking, setManualBooking] = useState({
    space_id: '',
    unit_number: 1,
    customer_name: '',
    customer_email: '',
    customer_phone: '',
    booking_type: 'hourly',
    booking_date: localTodayIso(),
    start_time: '09:00',
    end_time: '11:00',
    duration_minutes: 120,
    duration_units: 1,
    guests: 1,
    total_price: 0,
    status: 'confirmed',
    notes: ''
  });

  const [blockForm, setBlockForm] = useState({
    space_id: '',
    block_date: localTodayIso(),
    start_time: '08:00',
    end_time: '20:00',
    reason: 'Mantenimiento'
  });

  const [spaceForm, setSpaceForm] = useState(EMPTY_SPACE);
  const [planForm, setPlanForm] = useState(EMPTY_PLAN);

  const [brandDraft, setBrandDraft] = useState({});
  const [paymentDraft, setPaymentDraft] = useState({});
  const [heroDraft, setHeroDraft] = useState({});
  const [aboutDraft, setAboutDraft] = useState({});
  const [sectionsDraft, setSectionsDraft] = useState({});
  const [footerDraft, setFooterDraft] = useState({});

  const [newAmenity, setNewAmenity] = useState({ title: '', description: '', category: 'Servicios' });
  const [newTestimonial, setNewTestimonial] = useState({ author_name: '', author_role: '', company: '', quote: '' });
  const [newFaq, setNewFaq] = useState({ question: '', answer: '' });

  const [secForm, setSecForm] = useState({ name: '', email: '', currentPassword: '', newPassword: '' });

  function flash(text, type = 'ok') {
    setNotice({ type, text });
    setTimeout(() => setNotice({ type: '', text: '' }), 4500);
  }

  async function runAction(fn, okMsg) {
    try {
      await fn();
      if (okMsg) flash(okMsg);
      await loadDashboard();
    } catch (err) {
      flash(err.message || 'Ocurrió un error al guardar.', 'err');
    }
  }

  async function loadDashboard() {
    setLoading(true);
    try {
      const data = await api.getDashboard();
      setDashboard(data);
      setBrandDraft(data.settings.brand || {});
      setPaymentDraft(data.settings.paymentSettings || {});
      setHeroDraft(data.settings.hero || {});
      setAboutDraft(data.settings.about || {});
      setSectionsDraft(data.settings.sections || {});
      setFooterDraft(data.settings.footer || {});
      if (data.settings.bookingRules) {
        setRulesDraft((prev) => ({ ...prev, ...data.settings.bookingRules }));
      }
      if (data.spaces[0]) {
        const firstId = String(data.spaces[0].id);
        setInspectSpaceId((prev) => prev || firstId);
        setManualBooking((prev) => ({ ...prev, space_id: prev.space_id || firstId }));
        setBlockForm((prev) => ({ ...prev, space_id: prev.space_id || firstId }));
      }
      const me = await api.getAdminMe();
      if (me.admin) {
        setSecForm((prev) => ({ ...prev, name: me.admin.name, email: me.admin.email }));
      }
      if (onPublicRefresh) onPublicRefresh();
    } catch (err) {
      if (err.message.includes('401') || err.message.toLowerCase().includes('autorizada')) {
        setToken('');
        setAuthToken('');
      } else {
        flash(err.message, 'err');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!token) return;
    loadDashboard();
    const unsub = subscribeRealtime((evt) => {
      if (evt.type === 'calendar_updated' || evt.type === 'inquiry_created') {
        loadDashboard();
      }
    });
    return unsub;
  }, [token]);

  useEffect(() => {
    if (!token || !inspectSpaceId || !inspectDate) return;
    api
      .getAvailability(inspectSpaceId, inspectDate)
      .then((res) => setInspectData(res))
      .catch(() => setInspectData(null));
  }, [token, inspectSpaceId, inspectDate, dashboard?.bookings]);

  async function handleLogin(e) {
    e.preventDefault();
    setLoginError('');
    try {
      const res = await api.login(loginEmail, loginPassword);
      setToken(res.token);
      setAuthToken(res.token);
      setLoginPassword('');
    } catch (err) {
      setLoginError(err.message);
    }
  }

  function handleLogout() {
    setToken('');
    setAuthToken('');
    setDashboard(null);
  }

  async function handleUploadFile(file, onUrl) {
    if (!file) return;
    try {
      const res = await api.uploadImage(file);
      onUrl(res.url);
      flash('Imagen subida correctamente.');
    } catch (err) {
      flash(err.message, 'err');
    }
  }

  function toggleAllowedDuration(mins) {
    setRulesDraft((prev) => {
      const current = Array.isArray(prev.allowedDurationsMinutes) ? prev.allowedDurationsMinutes : [];
      const exists = current.includes(mins);
      const next = exists ? current.filter((m) => m !== mins) : [...current, mins].sort((a, b) => a - b);
      return { ...prev, allowedDurationsMinutes: next };
    });
  }

  function addCustomDuration() {
    const mins = Number(customMinutesInput);
    if (!mins || mins < 15 || mins > 1440) {
      flash('Ingresá una duración en minutos entre 15 y 1440.', 'err');
      return;
    }
    setRulesDraft((prev) => {
      const current = Array.isArray(prev.allowedDurationsMinutes) ? prev.allowedDurationsMinutes : [];
      const next = Array.from(new Set([...current, mins])).sort((a, b) => a - b);
      return {
        ...prev,
        minDurationMinutes: Math.min(prev.minDurationMinutes, mins),
        maxDurationMinutes: Math.max(prev.maxDurationMinutes, mins),
        allowedDurationsMinutes: next
      };
    });
    setCustomMinutesInput('');
  }

  function toggleOpenDay(dayNum) {
    setRulesDraft((prev) => {
      const current = Array.isArray(prev.openDays) ? prev.openDays : [1, 2, 3, 4, 5, 6];
      const next = current.includes(dayNum) ? current.filter((d) => d !== dayNum) : [...current, dayNum];
      return { ...prev, openDays: next };
    });
  }

  if (!token) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px', backgroundColor: 'var(--bg)' }}>
        <div className="form-card" style={{ width: 'min(440px, 100%)' }}>
          <button type="button" onClick={onExitAdmin} className="btn btn-outline btn-sm" style={{ marginBottom: '20px' }}>
            <ArrowLeft size={14} /> Volver al sitio público
          </button>
          <h1 className="font-serif" style={{ fontSize: '1.85rem', fontWeight: 400, margin: '0 0 18px' }}>
            Administración
          </h1>

          {loginError && <div className="alert alert-err">{loginError}</div>}

          <form onSubmit={handleLogin}>
            <div className="field">
              <label>Email de administrador</label>
              <input
                type="email"
                className="input"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Contraseña</label>
              <input
                type="password"
                className="input"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
              Ingresar al panel
            </button>
          </form>
        </div>
      </div>
    );
  }

  const currency = brandDraft.currencySymbol || '$';
  const filteredBookings = (dashboard?.bookings || []).filter((b) =>
    bookingFilter === 'all' ? true : b.status === bookingFilter
  );

  const allDurationChoices = Array.from(
    new Set([...STANDARD_DURATION_OPTIONS, ...(rulesDraft.allowedDurationsMinutes || [])])
  ).sort((a, b) => a - b);

  return (
    <div className="admin-shell" data-theme={brandDraft.themePreset || 'caliza'}>
      <aside className="admin-sidebar">
        <div>
          <div style={{ paddingBottom: '16px', borderBottom: '1px solid var(--border)', marginBottom: '16px' }}>
            <div className="eyebrow">Administración</div>
            <div className="font-serif" style={{ fontSize: '1.3rem', marginTop: '4px' }}>
              {brandDraft.name || 'Espacio Coworking'}
            </div>
          </div>

          <nav>
            {TABS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`admin-nav-btn ${tab === item.id ? 'active' : ''}`}
                  onClick={() => setTab(item.id)}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div style={{ borderTop: '1px solid var(--border)', paddingTop: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={onExitAdmin}>
            <ArrowLeft size={14} /> Ver web pública
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={handleLogout}>
            <LogOut size={14} /> Cerrar sesión
          </button>
        </div>
      </aside>

      <main className="admin-main">
        {notice.text && (
          <div className={`alert ${notice.type === 'err' ? 'alert-err' : 'alert-ok'}`}>{notice.text}</div>
        )}

        {loading && !dashboard ? (
          <p>Cargando datos del sistema...</p>
        ) : dashboard && (
          <>
            {/* KPIs */}
            <div className="kpi-grid">
              <div className="kpi-card">
                <small>Espacios activos</small>
                <strong>{dashboard.stats.activeSpaces}</strong>
              </div>
              <div className="kpi-card">
                <small>Reservas pendientes</small>
                <strong>{dashboard.stats.pendingBookings}</strong>
              </div>
              <div className="kpi-card">
                <small>Reservas confirmadas</small>
                <strong>{dashboard.stats.confirmedBookings}</strong>
              </div>
              <div className="kpi-card">
                <small>Ingresos confirmados</small>
                <strong>{currency}{dashboard.stats.confirmedRevenue}</strong>
              </div>
            </div>

            {/* TAB 1: RESERVAS Y OCUPACIÓN EN TIEMPO REAL (ARRIBA DEL TODO) */}
            {tab === 'bookings' && (
              <>
                <div className="panel-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '18px' }}>
                    <div>
                      <h2 className="font-serif" style={{ margin: 0, fontSize: '1.55rem', fontWeight: 400 }}>
                        Reservas ({dashboard.bookings.length})
                      </h2>
                    </div>
                    <div className="filter-tabs">
                      {[
                        ['all', `Todas (${dashboard.bookings.length})`],
                        ['pending', `Pendientes (${dashboard.stats.pendingBookings})`],
                        ['confirmed', `Confirmadas (${dashboard.stats.confirmedBookings})`],
                        ['completed', 'Completadas'],
                        ['cancelled', 'Canceladas']
                      ].map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={`filter-tab ${bookingFilter === key ? 'active' : ''}`}
                          onClick={() => setBookingFilter(key)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ overflowX: 'auto' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Ref.</th>
                          <th>Cliente</th>
                          <th>Espacio y Unidad</th>
                          <th>Fecha, horario y duración</th>
                          <th>Total</th>
                          <th>Pago</th>
                          <th>Estado</th>
                          <th>Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredBookings.map((b) => (
                          <tr key={b.id}>
                            <td className="font-mono">{b.reference_code}</td>
                            <td>
                              <strong>{b.customer_name}</strong>
                              <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>{b.customer_email}</div>
                              {b.customer_phone && <div style={{ fontSize: '0.78rem', color: 'var(--ink-subtle)' }}>{b.customer_phone}</div>}
                            </td>
                            <td>
                              <strong>{b.space_name || b.plan_name || '—'}</strong>
                              <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                                Unidad #{String(b.unit_number || 1).padStart(2, '0')} · {b.booking_type === 'hourly' ? 'Por horas' : b.booking_type === 'daily' ? 'Por días' : 'Mensual'} · {b.guests} pers.
                              </div>
                            </td>
                            <td className="font-mono" style={{ fontSize: '0.8rem' }}>
                              {b.booking_date}
                              {b.end_date && b.end_date !== b.booking_date ? ` → ${b.end_date}` : ''}
                              <div>
                                {b.start_time} – {b.end_time}
                                {b.booking_type === 'hourly' && b.duration_minutes ? ` (${formatDurationLabel(b.duration_minutes)})` : ''}
                                {b.booking_type === 'daily' && b.duration_units ? ` (${b.duration_units} d)` : ''}
                                {b.booking_type === 'monthly' && b.duration_units ? ` (${b.duration_units} m)` : ''}
                              </div>
                            </td>
                            <td className="font-mono">{currency}{b.total_price}</td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                                <span className={`badge ${b.payment_status === 'paid' ? 'badge-ok' : b.payment_status === 'pending_review' ? 'badge-warn' : 'badge-neutral'}`}>
                                  {b.payment_status === 'paid'
                                    ? `Pagado (${b.payment_method === 'transfer' ? 'Transf.' : 'Online'})`
                                    : b.payment_status === 'pending_review'
                                    ? 'Transferencia en revisión'
                                    : 'Pendiente'}
                                </span>
                                {b.payment_receipt_url && (
                                  <a
                                    href={b.payment_receipt_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    style={{ fontSize: '0.75rem', color: 'var(--accent)', textDecoration: 'underline' }}
                                  >
                                    Ver comprobante
                                  </a>
                                )}
                                {b.payment_status !== 'paid' && b.status !== 'cancelled' && (
                                  <button
                                    type="button"
                                    className="btn btn-outline btn-sm"
                                    style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                                    onClick={() =>
                                      runAction(
                                        () => api.updateBooking(b.id, { payment_status: 'paid', status: 'confirmed' }),
                                        'Pago aprobado, reserva confirmada y correo registrado.'
                                      )
                                    }
                                  >
                                    Aprobar pago
                                  </button>
                                )}
                              </div>
                            </td>
                            <td>
                              <select
                                className="select"
                                style={{ padding: '4px 8px', width: 'auto' }}
                                value={b.status}
                                onChange={async (e) => {
                                  await api.updateBooking(b.id, { status: e.target.value });
                                  flash('Estado actualizado y calendario sincronizado.');
                                  loadDashboard();
                                }}
                              >
                                <option value="pending">Pendiente</option>
                                <option value="confirmed">Confirmada</option>
                                <option value="completed">Completada</option>
                                <option value="cancelled">Cancelada</option>
                              </select>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={async () => {
                                  if (!window.confirm('¿Eliminar esta reserva?')) return;
                                  await api.deleteBooking(b.id);
                                  flash('Reserva eliminada.');
                                  loadDashboard();
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mapa en vivo de ocupación de unidades por fecha */}
                <div className="panel-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
                    <div>
                      <div className="eyebrow">Monitor en tiempo real</div>
                      <h3 className="font-serif" style={{ margin: '4px 0 0', fontSize: '1.45rem', fontWeight: 400 }}>
                        Unidades / Puestos disponibles por espacio y fecha
                      </h3>
                    </div>
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                      <select
                        className="select"
                        style={{ width: 'auto' }}
                        value={inspectSpaceId}
                        onChange={(e) => setInspectSpaceId(e.target.value)}
                      >
                        {dashboard.spaces.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                      <input
                        type="date"
                        className="input"
                        style={{ width: 'auto' }}
                        value={inspectDate}
                        onChange={(e) => setInspectDate(e.target.value)}
                      />
                    </div>
                  </div>

                  {inspectData && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '10px' }}>
                      {(inspectData.units || []).map((u) => (
                        <div
                          key={u.unitNumber}
                          style={{
                            padding: '12px',
                            borderRadius: '4px',
                            border: `1px solid ${u.available ? '#b7d7c4' : '#e6b8b8'}`,
                            backgroundColor: u.available ? 'var(--ok-soft)' : 'var(--danger-soft)',
                            color: u.available ? 'var(--ok)' : 'var(--danger)'
                          }}
                        >
                          <div className="font-mono" style={{ fontWeight: 600, fontSize: '0.84rem', display: 'flex', justifyContent: 'space-between' }}>
                            <span>{u.label}</span>
                            <span>{u.available ? '● Libre' : '✕ Ocupado'}</span>
                          </div>
                          <div style={{ fontSize: '0.75rem', marginTop: '4px' }}>{u.statusText}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Crear reserva manual y Bloquear horarios */}
                <div className="field-grid" style={{ gap: '24px' }}>
                  <div className="panel-card">
                    <h3 className="font-serif" style={{ marginTop: 0, fontSize: '1.35rem', fontWeight: 400 }}>
                      Registrar reserva manual
                    </h3>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          await api.createAdminBooking(manualBooking);
                          flash('Reserva manual creada y sincronizada en el calendario.');
                          setManualBooking((prev) => ({ ...prev, customer_name: '', customer_email: '', customer_phone: '', notes: '' }));
                          loadDashboard();
                        } catch (err) {
                          flash(err.message, 'err');
                        }
                      }}
                    >
                      <div className="field-grid">
                        <div className="field">
                          <label>Espacio</label>
                          <select
                            className="select"
                            value={manualBooking.space_id}
                            onChange={(e) => setManualBooking({ ...manualBooking, space_id: e.target.value })}
                          >
                            {dashboard.spaces.map((s) => (
                              <option key={s.id} value={s.id}>{s.name}</option>
                            ))}
                          </select>
                        </div>
                        <div className="field">
                          <label>N° de Unidad / Puesto</label>
                          <input
                            type="number"
                            min={1}
                            className="input"
                            value={manualBooking.unit_number}
                            onChange={(e) => setManualBooking({ ...manualBooking, unit_number: Number(e.target.value) })}
                          />
                        </div>
                      </div>
                      <div className="field-grid">
                        <div className="field">
                          <label>Cliente *</label>
                          <input
                            className="input"
                            required
                            value={manualBooking.customer_name}
                            onChange={(e) => setManualBooking({ ...manualBooking, customer_name: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <label>Email *</label>
                          <input
                            type="email"
                            className="input"
                            required
                            value={manualBooking.customer_email}
                            onChange={(e) => setManualBooking({ ...manualBooking, customer_email: e.target.value })}
                          />
                        </div>
                      </div>
                      <div className="field-grid">
                        <div className="field">
                          <label>Fecha</label>
                          <input
                            type="date"
                            className="input"
                            value={manualBooking.booking_date}
                            onChange={(e) => setManualBooking({ ...manualBooking, booking_date: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <label>Importe ({currency})</label>
                          <input
                            type="number"
                            className="input"
                            value={manualBooking.total_price}
                            onChange={(e) => setManualBooking({ ...manualBooking, total_price: Number(e.target.value) })}
                          />
                        </div>
                      </div>
                      <div className="field-grid">
                        <div className="field">
                          <label>Inicio</label>
                          <input
                            type="time"
                            className="input"
                            value={manualBooking.start_time}
                            onChange={(e) => setManualBooking({ ...manualBooking, start_time: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <label>Fin</label>
                          <input
                            type="time"
                            className="input"
                            value={manualBooking.end_time}
                            onChange={(e) => setManualBooking({ ...manualBooking, end_time: e.target.value })}
                          />
                        </div>
                      </div>
                      <button type="submit" className="btn btn-primary btn-sm">Guardar reserva</button>
                    </form>
                  </div>

                  <div className="panel-card">
                    <h3 className="font-serif" style={{ marginTop: 0, fontSize: '1.35rem', fontWeight: 400 }}>
                      Bloquear fechas u horarios
                    </h3>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        runAction(() => api.createBlockedSlot(blockForm), 'Bloqueo aplicado en el calendario.');
                      }}
                    >
                      <div className="field">
                        <label>Espacio a bloquear</label>
                        <select
                          className="select"
                          value={blockForm.space_id}
                          onChange={(e) => setBlockForm({ ...blockForm, space_id: e.target.value })}
                        >
                          {dashboard.spaces.map((s) => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="field-grid">
                        <div className="field">
                          <label>Fecha</label>
                          <input
                            type="date"
                            className="input"
                            value={blockForm.block_date}
                            onChange={(e) => setBlockForm({ ...blockForm, block_date: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <label>Motivo</label>
                          <input
                            className="input"
                            value={blockForm.reason}
                            onChange={(e) => setBlockForm({ ...blockForm, reason: e.target.value })}
                          />
                        </div>
                      </div>
                      <div className="field-grid">
                        <div className="field">
                          <label>Desde</label>
                          <input
                            type="time"
                            className="input"
                            value={blockForm.start_time}
                            onChange={(e) => setBlockForm({ ...blockForm, start_time: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <label>Hasta</label>
                          <input
                            type="time"
                            className="input"
                            value={blockForm.end_time}
                            onChange={(e) => setBlockForm({ ...blockForm, end_time: e.target.value })}
                          />
                        </div>
                      </div>
                      <button type="submit" className="btn btn-outline btn-sm">Agregar bloqueo</button>
                    </form>

                    {dashboard.blockedSlots.length > 0 && (
                      <div style={{ marginTop: '18px', borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
                        {dashboard.blockedSlots.map((bs) => (
                          <div key={bs.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', fontSize: '0.84rem' }}>
                            <span>
                              <strong>{bs.space_name}</strong> · {bs.block_date} ({bs.start_time}–{bs.end_time}) · {bs.reason}
                            </span>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={async () => {
                                await api.deleteBlockedSlot(bs.id);
                                loadDashboard();
                              }}
                            >
                              Quitar
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* TAB 2: CONFIGURACIÓN DE TIEMPOS Y CALENDARIO */}
            {tab === 'time-rules' && (
              <div className="panel-card">
                <div style={{ marginBottom: '16px' }}>
                  <div className="eyebrow" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Clock size={14} /> Reglas del motor de reservas
                  </div>
                  <h2 className="font-serif" style={{ margin: '4px 0 0', fontSize: '1.6rem', fontWeight: 400 }}>
                    Configuración de cantidad de tiempo y calendario en tiempo real
                  </h2>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runAction(
                      () => api.updateSettings('bookingRules', rulesDraft),
                      'Configuración de tiempos y calendario actualizada.'
                    );
                  }}
                >
                  <div className="field-grid-4">
                    <div className="field">
                      <label>Apertura del calendario</label>
                      <input
                        type="time"
                        className="input"
                        value={rulesDraft.openTime}
                        onChange={(e) => setRulesDraft({ ...rulesDraft, openTime: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>Cierre del calendario</label>
                      <input
                        type="time"
                        className="input"
                        value={rulesDraft.closeTime}
                        onChange={(e) => setRulesDraft({ ...rulesDraft, closeTime: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>Intervalo de bloques</label>
                      <select
                        className="select"
                        value={rulesDraft.slotIntervalMinutes}
                        onChange={(e) => setRulesDraft({ ...rulesDraft, slotIntervalMinutes: Number(e.target.value) })}
                      >
                        <option value={15}>Cada 15 minutos</option>
                        <option value={30}>Cada 30 minutos</option>
                        <option value={60}>Cada 1 hora (60 min)</option>
                        <option value={120}>Cada 2 horas (120 min)</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>Margen entre reservas</label>
                      <select
                        className="select"
                        value={rulesDraft.bufferMinutes}
                        onChange={(e) => setRulesDraft({ ...rulesDraft, bufferMinutes: Number(e.target.value) })}
                      >
                        <option value={0}>Sin margen (0 min)</option>
                        <option value={15}>15 min de preparación</option>
                        <option value={30}>30 min de preparación</option>
                        <option value={60}>60 min de preparación</option>
                      </select>
                    </div>
                  </div>

                  <div className="field-grid-4">
                    <div className="field">
                      <label>Tiempo mínimo por reserva (min)</label>
                      <input
                        type="number"
                        className="input"
                        min={15}
                        step={15}
                        value={rulesDraft.minDurationMinutes}
                        onChange={(e) => setRulesDraft({ ...rulesDraft, minDurationMinutes: Number(e.target.value) })}
                      />
                    </div>
                    <div className="field">
                      <label>Tiempo máximo por reserva (min)</label>
                      <input
                        type="number"
                        className="input"
                        min={30}
                        step={15}
                        value={rulesDraft.maxDurationMinutes}
                        onChange={(e) => setRulesDraft({ ...rulesDraft, maxDurationMinutes: Number(e.target.value) })}
                      />
                    </div>
                    <div className="field">
                      <label>Días mín. / máx. (modalidad diaria)</label>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input
                          type="number"
                          className="input"
                          min={1}
                          value={rulesDraft.minDays}
                          onChange={(e) => setRulesDraft({ ...rulesDraft, minDays: Number(e.target.value) })}
                        />
                        <input
                          type="number"
                          className="input"
                          min={1}
                          value={rulesDraft.maxDays}
                          onChange={(e) => setRulesDraft({ ...rulesDraft, maxDays: Number(e.target.value) })}
                        />
                      </div>
                    </div>
                    <div className="field">
                      <label>Meses mín. / máx. (mensual)</label>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <input
                          type="number"
                          className="input"
                          min={1}
                          value={rulesDraft.minMonths}
                          onChange={(e) => setRulesDraft({ ...rulesDraft, minMonths: Number(e.target.value) })}
                        />
                        <input
                          type="number"
                          className="input"
                          min={1}
                          value={rulesDraft.maxMonths}
                          onChange={(e) => setRulesDraft({ ...rulesDraft, maxMonths: Number(e.target.value) })}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="field">
                    <label>
                      Cantidades de tiempo habilitadas para elegir en el calendario (clic para activar o quitar)
                    </label>
                    <div className="duration-pills" style={{ marginBottom: '10px' }}>
                      {allDurationChoices.map((mins) => {
                        const active = (rulesDraft.allowedDurationsMinutes || []).includes(mins);
                        return (
                          <button
                            key={mins}
                            type="button"
                            className={`duration-pill ${active ? 'active' : ''}`}
                            onClick={() => toggleAllowedDuration(mins)}
                          >
                            {formatDurationLabel(mins)} ({mins}m)
                          </button>
                        );
                      })}
                    </div>

                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center', maxWidth: '420px' }}>
                      <input
                        type="number"
                        className="input"
                        placeholder="Agregar duración personalizada en minutos (ej. 150)"
                        value={customMinutesInput}
                        onChange={(e) => setCustomMinutesInput(e.target.value)}
                      />
                      <button type="button" className="btn btn-outline btn-sm" onClick={addCustomDuration} style={{ whiteSpace: 'nowrap' }}>
                        + Agregar tiempo
                      </button>
                    </div>
                  </div>

                  <div className="field">
                    <label>Días de la semana abiertos en el calendario</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '0.88rem', paddingTop: '4px' }}>
                      {WEEKDAY_OPTIONS.map((w) => (
                        <label key={w.day} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <input
                            type="checkbox"
                            checked={(rulesDraft.openDays || []).includes(w.day)}
                            onChange={() => toggleOpenDay(w.day)}
                          />
                          {w.label}
                        </label>
                      ))}
                    </div>
                  </div>

                  <button type="submit" className="btn btn-primary btn-sm">
                    Guardar configuración de tiempos
                  </button>
                </form>
              </div>
            )}

            {/* TAB 3: ESPACIOS */}
            {tab === 'spaces' && (
              <div className="admin-split-grid">
                <div className="panel-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
                    <h2 className="font-serif" style={{ margin: 0, fontSize: '1.55rem', fontWeight: 400 }}>
                      Espacios y unidades ({dashboard.spaces.length})
                    </h2>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setSpaceForm(EMPTY_SPACE)}>
                      <Plus size={14} /> Nuevo espacio
                    </button>
                  </div>

                  <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Espacio</th>
                        <th>Tarifas / Unidades</th>
                        <th>Estado</th>
                        <th>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboard.spaces.map((sp) => (
                        <tr key={sp.id}>
                          <td>
                            <strong>{sp.name}</strong>
                            <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                              {sp.capacity} pers. · {sp.area_sqm} m² · Unidades: <strong>{sp.simultaneous_units || 1}</strong>
                            </div>
                          </td>
                          <td className="font-mono" style={{ fontSize: '0.78rem' }}>
                            {sp.price_hour > 0 && <div>H: {currency}{sp.price_hour}</div>}
                            {sp.price_day > 0 && <div>D: {currency}{sp.price_day}</div>}
                            {sp.price_month > 0 && <div>M: {currency}{sp.price_month}</div>}
                          </td>
                          <td>
                            <span className={`badge ${sp.is_active ? 'badge-ok' : 'badge-neutral'}`}>
                              {sp.is_active ? 'Visible' : 'Oculto'}
                            </span>
                          </td>
                          <td style={{ display: 'flex', gap: '6px' }}>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() =>
                                setSpaceForm({
                                  ...EMPTY_SPACE,
                                  ...sp,
                                  amenitiesText: (sp.amenities || []).join('\n')
                                })
                              }
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={async () => {
                                if (!window.confirm(`¿Eliminar "${sp.name}"?`)) return;
                                await api.deleteSpace(sp.id);
                                flash('Espacio eliminado.');
                                loadDashboard();
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>

                <div className="panel-card">
                  <h3 className="font-serif" style={{ marginTop: 0, fontSize: '1.4rem', fontWeight: 400 }}>
                    {spaceForm.id ? 'Editar espacio' : 'Crear nuevo espacio'}
                  </h3>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const payload = {
                        ...spaceForm,
                        amenities: spaceForm.amenitiesText
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean)
                      };
                      try {
                        if (spaceForm.id) {
                          await api.updateSpace(spaceForm.id, payload);
                          flash('Espacio actualizado.');
                        } else {
                          await api.createSpace(payload);
                          flash('Espacio creado.');
                        }
                        setSpaceForm(EMPTY_SPACE);
                        loadDashboard();
                      } catch (err) {
                        flash(err.message, 'err');
                      }
                    }}
                  >
                    <div className="field">
                      <label>Nombre del espacio *</label>
                      <input
                        className="input"
                        required
                        value={spaceForm.name}
                        onChange={(e) => setSpaceForm({ ...spaceForm, name: e.target.value })}
                      />
                    </div>

                    <div className="field-grid">
                      <div className="field">
                        <label>Categoría</label>
                        <select
                          className="select"
                          value={spaceForm.category}
                          onChange={(e) => setSpaceForm({ ...spaceForm, category: e.target.value })}
                        >
                          <option value="escritorio_flexible">Escritorio flexible</option>
                          <option value="escritorio_fijo">Escritorio dedicado</option>
                          <option value="oficina_privada">Oficina privada</option>
                          <option value="sala_reunion">Sala de reunión</option>
                        </select>
                      </div>
                      <div className="field">
                        <label>Ubicación / Planta</label>
                        <input
                          className="input"
                          value={spaceForm.floor_zone}
                          onChange={(e) => setSpaceForm({ ...spaceForm, floor_zone: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="field-grid-3">
                      <div className="field">
                        <label>Capacidad (pers.)</label>
                        <input
                          type="number"
                          className="input"
                          value={spaceForm.capacity}
                          onChange={(e) => setSpaceForm({ ...spaceForm, capacity: Number(e.target.value) })}
                        />
                      </div>
                      <div className="field">
                        <label>Superficie (m²)</label>
                        <input
                          type="number"
                          className="input"
                          value={spaceForm.area_sqm}
                          onChange={(e) => setSpaceForm({ ...spaceForm, area_sqm: Number(e.target.value) })}
                        />
                      </div>
                      <div className="field">
                        <label>Cantidad de unidades</label>
                        <input
                          type="number"
                          min={1}
                          className="input"
                          value={spaceForm.simultaneous_units || 1}
                          onChange={(e) => setSpaceForm({ ...spaceForm, simultaneous_units: Number(e.target.value) })}
                          title="Cuántos escritorios, puestos u oficinas físicas tiene este espacio"
                        />
                      </div>
                    </div>

                    <div className="field-grid-3">
                      <div className="field">
                        <label>Precio / hora</label>
                        <input
                          type="number"
                          className="input"
                          value={spaceForm.price_hour}
                          onChange={(e) => setSpaceForm({ ...spaceForm, price_hour: Number(e.target.value) })}
                        />
                      </div>
                      <div className="field">
                        <label>Precio / día</label>
                        <input
                          type="number"
                          className="input"
                          value={spaceForm.price_day}
                          onChange={(e) => setSpaceForm({ ...spaceForm, price_day: Number(e.target.value) })}
                        />
                      </div>
                      <div className="field">
                        <label>Precio / mes</label>
                        <input
                          type="number"
                          className="input"
                          value={spaceForm.price_month}
                          onChange={(e) => setSpaceForm({ ...spaceForm, price_month: Number(e.target.value) })}
                        />
                      </div>
                    </div>

                    <div className="field">
                      <label>Descripción corta</label>
                      <input
                        className="input"
                        value={spaceForm.short_description}
                        onChange={(e) => setSpaceForm({ ...spaceForm, short_description: e.target.value })}
                      />
                    </div>

                    <div className="field">
                      <label>Descripción completa</label>
                      <textarea
                        rows={3}
                        className="textarea"
                        value={spaceForm.description}
                        onChange={(e) => setSpaceForm({ ...spaceForm, description: e.target.value })}
                      />
                    </div>

                    <div className="field">
                      <label>Amenidades incluidas (una por línea)</label>
                      <textarea
                        rows={3}
                        className="textarea"
                        value={spaceForm.amenitiesText}
                        onChange={(e) => setSpaceForm({ ...spaceForm, amenitiesText: e.target.value })}
                      />
                    </div>

                    <div className="field">
                      <label>Fotografías del espacio</label>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                        {(spaceForm.images || []).map((img, i) => (
                          <div key={i} style={{ position: 'relative', width: '76px', height: '54px', border: '1px solid var(--border)' }}>
                            <img src={img} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            <button
                              type="button"
                              onClick={() =>
                                setSpaceForm({
                                  ...spaceForm,
                                  images: spaceForm.images.filter((_, idx) => idx !== i)
                                })
                              }
                              style={{
                                position: 'absolute',
                                top: 0,
                                right: 0,
                                background: 'var(--ink)',
                                color: '#fff',
                                border: 'none',
                                cursor: 'pointer',
                                fontSize: '10px',
                                padding: '2px 5px'
                              }}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                      <label className="btn btn-outline btn-sm" style={{ display: 'inline-flex', width: 'auto' }}>
                        <Upload size={14} /> Subir imagen desde PC
                        <input
                          type="file"
                          accept="image/*"
                          hidden
                          onChange={(e) =>
                            handleUploadFile(e.target.files[0], (url) =>
                              setSpaceForm((prev) => ({ ...prev, images: [...(prev.images || []), url] }))
                            )
                          }
                        />
                      </label>
                    </div>

                    <div style={{ display: 'flex', gap: '18px', marginBottom: '18px', fontSize: '0.88rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <input
                          type="checkbox"
                          checked={spaceForm.is_active}
                          onChange={(e) => setSpaceForm({ ...spaceForm, is_active: e.target.checked })}
                        />
                        Visible en la web
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <input
                          type="checkbox"
                          checked={spaceForm.is_featured}
                          onChange={(e) => setSpaceForm({ ...spaceForm, is_featured: e.target.checked })}
                        />
                        Destacado
                      </label>
                    </div>

                    <div style={{ display: 'flex', gap: '10px' }}>
                      <button type="submit" className="btn btn-primary btn-sm">
                        {spaceForm.id ? 'Guardar cambios' : 'Crear espacio'}
                      </button>
                      {spaceForm.id && (
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setSpaceForm(EMPTY_SPACE)}>
                          Cancelar
                        </button>
                      )}
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* TAB 4: PLANES */}
            {tab === 'plans' && (
              <div className="admin-split-grid">
                <div className="panel-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
                    <h2 className="font-serif" style={{ margin: 0, fontSize: '1.55rem', fontWeight: 400 }}>
                      Planes y membresías
                    </h2>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setPlanForm(EMPTY_PLAN)}>
                      <Plus size={14} /> Nuevo plan
                    </button>
                  </div>

                  <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Plan</th>
                        <th>Precio</th>
                        <th>Estado</th>
                        <th>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboard.plans.map((pl) => (
                        <tr key={pl.id}>
                          <td>
                            <strong>{pl.name}</strong>
                            <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>{pl.subtitle}</div>
                          </td>
                          <td className="font-mono">{currency}{pl.price} {pl.billing_period}</td>
                          <td>
                            <span className={`badge ${pl.is_active ? 'badge-ok' : 'badge-neutral'}`}>
                              {pl.is_active ? 'Activo' : 'Oculto'}
                            </span>
                          </td>
                          <td style={{ display: 'flex', gap: '6px' }}>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => setPlanForm({ ...pl, featuresText: (pl.features || []).join('\n') })}
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={async () => {
                                if (!window.confirm('¿Eliminar plan?')) return;
                                await api.deletePlan(pl.id);
                                flash('Plan eliminado.');
                                loadDashboard();
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>

                <div className="panel-card">
                  <h3 className="font-serif" style={{ marginTop: 0, fontSize: '1.4rem', fontWeight: 400 }}>
                    {planForm.id ? 'Editar plan' : 'Nuevo plan'}
                  </h3>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const payload = {
                        ...planForm,
                        features: planForm.featuresText.split('\n').map((s) => s.trim()).filter(Boolean)
                      };
                      runAction(async () => {
                        if (planForm.id) await api.updatePlan(planForm.id, payload);
                        else await api.createPlan(payload);
                        setPlanForm(EMPTY_PLAN);
                      }, 'Plan guardado.');
                    }}
                  >
                    <div className="field">
                      <label>Nombre del plan *</label>
                      <input className="input" required value={planForm.name} onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })} />
                    </div>
                    <div className="field">
                      <label>Subtítulo</label>
                      <input className="input" value={planForm.subtitle} onChange={(e) => setPlanForm({ ...planForm, subtitle: e.target.value })} />
                    </div>
                    <div className="field-grid">
                      <div className="field">
                        <label>Precio</label>
                        <input type="number" className="input" value={planForm.price} onChange={(e) => setPlanForm({ ...planForm, price: Number(e.target.value) })} />
                      </div>
                      <div className="field">
                        <label>Período</label>
                        <input className="input" value={planForm.billing_period} onChange={(e) => setPlanForm({ ...planForm, billing_period: e.target.value })} />
                      </div>
                    </div>
                    <div className="field">
                      <label>Descripción</label>
                      <textarea rows={2} className="textarea" value={planForm.description} onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })} />
                    </div>
                    <div className="field">
                      <label>Beneficios (uno por línea)</label>
                      <textarea rows={4} className="textarea" value={planForm.featuresText} onChange={(e) => setPlanForm({ ...planForm, featuresText: e.target.value })} />
                    </div>
                    <div style={{ display: 'flex', gap: '16px', marginBottom: '16px', fontSize: '0.88rem' }}>
                      <label><input type="checkbox" checked={planForm.is_active} onChange={(e) => setPlanForm({ ...planForm, is_active: e.target.checked })} /> Activo</label>
                      <label><input type="checkbox" checked={planForm.is_highlighted} onChange={(e) => setPlanForm({ ...planForm, is_highlighted: e.target.checked })} /> Destacar columna</label>
                    </div>
                    <button type="submit" className="btn btn-primary btn-sm">Guardar plan</button>
                  </form>
                </div>
              </div>
            )}

            {/* TAB 5: CMS COMPLETO */}
            {tab === 'cms' && (
              <div style={{ display: 'grid', gap: '24px' }}>
                <div className="panel-card">
                  <h2 className="font-serif" style={{ marginTop: 0, fontSize: '1.5rem', fontWeight: 400 }}>
                    Identidad, contacto y paleta clara
                  </h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      runAction(() => api.updateSettings('brand', brandDraft), 'Identidad y paleta guardadas.');
                    }}
                  >
                    <div className="field-grid">
                      <div className="field"><label>Nombre de marca</label><input className="input" value={brandDraft.name || ''} onChange={(e) => setBrandDraft({ ...brandDraft, name: e.target.value })} /></div>
                      <div className="field"><label>Monograma (2-3 letras)</label><input className="input" value={brandDraft.monogram || ''} onChange={(e) => setBrandDraft({ ...brandDraft, monogram: e.target.value })} /></div>
                      <div className="field"><label>Bajada de marca</label><input className="input" value={brandDraft.tagline || ''} onChange={(e) => setBrandDraft({ ...brandDraft, tagline: e.target.value })} /></div>
                      <div className="field">
                        <label>Paleta clara del sitio</label>
                        <select className="select" value={brandDraft.themePreset || 'caliza'} onChange={(e) => setBrandDraft({ ...brandDraft, themePreset: e.target.value })}>
                          <option value="caliza">Caliza & Terracota (cálido editorial)</option>
                          <option value="arena">Arena & Oliva (natural botánico)</option>
                          <option value="papel">Papel & Grafito (sobrio arquitectónico)</option>
                        </select>
                      </div>
                      <div className="field"><label>Dirección</label><input className="input" value={brandDraft.address || ''} onChange={(e) => setBrandDraft({ ...brandDraft, address: e.target.value })} /></div>
                      <div className="field"><label>Ciudad / Barrio</label><input className="input" value={brandDraft.city || ''} onChange={(e) => setBrandDraft({ ...brandDraft, city: e.target.value })} /></div>
                      <div className="field"><label>Teléfono</label><input className="input" value={brandDraft.phone || ''} onChange={(e) => setBrandDraft({ ...brandDraft, phone: e.target.value })} /></div>
                      <div className="field"><label>WhatsApp</label><input className="input" value={brandDraft.whatsapp || ''} onChange={(e) => setBrandDraft({ ...brandDraft, whatsapp: e.target.value })} /></div>
                      <div className="field"><label>Email público</label><input className="input" value={brandDraft.email || ''} onChange={(e) => setBrandDraft({ ...brandDraft, email: e.target.value })} /></div>
                      <div className="field"><label>Símbolo de moneda</label><input className="input" value={brandDraft.currencySymbol || '$'} onChange={(e) => setBrandDraft({ ...brandDraft, currencySymbol: e.target.value })} /></div>
                      <div className="field"><label>Horario entre semana</label><input className="input" value={brandDraft.hoursWeekday || ''} onChange={(e) => setBrandDraft({ ...brandDraft, hoursWeekday: e.target.value })} /></div>
                      <div className="field"><label>Horario fin de semana</label><input className="input" value={brandDraft.hoursWeekend || ''} onChange={(e) => setBrandDraft({ ...brandDraft, hoursWeekend: e.target.value })} /></div>
                    </div>
                    <button type="submit" className="btn btn-primary btn-sm">Guardar identidad</button>
                  </form>
                </div>

                <div className="panel-card">
                  <h2 className="font-serif" style={{ marginTop: 0, fontSize: '1.5rem', fontWeight: 400 }}>
                    Pagos, transferencia bancaria y correo de confirmación
                  </h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      runAction(
                        () => api.updateSettings('paymentSettings', paymentDraft),
                        'Datos de pago y correo guardados.'
                      );
                    }}
                  >
                    <div className="field-grid">
                      <div className="field">
                        <label>Correo remitente de confirmaciones</label>
                        <input
                          type="email"
                          className="input"
                          value={paymentDraft.senderEmail || 'info@agenxu.com'}
                          onChange={(e) => setPaymentDraft({ ...paymentDraft, senderEmail: e.target.value })}
                        />
                      </div>
                      <div className="field">
                        <label>Nombre remitente</label>
                        <input
                          className="input"
                          value={paymentDraft.senderName || ''}
                          onChange={(e) => setPaymentDraft({ ...paymentDraft, senderName: e.target.value })}
                        />
                      </div>
                      <div className="field">
                        <label>Banco</label>
                        <input
                          className="input"
                          value={paymentDraft.bankName || ''}
                          onChange={(e) => setPaymentDraft({ ...paymentDraft, bankName: e.target.value })}
                        />
                      </div>
                      <div className="field">
                        <label>Titular de la cuenta</label>
                        <input
                          className="input"
                          value={paymentDraft.accountHolder || ''}
                          onChange={(e) => setPaymentDraft({ ...paymentDraft, accountHolder: e.target.value })}
                        />
                      </div>
                      <div className="field">
                        <label>Número de cuenta / Alias</label>
                        <input
                          className="input font-mono"
                          value={paymentDraft.accountNumber || ''}
                          onChange={(e) => setPaymentDraft({ ...paymentDraft, accountNumber: e.target.value })}
                        />
                      </div>
                      <div className="field">
                        <label>Moneda de la cuenta</label>
                        <input
                          className="input"
                          value={paymentDraft.accountCurrency || ''}
                          onChange={(e) => setPaymentDraft({ ...paymentDraft, accountCurrency: e.target.value })}
                        />
                      </div>
                    </div>
                    <div className="field">
                      <label>Instrucciones de transferencia</label>
                      <textarea
                        rows={2}
                        className="textarea"
                        value={paymentDraft.transferInstructions || ''}
                        onChange={(e) => setPaymentDraft({ ...paymentDraft, transferInstructions: e.target.value })}
                      />
                    </div>
                    <button type="submit" className="btn btn-primary btn-sm">Guardar pagos y correo</button>
                  </form>
                </div>

                <div className="panel-card">
                  <h2 className="font-serif" style={{ marginTop: 0, fontSize: '1.5rem', fontWeight: 400 }}>
                    Portada principal (Hero)
                  </h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      runAction(() => api.updateSettings('hero', heroDraft), 'Portada actualizada.');
                    }}
                  >
                    <div className="field-grid">
                      <div className="field"><label>Etiqueta superior</label><input className="input" value={heroDraft.eyebrow || ''} onChange={(e) => setHeroDraft({ ...heroDraft, eyebrow: e.target.value })} /></div>
                      <div className="field"><label>Nota de disponibilidad</label><input className="input" value={heroDraft.statusNote || ''} onChange={(e) => setHeroDraft({ ...heroDraft, statusNote: e.target.value })} /></div>
                    </div>
                    <div className="field"><label>Título principal</label><input className="input" value={heroDraft.title || ''} onChange={(e) => setHeroDraft({ ...heroDraft, title: e.target.value })} /></div>
                    <div className="field"><label>Texto descriptivo</label><textarea rows={3} className="textarea" value={heroDraft.subtitle || ''} onChange={(e) => setHeroDraft({ ...heroDraft, subtitle: e.target.value })} /></div>
                    <div className="field-grid">
                      <div className="field"><label>Texto botón principal</label><input className="input" value={heroDraft.primaryCta || ''} onChange={(e) => setHeroDraft({ ...heroDraft, primaryCta: e.target.value })} /></div>
                      <div className="field"><label>Texto botón secundario</label><input className="input" value={heroDraft.secondaryCta || ''} onChange={(e) => setHeroDraft({ ...heroDraft, secondaryCta: e.target.value })} /></div>
                    </div>
                    <div className="field-grid">
                      <div className="field"><label>Pie de foto</label><input className="input" value={heroDraft.imageCaption || ''} onChange={(e) => setHeroDraft({ ...heroDraft, imageCaption: e.target.value })} /></div>
                      <div className="field">
                        <label>Foto de portada</label>
                        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                          <input className="input" value={heroDraft.imageUrl || ''} onChange={(e) => setHeroDraft({ ...heroDraft, imageUrl: e.target.value })} />
                          <label className="btn btn-outline btn-sm" style={{ whiteSpace: 'nowrap' }}>
                            <Upload size={14} /> Subir
                            <input type="file" accept="image/*" hidden onChange={(e) => handleUploadFile(e.target.files[0], (url) => setHeroDraft((p) => ({ ...p, imageUrl: url })))} />
                          </label>
                        </div>
                      </div>
                    </div>
                    <button type="submit" className="btn btn-primary btn-sm">Guardar portada</button>
                  </form>
                </div>

                <div className="panel-card">
                  <h2 className="font-serif" style={{ marginTop: 0, fontSize: '1.5rem', fontWeight: 400 }}>
                    Sección "El lugar" y visibilidad de bloques
                  </h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      runAction(async () => {
                        await api.updateSettings('about', aboutDraft);
                        await api.updateSettings('sections', sectionsDraft);
                        await api.updateSettings('footer', footerDraft);
                      }, 'Secciones y pie de página guardados.');
                    }}
                  >
                    <div className="field"><label>Título sección El lugar</label><input className="input" value={aboutDraft.title || ''} onChange={(e) => setAboutDraft({ ...aboutDraft, title: e.target.value })} /></div>
                    <div className="field">
                      <label>Párrafos (separados por línea en blanco)</label>
                      <textarea
                        rows={4}
                        className="textarea"
                        value={(aboutDraft.paragraphs || []).join('\n\n')}
                        onChange={(e) => setAboutDraft({ ...aboutDraft, paragraphs: e.target.value.split(/\n\s*\n/).filter(Boolean) })}
                      />
                    </div>
                    <div className="field">
                      <label>Secciones visibles en la web pública</label>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', fontSize: '0.88rem', paddingTop: '4px' }}>
                        {[
                          ['showSpaces', 'Espacios'],
                          ['showLiveCalendar', 'Calendario en tiempo real'],
                          ['showPlans', 'Planes y tarifas'],
                          ['showAbout', 'El lugar'],
                          ['showAmenities', 'Amenidades'],
                          ['showTestimonials', 'Testimonios'],
                          ['showFaqs', 'Preguntas frecuentes'],
                          ['showTourForm', 'Formulario de visitas']
                        ].map(([k, lbl]) => (
                          <label key={k} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <input
                              type="checkbox"
                              checked={sectionsDraft[k] !== false}
                              onChange={(e) => setSectionsDraft({ ...sectionsDraft, [k]: e.target.checked })}
                            />
                            {lbl}
                          </label>
                        ))}
                      </div>
                    </div>
                    <div className="field"><label>Nota de pie de página</label><input className="input" value={footerDraft.note || ''} onChange={(e) => setFooterDraft({ ...footerDraft, note: e.target.value })} /></div>
                    <button type="submit" className="btn btn-primary btn-sm">Guardar secciones</button>
                  </form>
                </div>
              </div>
            )}

            {/* TAB 6: AMENIDADES, TESTIMONIOS, FAQ */}
            {tab === 'editorial' && (
              <div style={{ display: 'grid', gap: '24px' }}>
                <div className="panel-card">
                  <h2 className="font-serif" style={{ marginTop: 0, fontSize: '1.45rem', fontWeight: 400 }}>Amenidades globales</h2>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await api.createAmenity(newAmenity);
                      setNewAmenity({ title: '', description: '', category: 'Servicios' });
                      flash('Amenidad agregada.');
                      loadDashboard();
                    }}
                    className="amenity-form-grid"
                  >
                    <input className="input" placeholder="Título" required value={newAmenity.title} onChange={(e) => setNewAmenity({ ...newAmenity, title: e.target.value })} />
                    <input className="input" placeholder="Descripción breve" value={newAmenity.description} onChange={(e) => setNewAmenity({ ...newAmenity, description: e.target.value })} />
                    <input className="input" placeholder="Categoría" value={newAmenity.category} onChange={(e) => setNewAmenity({ ...newAmenity, category: e.target.value })} />
                    <button type="submit" className="btn btn-primary btn-sm">Agregar</button>
                  </form>
                  {dashboard.amenities.map((a) => (
                    <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--border)' }}>
                      <div><strong>{a.title}</strong> <span className="chip">{a.category}</span> — <span style={{ color: 'var(--ink-muted)' }}>{a.description}</span></div>
                      <button type="button" className="btn btn-outline btn-sm" onClick={async () => { await api.deleteAmenity(a.id); loadDashboard(); }}><Trash2 size={14} /></button>
                    </div>
                  ))}
                </div>

                <div className="panel-card">
                  <h2 className="font-serif" style={{ marginTop: 0, fontSize: '1.45rem', fontWeight: 400 }}>Testimonios</h2>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await api.createTestimonial(newTestimonial);
                      setNewTestimonial({ author_name: '', author_role: '', company: '', quote: '' });
                      flash('Testimonio agregado.');
                      loadDashboard();
                    }}
                    style={{ display: 'grid', gap: '10px', marginBottom: '16px' }}
                  >
                    <div className="field-grid-3">
                      <input className="input" placeholder="Nombre *" required value={newTestimonial.author_name} onChange={(e) => setNewTestimonial({ ...newTestimonial, author_name: e.target.value })} />
                      <input className="input" placeholder="Rol / Profesión" value={newTestimonial.author_role} onChange={(e) => setNewTestimonial({ ...newTestimonial, author_role: e.target.value })} />
                      <input className="input" placeholder="Empresa / Estudio" value={newTestimonial.company} onChange={(e) => setNewTestimonial({ ...newTestimonial, company: e.target.value })} />
                    </div>
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <input className="input" placeholder="Cita del miembro *" required value={newTestimonial.quote} onChange={(e) => setNewTestimonial({ ...newTestimonial, quote: e.target.value })} />
                      <button type="submit" className="btn btn-primary btn-sm">Agregar</button>
                    </div>
                  </form>
                  {dashboard.testimonials.map((t) => (
                    <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--border)' }}>
                      <div><strong>{t.author_name}</strong> ({t.company}) — “{t.quote}”</div>
                      <button type="button" className="btn btn-outline btn-sm" onClick={async () => { await api.deleteTestimonial(t.id); loadDashboard(); }}><Trash2 size={14} /></button>
                    </div>
                  ))}
                </div>

                <div className="panel-card">
                  <h2 className="font-serif" style={{ marginTop: 0, fontSize: '1.45rem', fontWeight: 400 }}>Preguntas frecuentes</h2>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await api.createFaq(newFaq);
                      setNewFaq({ question: '', answer: '' });
                      flash('Pregunta agregada.');
                      loadDashboard();
                    }}
                    style={{ display: 'grid', gap: '10px', marginBottom: '16px' }}
                  >
                    <input className="input" placeholder="Pregunta *" required value={newFaq.question} onChange={(e) => setNewFaq({ ...newFaq, question: e.target.value })} />
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <input className="input" placeholder="Respuesta *" required value={newFaq.answer} onChange={(e) => setNewFaq({ ...newFaq, answer: e.target.value })} />
                      <button type="submit" className="btn btn-primary btn-sm">Agregar</button>
                    </div>
                  </form>
                  {dashboard.faqs.map((f) => (
                    <div key={f.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--border)' }}>
                      <div><strong>{f.question}</strong><div style={{ color: 'var(--ink-muted)', fontSize: '0.86rem' }}>{f.answer}</div></div>
                      <button type="button" className="btn btn-outline btn-sm" onClick={async () => { await api.deleteFaq(f.id); loadDashboard(); }}><Trash2 size={14} /></button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 7: VISITAS Y MENSAJES */}
            {tab === 'inquiries' && (
              <div className="panel-card">
                <h2 className="font-serif" style={{ marginTop: 0, fontSize: '1.55rem', fontWeight: 400 }}>
                  Consultas y solicitudes de visita ({dashboard.inquiries.length})
                </h2>
                {dashboard.inquiries.length === 0 ? (
                  <p style={{ color: 'var(--ink-muted)' }}>Todavía no ingresaron mensajes desde el formulario de visitas.</p>
                ) : (
                  <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Contacto</th>
                        <th>Interés / Fecha</th>
                        <th>Mensaje</th>
                        <th>Estado</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboard.inquiries.map((inq) => (
                        <tr key={inq.id}>
                          <td>
                            <strong>{inq.name}</strong>
                            <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>{inq.email}</div>
                            {inq.phone && <div style={{ fontSize: '0.78rem', color: 'var(--ink-subtle)' }}>{inq.phone}</div>}
                          </td>
                          <td>
                            {inq.interest}
                            {inq.preferred_date && <div className="font-mono" style={{ fontSize: '0.78rem' }}>{inq.preferred_date}</div>}
                          </td>
                          <td style={{ maxWidth: '340px' }}>{inq.message || '—'}</td>
                          <td>
                            <select
                              className="select"
                              style={{ width: 'auto', padding: '4px 8px' }}
                              value={inq.status}
                              onChange={async (e) => {
                                await api.updateInquiry(inq.id, { status: e.target.value });
                                flash('Consulta actualizada.');
                                loadDashboard();
                              }}
                            >
                              <option value="new">Nueva</option>
                              <option value="contacted">Respondida</option>
                              <option value="archived">Archivada</option>
                            </select>
                          </td>
                          <td>
                            <button type="button" className="btn btn-outline btn-sm" onClick={async () => { await api.deleteInquiry(inq.id); loadDashboard(); }}>
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                )}
              </div>
            )}

            {/* TAB 8: ADMINISTRADOR (NOTIFICACIONES DE RESERVAS + CREDENCIALES) */}
            {tab === 'security' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '20px', alignItems: 'start' }}>
                <div className="panel-card" style={{ marginBottom: 0 }}>
                  <h2 className="font-serif" style={{ marginTop: 0, fontSize: '1.5rem', fontWeight: 400 }}>
                    Correo donde llegan las reservas
                  </h2>
                  <p style={{ color: 'var(--ink-muted)', fontSize: '0.88rem', marginBottom: '16px' }}>
                    Cada vez que un cliente realiza una reserva, el sistema envía la confirmación al cliente y, aparte, una copia detallada al correo que configures aquí.
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      runAction(
                        () => api.updateSettings('paymentSettings', paymentDraft),
                        'Correo de recepción de reservas guardado.'
                      );
                    }}
                  >
                    <div className="field">
                      <label>Correo(s) del administrador para recibir reservas</label>
                      <input
                        type="text"
                        className="input"
                        placeholder="ej. reservas@tudominio.com, admin@tudominio.com"
                        value={paymentDraft.adminNotificationEmail || ''}
                        onChange={(e) => setPaymentDraft({ ...paymentDraft, adminNotificationEmail: e.target.value })}
                      />
                      <small style={{ color: 'var(--ink-subtle)', fontSize: '0.76rem' }}>
                        Podés ingresar uno o varios correos separados por coma.
                      </small>
                    </div>
                    <div className="field">
                      <label>Correo remitente (desde donde se envían los emails)</label>
                      <input
                        type="email"
                        className="input"
                        value={paymentDraft.senderEmail || 'info@agenxu.com'}
                        onChange={(e) => setPaymentDraft({ ...paymentDraft, senderEmail: e.target.value })}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '8px' }}>
                      <button type="submit" className="btn btn-primary btn-sm">
                        Guardar correo de reservas
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={async () => {
                          try {
                            await api.updateSettings('paymentSettings', paymentDraft);
                            const res = await api.sendAdminTestEmail(paymentDraft.adminNotificationEmail);
                            flash(`Correo de prueba enviado a ${res.to} desde ${res.from}.`);
                          } catch (err) {
                            flash(err.message || 'No se pudo enviar el correo de prueba.', 'err');
                          }
                        }}
                      >
                        Enviar correo de prueba
                      </button>
                    </div>
                  </form>
                </div>

                <div className="panel-card" style={{ marginBottom: 0 }}>
                  <h2 className="font-serif" style={{ marginTop: 0, fontSize: '1.5rem', fontWeight: 400 }}>
                    Credenciales del administrador
                  </h2>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        const res = await api.updatePassword(secForm);
                        if (res.token) setToken(res.token);
                        setSecForm((p) => ({ ...p, currentPassword: '', newPassword: '' }));
                        flash('Datos de acceso actualizados.');
                      } catch (err) {
                        flash(err.message, 'err');
                      }
                    }}
                  >
                    <div className="field"><label>Nombre</label><input className="input" value={secForm.name} onChange={(e) => setSecForm({ ...secForm, name: e.target.value })} /></div>
                    <div className="field"><label>Email de acceso</label><input type="email" className="input" value={secForm.email} onChange={(e) => setSecForm({ ...secForm, email: e.target.value })} /></div>
                    <div className="field"><label>Contraseña actual (requerida para cambiar clave)</label><input type="password" className="input" value={secForm.currentPassword} onChange={(e) => setSecForm({ ...secForm, currentPassword: e.target.value })} /></div>
                    <div className="field"><label>Nueva contraseña (mínimo 8 caracteres)</label><input type="password" className="input" value={secForm.newPassword} onChange={(e) => setSecForm({ ...secForm, newPassword: e.target.value })} /></div>
                    <button type="submit" className="btn btn-primary btn-sm">Actualizar acceso</button>
                  </form>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
