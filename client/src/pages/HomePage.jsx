import React, { useState } from 'react';
import Navbar from '../components/Navbar';
import Hero from '../components/Hero';
import SpaceCatalog from '../components/SpaceCatalog';
import LiveCalendarSection from '../components/LiveCalendarSection';
import PlansSection from '../components/PlansSection';
import EditorialAbout from '../components/EditorialAbout';
import AmenitiesSection from '../components/AmenitiesSection';
import TestimonialsSection from '../components/TestimonialsSection';
import FaqSection from '../components/FaqSection';
import TourContactSection from '../components/TourContactSection';
import Footer from '../components/Footer';
import SpaceDetailModal from '../components/SpaceDetailModal';

export default function HomePage({ data, onOpenUser, onOpenRegister, onOpenAdmin, onRefresh, canInstallPwa, onInstallPwa }) {
  const { settings, spaces, plans, amenities, testimonials, faqs } = data;
  const brand = settings.brand || {};
  const hero = settings.hero || {};
  const about = settings.about || {};
  const sections = settings.sections || {};
  const footer = settings.footer || {};
  const currencySymbol = brand.currencySymbol || '$';

  const [selectedSpace, setSelectedSpace] = useState(null);
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [initialSelection, setInitialSelection] = useState(null);

  return (
    <div data-theme={brand.themePreset || 'caliza'}>
      <Navbar
        brand={brand}
        sections={sections}
        onOpenUser={onOpenUser}
        onOpenRegister={onOpenRegister}
        onOpenAdmin={onOpenAdmin}
        canInstallPwa={canInstallPwa}
        onInstallPwa={onInstallPwa}
      />

      <main>
        <Hero hero={hero} brand={brand} />

        {sections.showSpaces !== false && (
          <SpaceCatalog
            spaces={spaces}
            currencySymbol={currencySymbol}
            onSelectSpace={(sp) => {
              setSelectedPlan(null);
              setInitialSelection(null);
              setSelectedSpace(sp);
            }}
          />
        )}

        {sections.showLiveCalendar !== false && (
          <LiveCalendarSection
            spaces={spaces}
            currencySymbol={currencySymbol}
            onStartBooking={(sp, selection) => {
              setSelectedPlan(null);
              setInitialSelection(selection);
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
              setInitialSelection(null);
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
          spaces={spaces}
          initialSelection={initialSelection}
          currencySymbol={currencySymbol}
          paymentSettings={settings.paymentSettings}
          onClose={() => {
            setSelectedSpace(null);
            setSelectedPlan(null);
            setInitialSelection(null);
          }}
          onBooked={onRefresh}
          onOpenUser={onOpenUser}
        />
      )}
    </div>
  );
}
