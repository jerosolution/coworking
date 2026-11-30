import React, { useState } from 'react';
import Navbar from '../components/Navbar';
import Hero from '../components/Hero';
import SpaceCatalog from '../components/SpaceCatalog';
import PlansSection from '../components/PlansSection';
import EditorialAbout from '../components/EditorialAbout';
import AmenitiesSection from '../components/AmenitiesSection';
import TestimonialsSection from '../components/TestimonialsSection';
import FaqSection from '../components/FaqSection';
import TourContactSection from '../components/TourContactSection';
import Footer from '../components/Footer';
import SpaceDetailModal from '../components/SpaceDetailModal';

export default function HomePage({ data, onOpenAdmin, onRefresh }) {
  const { settings, spaces, plans, amenities, testimonials, faqs } = data;
  const brand = settings.brand || {};
  const hero = settings.hero || {};
  const about = settings.about || {};
  const sections = settings.sections || {};
  const footer = settings.footer || {};
  const currencySymbol = brand.currencySymbol || '$';

  const [selectedSpace, setSelectedSpace] = useState(null);
  const [selectedPlan, setSelectedPlan] = useState(null);

  return (
    <div data-theme={brand.themePreset || 'caliza'}>
      <Navbar brand={brand} sections={sections} onOpenAdmin={onOpenAdmin} />

      <main>
        <Hero hero={hero} brand={brand} />

        {sections.showSpaces !== false && (
          <SpaceCatalog
            spaces={spaces}
            currencySymbol={currencySymbol}
            onSelectSpace={(sp) => {
              setSelectedPlan(null);
              setSelectedSpace(sp);
            }}
          />
        )}

        {sections.showPlans !== false && (
          <PlansSection
            plans={plans}
            currencySymbol={currencySymbol}
            onSelectPlan={(pl) => {
              setSelectedSpace(null);
              setSelectedPlan(pl);
            }}
          />
        )}

        {sections.showAbout !== false && <EditorialAbout about={about} />}
        {sections.showAmenities !== false && <AmenitiesSection amenities={amenities} />}
        {sections.showTestimonials !== false && <TestimonialsSection testimonials={testimonials} />}
        {sections.showFaqs !== false && <FaqSection faqs={faqs} />}
        {sections.showTourForm !== false && <TourContactSection brand={brand} />}
      </main>

      <Footer brand={brand} footer={footer} onOpenAdmin={onOpenAdmin} />

      {(selectedSpace || selectedPlan) && (
        <SpaceDetailModal
          space={selectedSpace}
          plan={selectedPlan}
          currencySymbol={currencySymbol}
          onClose={() => {
            setSelectedSpace(null);
            setSelectedPlan(null);
          }}
          onBooked={onRefresh}
        />
      )}
    </div>
  );
}
