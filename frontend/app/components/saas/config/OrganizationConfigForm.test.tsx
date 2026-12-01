// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrganizationAdmin } from '../../../lib/saasAdminApi'
import OrganizationConfigForm from './OrganizationConfigForm'
import { updateOrganizationConfigAction, type ConfigActionState } from '../actions/configActions'

// Initial jsdom/React form work can exceed five seconds on the shared Windows runner.
vi.setConfig({ testTimeout: 15_000 })

vi.mock('../actions/configActions', () => ({
  updateOrganizationConfigAction: vi.fn(),
  setOrganizationPublishedAction: vi.fn(),
}))

const org: OrganizationAdmin = {
  id: 'review-org', slug: 'review', name: 'Review e. V.', legal_name: null, legal_address: null,
  contact_email: 'kontakt@review.example', contact_phone: null, contact_person_name: null,
  logo_url: null, primary_color: null, plan_status: 'pilot', theme: 'tradition', iban: null,
  intro_heading: null, intro_text: null, hero_image_url: null,
  trainer_image_url: null, trainer_text: null, terms_text: null, billing_notes: null,
  site_published: true, review_status: 'approved', review_note: null,
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  vi.mocked(updateOrganizationConfigAction).mockResolvedValue({ error: null, saved: true })
})
afterEach(async () => {
  await act(() => root.unmount())
  container.remove()
  vi.clearAllMocks()
})

async function render() {
  await act(() => root.render(<OrganizationConfigForm orgSlug="review" org={org} />))
}

function dataForm() {
  return container.querySelector<HTMLInputElement>('[name="name"]')!.closest('form')!
}

async function save() {
  await act(async () => {
    dataForm().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
}

it('replaces the earlier result with a pending note while the next save runs', async () => {
  await render()
  await save()
  expect(container.querySelector('[role="status"]')!.textContent).toBe('Gespeichert.')

  let release: (state: ConfigActionState) => void = () => {}
  vi.mocked(updateOrganizationConfigAction).mockImplementation(() => new Promise<ConfigActionState>(resolve => { release = resolve }))
  await save()
  expect(container.querySelector('[role="status"]')!.textContent).toBe('Wird gespeichert …')

  await act(async () => release({ error: null, saved: true }))
  expect(container.querySelector('[role="status"]')!.textContent).toBe('Gespeichert.')
})

it('clears a previous error instead of showing it next to a running save', async () => {
  vi.mocked(updateOrganizationConfigAction).mockResolvedValue({ error: 'Try again', saved: false })
  await render()
  await save()
  expect(container.querySelector('[role="alert"]')!.textContent).toBe('Try again')

  let release: (state: ConfigActionState) => void = () => {}
  vi.mocked(updateOrganizationConfigAction).mockImplementation(() => new Promise<ConfigActionState>(resolve => { release = resolve }))
  await save()
  expect(container.querySelector('[role="alert"]')).toBeNull()
  expect(container.querySelector('[role="status"]')!.textContent).toBe('Wird gespeichert …')

  await act(async () => release({ error: 'Try again', saved: false }))
  expect(container.querySelector('[role="alert"]')!.textContent).toBe('Try again')
})

it('keeps the typed value after a failed save instead of falling back to the stored name', async () => {
  vi.mocked(updateOrganizationConfigAction).mockResolvedValue({ error: 'Try again', saved: false })
  await render()
  const name = container.querySelector<HTMLInputElement>('[name="name"]')!
  name.value = 'Review und Freunde e. V.'
  await save()

  expect(container.querySelector('[role="alert"]')!.textContent).toBe('Try again')
  expect(container.querySelector<HTMLInputElement>('[name="name"]')!.value).toBe('Review und Freunde e. V.')
})

it('renders trainer_image_url and trainer_text fields with stored org values', async () => {
  const orgWithTrainer = {
    ...org,
    trainer_image_url: 'https://example.com/trainer.jpg',
    trainer_text: 'Unser Trainer hat 10 Jahre Erfahrung.',
  }
  await act(() => root.render(<OrganizationConfigForm orgSlug="review" org={orgWithTrainer} />))
  expect(container.querySelector('label[for="trainer_image_url"]')?.textContent).toBe('Trainer-Bild-URL')
  expect(container.querySelector<HTMLInputElement>('[name="trainer_image_url"]')!.value).toBe('https://example.com/trainer.jpg')
  expect(container.querySelector('label[for="trainer_text"]')?.textContent).toBe('Trainer-Text')
  expect(container.querySelector<HTMLTextAreaElement>('[name="trainer_text"]')!.value).toBe('Unser Trainer hat 10 Jahre Erfahrung.')
})

it('renders terms_text field with stored org value', async () => {
  const orgWithTerms = { ...org, terms_text: 'Unsere Stornobedingungen.' }
  await act(() => root.render(<OrganizationConfigForm orgSlug="review" org={orgWithTerms} />))
  const ta = container.querySelector<HTMLTextAreaElement>('[name="terms_text"]')!
  expect(ta).not.toBeNull()
  expect(ta.value).toBe('Unsere Stornobedingungen.')
})

it('keeps the submit button reachable and labelled while a save runs', async () => {
  let release: (state: ConfigActionState) => void = () => {}
  vi.mocked(updateOrganizationConfigAction).mockImplementation(() => new Promise<ConfigActionState>(resolve => { release = resolve }))
  await render()
  await save()
  const button = dataForm().querySelector<HTMLButtonElement>('button[type="submit"]')!
  expect(button.disabled).toBe(true)
  expect(button.textContent).toBe('Wird gespeichert …')

  await act(async () => release({ error: null, saved: true }))
  expect(button.disabled).toBe(false)
  expect(button.textContent).toBe('Speichern')
})


it('shows error under logo_url field when submitted with invalid URL', async () => {
  await render()
  const input = container.querySelector<HTMLInputElement>('[name="logo_url"]')!
  input.value = 'javascript:alert(1)'
  await save()

  const errorEl = container.querySelector('#logo_url-error')
  expect(errorEl).not.toBeNull()
  expect(errorEl!.textContent).toContain('https-Adresse')
})

it('never renders billing notes or the billing section, even with owner data', async () => {
  const ownerOrg = { ...org, billing_notes: 'Private contract terms' }
  await act(() => root.render(<OrganizationConfigForm orgSlug="review" org={ownerOrg} />))
  expect(container.querySelector('[name="billing_notes"]')).toBeNull()
  expect(container.textContent).not.toContain('Abrechnung')
  expect(container.textContent).not.toContain('Konditionen')
  expect(container.textContent).not.toContain('Private contract terms')
})

async function changeField(selector: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(selector)!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

it('retains edited extra fields after a failed save and sends them again on retry', async () => {
  const question = { key: 'hinweis', label: 'Hinweis', type: 'text' as const, options: null, other_label: null, required: true }
  const configured = { ...org, registration_questions: [question] }
  vi.mocked(updateOrganizationConfigAction).mockResolvedValueOnce({ error: 'Erneut versuchen', saved: false })
  await act(() => root.render(<OrganizationConfigForm orgSlug="review" org={configured} />))
  await changeField('[id$="-label"]', 'Zusätzlicher Hinweis')
  await save()
  expect(container.querySelector<HTMLInputElement>('[id$="-label"]')!.value).toBe('Zusätzlicher Hinweis')
  const submitted = vi.mocked(updateOrganizationConfigAction).mock.calls[0][2]
  expect(JSON.parse(String(submitted.get('registration_questions')))).toEqual([{ ...question, label: 'Zusätzlicher Hinweis' }])
  expect([...submitted.keys()].some(key => key.startsWith('extra-'))).toBe(false)
  await save()
  expect(vi.mocked(updateOrganizationConfigAction).mock.calls[1][2].get('registration_questions')).toBe(submitted.get('registration_questions'))
  const fresh = { ...configured, registration_questions: [{ ...question, label: 'Gespeicherter Hinweis' }] }
  await act(() => root.render(<OrganizationConfigForm orgSlug="review" org={fresh} />))
  expect(container.querySelector<HTMLInputElement>('[id$="-label"]')!.value).toBe('Gespeicherter Hinweis')
})

it('updates the shared preview from name, logo, picker and preview theme without saving', async () => {
  await render()
  await changeField('#name', 'Neuer Vereinsname')
  await changeField('#logo_url', '/clubs/demo/logo.png')
  await changeField('input[type="color"]', '#b8912b')
  const preview = container.querySelector<HTMLElement>('.brand-preview-tradition')!
  expect(preview.textContent).toContain('Neuer Vereinsname')
  expect(preview.querySelector('img')!.getAttribute('src')).toBe('/clubs/demo/logo.png')
  expect(container.querySelector<HTMLInputElement>('#primary_color')!.value).toBe('#b8912b')
  expect(preview.querySelector<HTMLElement>('.btn.primary')!.style.color).toBe('rgb(17, 17, 17)')
  for (const theme of ['akademie', 'kompakt']) {
    await act(() => {
      const select = container.querySelector<HTMLSelectElement>('#preview-theme')!
      select.value = theme
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.querySelector(`.brand-preview-${theme}`)).not.toBeNull()
  }
  expect(updateOrganizationConfigAction).not.toHaveBeenCalled()
  expect(new FormData(dataForm()).has('theme')).toBe(false)
  expect(container.textContent).toContain('Diese Auswahl wird nicht gespeichert')
})

it('shows the shared hex error and prevents saving an invalid color', async () => {
  await render()
  await changeField('#primary_color', 'invalid')
  await save()
  expect(container.querySelector('#primary_color-error')!.textContent).toContain('Ungültiger Hex-Code')
  expect(container.querySelector('#primary_color')!.getAttribute('aria-invalid')).toBe('true')
  expect(updateOrganizationConfigAction).not.toHaveBeenCalled()
})

it('keeps brand values after a failed save and refreshes them when saved props arrive', async () => {
  vi.mocked(updateOrganizationConfigAction).mockResolvedValue({ error: 'Try again', saved: false })
  await render()
  await changeField('#name', 'Neuer Vereinsname')
  await changeField('#logo_url', '/clubs/demo/logo.png')
  await changeField('#primary_color', '#cc0000')
  await save()
  expect(container.querySelector('.brand-preview-tradition')!.textContent).toContain('Neuer Vereinsname')
  expect(container.querySelector<HTMLInputElement>('#primary_color')!.value).toBe('#cc0000')
  const updated = { ...org, name: 'Gespeicherter Verein', primary_color: '#123456', theme: 'akademie' }
  await act(() => root.render(<OrganizationConfigForm orgSlug="review" org={updated} />))
  expect(container.querySelector('.brand-preview-akademie')!.textContent).toContain('Gespeicherter Verein')
  expect(container.querySelector<HTMLInputElement>('#primary_color')!.value).toBe('#123456')
})

describe('Wer bucht?', () => {
  const radios = () => [...container.querySelectorAll<HTMLInputElement>('input[type="radio"][name="participant_mode"]')]

  it('zeigt beide Optionen in einer beschrifteten Gruppe, ohne Feld: Eltern buchen', async () => {
    await render()
    const group = container.querySelector('fieldset[data-participant-mode]')!
    expect(group.querySelector('legend')?.textContent).toBe('Wer bucht?')
    expect(radios().map(radio => radio.value)).toEqual(['guardian', 'self'])
    for (const radio of radios()) expect(container.querySelector(`label[for="${radio.id}"]`)).not.toBeNull()
    expect(group.textContent).toContain('Eltern buchen für ihr Kind')
    expect(group.textContent).toContain('Teilnehmer buchen selbst (Erwachsene)')
    expect(radios().find(radio => radio.checked)?.value).toBe('guardian')
  })

  it('Option self trägt den Hinweis, dass dann nur Volljährige buchen können', async () => {
    await render()
    const self = radios().find(radio => radio.value === 'self')!
    const hintId = self.getAttribute('aria-describedby')
    expect(hintId).toBeTruthy()
    expect(document.getElementById(hintId!)?.textContent)
      .toBe('Dann können nur Volljährige buchen. Anmeldungen für Kinder sind nicht mehr möglich.')
    expect(radios().find(radio => radio.value === 'guardian')!.getAttribute('aria-describedby')).toBeNull()
  })

  it('zeigt den gespeicherten Modus und sendet den gewählten Wert beim Speichern', async () => {
    await act(() => root.render(<OrganizationConfigForm orgSlug="review" org={{ ...org, participant_mode: 'self' }} />))
    expect(radios().find(radio => radio.checked)?.value).toBe('self')
    await act(async () => radios()[0].click())
    await save()
    const data = vi.mocked(updateOrganizationConfigAction).mock.calls[0][2] as FormData
    expect(data.get('participant_mode')).toBe('guardian')
  })
})

describe('Eigene Website', () => {
  const input = () => container.querySelector<HTMLInputElement>('input[name="website_url"]')!

  it('zeigt das optionale Feld mit Hinweis und dem gespeicherten Wert', async () => {
    await act(() => root.render(<OrganizationConfigForm orgSlug="review" org={{ ...org, website_url: 'https://coach.example.com' }} />))
    expect(input().value).toBe('https://coach.example.com')
    expect(container.querySelector(`label[for="${input().id}"]`)?.textContent).toContain('Eigene Website (optional)')
    expect(container.textContent).toContain('Vollständige Adresse mit https://')
  })

  it('ist ohne gespeicherte Website leer und sendet den eingetragenen Wert', async () => {
    await render()
    expect(input().value).toBe('')
    await changeField('input[name="website_url"]', 'https://coach.example.com')
    await save()
    const data = vi.mocked(updateOrganizationConfigAction).mock.calls[0][2] as FormData
    expect(data.get('website_url')).toBe('https://coach.example.com')
  })

  it('zeigt einen Feldfehler und speichert nicht bei einer Adresse ohne https://', async () => {
    await render()
    await changeField('input[name="website_url"]', 'coach.example.com')
    await save()
    expect(updateOrganizationConfigAction).not.toHaveBeenCalled()
    expect(input().getAttribute('aria-invalid')).toBe('true')
    expect(container.textContent).toContain('Bitte die vollständige Adresse mit https:// eintragen.')
  })
})
