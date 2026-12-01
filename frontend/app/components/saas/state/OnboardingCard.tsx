import type { ReactNode } from 'react'
import { ButtonLink } from '../ui/Button'
import { computeOnboardingSteps, computeTrainerOnboardingSteps } from '../onboardingSteps'
import { de } from '../../../lib/i18n/de'
import type { OrganizationAdmin, CampAdmin } from '../../../lib/saasAdminApi'
import ReviewPending from './ReviewPending'

export default function OnboardingCard({ orgSlug, org, camps, trainerOffers }: {
  orgSlug: string
  org: OrganizationAdmin
  camps: CampAdmin[]
  /** Personal trainer: the launch is about training offers; camps are ignored. */
  trainerOffers?: { status: string }[]
}) {
  const trainer = trainerOffers !== undefined
  const { step1Done, step2Done } = trainer ? computeTrainerOnboardingSteps(org, trainerOffers) : computeOnboardingSteps(org, camps)
  const activeStep = !step1Done ? 1 : !step2Done ? 2 : 3
  const text = trainer ? { ...de.onboarding, ...de.onboardingTrainer } : de.onboarding

  // Trainers: details, offers and publication live in settings and trainings, not in the camp wizard.
  const wizardHref1 = trainer ? `/pilot/${orgSlug}/konfiguration` : `/pilot/${orgSlug}/einrichtung?schritt=1`
  const wizardHref3 = trainer ? `/pilot/${orgSlug}/trainings/new` : `/pilot/${orgSlug}/einrichtung?schritt=3`
  const wizardHref4 = `/pilot/${orgSlug}/einrichtung?schritt=4`

  const reviewStatus = org.review_status ?? 'approved'
  const needsReview = reviewStatus === 'draft' || reviewStatus === 'rejected'
  const reviewNote = needsReview && org.review_note ? org.review_note : null
  const nextPublicationHref = !org.site_published
    ? `/pilot/${orgSlug}/konfiguration#publication`
    : trainer ? `/pilot/${orgSlug}/trainings`
    : `/pilot/${orgSlug}/camps/${camps.find(camp => camp.status !== 'published')?.slug ?? camps[0]?.slug}/konfiguration`

  if (reviewStatus === 'submitted') {
    return (
      <div className="cp-card" style={{ borderColor: 'var(--cp-line)', background: 'var(--cp-surface)' }}>
        <h3 className="cp-heading mb-4">{de.onboarding.reviewPendingTitle}</h3>
        <ReviewPending orgSlug={orgSlug} />
      </div>
    )
  }

  return (
    <div className="cp-card" style={{ borderColor: 'var(--cp-line)', background: 'var(--cp-surface)' }}>
      <h3 className="cp-heading">{text.cardTitle}</h3>
      <ol className="mt-5 flex flex-col gap-5">
        <Step number={1} done={step1Done} active={activeStep === 1} title={text.step1Title} body={text.step1Body}>
          {activeStep === 1 && (
            <ButtonLink href={wizardHref1} variant="primary">
              {text.step1Action}
            </ButtonLink>
          )}
        </Step>
        <Step number={2} done={step2Done} active={activeStep === 2} title={text.step2Title} body={text.step2Body}>
          {activeStep === 2 && (
            <ButtonLink href={wizardHref3} variant="primary">
              {text.step2Action}
            </ButtonLink>
          )}
        </Step>
        <Step
          number={3}
          done={false}
          active={activeStep === 3}
          title={needsReview ? text.step3TitleSubmit : text.step3Title}
          body={needsReview ? text.step3BodySubmit : text.step3Body}
        >
          {activeStep === 3 && reviewNote && (
            <p className="cp-body mb-3" style={{ color: 'var(--cp-ink-2)' }}>
              <span style={{ color: 'var(--cp-error)', fontWeight: 600 }}>{text.reviewRejectedPrefix}</span>
              {' '}{reviewNote}
            </p>
          )}
          {activeStep === 3 && (
            <ButtonLink href={needsReview ? wizardHref4 : nextPublicationHref} variant="primary">
              {needsReview ? text.step3ActionSubmit : text.step3Action}
            </ButtonLink>
          )}
        </Step>
      </ol>
    </div>
  )
}

function Step({ number, done, active, title, body, children }: {
  number: number
  done: boolean
  active: boolean
  title: string
  body: string
  children?: ReactNode
}) {
  const muted = !done && !active
  return (
    <li className={`flex gap-4${muted ? ' opacity-40' : ''}`} aria-current={active ? 'step' : undefined}>
      <span
        aria-hidden="true"
        className="cp-subheading mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm leading-none"
        style={{
          background: done ? 'var(--cp-ok-bg)' : active ? 'var(--cp-ink)' : 'var(--cp-surface-2)',
          color: done ? 'var(--cp-ok)' : active ? 'var(--cp-surface)' : 'var(--cp-ink-2)',
          border: done ? '1px solid var(--cp-ok-line)' : active ? 'none' : '1px solid var(--cp-line)',
        }}
      >
        {done ? '✓' : number}
      </span>
      <div className="min-w-0 flex-1">
        <p className="cp-subheading">
          {title}
          <span className="sr-only">{' '}{done ? 'erledigt' : active ? 'aktiv' : 'offen'}</span>
        </p>
        {active && <p className="cp-body mt-1" style={{ color: 'var(--cp-ink-2)' }}>{body}</p>}
        {children && <div className="mt-3">{children}</div>}
      </div>
    </li>
  )
}
