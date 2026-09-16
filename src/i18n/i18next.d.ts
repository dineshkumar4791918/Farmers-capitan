// Typed translation keys: `t('typo.key')` fails `tsc`. The English table is the
// source of truth; ta.ts is checked against its shape by the Translation type.
import 'i18next'
import type { en } from './en'

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation'
    resources: { translation: typeof en }
    returnNull: false
  }
}
