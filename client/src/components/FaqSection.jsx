import React, { useState } from 'react';
import { Minus, Plus } from 'lucide-react';

export default function FaqSection({ faqs }) {
  const [openId, setOpenId] = useState(faqs[0]?.id || null);

  return (
    <section id="preguntas" className="section">
      <div className="container" style={{ maxWidth: '880px' }}>
        <div style={{ marginBottom: '36px' }}>
          <div className="eyebrow">Preguntas frecuentes</div>
          <h2 className="section-title">Condiciones de ingreso y funcionamiento.</h2>
        </div>

        <div className="faq-list">
          {faqs.map((item) => {
            const isOpen = openId === item.id;
            return (
              <div key={item.id} className="faq-item">
                <button
                  type="button"
                  className="faq-trigger"
                  onClick={() => setOpenId(isOpen ? null : item.id)}
                  aria-expanded={isOpen}
                >
                  <span>{item.question}</span>
                  {isOpen ? <Minus size={18} /> : <Plus size={18} />}
                </button>
                {isOpen && <p className="faq-answer">{item.answer}</p>}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
