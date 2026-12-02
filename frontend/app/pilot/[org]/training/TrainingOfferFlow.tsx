'use client'

import { useCallback, useEffect, useState } from 'react'
import { endWithName } from '../../../lib/parentFlowFormat'
import type { OrganizationPublic, RegistrationCreated, TrainingOfferDetail, TrainingPaymentMethod, TrainingSessionPublic } from '../../../lib/saasApi'
import { fetchTrainingOffer, getStripePaymentOptions } from '../../../lib/saasApi'
import {
  findBookableSession, formatSessionDateTime, memberPriceText, sessionAsCamp, sessionAvailability, uniformSessionPriceText,
} from '../../../lib/trainingFormat'
import RegistrationFormScreen from '../RegistrationFormScreen'
import { participantModeOf } from '../../../lib/participantMode'
import TrainingDoneScreen from './TrainingDoneScreen'
import { offerCategoryLabel } from '../../../components/saas/training/trainingLogic'
import { isMembersOnlyOffer } from '../clubAssets'
import './trainingPages.css'

type Screen = 'detail' | 'form' | 'done'

interface DoneState {
  result: RegistrationCreated
  childName: string
  parentEmail: string
  paymentMethod: TrainingPaymentMethod
  session: TrainingSessionPublic
}

const SLOT_TAKEN_NOTICE = {
  full: 'Dieser Termin wurde gerade vergeben. Bitte wählen Sie einen anderen Termin.',
  past: 'Dieser Termin ist nicht mehr buchbar. Bitte wählen Sie einen anderen Termin.',
} as const

/** Angebot, Terminauswahl, Buchungsformular und Bestätigung auf einer Route. */
export default function TrainingOfferFlow({ org, initialOffer, initialSessionSlug }: {
  org: OrganizationPublic
  initialOffer: TrainingOfferDetail
  /** Direct link from the provider's own website (?termin=): opens the form for that date. */
  initialSessionSlug?: string
}) {
  // A free session from the link opens the form at once; a full or unknown one shows the list with a notice.
  const linked = initialSessionSlug ? findBookableSession(initialOffer.sessions, initialSessionSlug) : null
  const [offer, setOffer] = useState(initialOffer)
  const [screen, setScreen] = useState<Screen>(linked ? 'form' : 'detail')
  const [selectedSlug, setSelectedSlug] = useState<string | null>(linked?.slug ?? null)
  const [done, setDone] = useState<DoneState | null>(null)
  const [notice, setNotice] = useState<string | null>(initialSessionSlug && !linked ? SLOT_TAKEN_NOTICE.past : null)
  const [onlineAvailable, setOnlineAvailable] = useState(false)
  const [payeeIsPlatform, setPayeeIsPlatform] = useState(false)

  useEffect(() => { window.scrollTo?.(0, 0) }, [screen])

  // Same availability rule as camps (payment-options); only asked once a slot is chosen.
  useEffect(() => {
    if (screen !== 'form' || !selectedSlug) return
    let current = true
    void getStripePaymentOptions(org.slug, selectedSlug).then(options => {
      if (!current) return
      setOnlineAvailable(options.available)
      setPayeeIsPlatform(options.payee === 'platform')
    })
    return () => { current = false }
  }, [screen, selectedSlug, org.slug])

  const reload = useCallback(async (bookedSlug?: string) => {
    try {
      const fresh = await fetchTrainingOffer(org.slug, offer.slug)
      if (fresh) { setOffer(fresh); return }
    } catch { /* fall through to the local fallback */ }
    // Reload failed or offer vanished: at least hide the slot that was just refused.
    if (bookedSlug) {
      setOffer(current => ({
        ...current,
        sessions: current.sessions.map(item => item.slug === bookedSlug ? { ...item, free_spots: 0 } : item),
      }))
    }
  }, [org.slug, offer.slug])

  // Charged prices are the sessions' frozen prices, not the offer template.
  const uniformPrice = uniformSessionPriceText(offer.sessions)
  const selected = findBookableSession(offer.sessions, selectedSlug)

  if (screen === 'form' && selected) {
    return (
      <RegistrationFormScreen
        orgSlug={org.slug}
        orgName={org.name}
        orgLogoUrl={org.logo_url}
        contactEmail={org.contact_email}
        hasBankDetails={Boolean(org.iban)}
        camp={sessionAsCamp(offer, selected)}
        questions={org.registration_questions ?? []}
        participantMode={participantModeOf(org)}
        training={{
          dateTimeLabel: formatSessionDateTime(selected.local_date, selected.local_time),
          priceText: memberPriceText(selected.price_member_cents, selected.price_nonmember_cents),
          onlinePaymentAvailable: onlineAvailable,
          onlinePayeeIsPlatform: payeeIsPlatform,
          billingAddressRequired: Math.max(selected.price_member_cents, selected.price_nonmember_cents) > 0,
          onSlotTaken: (conflict) => {
            setNotice(SLOT_TAKEN_NOTICE[conflict])
            setScreen('detail')
            setSelectedSlug(null)
            void reload(selected.slug)
          },
        }}
        onBack={() => setScreen('detail')}
        onSubmitted={(result, childName, parentEmail, _details, paymentMethod) => {
          setDone({ result, childName, parentEmail, paymentMethod: paymentMethod ?? 'ueberweisung', session: selected })
          setScreen('done')
        }}
      />
    )
  }

  if (screen === 'done' && done) {
    return (
      <TrainingDoneScreen
        org={org} offer={offer} session={done.session} result={done.result}
        sessionSlug={done.session.slug} childName={done.childName} parentEmail={done.parentEmail} paymentMethod={done.paymentMethod} payeeIsPlatform={payeeIsPlatform}
        onBookAnother={() => {
          setDone(null)
          setSelectedSlug(null)
          setNotice(null)
          setScreen('detail')
          void reload()
        }}
      />
    )
  }

  return (
    <div className="tr-col">
      <a className="back-link" href={`/pilot/${org.slug}/training`}>Alle Angebote</a>
      <h1 className="d1" lang="de" style={{ marginTop: 12 }}>{offer.title}</h1>
      {offerCategoryLabel(offer.category) && <p style={{ margin: '8px 0 0' }}><span className="tr-badge" data-testid="offer-category">{offerCategoryLabel(offer.category)}</span></p>}
      {offer.description && <p className="tr-lead" style={{ whiteSpace: 'pre-line' }}>{offer.description}</p>}
      <dl className="facts tr-facts">
        <div className="r"><dt>Dauer</dt><dd>{offer.duration_minutes} Minuten</dd></div>
        {offer.location && <div className="r"><dt>Ort</dt><dd>{offer.location}</dd></div>}
        {uniformPrice && <div className="r"><dt>Preis</dt><dd>{uniformPrice}</dd></div>}
      </dl>
      {isMembersOnlyOffer(org.slug, offer.slug) && <p className="note quiet tr-notice" data-testid="offer-members-only" style={{ fontWeight: 600 }}>{`Dieses Angebot ist nur für Mitglieder von ${org.name}.`}</p>}
      <p className="note quiet tr-notice">{`Kostenlose Absage bis 24 h vorher – bitte direkt bei ${org.name} melden.`}</p>

      {notice && <div className="note tr-notice" role="status">{notice}</div>}

      <h2 className="d3" style={{ marginTop: 28 }}>Termin wählen</h2>
      {offer.sessions.length === 0 ? (
        <p className="tr-lead">Aktuell sind keine Termine buchbar. Bitte melden Sie sich bei {org.contact_email ? <>{org.name}: <a href={`mailto:${org.contact_email}`}>{org.contact_email}</a></> : endWithName(org.name)}</p>
      ) : (
        <ul className="tr-sessions">
          {offer.sessions.map(item => {
            const availability = sessionAvailability(item)
            const when = formatSessionDateTime(item.local_date, item.local_time)
            return (
              <li key={item.slug}>
                {availability.bookable ? (
                  <button type="button" className="tr-session" onClick={() => { setSelectedSlug(item.slug); setNotice(null); setScreen('form') }}>
                    <span className="tr-session-when">{when}</span>
                    {!uniformPrice && <span className="tr-session-price">{memberPriceText(item.price_member_cents, item.price_nonmember_cents)}</span>}
                    <span className="tr-session-spots">{availability.label}</span>
                  </button>
                ) : (
                  <div className="tr-session full" aria-disabled="true">
                    <span className="tr-session-when">{when}</span>
                    {!uniformPrice && <span className="tr-session-price">{memberPriceText(item.price_member_cents, item.price_nonmember_cents)}</span>}
                    <span className="tr-session-spots">{availability.label}</span>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
