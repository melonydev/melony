import { createContext, useContext } from "react"

/**
 * The chat's own text in another language, by its English text, e.g.
 * `{ "New chat": "Nouveau chat", "Hi, I’m {title}": "Bonjour, je suis {title}" }`.
 * Keep `{names}` as they are. Text that isn't listed stays in English.
 */
export type Translations = Readonly<Record<string, string>>

export const TranslationsContext = createContext<{ lang?: string; translations?: Translations }>({})

export function translate(translations: Translations | undefined, text: string, values: Record<string, string> = {}) {
  const found = translations && Object.hasOwn(translations, text) ? translations[text]! : text
  return found.replace(/\{(\w+)\}/g, (whole, name: string) => (Object.hasOwn(values, name) ? values[name]! : whole))
}

/** Translates text inside `<MelonyChat>`, for your own `headerActions` or widgets. */
export function useTranslate() {
  const { translations } = useContext(TranslationsContext)
  return (text: string, values?: Record<string, string>) => translate(translations, text, values)
}
