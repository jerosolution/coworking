import React from 'react';

export default function PlansSection({ plans, currencySymbol, onSelectPlan }) {
  return (
    <section id="planes" className="section">
      <div className="container">
        <h2 className="section-title" style={{ marginBottom: '24px' }}>Planes y tarifas</h2>

        <div className="plans-grid">
          {plans.map((plan) => (
            <div key={plan.id} className={`plan-col ${plan.is_highlighted ? 'highlighted' : ''}`}>
              <h3 className="plan-name" style={{ marginTop: 0 }}>{plan.name}</h3>
              {plan.subtitle && <p className="plan-sub">{plan.subtitle}</p>}

              <div className="plan-price-row">
                <span className="plan-price">{currencySymbol}{plan.price}</span>
                <span className="plan-period">{plan.billing_period}</span>
              </div>

              {plan.description && (
                <p style={{ fontSize: '0.88rem', color: 'var(--ink-muted)', margin: 0 }}>{plan.description}</p>
              )}

              <ul className="plan-features">
                {(plan.features || []).map((f, idx) => (
                  <li key={idx}>{f}</li>
                ))}
              </ul>

              <button
                type="button"
                className={`btn ${plan.is_highlighted ? 'btn-accent' : 'btn-outline'}`}
                onClick={() => onSelectPlan(plan)}
              >
                Reservar
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
