'use client'

import { useEffect, useRef, useState } from 'react'
import type { CampPublic, OrganizationPublic, RegistrationCreated } from '../../lib/saasApi'
import { createStripeCheckout, getStripePaymentOptions } from '../../lib/saasApi'
import { participantModeOf } from '../../lib/participantMode'
import { formatCampDateRange, formatPrice } from '../../lib/parentFlowFormat'
import { buildCampIcs } from '../../lib/ics'
import { useParentFlowMotion } from './motion'
import { DEMO_NOT_SAVED_NOTE, DEMO_PARENT_PATH } from './demoMode'

/**
 * Bestätigungsscreen — Ticket §6.4. Zeigt zwei Zustände, je nach
 * `result.status`: "registered" (Zahlungsaufforderung, wie in der
 * Referenz) oder "waitlist" (keine Zahlungsaufforderung, andere
 * Bestätigung — §6.5: "Bestätigungstext anders"). Die Referenz bildet nur
 * den registered-Fall ab; der waitlist-Fall ist aus §6.4/§6.5 abgeleitet,
 * nicht erfunden.
 */
export default function DoneScreen({
  org,
  camp,
  result,
  childName,
  parentEmail,
  onBackToOrg,
  onRegisterSibling,
  demo = false,
}: {
  org: OrganizationPublic
  camp: CampPublic
  result: RegistrationCreated
  childName: string
  parentEmail: string
  onBackToOrg: () => void
  onRegisterSibling?: () => void
  /** Public demo: shows the not-saved note and skips the payment provider. */
  demo?: boolean
}) {
  const [copiedField, setCopiedField] = useState<'ref' | 'iban' | 'betrag' | null>(null)
  const [stripeAvailable, setStripeAvailable] = useState(false)
  const [payeeIsPlatform, setPayeeIsPlatform] = useState(false)
  const [stripeLoading, setStripeLoading] = useState(false)
  const [stripeError, setStripeError] = useState<string | null>(null)
  const waitlisted = result.status === 'waitlist'
  const payTo = org.legal_name ?? org.name
  const bandTextColor = org.theme === 'tradition' ? 'var(--brand-on)' : 'var(--on-band)'
  // Only show transfer instructions when the organization has supplied an IBAN.
  const iban = org.iban
  // Camps with a member price: the server decided the price for this child.
  const priceCents = result.applied_price_cents ?? camp.price_cents
  const priceText = formatPrice(priceCents, camp.currency)
  const containerRef = useRef<HTMLElement>(null)
  useParentFlowMotion(org.theme, containerRef)
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => { headingRef.current?.focus() }, [])

  useEffect(() => {
    if (demo || waitlisted || result.payment_status !== 'open' || priceCents <= 0) return
    let current = true
    void getStripePaymentOptions(org.slug, camp.slug).then(options => {
      if (!current) return
      setStripeAvailable(options.available)
      setPayeeIsPlatform(options.payee === 'platform')
    })
    return () => { current = false }
  }, [demo, org.slug, camp.slug, priceCents, result.payment_status, waitlisted])

  async function handleStripeCheckout() {
    if (stripeLoading) return
    setStripeError(null)
    setStripeLoading(true)
    try {
      const url = await createStripeCheckout(org.slug, camp.slug, result.registration_token)
      window.location.assign(url)
    } catch {
      setStripeError(`Online-Zahlung ist gerade nicht möglich. Sie können überweisen oder ${org.name} kontaktieren.`)
      setStripeLoading(false)
    }
  }

  // This screen mounts only after a registration in the browser. Exclude filters and tokens.
  const publicPath = demo
    ? `${DEMO_PARENT_PATH}?camp=${encodeURIComponent(camp.slug)}`
    : `/pilot/${encodeURIComponent(org.slug)}?camp=${encodeURIComponent(camp.slug)}`
  const publicPageUrl = typeof window === 'undefined'
    ? publicPath
    : new URL(publicPath, window.location.origin).href
  const self = participantModeOf(org) === 'self'
  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(`Ich habe ${self ? 'mich' : 'mein Kind'} für ${camp.title} angemeldet: ${publicPageUrl}`)}`

  function downloadCalendar() {
    const calendar = buildCampIcs({
      // The public API identifies camps by organization + slug, not an internal database ID.
      campId: `${org.slug}/${camp.slug}`,
      registrationToken: result.registration_token,
      title: camp.title,
      clubName: org.name,
      ranges: [{ start_date: camp.start_date, end_date: camp.end_date }],
      location: camp.location,
      careInfo: camp.care_info,
    }, new Date())
    const url = URL.createObjectURL(new Blob([calendar], { type: 'text/calendar;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${camp.slug}.ics`
    document.body.append(link)
    link.click()
    link.remove()
    // Keep the URL alive until the browser has started the download.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function handleCopy(field: 'ref' | 'iban' | 'betrag', text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedField(field)
      setTimeout(() => setCopiedField(null), 1600)
    } catch {
      // Zwischenablage ohne Berechtigung — kein Fehlerzustand nötig, der Wert steht ohnehin sichtbar da.
    }
  }

  return (
    <section className="screen" id="s-done" ref={containerRef}>
      <header className="ok-band">
        <div className="ok-mark">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path className="d3c-check-path" d="M5 12.5l4.5 4.5L19 7" />
          </svg>
        </div>
        <h1
          ref={headingRef}
          tabIndex={-1}
          role="status"
          className="d1 done-headline"
          lang="de"
          style={{ color: bandTextColor }}
        >
          Anmeldung eingegangen
        </h1>
        <p className="done-sub" style={{ color: org.theme === 'tradition' ? bandTextColor : 'var(--on-band-2)' }}>
          {waitlisted
            ? `${self ? 'Sie stehen' : `${childName} ist`} auf der Warteliste. ${payTo} meldet sich bei Ihnen — unter ${parentEmail} oder telefonisch —, sobald beim ${camp.title} ein Platz frei wird. Es entstehen noch keine Kosten.`
            : `${self ? 'Sie sind' : `${childName} ist`} angemeldet — der Platz beim ${camp.title} vom ${formatCampDateRange(camp.start_date, camp.end_date)} ist reserviert.`}
        </p>
        <p className="done-sub done-email" style={{ color: bandTextColor }}>
          Wir haben eine Bestätigung an {parentEmail} geschickt.
        </p>
      </header>

      {demo && (
        <p className="pad" role="note" data-testid="demo-not-saved" style={{ paddingTop: 16, paddingBottom: 0, fontWeight: 600 }}>
          {DEMO_NOT_SAVED_NOTE}
        </p>
      )}

      <div className="assure" style={{ gap: 8 }}>
        <span className="chip ok">{waitlisted ? 'Auf der Warteliste' : 'Platz reserviert'}</span>
        {!waitlisted && <span className="chip pending">Zahlung offen</span>}
      </div>

      <div className="pad" style={{ paddingTop: 28, paddingBottom: 0 }}>
        <div className="done-summary">
          <p className="done-summary-title">Buchungsdetails</p>
          <dl className="done-summary-rows">
            <div className="done-summary-row">
              <dt>{self ? 'Name' : 'Kind'}</dt>
              <dd>{childName}</dd>
            </div>
            <div className="done-summary-row">
              <dt>Camp</dt>
              <dd>{camp.title}</dd>
            </div>
            <div className="done-summary-row">
              <dt>Zeitraum</dt>
              <dd>{formatCampDateRange(camp.start_date, camp.end_date)}</dd>
            </div>
            <div className="done-summary-row">
              <dt>Preis</dt>
              <dd className="num">{priceText}</dd>
            </div>
          </dl>

          {!waitlisted && stripeAvailable && result.payment_status === 'open' && (
            <div className="done-transfer" style={{ marginBottom: 18 }}>
              <span className="done-transfer-label">Online bezahlen</span>
              <p style={{ marginTop: 6, marginBottom: 12 }}>
                {payeeIsPlatform
                  ? `Sicher per Karte über Stripe. Zahlungsempfänger ist CampsPilot im Auftrag von ${payTo}.`
                  : `Sicher per Karte über Stripe. Der Betrag geht direkt an ${payTo}.`}
              </p>
              <button className="btn primary btn-pill" type="button" disabled={stripeLoading}
                aria-busy={stripeLoading} onClick={handleStripeCheckout}>
                {stripeLoading ? 'Weiterleitung zu Stripe …' : `Jetzt ${priceText} online bezahlen`}
              </button>
              {stripeError && <p role="alert" style={{ marginTop: 10 }}>{stripeError}</p>}
            </div>
          )}

          {!waitlisted && iban && (
            <div className="done-transfer">
              <span className="done-transfer-label">Überweisung</span>
              <dl className="done-transfer-rows">
                <div className="done-transfer-row">
                  <dt>Empfänger</dt>
                  <dd>{payTo}</dd>
                </div>
                {iban && (
                  <div className="done-transfer-row has-copy">
                    <dt>IBAN</dt>
                    <dd className="num">{iban}</dd>
                    <button className="copy" type="button" onClick={() => handleCopy('iban', iban)} aria-label="IBAN kopieren">
                      {copiedField === 'iban' ? (
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--ok)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M5 12.5l4.5 4.5L19 7" />
                        </svg>
                      ) : (
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: 0.7 }}>
                          <rect x="9" y="9" width="11" height="11" rx="2" />
                          <path d="M6 15H5a1 1 0 01-1-1V5a1 1 0 011-1h9a1 1 0 011 1v1" />
                        </svg>
                      )}
                    </button>
                  </div>
                )}
                {iban && (
                  <div className="done-transfer-row has-copy">
                    <dt>Betrag</dt>
                    <dd className="num">{priceText}</dd>
                    <button className="copy" type="button" onClick={() => handleCopy('betrag', priceText)} aria-label="Betrag kopieren">
                      {copiedField === 'betrag' ? (
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--ok)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M5 12.5l4.5 4.5L19 7" />
                        </svg>
                      ) : (
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: 0.7 }}>
                          <rect x="9" y="9" width="11" height="11" rx="2" />
                          <path d="M6 15H5a1 1 0 01-1-1V5a1 1 0 011-1h9a1 1 0 011 1v1" />
                        </svg>
                      )}
                    </button>
                  </div>
                )}
              </dl>
              <div style={{ marginTop: 8 }}>
                <span className="done-transfer-label" style={{ fontSize: 11, display: 'block', marginBottom: 6 }}>Verwendungszweck</span>
                <div className="done-ref-wrap">
                  <span className="done-ref num">{result.payment_reference}</span>
                  <button className="copy" type="button" onClick={() => handleCopy('ref', result.payment_reference)} aria-label="Verwendungszweck kopieren">
                    {copiedField === 'ref' ? (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--ok)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M5 12.5l4.5 4.5L19 7" />
                      </svg>
                    ) : (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: 0.7 }}>
                        <rect x="9" y="9" width="11" height="11" rx="2" />
                        <path d="M6 15H5a1 1 0 01-1-1V5a1 1 0 011-1h9a1 1 0 011 1v1" />
                      </svg>
                    )}
                  </button>
                </div>
                <p className="done-ref-note" style={{ marginTop: 8 }}>
                  {iban
                    ? `Bitte den Verwendungszweck mit angeben — damit ordnet ${payTo} die Zahlung ${self ? 'Ihrer Anmeldung' : 'Ihrem Kind'} zu.`
                    : `${payTo} sendet Ihnen die Zahlungsdetails direkt. Bei Fragen: ${org.contact_email}${org.contact_phone ? ` oder ${org.contact_phone}` : ''}.`}
                </p>
              </div>
            </div>
          )}
          {!waitlisted && !iban && (
            <div className="note quiet">
              <p>{org.name} meldet sich zur Zahlung. Ihre Referenz: <strong>{result.payment_reference}</strong>.</p>
            </div>
          )}
        </div>
      </div>

      <div className="pad" style={{ paddingBottom: 30, display: 'flex', flexDirection: 'column', gap: 16, paddingTop: 28 }}>
        <h2 className="d3">Was als Nächstes passiert</h2>
        <p>{org.name} meldet sich bei Ihnen mit den weiteren Details.</p>
        <ol className="steps">
          <li data-rise>
            <div className="col">
              <span className="dot did">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7" />
                </svg>
              </span>
              <span className="rail" />
            </div>
            <div className="txt">
              <b>{waitlisted ? 'Auf der Warteliste eingetragen' : 'Anmeldung gespeichert'}</b>
              <span>Bitte sehen Sie auch im Spam-Ordner nach.</span>
            </div>
          </li>
          {waitlisted ? (
            <>
              <li data-rise>
                <div className="col">
                  <span className="dot now">2</span>
                  <span className="rail" />
                </div>
                <div className="txt">
                  <b>{payTo} meldet sich, sobald ein Platz frei wird</b>
                </div>
              </li>
              <li data-rise>
                <div className="col">
                  <span className="dot next">3</span>
                </div>
                <div className="txt">
                  <b>{org.name} informiert Sie über das Nachrücken</b>
                  <span>{org.name} informiert Sie persönlich — keine automatische Nachricht, keine Frist.</span>
                </div>
              </li>
            </>
          ) : (
            <>
              <li data-rise>
                <div className="col">
                  <span className="dot now">2</span>
                  <span className="rail" />
                </div>
                <div className="txt">
                  <b>{iban ? 'Sie überweisen den Betrag' : `${org.name} meldet sich zur Zahlung`}</b>
                  <span>{iban ? `${payTo} vermerkt den Zahlungseingang von Hand — das kann einige Tage dauern.` : `${payTo} sendet Ihnen die Zahlungsdetails direkt.`}</span>
                </div>
              </li>
              <li data-rise>
                <div className="col">
                  <span className="dot next">3</span>
                  <span className="rail" />
                </div>
                <div className="txt">
                  <b>Infos vor dem Camp</b>
                  <span>Gruppe, Tagesablauf, Treffpunkt und Packliste erfahren Sie direkt von {payTo}.</span>
                </div>
              </li>
              <li data-rise>
                <div className="col">
                  <span className="dot next">4</span>
                </div>
                <div className="txt">
                  <b>Erster Camptag</b>
                  <span>{formatCampDateRange(camp.start_date, camp.end_date)}.</span>
                </div>
              </li>
            </>
          )}
        </ol>
        {(org.contact_person_name || org.contact_email || org.contact_phone) && <div className="done-contact">
          <h2 className="d3">Kontakt zu {org.name}</h2>
          {org.contact_person_name && <p>{org.contact_person_name}</p>}
          {org.contact_email && <a href={`mailto:${org.contact_email}`}>{org.contact_email}</a>}
          {org.contact_phone && <a href={`tel:${org.contact_phone.replace(/[^+\d]/g, '')}`}>{org.contact_phone}</a>}
        </div>}
        <button className="btn btn-pill" type="button" onClick={() => window.print()}>
          Seite drucken
        </button>
        {!waitlisted && (
          <>
            <button className="btn btn-pill" type="button" onClick={downloadCalendar}>
              In den Kalender eintragen
            </button>
            <a className="btn btn-pill" href={whatsappHref} target="_blank" rel="noopener noreferrer">
              Per WhatsApp teilen
            </a>
          </>
        )}
        {onRegisterSibling && !self && (
          <button className="btn primary btn-pill" type="button" onClick={onRegisterSibling}>
            Weiteres Kind anmelden
          </button>
        )}
        <button className="btn btn-pill" type="button" onClick={onBackToOrg} style={{ marginTop: 6 }}>
          Zurück zur Übersicht
        </button>
      </div>
    </section>
  )
}
