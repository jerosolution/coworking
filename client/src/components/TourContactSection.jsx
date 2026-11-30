import React, { useState } from 'react';
import { api } from '../api/client';

export default function TourContactSection({ brand }) {
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    interest: 'Visita guiada',
    preferred_date: '',
    message: ''
  });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSending(true);
    try {
      await api.createInquiry(form);
      setSent(true);
      setForm({ name: '', email: '', phone: '', interest: 'Visita guiada', preferred_date: '', message: '' });
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <section id="visita" className="section">
      <div className="container contact-grid">
        <div>
          <div className="eyebrow">Visitas y consultas a medida</div>
          <h2 className="section-title">Vení a recorrer la casa antes de decidir.</h2>
          <p className="section-lead" style={{ marginTop: '16px', marginBottom: '28px' }}>
            Coordinamos una recorrida breve para mostrarte las oficinas disponibles, probar la conexión y responder dudas sobre facturación o ingreso de equipos.
          </p>

          <div className="highlights-table">
            <div className="highlight-row">
              <span>Ubicación</span>
              <strong>{brand.address}, {brand.city}</strong>
            </div>
            <div className="highlight-row">
              <span>Teléfono / WhatsApp</span>
              <strong>{brand.phone} · {brand.whatsapp}</strong>
            </div>
            <div className="highlight-row">
              <span>Correo</span>
              <strong>{brand.email}</strong>
            </div>
            <div className="highlight-row">
              <span>Horarios</span>
              <strong>{brand.hoursWeekday}</strong>
            </div>
          </div>
        </div>

        <div className="form-card">
          <h3 className="font-serif" style={{ fontSize: '1.6rem', fontWeight: 400, margin: '0 0 18px' }}>
            Solicitar visita o cotización
          </h3>

          {sent && (
            <div className="alert alert-ok">
              Recibimos tu mensaje. Te responderemos a la brevedad para confirmar día y horario.
            </div>
          )}
          {error && <div className="alert alert-err">{error}</div>}

          <form onSubmit={handleSubmit}>
            <div className="field-grid">
              <div className="field">
                <label>Nombre y apellido *</label>
                <input
                  type="text"
                  className="input"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Email *</label>
                <input
                  type="email"
                  className="input"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
            </div>

            <div className="field-grid">
              <div className="field">
                <label>Teléfono / WhatsApp</label>
                <input
                  type="text"
                  className="input"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Motivo de consulta</label>
                <select
                  className="select"
                  value={form.interest}
                  onChange={(e) => setForm({ ...form, interest: e.target.value })}
                >
                  <option value="Visita guiada">Visita guiada</option>
                  <option value="Oficina privada para equipo">Oficina privada para equipo</option>
                  <option value="Escritorio fijo o flexible">Escritorio fijo o flexible</option>
                  <option value="Evento o taller privado">Evento o taller privado</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label>Día sugerido para visitarnos</label>
              <input
                type="date"
                className="input"
                value={form.preferred_date}
                onChange={(e) => setForm({ ...form, preferred_date: e.target.value })}
              />
            </div>

            <div className="field">
              <label>Contanos qué necesitás</label>
              <textarea
                rows={3}
                className="textarea"
                placeholder="Cantidad de personas, fecha estimada de ingreso o consultas específicas..."
                value={form.message}
                onChange={(e) => setForm({ ...form, message: e.target.value })}
              />
            </div>

            <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={sending}>
              {sending ? 'Enviando consulta...' : 'Enviar solicitud'}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
