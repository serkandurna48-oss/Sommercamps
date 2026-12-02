import Image from 'next/image'
import type { ClubAssets } from './clubAssets'

/** Only absolute https links leave the page; anything else hides the tile instead of a dead link. */
export function safeExternalHref(href: string | null | undefined): string | null {
  if (!href) return null
  try {
    const url = new URL(href)
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

/** mailto link to a plain single address; anything else (empty, spaces, extra mail headers) gives null. */
export function contactMailHref(email: string | null | undefined, subject: string): string | null {
  const address = email?.trim() ?? ''
  if (!/^[^\s@?&,;:<>"#%]+@[^\s@?&,;:<>"#%]+\.[^\s@?&,;:<>"#%]+$/.test(address)) return null
  return `mailto:${address}?subject=${encodeURIComponent(subject)}`
}

/**
 * Club extras below the trainings: a merch tile linking to the club's external shop and a tile for
 * the video area. The video tile is a "coming soon" note, or with a button text and a contact
 * address an e-mail link to be put on the list. Renders nothing when no tile is visible.
 */
export default function ClubExtras({ orgName, extras, contactEmail }: { orgName: string; extras?: ClubAssets['extras']; contactEmail?: string | null }) {
  const merchHref = safeExternalHref(extras?.merch?.href)
  const merch = merchHref ? extras?.merch : undefined
  const video = extras?.video
  const videoHref = video?.cta ? contactMailHref(contactEmail, video.mailSubject ?? video.title) : null
  const videoInner = video && (
    <>
      <span className={`extra-media${video.imageSrc ? ' has-photo' : ''}`} aria-hidden={video.imageSrc ? undefined : true}>
        {video.imageSrc && <Image src={video.imageSrc} alt={video.imageAlt ?? ''} unoptimized fill sizes="(min-width: 700px) 50vw, 100vw" style={{ objectFit: 'cover', objectPosition: video.imagePosition ?? 'center' }} />}
        <span className="extra-play" aria-hidden="true" />
      </span>
      <span className="extra-body">
        <span className="extra-label">{video.label ?? 'Video'}</span>
        <span className="extra-title">{video.title}</span>
        <span className="extra-text">{video.text}</span>
        {videoHref
          ? <span className="extra-cta">{video.cta}<span className="sr-only"> (öffnet Ihr E-Mail-Programm)</span></span>
          : <span className="extra-soon">Bald verfügbar</span>}
      </span>
    </>
  )
  if (!merch && !video) return null
  const heading = merch && video ? 'Shop und Videos' : merch ? 'Shop' : 'Videos'
  return (
    <section className="pad sec extras-sec" id="s-extras" aria-labelledby="extras-heading" data-section>
      <div className="sec-head">
        <div>
          <span className="sec-label">Mehr von {orgName}</span>
          <h2 className="d2" id="extras-heading">{heading}</h2>
        </div>
      </div>
      <ul className="extras-grid" data-cols={merch && video ? 2 : 1}>
        {merch && merchHref !== null && (
          <li>
            <a className="extra-tile extra-merch" href={merchHref} target="_blank" rel="noopener noreferrer">
              <span className={`extra-media${merch.imageSrc ? ' has-photo' : ''}`} aria-hidden={merch.imageSrc ? undefined : true}>
                {merch.imageSrc
                  ? <Image src={merch.imageSrc} alt={merch.imageAlt ?? ''} unoptimized fill sizes="(min-width: 700px) 50vw, 100vw" style={{ objectFit: 'cover', objectPosition: merch.imagePosition ?? 'center' }} />
                  : <span className="extra-mark">Merch</span>}
              </span>
              <span className="extra-body">
                <span className="extra-label">Merch</span>
                <span className="extra-title">{merch.title}</span>
                <span className="extra-text">{merch.text}</span>
                <span className="extra-cta">{merch.cta} <span aria-hidden="true">↗</span><span className="sr-only"> (öffnet in neuem Tab)</span></span>
              </span>
            </a>
          </li>
        )}
        {video && (
          <li>
            {videoHref
              ? <a className="extra-tile extra-video" href={videoHref}>{videoInner}</a>
              : <div className="extra-tile extra-video">{videoInner}</div>}
          </li>
        )}
      </ul>
    </section>
  )
}
