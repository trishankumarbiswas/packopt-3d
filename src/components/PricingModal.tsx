import { X } from 'lucide-react';
import type { CurrencyCode } from '../types';

interface PricingModalProps {
  currency: CurrencyCode;
  onClose: () => void;
}

export function PricingModal({ currency, onClose }: PricingModalProps) {
  const isInr = currency === 'INR';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>PackOpt 3D Pricing vs Legacy Tools</h2>
          <button className="btn btn-icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--ink-secondary)' }}>
            Legacy load-planning software like EasyCargo charges <strong>$79/month</strong> ($799/year) with{' '}
            <strong>no free plan</strong>. PackOpt 3D is built to unlock 3D cargo optimization for small
            exporters, MSMEs, logistics brokers, and freight teams at a fraction of the price.
          </p>

          <div className="pricing-grid">
            <div className="price-card">
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-muted)', textTransform: 'uppercase' }}>
                Free Starter
              </div>
              <div className="price-amount">{isInr ? '₹0' : '$0'}</div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>No signup · runs in browser</div>
              <ul className="price-features">
                <li>Interactive 3D container, truck &amp; rail planner</li>
                <li>ISO 20ft/40ft, Indian trucks &amp; rail wagon presets</li>
                <li>Priority groups &amp; stacking constraints</li>
                <li>Real axle-load &amp; CoG balance diagram</li>
                <li>Manual 3D box nudging &amp; playback scrubber</li>
              </ul>
            </div>

            <div className="price-card">
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-muted)', textTransform: 'uppercase' }}>
                24-Hour Dispatch Pass
              </div>
              <div className="price-amount">{isInr ? '₹99' : '$3'}</div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>vs EasyCargo $9.70 day ticket</div>
              <ul className="price-features">
                <li>Everything in Free Starter</li>
                <li>No watermark on printable PDF load reports</li>
                <li>Multi-truck &amp; multi-container auto-spill exports</li>
                <li>Pay only on days you actually ship</li>
              </ul>
            </div>

            <div className="price-card featured">
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)', textTransform: 'uppercase' }}>
                Pro Team (Planned)
              </div>
              <div className="price-amount">
                {isInr ? '₹499' : '$14'}
                <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink-muted)' }}>/mo</span>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>vs $28–$79/mo competitors</div>
              <ul className="price-features">
                <li>Cloud-saved SKU library &amp; team share links</li>
                <li>Bulk Excel/CSV templates &amp; ERP API hooks</li>
                <li>Custom fleet axle configs &amp; freight rate cards</li>
                <li>Priority optimization &amp; branded packer PDFs</li>
              </ul>
            </div>
          </div>

          <div
            style={{
              marginTop: 14,
              padding: '9px 12px',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
              borderRadius: 6,
              fontSize: 11.5,
              color: 'var(--ink-secondary)',
            }}
          >
            <strong>Demo preview:</strong> All features are currently unlocked free inside this prototype. No
            payment gateway is active yet.
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>
            Continue Using PackOpt 3D Free
          </button>
        </div>
      </div>
    </div>
  );
}
