import { useCallback, useEffect, useRef, useState } from 'react'

const languages = { en: 'en-US', ko: 'ko-KR', ja: 'ja-JP' } as const
type Locale = keyof typeof languages
type SpeechError = 'denied' | 'unavailable' | 'error'
type Notice = SpeechError | 'browser'

declare global {
  interface Window {
    webkit?: { messageHandlers?: { kataSpeech?: { postMessage: (request: { language: string }) => void } } }
    KataAndroidSpeech?: { start: (language: string) => void }
    __kataSpeechResult?: (text: string) => void
    __kataSpeechError?: (code: SpeechError) => void
  }
}

const notices = {
  en: {
    browser: 'Use the app for voice input, or try keyboard dictation.',
    denied: 'Speech permission was denied.',
    unavailable: 'Speech recognition is unavailable.',
    error: 'Could not recognize speech. Try again.',
  },
  ko: {
    browser: '앱에서 음성 입력을 쓰거나 키보드 받아쓰기를 사용해 주세요.',
    denied: '음성 인식 권한이 거부됐습니다.',
    unavailable: '음성 인식을 사용할 수 없습니다.',
    error: '음성을 인식하지 못했습니다. 다시 시도해 주세요.',
  },
  ja: {
    browser: 'アプリの音声入力か、キーボードの音声入力をお使いください。',
    denied: '音声認識の権限が拒否されました。',
    unavailable: '音声認識を利用できません。',
    error: '音声を認識できませんでした。もう一度お試しください。',
  },
}

export function useComposerSpeech(locale: Locale, onResult: (text: string) => void) {
  const pending = useRef(false)
  const [listening, setListening] = useState(false)
  const [notice, setNotice] = useState<Notice>()
  const finish = useCallback(() => {
    if (!pending.current) return false
    pending.current = false
    setListening(false)
    return true
  }, [])

  useEffect(() => {
    const result = (text: string) => {
      if (!finish()) return
      if (typeof text === 'string' && text.trim()) onResult(text)
      else setNotice('error')
    }
    const error = (code: SpeechError) => {
      if (finish()) setNotice(code === 'denied' || code === 'unavailable' ? code : 'error')
    }
    window.__kataSpeechResult = result
    window.__kataSpeechError = error
    return () => {
      pending.current = false
      if (window.__kataSpeechResult === result) delete window.__kataSpeechResult
      if (window.__kataSpeechError === error) delete window.__kataSpeechError
    }
  }, [finish, onResult])

  function start() {
    if (pending.current) return
    const ios = window.webkit?.messageHandlers?.kataSpeech
    const android = window.KataAndroidSpeech
    const language = languages[locale]
    const invoke = typeof ios?.postMessage === 'function' ? () => ios.postMessage({ language })
      : typeof android?.start === 'function' ? () => android.start(language)
      : undefined

    if (!invoke) {
      setNotice('browser')
      return
    }
    pending.current = true
    setListening(true)
    setNotice(undefined)
    try {
      invoke()
    } catch {
      if (finish()) setNotice('error')
    }
  }

  return { start, listening, notice: notice ? notices[locale][notice] : '' }
}
