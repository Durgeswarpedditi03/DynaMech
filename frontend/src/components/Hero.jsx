import { motion } from 'framer-motion';
import { ArrowDownRight, ArrowRight, MapPin, ShieldCheck, Sparkles, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import workshopImage from '../assets/dynamech-workshop.jpg';

export default function Hero() {
  return (
    <section className="hero section-shell">
      <img className="hero-backdrop" src={workshopImage} alt="" fetchPriority="high" />
      <div className="hero-shade" aria-hidden="true" />

      <div className="hero-copy">
        <div className="hero-kicker"><span className="hero-kicker-mark"><Sparkles size={14} /></span> Roadside help, reimagined</div>
        <h1 className="hero-wordmark">Dyna<span>Mech</span></h1>
        <p className="hero-tagline">Your mechanic, wherever you are.</p>
        <p className="hero-quote">We come. We fix. You move.</p>
        <div className="hero-actions">
          <Link to="/service-request" className="btn hero-primary">Get vehicle help <ArrowRight size={17} /></Link>
          <Link to="/spare-parts" className="btn hero-secondary">Explore spare parts</Link>
        </div>
        <div className="hero-assurance">
          <span><ShieldCheck size={15} /> Admin-approved professionals</span>
          <span><ArrowDownRight size={15} /> Follow your request status</span>
        </div>
      </div>

      <motion.aside
        className="hero-status-card"
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.2, ease: 'easeOut' }}
        aria-label="DynaMech services"
      >
        <div className="hero-status-heading">
          <span className="hero-status-icon"><MapPin size={17} /></span>
          <span><small>YOUR JOURNEY, SUPPORTED</small><strong>Help is on your route</strong></span>
          <span className="hero-pulse" aria-label="Available" />
        </div>
        <div className="hero-route-line">
          <span className="route-point route-start" />
          <span className="route-dash" />
          <span className="route-point route-end"><Wrench size={14} /></span>
        </div>
        <div className="hero-status-footer"><span>Repairs</span><span>Parts</span><span>Updates</span></div>
      </motion.aside>

      <div className="hero-index"><span>01</span><span className="hero-index-line" /><span>MOVE WITH CONFIDENCE</span></div>
    </section>
  );
}
