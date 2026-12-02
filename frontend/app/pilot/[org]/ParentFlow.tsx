'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import type { CampPublic, OrganizationPublic, RegistrationCreated, TrainingOfferListItem } from '../../lib/saasApi'
import { offerCategoryLabel, offerKindLabel } from '../../components/saas/training/trainingLogic'
import { fromPriceText } from '../../lib/trainingFormat'
import { balancedCols } from './cardGrid'
import ClubExtras from './ClubExtras'
import { campHasMemberPrice, campPhase, campPriceDetail, campPriceShort, formatCampDateRange, formatPrice, formatRegistrationStart, orgShortCode, endWithName } from '../../lib/parentFlowFormat'
import { truncateIntroForHero } from './campUtils'
import {
  type FilterState,
  EMPTY_FILTER,
  FILTER_THRESHOLD,
  applyFilter,
  buildUrlSearch,
  parseUrlFilter,
} from './campFilterUtils'
import { getClubAssets, isMembersOnlyOffer, MEMBERS_ONLY_LABEL } from './clubAssets'
import AboutSlideshow from './AboutSlideshow'
import CampFilter from './CampFilter'
import CampRow from './CampRow'
import RegistrationFormScreen from './RegistrationFormScreen'
import DoneScreen from './DoneScreen'
import { useParentFlowMotion } from './motion'
import { publicUI } from '../../lib/i18n/de'
import PublicFooter from './PublicFooter'
import CampSummary from './CampSummary'
import { participantModeOf } from '../../lib/participantMode'
import PublicState from './PublicState'
import RegistrationUnavailable from './RegistrationUnavailable'
import RetryButton from './RetryButton'
import type { ParentDetails } from './siblingRegistration'
import { captureSaasEvent } from '../../lib/saasAnalytics'

type ScreenName = 'org' | 'camp' | 'form' | 'done' | 'wait'

export function headlineScale(text: string): 'xl' | 'lg' | 'md' {
  const len = text.length
  if (len <= 24) return 'xl'
  if (len <= 48) return 'lg'
  return 'md'
}

interface DoneState {
  result: RegistrationCreated
  childName: string
  parentEmail: string
  parentDetails: ParentDetails
}

export default function ParentFlow({
  org,
  camps,
  pastCamps = [],
  trainings = [],
  hadPastCamps = false,
  testFilter,
  initialCampSlug,
  demo = false,
}: {
  org: OrganizationPublic
  camps: CampPublic[]
  /** Bereits stattgefundene Camps: eingeklappt als Archiv, anklickbar, ohne Anmeldung. */
  pastCamps?: CampPublic[]
  trainings?: TrainingOfferListItem[]
  hadPastCamps?: boolean
  testFilter?: FilterState
  initialCampSlug?: string
  /** Public demo (/demo/verein): registration stays local, legal links stay inside the demo. */
  demo?: boolean
}) {
  const router = useRouter()
  const isKsv = org.slug === 'ksv-baunatal'
  // KSV-Start zeigt den Preis statt der Platzsumme (Serkan 28.10.).
  const lowestPrice = (c: CampPublic) => (campHasMemberPrice(c) ? c.price_member_cents as number : c.price_cents)
  const minPriceCents = camps.length > 0 ? Math.min(...camps.map(lowestPrice)) : 0
  const samePrice = camps.every(c => c.price_cents === minPriceCents && !campHasMemberPrice(c))
  const priceStat = `${samePrice ? '' : 'ab '}${minPriceCents % 100 === 0
    ? `${minPriceCents / 100} €`
    : formatPrice(minPriceCents, camps[0]?.currency ?? 'EUR')}`
  // Provider without any camp but with trainings (e.g. a personal trainer): the page sells
  // training slots, so camp wording, the empty camp list and the camp CTAs are replaced.
  const trainingsOnly = camps.length === 0 && pastCamps.length === 0 && trainings.length > 0
  const how = trainingsOnly ? publicUI.howItWorksTraining : publicUI.howItWorks
  const ctaPrimary = trainingsOnly ? 'Termin buchen' : 'Jetzt anmelden'
  const ctaBrowse = trainingsOnly ? 'Termine ansehen' : 'Camps ansehen'
  // "So einfach geht's" steht bei allen Vereinen vor der Camp-Liste (vorher nur bei KSV, Serkan 28.10.).
  const howSection = (
    <div className="pad how-sec">
      <div className="how-panel">
        <div className="how-head">
          <span className="sec-label">In 3 Schritten</span>
          <h2 className="d2" data-split>{how.heading}</h2>
        </div>
        <div className="how-steps">
          {how.steps.map((step) => (
            <div key={step.num} className="how-step" data-rise>
              <span className="how-num">{step.num}</span>
              <h3 className="d3">{step.title}</h3>
              <p>{step.body}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
  const [screen, setScreen] = useState<ScreenName>(() => initialCampSlug
    ? (camps.find(camp => camp.slug === initialCampSlug)?.is_full && campPhase(camps.find(camp => camp.slug === initialCampSlug)!) === 'open' ? 'wait' : 'camp')
    : 'org')
  const [selectedSlug, setSelectedSlug] = useState<string | null>(initialCampSlug ?? null)
  const [done, setDone] = useState<DoneState | null>(null)
  const [showStickyCta, setShowStickyCta] = useState(false)
  const [filter, setFilter] = useState<FilterState>(() =>
    testFilter !== undefined
      ? testFilter
      : (typeof window !== 'undefined' ? parseUrlFilter(window.location.search) : EMPTY_FILTER)
  )
  const orgContainerRef = useRef<HTMLElement>(null)
  useParentFlowMotion(org.theme, orgContainerRef)
  const [parentPrefill, setParentPrefill] = useState<ParentDetails | null>(null)
  const [siblingMode, setSiblingMode] = useState(false)

  const selectedCamp = useMemo(
    () => camps.find((c) => c.slug === selectedSlug) ?? pastCamps.find((c) => c.slug === selectedSlug) ?? null,
    [camps, pastCamps, selectedSlug],
  )
  const shortCode = orgShortCode(org.name)
  const contactName = trainingsOnly ? org.name : `Camp-Team ${org.name}`

  const campsByYear = useMemo(() => {
    const years = new Set(camps.map((c) => c.start_date.slice(0, 4)))
    return years.size === 1 ? [...years][0] : null
  }, [camps])

  const filteredCamps = useMemo(
    () => camps.length > FILTER_THRESHOLD ? applyFilter(camps, filter) : camps,
    [camps, filter],
  )

  // Sticky CTA: show after hero scrolls out, hide in footer
  useEffect(() => {
    if (screen !== 'org') return
    const container = orgContainerRef.current
    if (!container) return
    const heroEl = container.querySelector<Element>('.hero')
    const footerEl = container.querySelector<Element>('.foot')
    if (!heroEl) return
    const io = new IntersectionObserver((entries) => {
      entries.forEach(e => {
        if (e.target === heroEl) setShowStickyCta(!e.isIntersecting)
        if (e.target === footerEl && e.isIntersecting) setShowStickyCta(false)
      })
    }, { threshold: 0 })
    io.observe(heroEl)
    if (footerEl) io.observe(footerEl)
    return () => io.disconnect()
  }, [screen])

  function handleFilterChange(newFilter: FilterState) {
    setFilter(newFilter)
    if (testFilter === undefined) {
      window.history.replaceState(null, '', window.location.pathname + buildUrlSearch(newFilter))
    }
  }

  function selectCamp(slug: string) {
    const url = new URL(window.location.href)
    url.searchParams.set('camp', slug)
    window.history.replaceState(null, '', url.pathname + url.search)
    setSelectedSlug(slug)
  }

  function openCamp(camp: CampPublic) {
    selectCamp(camp.slug)
    setScreen(camp.is_full && campPhase(camp) === 'open' ? 'wait' : 'camp')
    window.scrollTo(0, 0)
  }

  function goForm() {
    captureSaasEvent('camp_registration_started', org.slug, selectedSlug ?? undefined)
    setScreen('form')
  }

  // Scroll only after React has mounted the registration screen. The earlier
  // immediate scroll ran while the long camp detail page was still mounted.
  useEffect(() => {
    if (screen !== 'form') return
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      document.getElementById('s-form')?.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [screen])

  function backToOrg() {
    const url = new URL(window.location.href)
    url.searchParams.delete('camp')
    window.history.replaceState(null, '', url.pathname + url.search)
    router.refresh()
    setScreen('org')
    setSelectedSlug(null)
    setDone(null)
    setParentPrefill(null)
    setSiblingMode(false)
    window.scrollTo(0, 0)
  }

  function scrollToCamps() {
    if (trainingsOnly) {
      const target = document.getElementById('s-trainings')
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
    } else if (camps.length === 1) {
      openCamp(camps[0])
    } else {
      const target = document.getElementById('s-camps')
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
    }
  }

  if (selectedSlug && !selectedCamp && screen !== 'org') {
    return <PublicState org={org} title="Camp nicht gefunden"
      message="Dieses Camp ist nicht mehr verfügbar."
      instruction="Bitte wählen Sie einen anderen Termin aus der Camp-Übersicht.">
      <button type="button" className="btn primary btn-pill" onClick={backToOrg}>Alle Camps ansehen</button>
    </PublicState>
  }

  // The camp page itself explains past/preview/closed camps; only the waitlist screen needs the notice.
  if (selectedCamp && !selectedCamp.registration_open && screen === 'wait') {
    return <RegistrationUnavailable org={org} camp={selectedCamp} onBack={backToOrg} />
  }

  if (screen === 'form' && selectedCamp) {
    return (
      <RegistrationFormScreen
        orgSlug={org.slug}
        orgName={org.name}
        orgLogoUrl={org.logo_url}
        contactEmail={org.contact_email}
        hasBankDetails={Boolean(org.iban)}
        camp={selectedCamp}
        questions={org.registration_questions ?? []}
        participantMode={participantModeOf(org)}
        parentPrefill={parentPrefill}
        onPrefillConsumed={() => setParentPrefill(null)}
        demo={demo}
        siblingCamps={siblingMode ? camps : []}
        onCampChange={selectCamp}
        onBack={() => {
          setParentPrefill(null)
          setSiblingMode(false)
          setScreen(selectedCamp.is_full ? 'wait' : 'camp')
          window.scrollTo(0, 0)
        }}
        onSubmitted={(result, childName, parentEmail, parentDetails) => {
          setDone({ result, childName, parentEmail, parentDetails })
          setScreen('done')
          window.scrollTo(0, 0)
        }}
      />
    )
  }

  if (screen === 'done' && done && selectedCamp) {
    return (
      <DoneScreen
        org={org}
        camp={selectedCamp}
        result={done.result}
        demo={demo}
        childName={done.childName}
        parentEmail={done.parentEmail}
        onBackToOrg={backToOrg}
        // Self-booking: adults book for themselves, there is no sibling to add.
        onRegisterSibling={participantModeOf(org) === 'self' ? undefined : () => {
          setParentPrefill(done.parentDetails)
          setDone(null)
          setSiblingMode(true)
          goForm()
        }}
      />
    )
  }

  if (screen === 'camp' && selectedCamp) {
    return <CampScreen org={org} camp={selectedCamp} onBack={backToOrg} onRegister={goForm} />
  }

  if (screen === 'wait' && selectedCamp) {
    return (
      <WaitScreen
        org={org}
        demo={demo}
        camp={selectedCamp}
        alternatives={camps.filter((c) => c.slug !== selectedCamp.slug && !c.is_full && campPhase(c) === 'open').slice(0, 2)}
        onBack={backToOrg}
        onJoinWaitlist={goForm}
        onSelectAlternative={openCamp}
      />
    )
  }

  // Resolve hero image: org-provided → club fallback → none
  const clubAssets = getClubAssets(org.slug)
  const heroFromOrg = org.hero_image_url?.trim() || null
  const heroFallback = !heroFromOrg ? (clubAssets?.heroImage ?? null) : null
  const heroImg = heroFromOrg ?? heroFallback
  const heroPosition = clubAssets?.heroPosition ?? 'center 20%'
  const heroImageStyle = {
    '--hero-position': heroPosition,
    '--hero-position-mobile': clubAssets?.heroPositionMobile ?? heroPosition,
    '--hero-desktop-scale': clubAssets?.heroDesktopScale ?? 1,
    ...(clubAssets?.heroMobileScale ? { '--hero-mobile-scale': clubAssets.heroMobileScale } : {}),
    ...(clubAssets?.heroMobileOrigin ? { '--hero-mobile-origin': clubAssets.heroMobileOrigin } : {}),
  } as CSSProperties
  const heroCopyClass = `in-main${heroImg ? ' hero-scrim' : ''}`

  const heading = org.intro_heading?.trim() || org.name
  const introFull = org.intro_text?.trim() || (trainingsOnly
    ? 'Alle Trainingsangebote auf einen Blick — wählen Sie unten Ihren passenden Termin.'
    : participantModeOf(org) === 'self'
    ? 'Alle Camps auf einen Blick — wählen Sie unten Ihren passenden Termin.'
    : 'Alle Camps auf einen Blick — wählen Sie unten den passenden Termin für Ihr Kind.')
  const heroIntro = truncateIntroForHero(introFull)

  // Gallery: up to 3 club images, never duplicate the hero
  const galleryAll = clubAssets ? clubAssets.galleryImages.filter(img => img !== heroImg) : []
  const galleryImages = galleryAll.slice(0, 3)
  // Clubs with a slideshow show every gallery image next to the "Über uns" text.
  const slideshowImages = clubAssets?.aboutSlideshow && org.intro_text?.trim()
    ? galleryAll.map(src => ({ src, alt: clubAssets.galleryAltTexts[src] ?? '' }))
    : []

  // Mit Über-uns-Text stehen die Bilder dort, sonst als Band (Serkan 10.11.).
  const aboutImages = org.intro_text?.trim() && slideshowImages.length === 0 ? galleryImages : []
  const bandImages = org.intro_text?.trim() ? [] : galleryImages

  // Partner/sponsor block: built once, placed depending on the club (default: after the trainings).
  const sponsorLabel = clubAssets?.sponsor?.label ?? 'Sponsor / Anzeige'
  const sponsorFeature = Boolean(clubAssets?.sponsor?.entries.some(entry => entry.imageWide))
  const sponsorPlacement = clubAssets?.sponsor?.placement ?? 'afterTrainings'
  const sponsorSection = clubAssets?.sponsor ? (
    <section className={`pad sec sponsor-section${sponsorFeature ? ' sponsor-feature' : ''}`} aria-labelledby="sponsor-heading" data-section>
            <div className="sec-head">
              <div>
                <span className="sec-label">{sponsorLabel}</span>
                <h2 className="d2" id="sponsor-heading">{clubAssets.sponsor.heading}</h2>
              </div>
            </div>
            <div className="sponsor-grid">
              <div className="sponsor-intro card">
                <p>{clubAssets.sponsor.intro}</p>
                {org.contact_email && (
                  <a className="sponsor-contact" href={`mailto:${org.contact_email}?subject=${encodeURIComponent(`Partnerschaft ${org.name}`)}`}>
                    Kontakt zu {org.name}
                  </a>
                )}
              </div>
              {clubAssets.sponsor.entries.map(entry => {
                const href = entry.linkHref && (entry.linkHref.startsWith('/') && !entry.linkHref.startsWith('//') || /^https:\/\//i.test(entry.linkHref))
                  ? entry.linkHref : null
                const logoSrc = entry.logoSrc?.startsWith('/') && !entry.logoSrc.startsWith('//') ? entry.logoSrc : null
                const imageSrc = entry.imageSrc?.startsWith('/') && !entry.imageSrc.startsWith('//') ? entry.imageSrc : null
                return (
                  <article className={`sponsor-entry card${entry.imageWide ? ' sponsor-entry-wide' : ''}`} key={entry.name}>
                    {!clubAssets?.sponsor?.label && <span className="sec-label">Sponsor / Anzeige</span>}
                    {logoSrc && <Image src={logoSrc} alt={entry.logoAlt || entry.name} width={180} height={96} unoptimized className="sponsor-logo" />}
                    {imageSrc && !entry.imageWide && <Image src={imageSrc} alt={entry.imageAlt || entry.name} width={180} height={96} unoptimized className="sponsor-image" />}
                    {imageSrc && entry.imageWide && (
                      <div className="sponsor-photo">
                        <Image src={imageSrc} alt={entry.imageAlt || entry.name} unoptimized fill sizes="(min-width: 900px) 40vw, 92vw" style={{ objectFit: 'cover', objectPosition: 'center 30%' }} />
                      </div>
                    )}
                    <div className="sponsor-entry-body">
                      <h3 className="d3">{entry.name}</h3>
                      {entry.text && <p>{entry.text}</p>}
                      {href && entry.linkLabel && <a href={href} rel={href.startsWith('https://') ? 'noopener noreferrer' : undefined}>{entry.linkLabel}</a>}
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
  ) : null

  // Next camp for sticky CTA
  // Sticky CTA: the next camp parents can actually book (not a preview or closed camp).
  const nextCamp = camps.find(c => !c.is_full && campPhase(c) === 'open') ?? camps.find(c => campPhase(c) === 'open') ?? camps[0] ?? null

  return (
    <section className="screen" id="s-org" ref={orgContainerRef}>

      {/* ── Tradition Hero (full-bleed) ── */}
      {org.theme === 'tradition' && (() => {
        const ageMin = camps.length > 0 ? Math.min(...camps.map(c => c.age_min)) : null
        const ageMax = camps.length > 0 ? Math.max(...camps.map(c => c.age_max)) : null
        const totalSeats = camps.reduce((s, c) => s + c.capacity, 0)
        return (
          <header className={`hero h-trad${heroImg ? ' hero-photo' : ''}${clubAssets?.heroDesktopScale ? ' hero-zoom-desktop' : ''}${clubAssets?.heroCtaEmphasis ? ' hero-cta-emphasis' : ''}`} lang="de">
            <nav className="h-trad-nav" aria-label="Seitennavigation">
              <div className="nav-left">
                <span className="nav-logo-trad">
                  {org.logo_url
                    ? <Image src={org.logo_url} alt={org.name} width={32} height={32} unoptimized style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    : shortCode}
                </span>
                <span className="nav-name-trad">{org.name}</span>
              </div>
              {!isKsv && <button className="nav-cta-brand" type="button" onClick={scrollToCamps}>{ctaPrimary}</button>}
            </nav>
            {heroImg && (
              <div className="h-trad-shot">
                <Image id="shotA" className="hero-image" src={heroImg} alt="" unoptimized fill priority style={heroImageStyle} />
              </div>
            )}
            <div className="h-trad-in">
              <div className={heroCopyClass}>
                <span className="hero-label">{org.name}</span>
                <h1 className="d1" data-split data-scale={headlineScale(heading)}>{heading}</h1>
                <p className="intro">{heroIntro}</p>
                <div className="hero-btns">
                  {isKsv ? (
                    <button className="h-btn-brand" type="button" onClick={scrollToCamps}>Camp auswählen</button>
                  ) : clubAssets?.heroCtaEmphasis ? (
                    <>
                      <button className="h-btn-brand" type="button" onClick={scrollToCamps}>{ctaPrimary}</button>
                      <button className="h-btn-line" type="button" onClick={scrollToCamps}>Termine ansehen</button>
                    </>
                  ) : (
                    <>
                      <button className="h-btn-line" type="button" onClick={scrollToCamps}>{ctaBrowse}</button>
                      <button className="h-btn-brand" type="button" onClick={scrollToCamps}>{ctaPrimary}</button>
                    </>
                  )}
                </div>
              </div>
              {camps.length > 0 && (
                <div className="h-trad-stats">
                  <div className="hstat-w">
                    <b className="num" data-count={camps.length}>{camps.length}</b>
                    <span>{camps.length === 1 ? 'Camp' : 'Camps'}</span>
                  </div>
                  {ageMin !== null && ageMax !== null && (
                    <div className="hstat-w">
                      <b className="num">{ageMin}–{ageMax}</b>
                      <span>Jahre</span>
                    </div>
                  )}
                  <div className="hstat-w">
                    {isKsv ? <>
                      <b className="num">{priceStat}</b>
                      <span>pro Camp</span>
                    </> : <>
                      <b className="num" data-count={totalSeats}>{totalSeats}</b>
                      <span>Plätze gesamt</span>
                    </>}
                  </div>
                </div>
              )}
            </div>
          </header>
        )
      })()}

      {/* ── Akademie Hero (full-bleed, existing layout) ── */}
      {org.theme === 'akademie' && (() => {
        const ageMin = camps.length > 0 ? Math.min(...camps.map(c => c.age_min)) : null
        const ageMax = camps.length > 0 ? Math.max(...camps.map(c => c.age_max)) : null
        const totalSeats = camps.reduce((s, c) => s + c.capacity, 0)
        return (
          <header className={`hero h-akad${heroImg ? ' hero-photo' : ''}${heroImg && clubAssets?.heroMobileBanner ? ' hero-banner' : ''}`} lang="de">
            <nav className="h-akad-nav" aria-label="Seitennavigation">
              <div className="nav-left">
                <span className="nav-logo">
                  {org.logo_url
                    ? <Image src={org.logo_url} alt={org.name} width={36} height={36} unoptimized style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                    : shortCode}
                </span>
                <span className="nav-name">{org.name}</span>
              </div>
              {!isKsv && <button className="nav-cta" type="button" onClick={scrollToCamps}>{ctaPrimary}</button>}
            </nav>
            <div className="bg">{heroImg && <Image id="shotB" className="hero-image" src={heroImg} alt="" unoptimized fill priority style={heroImageStyle} />}</div>
            {!heroImg && <div className="veil" />}
            <div className="in">
              <div className={heroCopyClass}>
                <span className="hero-label">{org.name}</span>
                <h1 className="d1" data-split data-scale={headlineScale(heading)}>{heading}</h1>
                <p className="intro">{heroIntro}</p>
                <div className="hero-btns">
                  {isKsv ? <button className="h-btn-solid" type="button" onClick={scrollToCamps}>Camp auswählen</button> : <>
                  <button className="h-btn-glass" type="button" onClick={scrollToCamps}>{ctaBrowse}</button>
                  <button className="h-btn-solid" type="button" onClick={scrollToCamps}>{ctaPrimary}</button>
                  </>}
                </div>
              </div>
              {camps.length > 0 && (
                <div className="hero-stats">
                  <div className="hstat">
                    <b className="num" data-count={camps.length}>{camps.length}</b>
                    <span>{camps.length === 1 ? 'Camp' : 'Camps'}</span>
                  </div>
                  {ageMin !== null && ageMax !== null && (
                    <div className="hstat">
                      <b className="num">{ageMin}–{ageMax}</b>
                      <span>Jahre</span>
                    </div>
                  )}
                  <div className="hstat">
                    {isKsv ? <>
                      <b className="num">{priceStat}</b>
                      <span>pro Camp</span>
                    </> : <>
                      <b className="num" data-count={totalSeats}>{totalSeats}</b>
                      <span>Plätze gesamt</span>
                    </>}
                  </div>
                </div>
              )}
            </div>
          </header>
        )
      })()}

      {/* ── Kompakt Hero (optional photo) ── */}
      {org.theme === 'kompakt' && (() => {
        const ageMin = camps.length > 0 ? Math.min(...camps.map(c => c.age_min)) : null
        const ageMax = camps.length > 0 ? Math.max(...camps.map(c => c.age_max)) : null
        const totalSeats = camps.reduce((s, c) => s + c.capacity, 0)
        return (
          <header className={`hero h-komp${heroImg ? ' hero-photo' : ''}`} lang="de">
            <nav className="h-trad-nav h-komp-nav" aria-label="Seitennavigation">
              <div className="nav-left">
                <span className="nav-logo-trad">
                  {org.logo_url
                    ? <Image src={org.logo_url} alt={org.name} width={32} height={32} unoptimized style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    : shortCode}
                </span>
                <span className="nav-name-trad">{org.name}</span>
              </div>
              {!isKsv && <button className="nav-cta-brand" type="button" onClick={scrollToCamps}>{ctaPrimary}</button>}
            </nav>
            {heroImg && (
              <div className="h-trad-shot">
                <Image id="shotC" className="hero-image" src={heroImg} alt="" unoptimized fill priority style={heroImageStyle} />
              </div>
            )}
            <div className="h-komp-in">
              <div className={heroCopyClass}>
                <span className="hero-label">{org.name}</span>
                <h1 className="d1" data-split data-scale={headlineScale(heading)}>{heading}</h1>
                <p className="intro">{heroIntro}</p>
                <div className="hero-btns">
                  {isKsv ? (
                    <button className="h-btn-brand" type="button" onClick={scrollToCamps}>Camp auswählen</button>
                  ) : (
                    <>
                      <button className="h-btn-line" type="button" onClick={scrollToCamps}>{ctaBrowse}</button>
                      <button className="h-btn-brand" type="button" onClick={scrollToCamps}>{ctaPrimary}</button>
                    </>
                  )}
                </div>
              </div>
              {camps.length > 0 && (
                <div className="h-komp-stats">
                  <div className="hstat-w hstat-w-dark">
                    <b className="num" data-count={camps.length}>{camps.length}</b>
                    <span>{camps.length === 1 ? 'Camp' : 'Camps'}</span>
                  </div>
                  {ageMin !== null && ageMax !== null && (
                    <div className="hstat-w hstat-w-dark">
                      <b className="num">{ageMin}–{ageMax}</b>
                      <span>Jahre</span>
                    </div>
                  )}
                  <div className="hstat-w hstat-w-dark">
                    {isKsv ? <>
                      <b className="num">{priceStat}</b>
                      <span>pro Camp</span>
                    </> : <>
                      <b className="num" data-count={totalSeats}>{totalSeats}</b>
                      <span>Plätze gesamt</span>
                    </>}
                  </div>
                </div>
              )}
            </div>
          </header>
        )
      })()}

      {/* Kein Laufband: Ort und Termin stehen schon in den Campkarten (Serkan 28.10. KSV, 10.11. JK). */}
      {camps.length > 0 && (
        <div className="factsstrip pad">
          <div className="factsstrip-in">
            <div className="fstat">
              <b className="num">{camps.length}</b>
              <span>{camps.length === 1 ? 'Camp' : 'Camps'}</span>
            </div>
            {(() => {
              const ageMin = Math.min(...camps.map(c => c.age_min))
              const ageMax = Math.max(...camps.map(c => c.age_max))
              return (
                <div className="fstat">
                  <b className="num">{ageMin}–{ageMax}</b>
                  <span>Jahre</span>
                </div>
              )
            })()}
            {(() => {
              const locs = [...new Set(camps.map(c => c.location).filter(Boolean))]
              return locs.length > 0 ? (
                <div className="fstat fstat-loc">
                  <b>{locs.join(' · ')}</b>
                  <span>{locs.length === 1 ? 'Ort' : 'Orte'}</span>
                </div>
              ) : null
            })()}
          </div>
        </div>
      )}

      <div className="assure">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: 0.55 }}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        <span>{trainingsOnly ? 'Die Buchung dauert nur wenige Minuten. Sie brauchen kein Benutzerkonto.' : 'Die Anmeldung dauert etwa vier Minuten. Sie brauchen kein Benutzerkonto.'}</span>
      </div>

      {howSection}

      {/* ── Camps ── */}
      {!trainingsOnly && <div className="pad sec" id="s-camps" tabIndex={-1}>
        <div className="sec-head">
          <div>
            <span className="sec-label">{camps.length} {camps.length === 1 ? 'Termin' : 'Termine'}</span>
            <h2 className="d2" data-split>Camps{campsByYear ? ` ${campsByYear}` : ''}</h2>
          </div>
        </div>
        {camps.length > FILTER_THRESHOLD && (
          <CampFilter
            camps={camps}
            filter={filter}
            filteredCount={filteredCamps.length}
            onFilterChange={handleFilterChange}
          />
        )}
        <div className="camps" data-cols={filteredCamps.length > 0 ? balancedCols(filteredCamps.length) : undefined}>
          {camps.length === 0 ? (
            <div className="no-future-camps">
              <PublicState inline org={org} title="Aktuell keine Camps"
                message={hadPastCamps ? 'Aktuell sind keine weiteren Camp-Termine veröffentlicht.' : 'Aktuell sind keine Camps veröffentlicht.'}
                instruction={org.contact_email ? `Bitte wenden Sie sich bei Fragen zu Terminen an ${endWithName(org.name)}` : 'Bitte sehen Sie zu einem späteren Zeitpunkt erneut nach.'}>
                {org.contact_email
                  ? <a href={`mailto:${org.contact_email}`} className="btn primary btn-pill">Kontakt aufnehmen</a>
                  : <RetryButton />}
              </PublicState>
            </div>
          ) : filteredCamps.length === 0 ? (
            <div className="campfilter-empty">
              <p className="muted">Kein Camp passt zu Ihrer Filterauswahl.</p>
              <p>Bitte setzen Sie die Filter zurück, um alle Camps anzusehen.</p>
              <button
                type="button"
                className="btn"
                onClick={() => handleFilterChange(EMPTY_FILTER)}
                style={{ marginTop: 12, width: 'auto' }}
              >
                Alle Camps zeigen
              </button>
            </div>
          ) : (
            filteredCamps.map((camp) => <CampRow key={camp.slug} camp={camp} onSelect={openCamp} />)
          )}
        </div>
        {pastCamps.length > 0 && (
          <details className="past-camps">
            <summary>Vergangene Camps ({pastCamps.length})</summary>
            <div className="camps">
              {pastCamps.map((camp) => <CampRow key={camp.slug} camp={camp} onSelect={openCamp} />)}
            </div>
          </details>
        )}
        {clubAssets?.campGallery && clubAssets.campGallery.images.length > 0 && (
          <div className="camp-gallery" role="group" aria-label={clubAssets.campGallery.heading}>
            <p className="camp-gallery-title">{clubAssets.campGallery.heading}</p>
            <ul className="camp-gallery-grid">
              {clubAssets.campGallery.images.map((image, i) => (
                <li key={image.src} className={`camp-gallery-item camp-gallery-item-${i + 1}`} data-rise>
                  <Image src={image.src} alt={image.alt} unoptimized fill sizes="(min-width: 900px) 30vw, 46vw" style={{ objectFit: 'cover', objectPosition: 'center 35%' }} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>}

      {trainings.length > 0 && (
        <div className="pad sec" id="s-trainings" tabIndex={-1}>
          <div className="sec-head">
            <div>
              <span className="sec-label">{trainings.length} {trainings.length === 1 ? 'Angebot' : 'Angebote'}</span>
              <h2 className="d2">Trainings</h2>
            </div>
          </div>
          <ul className="tr-list" data-cols={balancedCols(trainings.length)} style={{ marginTop: 0 }}>
            {trainings.map((offer) => {
              // from_price_* is only set while the offer has upcoming sessions.
              const hasDates = offer.from_price_member_cents != null || offer.from_price_nonmember_cents != null
              const fromPrice = fromPriceText(offer.from_price_member_cents ?? offer.price_member_cents, offer.from_price_nonmember_cents ?? offer.price_nonmember_cents)
              return (
                <li key={offer.slug}>
                  <Link className="tr-card" href={`/pilot/${org.slug}/training/${offer.slug}`}>
                    <span className="tr-head">
                      <span className="d3">{offer.title}</span>
                      <span className="tr-tags">
                        {offerCategoryLabel(offer.category) && <span className="tr-badge" data-testid="offer-category">{offerCategoryLabel(offer.category)}</span>}
                        {isMembersOnlyOffer(org.slug, offer.slug) && <span className="tr-soon" data-testid="offer-members-only">{MEMBERS_ONLY_LABEL}</span>}
                        {!hasDates && <span className="tr-soon">Termine folgen</span>}
                      </span>
                      <span className="tr-meta">{offerKindLabel[offer.kind] ?? offer.kind} · {offer.duration_minutes} Minuten</span>
                    </span>
                    <span className="tr-foot">
                      {fromPrice && <span className={`tr-price${fromPrice.length > 12 ? ' long' : ''}`}>{fromPrice}</span>}
                      <span className="tr-go">{hasDates ? 'Termin buchen' : 'Ansehen'}</span>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <ClubExtras orgName={org.name} extras={clubAssets?.extras} contactEmail={org.contact_email} />

      {sponsorPlacement === 'afterTrainings' && sponsorSection}

      {/* ── Über uns (mit Vereinsbildern, wenn vorhanden) ── */}
      {org.intro_text?.trim() && (
        <div className={`pad sec${aboutImages.length > 0 || slideshowImages.length > 0 ? ' about-sec' : ''}`} id="s-ueber-uns" data-section>
          <div className="about-text">
            <div className="sec-head">
              <div>
                <span className="sec-label">Über uns</span>
                <h2 className="d2" data-split>{org.name}</h2>
              </div>
            </div>
            <p className="sec-body-text">{org.intro_text.replace(/(\r?\n[ \t]*){3,}/g, '\n\n')}</p>
          </div>
          {slideshowImages.length > 0 && <AboutSlideshow images={slideshowImages} />}
          {aboutImages.length > 0 && (
            <div className={`about-media about-media-${aboutImages.length}`} data-rise>
              {aboutImages.map((src, i) => (
                <div key={src} className={`about-img${i === 0 ? ' about-img-main' : ''}`}>
                  <Image
                    src={src}
                    alt={clubAssets?.galleryAltTexts[src] ?? ''}
                    unoptimized
                    fill
                    sizes="(min-width: 900px) 30vw, 90vw"
                    style={{ objectFit: 'cover', objectPosition: 'center 25%' }}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Galerie-Band (nur ohne Über-uns-Text) ── */}
      {bandImages.length > 0 && (
        <div className="gallery-band pad" data-section>
          {bandImages.map((src, i) => (
            <div key={i} className="gallery-img-wrap" data-gallery-img>
              <Image
                src={src}
                alt={clubAssets?.galleryAltTexts[src] ?? ''}
                unoptimized
                fill
                style={{ objectFit: 'cover', objectPosition: 'center 25%' }}
              />
            </div>
          ))}
        </div>
      )}

      {org.trainer_image_url?.trim() && !clubAssets?.team && (
        <div className="pad sec" data-section>
          <div className="sec-head" style={{ marginBottom: 24 }}>
            <span className="sec-label">{publicUI.trainer.heading}</span>
          </div>
          <div className="trainer-sec" data-rise>
            <Image
              src={org.trainer_image_url}
              alt={org.contact_person_name?.trim() || `Trainerteam von ${org.name}`}
              unoptimized
              width={120}
              height={120}
              className="trainer-img"
              style={{ objectFit: 'cover' }}
            />
            <div className="trainer-body">
              {org.contact_person_name && <h2 className="trainer-name">{org.contact_person_name}</h2>}
              {org.trainer_text?.trim() && <p className="trainer-bio">{org.trainer_text}</p>}
            </div>
          </div>
        </div>
      )}

      {clubAssets?.team && (
        <section className="pad sec team-sec" aria-labelledby="team-heading" data-section>
          <div className="sec-head">
            <div>
              <span className="sec-label">{clubAssets.team.label}</span>
              <h2 className="d2" id="team-heading" data-split>{clubAssets.team.heading}</h2>
            </div>
          </div>
          {clubAssets.team.photo && (
            <div className="team-photo" data-rise>
              <Image
                src={clubAssets.team.photo.src}
                alt={clubAssets.team.photo.alt}
                unoptimized
                fill
                sizes="(min-width: 900px) 80vw, 92vw"
                style={{ objectFit: 'cover', objectPosition: 'center 35%' }}
              />
            </div>
          )}
          {org.trainer_image_url?.trim() && (
            <div className="team-lead" data-rise>
              <div className="team-lead-portrait">
                <Image src={org.trainer_image_url} alt={org.contact_person_name?.trim() || `Gründer von ${org.name}`} unoptimized fill sizes="(min-width: 700px) 220px, 96px" style={{ objectFit: 'cover', objectPosition: 'center 20%' }} />
              </div>
              <div className="team-lead-body">
                {clubAssets.team.leadRole && <p className="team-role">{clubAssets.team.leadRole}</p>}
                {org.contact_person_name && <h3 className="team-lead-name">{org.contact_person_name}</h3>}
                {org.trainer_text?.trim() && <p className="team-lead-bio">{org.trainer_text}</p>}
              </div>
            </div>
          )}
          <ul className="team-grid">
            {clubAssets.team.members.filter(member => member.imageSrc).map(member => (
              <li className="team-card" key={member.name} data-rise>
                <div className="team-portrait">
                  <Image src={member.imageSrc as string} alt={member.name} unoptimized fill sizes="(min-width: 900px) 18vw, 44vw" style={{ objectFit: 'cover', objectPosition: member.imagePosition ?? 'center 25%' }} />
                </div>
                <div className="team-meta">
                  <h3 className="team-name">{member.name}</h3>
                  {member.role && <p className="team-role">{member.role}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {sponsorPlacement === 'afterTeam' && sponsorSection}

      <div className="pad faq-sec">
        <div>
          <span className="sec-label">FAQ</span>
          <h2 className="d2" data-split>Häufige Fragen</h2>
        </div>
        <div className="faq">
          {(participantModeOf(org) === 'self' ? publicUI.faqSelf : publicUI.faq).map((item, i) => (
            <details key={i} className="faq-item" data-rise>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>

      <div className="pad" style={{ paddingBottom: 40 }}>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-rise>
          <h2 className="d3">{trainingsOnly ? 'Fragen zum Training?' : 'Fragen zum Camp?'}</h2>
          <p style={{ fontSize: 15, lineHeight: 1.55, color: 'var(--ink-2)' }}>
            {trainingsOnly ? `Schreiben Sie ${org.name}, wenn Sie Fragen zum Training haben.` : 'Schreiben Sie dem Camp-Team, wenn Sie Fragen zum Camp haben.'}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 14 }}>
            <span className="muted">{contactName}</span>
            <a href={`mailto:${org.contact_email}`} style={{ fontWeight: 600, color: 'var(--brand-strong)' }}>
              {org.contact_email}
            </a>
            {org.contact_phone && <span className="muted">{org.contact_phone}</span>}
          </div>
        </div>
      </div>

      <PublicFooter org={org} demo={demo} />

      {/* ── Mobile Sticky CTA ── */}
      {!isKsv && <div className={`sticky-cta${showStickyCta ? ' sticky-cta-on' : ''}`} aria-hidden={!showStickyCta} inert={!showStickyCta}>
        <div className="sticky-cta-in">
          {nextCamp && (
            <span className="sticky-cta-date">{formatCampDateRange(nextCamp.start_date, nextCamp.end_date)}</span>
          )}
          <button className="sticky-cta-btn" type="button" onClick={scrollToCamps}>
            {ctaPrimary}
          </button>
        </div>
      </div>}

    </section>
  )
}

export function CampScreen({
  org,
  camp,
  onBack,
  onRegister,
}: {
  org: OrganizationPublic
  camp: CampPublic
  onBack: () => void
  onRegister: () => void
}) {
  const pct = camp.capacity > 0 ? Math.round((camp.registered_count / camp.capacity) * 100) : 0
  const tight = !camp.is_full && camp.spots_remaining <= 3
  const isKsv = org.slug === 'ksv-baunatal'
  const containerRef = useRef<HTMLElement>(null)
  useParentFlowMotion(org.theme, containerRef)
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => { headingRef.current?.focus() }, [])
  const [phase] = useState(() => campPhase(camp))

  const startDay = parseInt(camp.start_date.slice(8, 10))
  const startMonth = new Date(camp.start_date + 'T12:00:00').toLocaleString('de-DE', { month: 'long' })

  return (
    <section className="screen" id="s-camp" ref={containerRef}>
      <div className="camp-back pad">
        <button className="back-link" type="button" onClick={onBack} aria-label="Zurück zur Übersicht">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          Zurück zur Übersicht
        </button>
      </div>

      <div className="camp-hd pad">
        <div className="camp-hd-in">
          <div className="camp-hd-main">
            {/* KSV: Kopf nur Titel, Termin, Alter; der Ort steht einmal in der Tabelle (Serkan 28.10.). */}
            {!isKsv && (
              <span className="sec-label">
                {[camp.location, formatCampDateRange(camp.start_date, camp.end_date)].filter(Boolean).join(' · ')}
              </span>
            )}
            <h1 ref={headingRef} tabIndex={-1} className="d1" data-split data-scale={headlineScale(camp.title)} lang="de">
              {camp.title}
            </h1>
            <p className="camp-hd-intro">
              {isKsv && <>{formatCampDateRange(camp.start_date, camp.end_date)} · </>}{camp.age_min}–{camp.age_max} Jahre
            </p>
          </div>
          {!isKsv && (
            <div className="camp-date-block">
              <b className="camp-date-num num">{startDay}</b>
              <span className="camp-date-month">{startMonth}</span>
            </div>
          )}
        </div>
        <div className="camp-hd-meta">
          <div className="tags">
            <span className={`chip ${phase === 'open' ? 'ok' : 'info'}`}>
              {phase === 'open' ? 'Anmeldung geöffnet'
                : phase === 'past' ? 'Camp hat stattgefunden'
                  : phase === 'preview' && camp.registration_start ? `Anmeldung ab ${formatRegistrationStart(camp.registration_start)}`
                    : 'Anmeldung geschlossen'}
            </span>
          </div>
          {phase !== 'past' && phase !== 'preview' && <div className="cap">
            <div className={`bar${camp.is_full ? ' full' : ''}`}>
              <i style={{ width: `${pct}%` }} />
            </div>
            <span className={`t num${tight ? ' tight' : ''}`}>
              {tight ? `Nur noch ${camp.spots_remaining} Plätze frei` : `${camp.spots_remaining} von ${camp.capacity} Plätzen frei`}
            </span>
          </div>}
        </div>
      </div>

      <div className="pad" style={{ paddingBottom: 24 }}>
        <dl className="facts">
          {camp.location && (
            <div className="r">
              <dt>Ort</dt>
              <dd>{camp.location}</dd>
            </div>
          )}
          <div className="r">
            <dt>Zeitraum</dt>
            <dd>{formatCampDateRange(camp.start_date, camp.end_date)}</dd>
          </div>
          <div className="r">
            <dt>Jahrgänge</dt>
            <dd className="num">{camp.age_min} bis {camp.age_max} Jahre</dd>
          </div>
          {camp.care_info && (
            <div className="r">
              <dt>Betreuung</dt>
              <dd>{camp.care_info}</dd>
            </div>
          )}
          {camp.meals_info && (
            <div className="r">
              <dt>Verpflegung</dt>
              <dd>{camp.meals_info}</dd>
            </div>
          )}
        </dl>
      </div>

      {camp.includes && camp.includes.length > 0 && (
        <div className="pad" style={{ paddingBottom: 28 }}>
          <span className="sec-label">Im Preis enthalten</span>
          <ul className="camp-incl">
            {camp.includes.map((item, i) => (
              <li key={i} data-rise>{item}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="dock">
        <div className="line">
          <div className="dock-price">
            <span className="sum num">{campPriceShort(camp).from && <span className="c-price-from">ab</span>}{campPriceShort(camp).text}</span>
            <span className="muted dock-price-note">{campPriceDetail(camp) ?? (participantModeOf(org) === 'self' ? 'pro Person' : 'pro Kind')}</span>
          </div>
          {phase === 'open' ? (
            <button
              className="btn primary btn-pill"
              type="button"
              onClick={onRegister}
              style={{ width: 'auto', flexGrow: 1, maxWidth: 250 }}
            >
              Jetzt anmelden
            </button>
          ) : (
            <span className="muted" style={{ fontSize: 14, textAlign: 'right' }}>
              {phase === 'past' ? 'Dieses Camp hat bereits stattgefunden.'
                : phase === 'preview' && camp.registration_start ? `Anmeldung ab ${formatRegistrationStart(camp.registration_start)}`
                  : 'Die Anmeldung ist derzeit geschlossen.'}
            </span>
          )}
        </div>
      </div>
    </section>
  )
}

function WaitScreen({
  org,
  camp,
  alternatives,
  onBack,
  onJoinWaitlist,
  onSelectAlternative,
  demo = false,
}: {
  org: OrganizationPublic
  camp: CampPublic
  demo?: boolean
  alternatives: CampPublic[]
  onBack: () => void
  onJoinWaitlist: () => void
  onSelectAlternative: (camp: CampPublic) => void
}) {
  const containerRef = useRef<HTMLElement>(null)
  useParentFlowMotion(org.theme, containerRef)
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => { headingRef.current?.focus() }, [])

  if (!camp.registration_open) return <RegistrationUnavailable org={org} camp={camp} onBack={onBack} />

  return (
    <section className="screen" id="s-wait" ref={containerRef}>
      <div className="top">
        <button className="back" type="button" onClick={onBack} aria-label="Zurück zur Übersicht">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <div className="who">
          {org.logo_url && <Image src={org.logo_url} alt={org.name} width={48} height={48} unoptimized />}
          <b>{org.name}</b>
          <span>{camp.title}</span>
        </div>
      </div>
      <div className="pad sec" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <span className="chip public-availability" style={{ alignSelf: 'flex-start' }}>
          Ausgebucht
        </span>
        <h1 ref={headingRef} tabIndex={-1} className="d1" data-split style={{ fontSize: 'clamp(27px,6vw,44px)' }}>
          Alle Plätze sind vergeben
        </h1>
        <p style={{ fontSize: 16, lineHeight: 1.6, color: 'var(--ink-2)', maxWidth: '42ch' }}>
          {participantModeOf(org) === 'self' ? 'Sie können sich über das Formular auf die Warteliste setzen.' : 'Sie können Ihr Kind über das Formular auf die Warteliste setzen.'}
        </p>
        <div className="cap">
          <div className="bar full">
            <i style={{ width: '100%' }} />
          </div>
          <span className="t num">
            {camp.capacity} Plätze belegt, {camp.waitlist_count} {participantModeOf(org) === 'self' ? (camp.waitlist_count === 1 ? 'Person' : 'Personen') : camp.waitlist_count === 1 ? 'Kind' : 'Kinder'} auf der Warteliste
          </span>
        </div>
      </div>
      <CampSummary camp={camp} orgName={org.name} self={participantModeOf(org) === 'self'} />
      <div className="pad" style={{ paddingBottom: 28 }}>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
          <h2 className="d3">So läuft die Warteliste</h2>
          <p style={{ fontSize: 15, lineHeight: 1.55, color: 'var(--ink-2)' }}>
            Auf der Warteliste entstehen noch keine Kosten.
          </p>
          <button className="btn primary" type="button" onClick={onJoinWaitlist} disabled={!camp.registration_open}>
            Auf die Warteliste setzen
          </button>
        </div>
      </div>
      {alternatives.length > 0 && (
        <div className="pad" style={{ paddingBottom: 30, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2 className="d3">Termine mit freien Plätzen</h2>
          <div className="camps">
            {alternatives.map((c) => (
              <CampRow key={c.slug} camp={c} onSelect={onSelectAlternative} />
            ))}
          </div>
        </div>
      )}
      <PublicFooter org={org} demo={demo} />
    </section>
  )
}
