import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CalendarPlus,
  Clock,
  CreditCard,
  Eye,
  History,
  Landmark,
  LogOut,
  Printer,
  RotateCcw,
  Search,
  Upload,
  User,
  X,
  XCircle
} from 'lucide-react';
import {
  api,
  formatDurationLabel,
  getReceiptUrl,
  getUserToken,
  localTodayIso,
  setSavedUser,
  setUserToken,
  subscribeRealtime
} from '../api/client';

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function fromMinutes(total) {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(total)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const STATUS_LABELS = {
  pending: { label: 'Pendiente', badge: 'badge-warn' },
  confirmed: { label: 'Confirmada', badge: 'badge-ok' },
  completed: { label: 'Completada', badge: 'badge-neutral' },
  cancelled: { label: 'Cancelada', badge: 'badge-danger' }
};

export default function UserPage({ spaces = [], settings = {}, initialAuthMode = 'login', onExitUser, onPublicRefresh }) {
  const brand = settings.brand || {};
  const paymentSettings = settings.paymentSettings || {};
  const currency = brand.currencySymbol || '$';

  const [token, setTokenState] = useState(getUserToken());
  const [authMode, setAuthMode] = useState(initialAuthMode); // 'login' | 'register'

  useEffect(() => {
    setAuthMode(initialAuthMode);
  }, [initialAuthMode]);
  const [authError, setAuthError] = useState('');
  const [loginForm, setLoginForm] = useState({ email: 'cliente@coworking.com', password: '' });
  const [registerForm, setRegisterForm] = useState({
    name: '',
    email: '',
    password: '',
    phone: '',
    company_name: ''
  });

  const [tab, setTab] = useState('history'); // 'history' | 'quick-book' | 'profile'
  const [accountData, setAccountData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [historyFilter, setHistoryFilter] = useState('all');
  const [historySearch, setHistorySearch] = useState('');
  const [detailBooking, setDetailBooking] = useState(null);
  const [uploadingDetailReceipt, setUploadingDetailReceipt] = useState(false);

  // Estado para Reserva Rápida en 1 clic
  const [quickSpaceId, setQuickSpaceId] = useState(() => spaces[0]?.id || null);
  const quickSpace = useMemo(
    () => spaces.find((s) => s.id === Number(quickSpaceId)) || spaces[0],
    [spaces, quickSpaceId]
  );
  const [quickMode, setQuickMode] = useState('hourly');
  const [quickDate, setQuickDate] = useState(localTodayIso());
  const [quickStart, setQuickStart] = useState('09:00');
  const [quickDuration, setQuickDuration] = useState(60);
  const [quickUnits, setQuickUnits] = useState(1);
  const [quickUnitNumber, setQuickUnitNumber] = useState(1);
  const [quickGuests, setQuickGuests] = useState(1);
  const [quickNotes, setQuickNotes] = useState('');
  const [quickPaymentMethod, setQuickPaymentMethod] = useState('online');
  const [quickReceiptUrl, setQuickReceiptUrl] = useState('');
  const [quickReceiptPreviewUrl, setQuickReceiptPreviewUrl] = useState('');
  const [uploadingQuickReceipt, setUploadingQuickReceipt] = useState(false);
  const [dayData, setDayData] = useState(null);
  const [submittingBook, setSubmittingBook] = useState(false);

  const skipModeResetRef = useRef(false);
  const quickReqRef = useRef(0);

  const [profileForm, setProfileForm] = useState({
    name: '',
    phone: '',
    company_name: '',
    currentPassword: '',
    newPassword: ''
  });

  function flash(text, type = 'ok') {
    setNotice({ type, text });
    setTimeout(() => setNotice({ type: '', text: '' }), 4500);
  }

  const loadAccount = useCallback(async () => {
    if (!getUserToken()) return;
    setLoading(true);
    try {
      const res = await api.getUserMe();
      setAccountData(res);
      setSavedUser(res.user);
      setProfileForm((p) => ({
        ...p,
        name: res.user.name || '',
        phone: res.user.phone || '',
        company_name: res.user.company_name || ''
      }));
    } catch (err) {
      if (err.message.includes('401') || err.message.toLowerCase().includes('sesión')) {
        setUserToken('');
        setSavedUser(null);
        setTokenState('');
      } else {
        flash(err.message, 'err');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    loadAccount();
    const unsub = subscribeRealtime((evt) => {
      if (evt.type === 'calendar_updated') {
        loadAccount();
      }
    });
    return unsub;
  }, [token, loadAccount]);

  // Ajustar modalidad disponible al cambiar de espacio en Reserva Rápida (sin pisar "Repetir")
  useEffect(() => {
    if (!quickSpace) return;
    if (skipModeResetRef.current) {
      skipModeResetRef.current = false;
      return;
    }
    if (quickSpace.price_hour > 0) setQuickMode('hourly');
    else if (quickSpace.price_day > 0) setQuickMode('daily');
    else setQuickMode('monthly');
    setQuickGuests(Math.min(quickSpace.capacity || 1, 1));
  }, [quickSpace]);

  // Cargar disponibilidad horaria y de unidades en vivo para Reserva Rápida
  const loadQuickAvailability = useCallback(() => {
    if (!quickSpace || !token) return;
    const reqId = ++quickReqRef.current;
    api
      .getAvailability(quickSpace.id, quickDate, {
        booking_type: quickMode,
        duration_units: quickUnits,
        start_time: quickMode === 'hourly' ? quickStart : undefined,
        duration_minutes: quickMode === 'hourly' ? quickDuration : undefined
      })
      .then((res) => {
        if (reqId !== quickReqRef.current) return;
        setDayData(res);
        const allowed = res.rules?.allowedDurationsMinutes || [60];
        setQuickDuration((prev) => (allowed.includes(Number(prev)) ? Number(prev) : allowed[0] || 60));

        const unitsList = res.units || [];
        setQuickUnitNumber((prevUnit) => {
          const okUnit = unitsList.find((u) => u.unitNumber === prevUnit && u.available);
          if (okUnit) return prevUnit;
          const firstFreeUnit = unitsList.find((u) => u.available);
          return firstFreeUnit ? firstFreeUnit.unitNumber : prevUnit;
        });

        setQuickStart((prev) => {
          const ok = (res.slots || []).find((s) => s.start === prev && s.available);
          if (ok) return prev;
          const firstFree = (res.slots || []).find((s) => s.available);
          return firstFree ? firstFree.start : '';
        });
      })
      .catch(() => {
        if (reqId !== quickReqRef.current) return;
        setDayData(null);
      });
  }, [quickSpace, quickDate, quickMode, quickUnits, quickStart, quickDuration, token]);

  useEffect(() => {
    loadQuickAvailability();
  }, [loadQuickAvailability]);

  useEffect(() => {
    if (!token) return;
    const unsub = subscribeRealtime((evt) => {
      if (evt.type === 'calendar_updated' || evt.type === 'settings_updated') {
        loadQuickAvailability();
      }
    });
    return unsub;
  }, [token, loadQuickAvailability]);

  // Ajustar duración automáticamente si el usuario elige una hora con menos margen disponible
  useEffect(() => {
    if (!token || quickMode !== 'hourly' || !dayData) return;
    const currentSlot = (dayData.slots || []).find((s) => s.start === quickStart && s.available);
    if (!currentSlot || currentSlot.maxDurationMinutes <= 0) return;
    if (Number(quickDuration) > currentSlot.maxDurationMinutes) {
      const allowed = dayData.rules?.allowedDurationsMinutes || [60];
      const valid = allowed.filter((m) => m <= currentSlot.maxDurationMinutes);
      if (valid.length > 0) {
        setQuickDuration(valid[valid.length - 1]);
      }
    }
  }, [token, quickMode, quickStart, quickDuration, dayData]);

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await api.userLogin(loginForm.email, loginForm.password);
      setUserToken(res.token);
      setSavedUser(res.user);
      setTokenState(res.token);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await api.userRegister(registerForm);
      setUserToken(res.token);
      setSavedUser(res.user);
      setTokenState(res.token);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  function handleLogout() {
    setUserToken('');
    setSavedUser(null);
    setTokenState('');
    setAccountData(null);
  }

  function handleRepeatBooking(b) {
    skipModeResetRef.current = true;
    if (b.space_id) setQuickSpaceId(b.space_id);
    setQuickMode(b.booking_type || 'hourly');
    if (b.duration_minutes) setQuickDuration(Number(b.duration_minutes));
    if (b.duration_units) setQuickUnits(Number(b.duration_units));
    setQuickGuests(b.guests || 1);
    setQuickDate(localTodayIso());
    setTab('quick-book');
    flash('Datos de la reserva cargados. Elegí la nueva fecha/horario y confirmá.');
  }

  async function handleQuickReceiptChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingQuickReceipt(true);
    try {
      const res = await api.uploadReceipt(file);
      setQuickReceiptUrl(res.url);
      setQuickReceiptPreviewUrl(res.previewUrl || res.url);
    } catch (err) {
      flash(err.message || 'No se pudo subir el comprobante.', 'err');
    } finally {
      setUploadingQuickReceipt(false);
      e.target.value = '';
    }
  }

  async function handleQuickBookSubmit(e) {
    e.preventDefault();
    if (!accountData?.user || !quickSpace) return;
    if (quickPaymentMethod === 'transfer' && !quickReceiptUrl) {
      flash('Subí la foto del comprobante de transferencia para continuar.', 'err');
      return;
    }
    setSubmittingBook(true);
    try {
      if (quickPaymentMethod === 'online') {
        await new Promise((r) => setTimeout(r, 650));
      }
      const rules = dayData?.rules || { openTime: '08:00', closeTime: '20:00' };
      const endHhmm = fromMinutes(toMinutes(quickStart) + Number(quickDuration));
      const res = await api.createBooking({
        space_id: quickSpace.id,
        unit_number: quickUnitNumber,
        customer_name: accountData.user.name,
        customer_email: accountData.user.email,
        customer_phone: accountData.user.phone || '',
        company_name: accountData.user.company_name || '',
        booking_type: quickMode,
        booking_date: quickDate,
        start_time: quickMode === 'hourly' ? quickStart : rules.openTime,
        end_time: quickMode === 'hourly' ? endHhmm : rules.closeTime,
        duration_minutes: quickMode === 'hourly' ? Number(quickDuration) : 60,
        duration_units: quickMode === 'hourly' ? 1 : Number(quickUnits) || 1,
        guests: Number(quickGuests) || 1,
        notes: quickNotes,
        payment_method: quickPaymentMethod,
        payment_receipt_url: quickPaymentMethod === 'transfer' ? quickReceiptUrl : ''
      });
      setQuickNotes('');
      setQuickReceiptUrl('');
      setQuickReceiptPreviewUrl('');
      const fromEmail = res.email?.from || paymentSettings.senderEmail || 'info@agenxu.com';
      flash(
        quickPaymentMethod === 'online'
          ? `Pago aprobado y reserva confirmada. Confirmación registrada desde ${fromEmail}.`
          : `Comprobante enviado y reserva registrada. Confirmación registrada desde ${fromEmail}.`
      );
      await loadAccount();
      if (onPublicRefresh) onPublicRefresh();
      setTab('history');
    } catch (err) {
      flash(err.message, 'err');
    } finally {
      setSubmittingBook(false);
    }
  }

  if (!token) {
    return (
      <div
        className="user-auth-screen"
        data-theme={brand.themePreset || 'caliza'}
      >
        <div className="form-card user-auth-card">
          <button type="button" onClick={onExitUser} className="btn btn-outline btn-sm" style={{ marginBottom: '20px' }}>
            <ArrowLeft size={14} /> Volver al sitio
          </button>

          <h1 className="font-serif" style={{ fontSize: '1.85rem', fontWeight: 400, margin: '0 0 16px' }}>
            {authMode === 'login' ? 'Mi Cuenta' : 'Crear cuenta'}
          </h1>

          <div className="filter-tabs" style={{ marginBottom: '20px' }}>
            <button
              type="button"
              className={`filter-tab ${authMode === 'login' ? 'active' : ''}`}
              onClick={() => {
                setAuthError('');
                setAuthMode('login');
              }}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              className={`filter-tab ${authMode === 'register' ? 'active' : ''}`}
              onClick={() => {
                setAuthError('');
                setAuthMode('register');
              }}
            >
              Crear cuenta nueva
            </button>
          </div>

          {authError && <div className="alert alert-err">{authError}</div>}

          {authMode === 'login' ? (
            <form onSubmit={handleLogin}>
              <div className="field">
                <label>Email</label>
                <input
                  type="email"
                  className="input"
                  required
                  value={loginForm.email}
                  onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Contraseña</label>
                <input
                  type="password"
                  className="input"
                  required
                  placeholder="Ej. Cliente2026!"
                  value={loginForm.password}
                  onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                />
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                Entrar a mi cuenta
              </button>
              <div style={{ marginTop: '14px', padding: '10px 12px', backgroundColor: 'var(--bg-soft)', border: '1px solid var(--border)', fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                <strong>Cuenta demo lista para probar:</strong><br />
                Email: <span className="font-mono">cliente@coworking.com</span> · Clave: <span className="font-mono">Cliente2026!</span>
              </div>
            </form>
          ) : (
            <form onSubmit={handleRegister}>
              <div className="field">
                <label>Nombre y apellido *</label>
                <input
                  type="text"
                  className="input"
                  required
                  value={registerForm.name}
                  onChange={(e) => setRegisterForm({ ...registerForm, name: e.target.value })}
                />
              </div>
              <div className="field-grid">
                <div className="field">
                  <label>Email *</label>
                  <input
                    type="email"
                    className="input"
                    required
                    value={registerForm.email}
                    onChange={(e) => setRegisterForm({ ...registerForm, email: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Contraseña (mín. 6) *</label>
                  <input
                    type="password"
                    className="input"
                    required
                    value={registerForm.password}
                    onChange={(e) => setRegisterForm({ ...registerForm, password: e.target.value })}
                  />
                </div>
              </div>
              <div className="field-grid">
                <div className="field">
                  <label>Teléfono / WhatsApp</label>
                  <input
                    type="text"
                    className="input"
                    value={registerForm.phone}
                    onChange={(e) => setRegisterForm({ ...registerForm, phone: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Empresa o estudio</label>
                  <input
                    type="text"
                    className="input"
                    value={registerForm.company_name}
                    onChange={(e) => setRegisterForm({ ...registerForm, company_name: e.target.value })}
                  />
                </div>
              </div>
              <button type="submit" className="btn btn-accent" style={{ width: '100%' }}>
                Registrarme y ver mi cuenta
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const user = accountData?.user || {};
  const bookings = accountData?.bookings || [];
  const stats = accountData?.stats || {
    totalBookings: 0,
    activeBookings: 0,
    completedBookings: 0,
    paidBookings: 0,
    pendingReviewBookings: 0,
    totalInvested: 0
  };

  const todayIso = localTodayIso();
  const nextUpcomingBooking =
    bookings
      .filter((b) => (b.status === 'confirmed' || b.status === 'pending') && (b.end_date || b.booking_date) >= todayIso)
      .sort((a, b) => `${a.booking_date} ${a.start_time}`.localeCompare(`${b.booking_date} ${b.start_time}`))[0] || null;

  const filteredBookings = bookings.filter((b) => {
    if (historyFilter === 'active' && !(b.status === 'pending' || b.status === 'confirmed')) return false;
    if (historyFilter === 'review' && b.payment_status !== 'pending_review') return false;
    if (historyFilter === 'completed' && b.status !== 'completed') return false;
    if (historyFilter === 'cancelled' && b.status !== 'cancelled') return false;
    const q = historySearch.trim().toLowerCase();
    if (q) {
      const hay = `${b.reference_code || ''} ${b.space_name || ''} ${b.plan_name || ''} ${b.booking_date || ''} ${b.payment_reference || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  async function handleDetailReceiptUpload(bookingId, e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDetailReceipt(true);
    try {
      const up = await api.uploadReceipt(file);
      const res = await api.attachUserBookingReceipt(bookingId, up.url);
      setDetailBooking((prev) => (prev && prev.id === bookingId ? { ...prev, ...res.booking } : prev));
      flash('Comprobante adjuntado correctamente. Quedó en revisión por administración.');
      await loadAccount();
    } catch (err) {
      flash(err.message || 'No se pudo subir el comprobante.', 'err');
    } finally {
      setUploadingDetailReceipt(false);
      e.target.value = '';
    }
  }

  const rules = dayData?.rules || {
    openTime: '08:00',
    closeTime: '20:00',
    slotIntervalMinutes: 30,
    allowedDurationsMinutes: [60, 120, 180, 240],
    minDays: 1,
    maxDays: 20,
    minMonths: 1,
    maxMonths: 12
  };
  const slots = dayData?.slots || [];
  const activeSlot = slots.find((s) => s.start === quickStart && s.available);
  const maxFromSelected = activeSlot ? activeSlot.maxDurationMinutes : 0;
  const hasQuickAvailableUnit = (dayData?.units || []).some((u) => u.available);
  const startMin = activeSlot ? toMinutes(quickStart) : 0;
  const endMin = activeSlot ? startMin + Number(quickDuration) : 0;

  function quickEstimatedTotal() {
    if (!quickSpace) return 0;
    if (quickMode === 'hourly') return Number(((quickSpace.price_hour || 0) * (quickDuration / 60)).toFixed(2));
    if (quickMode === 'daily') return Number(((quickSpace.price_day || 0) * quickUnits).toFixed(2));
    return Number(((quickSpace.price_month || 0) * quickUnits).toFixed(2));
  }

  return (
    <div className="admin-shell user-portal-shell" data-theme={brand.themePreset || 'caliza'}>
      <aside className="admin-sidebar user-sidebar">
        <div className="user-sidebar-top">
          <div className="user-sidebar-head">
            <div style={{ minWidth: 0 }}>
              <div className="eyebrow">Mi Cuenta</div>
              <div className="font-serif user-sidebar-name">
                {user.name || 'Cliente'}
              </div>
              <div className="user-sidebar-email">{user.email}</div>
            </div>
            <div className="user-sidebar-mobile-actions">
              <button type="button" className="btn btn-outline btn-sm" onClick={onExitUser} title="Volver a la web">
                <ArrowLeft size={14} /> <span>Web</span>
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={handleLogout} title="Cerrar sesión">
                <LogOut size={14} /> <span>Salir</span>
              </button>
            </div>
          </div>

          <nav className="user-sidebar-tabs">
            <button
              type="button"
              className={`admin-nav-btn ${tab === 'history' ? 'active' : ''}`}
              onClick={() => setTab('history')}
            >
              <History size={16} />
              <span className="nav-label-full">Mis reservas e historial</span>
              <span className="nav-label-short">Reservas</span>
            </button>
            <button
              type="button"
              className={`admin-nav-btn ${tab === 'quick-book' ? 'active' : ''}`}
              onClick={() => setTab('quick-book')}
            >
              <CalendarPlus size={16} />
              <span className="nav-label-full">Reserva rápida (1 clic)</span>
              <span className="nav-label-short">Reservar</span>
            </button>
            <button
              type="button"
              className={`admin-nav-btn ${tab === 'profile' ? 'active' : ''}`}
              onClick={() => setTab('profile')}
            >
              <User size={16} />
              <span className="nav-label-full">Mis datos y perfil</span>
              <span className="nav-label-short">Perfil</span>
            </button>
          </nav>
        </div>

        <div className="user-sidebar-desktop-actions">
          <button type="button" className="btn btn-outline btn-sm" onClick={onExitUser}>
            <ArrowLeft size={14} /> Volver a la web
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

        {/* KPIs del usuario */}
        <div className="kpi-grid">
          <div className="kpi-card">
            <small>Total en historial</small>
            <strong>{stats.totalBookings}</strong>
          </div>
          <div className="kpi-card">
            <small>Reservas activas / próximas</small>
            <strong>{stats.activeBookings}</strong>
          </div>
          <div className="kpi-card">
            <small>Reservas completadas</small>
            <strong>{stats.completedBookings}</strong>
          </div>
          <div className="kpi-card">
            <small>Total reservado</small>
            <strong>{currency}{stats.totalInvested}</strong>
          </div>
        </div>

        {/* PRÓXIMA RESERVA DESTACADA */}
        {nextUpcomingBooking && tab === 'history' && (
          <div
            className="panel-card"
            style={{
              backgroundColor: 'var(--bg)',
              borderLeft: '3px solid var(--accent)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '14px'
            }}
          >
            <div>
              <div className="eyebrow" style={{ color: 'var(--accent)', marginBottom: '4px' }}>
                Próxima reserva activa · {nextUpcomingBooking.reference_code}
              </div>
              <div className="font-serif" style={{ fontSize: '1.3rem', marginBottom: '4px' }}>
                {nextUpcomingBooking.space_name || nextUpcomingBooking.plan_name || 'Espacio Coworking'} · Unidad #{String(nextUpcomingBooking.unit_number || 1).padStart(2, '0')}
              </div>
              <div className="font-mono" style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                {nextUpcomingBooking.booking_date}
                {nextUpcomingBooking.end_date && nextUpcomingBooking.end_date !== nextUpcomingBooking.booking_date
                  ? ` al ${nextUpcomingBooking.end_date}`
                  : ''}{' '}
                · {nextUpcomingBooking.start_time} a {nextUpcomingBooking.end_time}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span className={`badge ${nextUpcomingBooking.payment_status === 'paid' ? 'badge-ok' : 'badge-warn'}`}>
                {nextUpcomingBooking.payment_status === 'paid' ? 'Pagada' : 'Pago en revisión'}
              </span>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setDetailBooking(nextUpcomingBooking)}
              >
                <Eye size={14} /> Ver detalle
              </button>
            </div>
          </div>
        )}

        {/* TAB 1: HISTORIAL DE RESERVAS */}
        {tab === 'history' && (
          <div className="panel-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
              <div>
                <h2 className="font-serif" style={{ margin: 0, fontSize: '1.55rem', fontWeight: 400 }}>
                  Mis reservas ({bookings.length})
                </h2>
              </div>

              <div className="user-history-toolbar">
                <div className="user-search-wrap">
                  <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-subtle)' }} />
                  <input
                    type="text"
                    className="input user-search-input"
                    placeholder="Buscar código, espacio o fecha..."
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                  />
                </div>
                <button type="button" className="btn btn-accent btn-sm" onClick={() => setTab('quick-book')}>
                  <CalendarPlus size={14} /> Nueva reserva rápida
                </button>
              </div>
            </div>

            <div className="filter-tabs" style={{ marginBottom: '18px' }}>
              {[
                ['all', `Todas (${bookings.length})`],
                ['active', `Activas / Próximas (${stats.activeBookings})`],
                ['review', `En revisión (${stats.pendingReviewBookings || 0})`],
                ['completed', `Completadas (${stats.completedBookings})`],
                ['cancelled', 'Canceladas']
              ].map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={`filter-tab ${historyFilter === k ? 'active' : ''}`}
                  onClick={() => setHistoryFilter(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {loading && !accountData ? (
              <p>Cargando tu historial...</p>
            ) : filteredBookings.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--ink-muted)' }}>
                <p style={{ marginBottom: '16px' }}>No tenés reservas en esta categoría todavía.</p>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setTab('quick-book')}>
                  Hacer mi primera reserva en 1 clic
                </button>
              </div>
            ) : (
              <div style={{ display: 'grid', gap: '14px' }}>
                {filteredBookings.map((b) => {
                  const st = STATUS_LABELS[b.status] || { label: b.status, badge: 'badge-neutral' };
                  const canCancel = b.status === 'pending' || b.status === 'confirmed';
                  return (
                    <div
                      key={b.id}
                      className="user-booking-card"
                    >
                      <img
                        src={b.space_cover || '/images/hero-lounge.jpg'}
                        alt={b.space_name || 'Espacio'}
                        style={{ width: '96px', height: '68px', objectFit: 'cover', border: '1px solid var(--border)' }}
                      />

                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '4px' }}>
                          <span className="font-mono" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                            {b.reference_code}
                          </span>
                          <span className={`badge ${st.badge}`}>{st.label}</span>
                          {b.payment_status === 'paid' && (
                            <span className="badge badge-ok">
                              Pagado {b.payment_method === 'transfer' ? '(Transferencia)' : '(Online)'}
                            </span>
                          )}
                          {b.payment_status === 'pending_review' && (
                            <span className="badge badge-warn">Comprobante en revisión</span>
                          )}
                          {b.payment_receipt_url && (
                            <a
                              href={getReceiptUrl(b.payment_receipt_url, 'user')}
                              target="_blank"
                              rel="noreferrer"
                              style={{ fontSize: '0.76rem', color: 'var(--accent)', textDecoration: 'underline' }}
                            >
                              Ver comprobante
                            </a>
                          )}
                          <span className="font-mono" style={{ fontSize: '0.8rem' }}>
                            {b.booking_date}
                            {b.end_date && b.end_date !== b.booking_date ? ` al ${b.end_date}` : ''} · {b.start_time} a {b.end_time}
                          </span>
                        </div>

                        <h3 className="font-serif" style={{ margin: '0 0 4px', fontSize: '1.25rem', fontWeight: 400 }}>
                          {b.space_name || b.plan_name || 'Espacio Coworking'}
                        </h3>

                        <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                          Unidad: <strong>#{String(b.unit_number || 1).padStart(2, '0')}</strong>
                          {' · '}
                          Modalidad: <strong>{b.booking_type === 'hourly' ? 'Por horas' : b.booking_type === 'daily' ? 'Por día' : 'Mensual'}</strong>
                          {b.booking_type === 'hourly' && b.duration_minutes ? ` (${formatDurationLabel(b.duration_minutes)})` : ''}
                          {' · '}
                          {b.guests} {b.guests === 1 ? 'persona' : 'personas'}
                          {' · '}
                          Importe: <strong className="font-mono">{currency}{b.total_price}</strong>
                        </div>
                      </div>

                      <div className="user-booking-actions">
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => setDetailBooking(b)}
                          title="Ver detalle y comprobante de esta reserva"
                        >
                          <Eye size={14} /> Detalle
                        </button>
                        {b.space_id && (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => handleRepeatBooking(b)}
                            title="Cargar este mismo espacio y duración para reservar otra fecha"
                          >
                            <RotateCcw size={14} /> Repetir
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={async () => {
                              if (!window.confirm('¿Querés cancelar esta reserva y liberar el horario?')) return;
                              try {
                                await api.cancelUserBooking(b.id);
                                flash('Reserva cancelada y horario liberado.');
                                loadAccount();
                              } catch (err) {
                                flash(err.message, 'err');
                              }
                            }}
                          >
                            <XCircle size={14} /> Cancelar
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: RESERVA RÁPIDA EN 1 CLIC */}
        {tab === 'quick-book' && (
          <div className="panel-card">
            <div style={{ marginBottom: '18px' }}>
              <h2 className="font-serif" style={{ margin: 0, fontSize: '1.55rem', fontWeight: 400 }}>
                Nueva reserva
              </h2>
            </div>

            <form onSubmit={handleQuickBookSubmit}>
              <div className="field">
                <label className="eyebrow" style={{ marginBottom: '8px' }}>1. Seleccioná el espacio</label>
                <div className="filter-tabs">
                  {spaces.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      className={`filter-tab ${quickSpace?.id === sp.id ? 'active' : ''}`}
                      onClick={() => setQuickSpaceId(sp.id)}
                    >
                      {sp.name}
                    </button>
                  ))}
                </div>
              </div>

              {quickSpace && (
                <div className="quick-book-grid">
                  <div>
                    <div className="field-grid">
                      <div className="field">
                        <label>Modalidad</label>
                        <select className="select" value={quickMode} onChange={(e) => setQuickMode(e.target.value)}>
                          {quickSpace.price_hour > 0 && <option value="hourly">Por tiempo / horas ({currency}{quickSpace.price_hour}/h)</option>}
                          {quickSpace.price_day > 0 && <option value="daily">Por días ({currency}{quickSpace.price_day}/día)</option>}
                          {quickSpace.price_month > 0 && <option value="monthly">Por meses ({currency}{quickSpace.price_month}/mes)</option>}
                        </select>
                      </div>
                      <div className="field">
                        <label>Fecha</label>
                        <input
                          type="date"
                          className="input"
                          min={localTodayIso()}
                          value={quickDate}
                          onChange={(e) => setQuickDate(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div className="field-grid">
                      <div className="field">
                        <label>Personas (máx. {quickSpace.capacity})</label>
                        <input
                          type="number"
                          className="input"
                          min={1}
                          max={quickSpace.capacity}
                          value={quickGuests}
                          onChange={(e) => setQuickGuests(e.target.value)}
                        />
                      </div>
                      {quickMode !== 'hourly' && (
                        <div className="field">
                          <label>{quickMode === 'daily' ? 'Cantidad de días' : 'Cantidad de meses'}</label>
                          <input
                            type="number"
                            className="input"
                            min={1}
                            max={quickMode === 'daily' ? rules.maxDays : rules.maxMonths}
                            value={quickUnits}
                            onChange={(e) => setQuickUnits(Number(e.target.value) || 1)}
                          />
                        </div>
                      )}
                    </div>

                    <div className="field">
                      <label>Notas opcionales para recepción</label>
                      <input
                        className="input"
                        placeholder="Ej. adaptador HDMI, café, etc."
                        value={quickNotes}
                        onChange={(e) => setQuickNotes(e.target.value)}
                      />
                    </div>

                    <div className="field">
                      <label>Método de pago</label>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px', marginTop: '4px' }}>
                        <button
                          type="button"
                          onClick={() => setQuickPaymentMethod('online')}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            padding: '9px',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            fontSize: '0.82rem',
                            border: quickPaymentMethod === 'online' ? '2px solid var(--accent)' : '1px solid var(--border-strong)',
                            backgroundColor: quickPaymentMethod === 'online' ? 'var(--accent-soft)' : 'var(--bg)',
                            color: 'var(--ink)'
                          }}
                        >
                          <CreditCard size={14} /> Pagar online
                        </button>
                        <button
                          type="button"
                          onClick={() => setQuickPaymentMethod('transfer')}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            padding: '9px',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            fontSize: '0.82rem',
                            border: quickPaymentMethod === 'transfer' ? '2px solid var(--accent)' : '1px solid var(--border-strong)',
                            backgroundColor: quickPaymentMethod === 'transfer' ? 'var(--accent-soft)' : 'var(--bg)',
                            color: 'var(--ink)'
                          }}
                        >
                          <Landmark size={14} /> Transferencia
                        </button>
                      </div>
                    </div>

                    {quickPaymentMethod === 'transfer' && (
                      <div style={{ padding: '12px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '4px', marginBottom: '10px', fontSize: '0.8rem' }}>
                        <div><strong>Banco:</strong> {paymentSettings.bankName || 'Banco República (BROU)'}</div>
                        <div><strong>Titular:</strong> {paymentSettings.accountHolder || 'Espacio Coworking S.A.'}</div>
                        <div><strong>Cuenta:</strong> <span className="font-mono">{paymentSettings.accountNumber || '001552489-00001'}</span></div>
                        <div style={{ marginTop: '8px' }}>
                          <label className="btn btn-outline btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                            <Upload size={13} />
                            {uploadingQuickReceipt ? 'Subiendo...' : quickReceiptUrl ? 'Cambiar foto' : 'Subir foto comprobante *'}
                            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden onChange={handleQuickReceiptChange} />
                          </label>
                        </div>
                        {quickReceiptUrl && (
                          <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <img src={quickReceiptPreviewUrl || quickReceiptUrl} alt="Comprobante" style={{ width: '48px', height: '48px', objectFit: 'cover', borderRadius: '4px', border: '1px solid var(--border)' }} />
                            <span style={{ color: 'var(--ok)', fontWeight: 500 }}>Comprobante cargado</span>
                          </div>
                        )}
                      </div>
                    )}

                    <div style={{ padding: '16px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', marginTop: '12px' }}>
                      <div className="eyebrow">Resumen de tu reserva</div>
                      <div style={{ fontSize: '1.05rem', fontWeight: 500, margin: '6px 0' }}>{quickSpace.name}</div>
                      <div className="font-mono" style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
                        {quickDate} · {quickMode === 'hourly' ? `${quickStart} a ${fromMinutes(endMin)} (${formatDurationLabel(quickDuration)})` : `${quickUnits} ${quickMode === 'daily' ? 'día(s)' : 'mes(es)'}`}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--border)' }}>
                        <strong className="font-mono" style={{ fontSize: '1.3rem' }}>{currency}{quickEstimatedTotal()}</strong>
                        <button
                          type="submit"
                          className="btn btn-accent"
                          disabled={
                            submittingBook ||
                            uploadingQuickReceipt ||
                            !hasQuickAvailableUnit ||
                            (quickMode === 'hourly' && (!activeSlot || Number(quickDuration) > activeSlot.maxDurationMinutes)) ||
                            (quickPaymentMethod === 'transfer' && !quickReceiptUrl)
                          }
                        >
                          {submittingBook
                            ? quickPaymentMethod === 'online'
                              ? 'Procesando pago...'
                              : 'Enviando...'
                            : quickPaymentMethod === 'online'
                            ? `Pagar ${currency}${quickEstimatedTotal()}`
                            : 'Enviar comprobante y reservar'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Selector de unidad disponible, duración y grilla horaria en tiempo real */}
                  <div>
                    {dayData?.units && (
                      <div style={{ marginBottom: '16px' }}>
                        <label className="eyebrow" style={{ display: 'block', marginBottom: '8px' }}>
                          2. Elegí el puesto / unidad disponible ({dayData.availableUnitsCount} de {dayData.totalUnits} libres)
                        </label>
                        <div className="units-grid">
                          {dayData.units.map((u) => {
                            const isSel = u.unitNumber === quickUnitNumber && u.available;
                            return (
                              <button
                                key={u.unitNumber}
                                type="button"
                                disabled={!u.available}
                                onClick={() => setQuickUnitNumber(u.unitNumber)}
                                style={{
                                  textAlign: 'left',
                                  padding: '8px 10px',
                                  borderRadius: '4px',
                                  cursor: u.available ? 'pointer' : 'not-allowed',
                                  border: isSel ? '2px solid var(--ink)' : `1px solid ${u.available ? '#b7d7c4' : '#e6b8b8'}`,
                                  backgroundColor: isSel ? 'var(--ink)' : u.available ? 'var(--surface)' : 'var(--danger-soft)',
                                  color: isSel ? '#fff' : u.available ? 'var(--ink)' : 'var(--danger)'
                                }}
                              >
                                <div className="font-mono" style={{ fontSize: '0.78rem', fontWeight: 600, display: 'flex', justifyContent: 'space-between' }}>
                                  <span>{u.label}</span>
                                  <span>{u.available ? (isSel ? '✓ Elegido' : '● Libre') : '✕ Ocupado'}</span>
                                </div>
                                <div style={{ fontSize: '0.68rem', opacity: 0.85 }}>{u.statusText}</div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {quickMode === 'hourly' ? (
                      <>
                        <label className="eyebrow" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Clock size={13} /> 2. Cantidad de tiempo
                        </label>
                        <div className="duration-pills">
                          {(rules.allowedDurationsMinutes || []).map((mins) => {
                            const disabled = !activeSlot || mins > maxFromSelected;
                            return (
                              <button
                                key={mins}
                                type="button"
                                disabled={disabled}
                                className={`duration-pill ${Number(quickDuration) === mins && !disabled ? 'active' : ''}`}
                                onClick={() => setQuickDuration(mins)}
                              >
                                {formatDurationLabel(mins)}
                              </button>
                            );
                          })}
                        </div>

                        <label className="eyebrow" style={{ display: 'block', marginBottom: '8px' }}>
                          {activeSlot
                            ? `3. Horario en tiempo real (${quickStart} – ${fromMinutes(endMin)})`
                            : '3. Horarios'}
                        </label>
                        <div className="slots-grid">
                          {slots.map((slot) => {
                            const sMin = toMinutes(slot.start);
                            const isStart = activeSlot && slot.start === quickStart;
                            const inRange = activeSlot?.available && sMin >= startMin && sMin < endMin;
                            return (
                              <button
                                key={slot.start}
                                type="button"
                                disabled={!slot.available}
                                className={`slot-btn ${isStart ? 'selected' : inRange ? 'in-range' : ''}`}
                                onClick={() => setQuickStart(slot.start)}
                                title={slot.reason || `Disponible (máx. ${formatDurationLabel(slot.maxDurationMinutes)})`}
                              >
                                {slot.start}–{slot.end}
                              </button>
                            );
                          })}
                        </div>
                      </>
                    ) : (
                      <div style={{ padding: '24px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
                        <div className="eyebrow">Disponibilidad de jornada</div>
                        <p style={{ color: 'var(--ink-muted)', fontSize: '0.92rem' }}>
                          Acceso completo durante el horario habilitado ({rules.openTime} a {rules.closeTime}) a partir del <strong>{quickDate}</strong>.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </form>
          </div>
        )}

        {/* TAB 3: PERFIL */}
        {tab === 'profile' && (
          <div className="two-col-cards">
            <div className="panel-card" style={{ marginBottom: 0 }}>
              <h2 className="font-serif" style={{ marginTop: 0, fontSize: '1.55rem', fontWeight: 400 }}>
                Mis datos y perfil
              </h2>
              <p style={{ color: 'var(--ink-muted)', fontSize: '0.88rem', marginBottom: '18px' }}>
                Estos datos se autocompletan en tus reservas y reciben los correos de confirmación.
              </p>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const res = await api.updateUserProfile(profileForm);
                    if (res.token) setUserToken(res.token);
                    setSavedUser(res.user);
                    setProfileForm((p) => ({ ...p, currentPassword: '', newPassword: '' }));
                    flash('Tus datos fueron actualizados.');
                    loadAccount();
                  } catch (err) {
                    flash(err.message, 'err');
                  }
                }}
              >
                <div className="field">
                  <label>Email de la cuenta</label>
                  <input className="input" value={user.email || ''} disabled style={{ opacity: 0.75 }} />
                </div>
                <div className="field">
                  <label>Nombre completo</label>
                  <input
                    className="input"
                    required
                    value={profileForm.name}
                    onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                  />
                </div>
                <div className="field-grid">
                  <div className="field">
                    <label>Teléfono / WhatsApp</label>
                    <input
                      className="input"
                      value={profileForm.phone}
                      onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>Empresa o estudio</label>
                    <input
                      className="input"
                      value={profileForm.company_name}
                      onChange={(e) => setProfileForm({ ...profileForm, company_name: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ borderTop: '1px solid var(--border)', marginTop: '12px', paddingTop: '16px' }}>
                  <div className="eyebrow" style={{ marginBottom: '10px' }}>Cambiar contraseña (opcional)</div>
                  <div className="field-grid">
                    <div className="field">
                      <label>Contraseña actual</label>
                      <input
                        type="password"
                        className="input"
                        value={profileForm.currentPassword}
                        onChange={(e) => setProfileForm({ ...profileForm, currentPassword: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>Nueva contraseña</label>
                      <input
                        type="password"
                        className="input"
                        value={profileForm.newPassword}
                        onChange={(e) => setProfileForm({ ...profileForm, newPassword: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                <button type="submit" className="btn btn-primary btn-sm">
                  Guardar mis datos
                </button>
              </form>
            </div>

            <div className="panel-card" style={{ marginBottom: 0, backgroundColor: 'var(--bg)' }}>
              <div className="eyebrow" style={{ marginBottom: '6px' }}>Resumen de tu cuenta</div>
              <h3 className="font-serif" style={{ margin: '0 0 14px', fontSize: '1.35rem', fontWeight: 400 }}>
                {user.name || 'Cliente'}
              </h3>
              <div style={{ display: 'grid', gap: '10px', fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '8px' }}>
                  <span>Email</span>
                  <strong style={{ color: 'var(--ink)' }}>{user.email}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '8px' }}>
                  <span>Miembro desde</span>
                  <strong className="font-mono" style={{ color: 'var(--ink)' }}>{(user.created_at || '').slice(0, 10) || '—'}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '8px' }}>
                  <span>Reservas pagadas</span>
                  <strong className="font-mono" style={{ color: 'var(--ink)' }}>{stats.paidBookings || 0}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '8px' }}>
                  <span>Transferencias en revisión</span>
                  <strong className="font-mono" style={{ color: 'var(--ink)' }}>{stats.pendingReviewBookings || 0}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Total reservado</span>
                  <strong className="font-mono" style={{ color: 'var(--ink)' }}>{currency}{stats.totalInvested}</strong>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* MODAL DETALLE DE RESERVA Y COMPROBANTE */}
      {detailBooking && (
        <div className="modal-backdrop" onClick={() => setDetailBooking(null)}>
          <div className="modal-panel" style={{ maxWidth: '580px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <div className="eyebrow">Detalle de reserva</div>
                <h2 className="font-serif" style={{ margin: 0, fontSize: '1.45rem', fontWeight: 400 }}>
                  {detailBooking.reference_code}
                </h2>
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setDetailBooking(null)} aria-label="Cerrar">
                <X size={16} />
              </button>
            </div>

            <div className="modal-body">
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
                <span className={`badge ${(STATUS_LABELS[detailBooking.status] || { badge: 'badge-neutral' }).badge}`}>
                  {(STATUS_LABELS[detailBooking.status] || { label: detailBooking.status }).label}
                </span>
                <span className={`badge ${detailBooking.payment_status === 'paid' ? 'badge-ok' : detailBooking.payment_status === 'pending_review' ? 'badge-warn' : 'badge-neutral'}`}>
                  {detailBooking.payment_status === 'paid'
                    ? `Pagado (${detailBooking.payment_method === 'transfer' ? 'Transferencia' : 'Online'})`
                    : detailBooking.payment_status === 'pending_review'
                    ? 'Comprobante en revisión'
                    : 'Pago pendiente'}
                </span>
                {detailBooking.payment_reference && (
                  <span className="badge badge-neutral font-mono">{detailBooking.payment_reference}</span>
                )}
              </div>

              <div style={{ display: 'grid', gap: '10px', fontSize: '0.88rem', padding: '14px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '4px', marginBottom: '14px' }}>
                <div><strong>Espacio:</strong> {detailBooking.space_name || detailBooking.plan_name || 'Espacio Coworking'} · Unidad #{String(detailBooking.unit_number || 1).padStart(2, '0')}</div>
                <div>
                  <strong>Fecha:</strong>{' '}
                  <span className="font-mono">
                    {detailBooking.booking_date}
                    {detailBooking.end_date && detailBooking.end_date !== detailBooking.booking_date ? ` al ${detailBooking.end_date}` : ''}
                  </span>
                </div>
                <div><strong>Horario:</strong> <span className="font-mono">{detailBooking.start_time} a {detailBooking.end_time}</span></div>
                <div><strong>Personas:</strong> {detailBooking.guests}</div>
                <div><strong>Total:</strong> <span className="font-mono">{currency}{detailBooking.total_price}</span></div>
                {detailBooking.notes && <div><strong>Notas:</strong> {detailBooking.notes}</div>}
              </div>

              {detailBooking.payment_receipt_url && (
                <div style={{ marginBottom: '14px' }}>
                  <div className="eyebrow" style={{ marginBottom: '6px' }}>Comprobante de transferencia</div>
                  <a href={getReceiptUrl(detailBooking.payment_receipt_url, 'user')} target="_blank" rel="noreferrer">
                    <img
                      src={getReceiptUrl(detailBooking.payment_receipt_url, 'user')}
                      alt="Comprobante de transferencia"
                      style={{ width: '100%', maxHeight: '220px', objectFit: 'contain', border: '1px solid var(--border)', borderRadius: '4px', backgroundColor: 'var(--bg)' }}
                    />
                  </a>
                </div>
              )}

              {detailBooking.payment_status !== 'paid' && detailBooking.status !== 'cancelled' && (
                <div style={{ marginBottom: '14px', padding: '12px', backgroundColor: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '4px' }}>
                  <div className="eyebrow" style={{ marginBottom: '6px' }}>
                    {detailBooking.payment_receipt_url ? 'Actualizar foto del comprobante' : 'Subir foto de transferencia'}
                  </div>
                  <label className="btn btn-outline btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <Upload size={14} />
                    {uploadingDetailReceipt ? 'Subiendo...' : 'Elegir imagen del comprobante'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      hidden
                      onChange={(e) => handleDetailReceiptUpload(detailBooking.id, e)}
                    />
                  </label>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
                  <Printer size={14} /> Imprimir / PDF
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setDetailBooking(null)}>
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
