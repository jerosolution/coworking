import React, { useState } from 'react';
import { api } from '../api/client';

export default function TourContactSection({ brand }) {
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    interest: 'Visita',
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
      setForm({ name: '', email: '', phone: '', interest: 'Visita', preferred_date: '', message: '' });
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
          <h2 className="section-title" style={{ marginTop: 0, marginBottom: '20px' }}>Contacto</h2>

          <div className="highlights-table">
            <div className="highlight-row">
              <span>Dirección</span>
              <strong>{brand.address}, {brand.city}</strong>
            </div>
            <div className="highlight-row">
              <span>Teléfono / WhatsApp</span>
              <strong>{brand.phone} · {brand.whatsapp}</strong>
            </div>
            <div className="highlight-row">
              <span>Email</span>
              <strong>{brand.email}</strong>
            </div>
            <div className="highlight-row">
              <span>Horarios</span>
              <strong>{brand.hoursWeekday}</strong>
            </div>
          </div>
        </div>

        <div className="form-card">
          <h3 className="font-serif" style={{ fontSize: '1.45rem', fontWeight: 400, margin: '0 0 16px' }}>
            Enviar consulta o agendar visita
          </h3>

          {sent && (
            <div className="alert alert-ok">
              Consulta enviada.
            </div>
          )}
          {error && <div className="alert alert-err">{error}</div>}

          <form onSubmit={handleSubmit}>
            <div className="field-grid">
              <div className="field">
                <label>Nombre *</label>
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
                <label>Teléfono</label>
                <input
                  type="text"
                  className="input"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Fecha preferida</label>
                <input
                  type="date"
                  className="input"
                  value={form.preferred_date}
                  onChange={(e) => setForm({ ...form, preferred_date: e.target.value })}
                />
              </div>
            </div>

            <div className="field">
              <label>Mensaje</label>
              <textarea
                rows={3}
                className="textarea"
                value={form.message}
                onChange={(e) => setForm({ ...form, message: e.target.value })}
              />
            </div>

            <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={sending}>
              {sending ? 'Enviando...' : 'Enviar'}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
