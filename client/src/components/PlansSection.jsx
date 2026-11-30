import React from 'react';

export default function PlansSection({ plans, currencySymbol, onSelectPlan }) {
  return (
    <section id="planes" className="section">
      <div className="container">
        <div className="section-header">
          <div>
            <div className="eyebrow">Membresías y pases</div>
            <h2 className="section-title">Tarifas claras, mes a mes.</h2>
          </div>
          <p className="section-lead">
            Podés empezar con un pase diario y escalar a escritorio dedicado u oficina cerrada cuando tu equipo lo necesite.
          </p>
        </div>

        <div className="plans-grid">
          {plans.map((plan) => (
            <div key={plan.id} className={`plan-col ${plan.is_highlighted ? 'highlighted' : ''}`}>
              <div className="eyebrow">{plan.is_highlighted ? 'Opción más elegida' : 'Modalidad'}</div>
              <h3 className="plan-name">{plan.name}</h3>
              <p className="plan-sub">{plan.subtitle}</p>

              <div className="plan-price-row">
                <span className="plan-price">{currencySymbol}{plan.price}</span>
                <span className="plan-period">{plan.billing_period}</span>
              </div>

              <p style={{ fontSize: '0.88rem', color: 'var(--ink-muted)', margin: 0 }}>{plan.description}</p>

              <ul className="plan-features">
                {(plan.features || []).map((f, idx) => (
                  <li key={idx}>— {f}</li>
                ))}
              </ul>

              <button
                type="button"
                className={`btn ${plan.is_highlighted ? 'btn-accent' : 'btn-outline'}`}
                onClick={() => onSelectPlan(plan)}
              >
                Solicitar este plan
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
