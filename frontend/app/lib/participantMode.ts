/**
 * Wer bucht im öffentlichen Ablauf: Eltern für ihr Kind (`guardian`, bisheriges Verhalten)
 * oder Teilnehmende selbst (`self`, z. B. Erwachsene beim Personal Trainer).
 * Eigenes Modul ohne Abhängigkeiten, damit Tests `saasApi` weiter gezielt mocken können.
 */
export type ParticipantMode = 'guardian' | 'self'

/** Fehlendes oder unbekanntes Feld zählt als `guardian`. */
export function participantModeOf(org: { participant_mode?: string | null } | null | undefined): ParticipantMode {
  return org?.participant_mode === 'self' ? 'self' : 'guardian'
}
