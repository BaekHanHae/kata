import { useEffect, useRef, useState } from 'react'

type LocalSpeech = EventTarget & {
  lang: string
  processLocally: boolean
  start(): void
  abort(): void
}
type SpeechConstructor = {
  new (): LocalSpeech
  available(options: { langs: string[]; processLocally: true }): Promise<string>
  install(options: { langs: string[]; processLocally: true }): Promise<boolean>
}

export function useBoardVoice(active: boolean, language: string, onText: (value: string) => void) {
  const recognition = useRef<LocalSpeech>(null)
  const waiting = useRef<symbol | undefined>(undefined)
  const onCurrentText = useRef(onText)
  const [listening, setListening] = useState(false)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => { onCurrentText.current = onText }, [onText])

  useEffect(() => {
    setListening(false)
    return () => {
      waiting.current = undefined
      const session = recognition.current
      recognition.current = null
      session?.abort()
    }
  }, [active, language])

  async function listen() {
    if (recognition.current) {
      recognition.current.abort()
      return
    }
    if (!active || waiting.current) return
    setUnavailable(false)
    const browser = window as Window & { SpeechRecognition?: SpeechConstructor; webkitSpeechRecognition?: SpeechConstructor }
    const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
    if (!Speech?.available || !Speech.install) { setUnavailable(true); return }
    const request = Symbol()
    waiting.current = request
    setListening(true)
    try {
      const options = { langs: [language], processLocally: true as const }
      const status = await Speech.available(options)
      const ready = status === 'available' || (status === 'downloadable' && waiting.current === request && await Speech.install(options))
      if (waiting.current !== request) return
      if (!ready) throw new Error('Local speech recognition unavailable')
      const session = new Speech()
      if (!('processLocally' in session)) throw new Error('Local speech recognition unavailable')
      recognition.current = session
      session.processLocally = true
      session.lang = language
      session.addEventListener('result', event => {
        if (recognition.current !== session) return
        const result = (event as Event & { results: { [index: number]: { [index: number]: { transcript: string } } } }).results[0]?.[0]
        if (result?.transcript.trim()) onCurrentText.current(result.transcript)
      }, { once: true })
      session.addEventListener('error', event => {
        if (recognition.current === session && (event as Event & { error?: string }).error !== 'aborted') setUnavailable(true)
      }, { once: true })
      session.addEventListener('end', () => {
        if (recognition.current !== session) return
        recognition.current = null
        setListening(false)
      }, { once: true })
      session.start()
    } catch {
      if (waiting.current !== request) return
      recognition.current = null
      setUnavailable(true)
      setListening(false)
    } finally {
      if (waiting.current === request) waiting.current = undefined
    }
  }

  return { listening, unavailable, listen }
}
