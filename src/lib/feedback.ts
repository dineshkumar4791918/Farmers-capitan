/** Where "Send feedback" goes. One constant so it can change without touching the UI. */
export const FEEDBACK_EMAIL = 'dineshec2014@gmail.com'

export interface FeedbackContext {
  version: string
  farmLine: string
  language: string
  languageLabel: string
  deviceLabel: string
  userAgent: string
  writeLabel: string
}

/** The prefilled message: version and farm size first, then a place for the farmer's own words. */
export function feedbackBody(c: FeedbackContext): string {
  return [
    `Farmers Captain v${c.version}`,
    c.farmLine,
    `${c.languageLabel}: ${c.language}`,
    `${c.deviceLabel}: ${c.userAgent}`,
    '',
    c.writeLabel,
    '',
  ].join('\n')
}

export function mailtoUrl(subject: string, body: string, to: string = FEEDBACK_EMAIL): string {
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

/** No phone number: WhatsApp asks the farmer to pick a contact. */
export function whatsappUrl(subject: string, body: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`${subject}\n${body}`)}`
}
