import { useId } from 'react'
import { Button } from '@/components/ui/button'

export const guideStateKey = 'kata-guide-state'
export const firstExample = '연습으로 회의록 정리 작업을 만들어줘. 담당은 나, 기한은 2026-11-28, 할일: 안건 모으기, 회의실 예약'
export const secondExample = '주간 보고서 정리 작업을 만들어줘. 기한은 2026-11-27, 할일: 자료 모으기, 표 정리'

export type Guide =
  | { step: 0 | 4 }
  | { step: 1 | 3; submission?: number }
  | { step: 2; recordId: string; sawData: boolean }

export const guideLabels = {
  ko: {
    title: '가이드', start: '시작하기', skip: '건너뛰기', insert: '예시 문장 넣기', finish: '마치기',
    steps: [
      '첫 문서를 같이 만들어 볼까요? 1분이면 됩니다.',
      '문장을 넣으면 칸이 채워집니다. 아래 문장을 그대로 보내 보세요.',
      '검사 통과. 이 문서의 데이터와 산문은 같은 문서의 두 얼굴입니다. 눌러서 바꿔 보세요.',
      '이번엔 일부러 한 칸을 비웠습니다. 모자란 칸은 이렇게 되묻습니다.',
      '완료. 문서는 이 기기에 저장됐고, 최근 문서에서 언제든 다시 열 수 있습니다.',
    ],
  },
  en: {
    title: 'Guide', start: 'Start', skip: 'Skip', insert: 'Insert example', finish: 'Finish',
    steps: [
      'Shall we make your first document together? It takes a minute.',
      'A sentence fills in the fields. Send the example below as written.',
      'Validation passed. Data and prose are two views of the same document. Click to switch between them.',
      'This time we left one field blank on purpose. Here is how KATA asks for what is missing.',
      'Done. Your documents are saved on this device. You can reopen them anytime from Recent.',
    ],
  },
  ja: {
    title: 'ガイド', start: '始める', skip: 'スキップ', insert: '例文を入力', finish: '終了',
    steps: [
      '最初の文書を一緒に作ってみませんか？ 1分でできます。',
      '文を入力すると項目が埋まります。下の例文をそのまま送ってみてください。',
      '検証を通過しました。データと文章は同じ文書の二つの表示です。押して切り替えてみてください。',
      '今回は項目を一つだけ空けました。不足している項目はこのように確認します。',
      '完了しました。文書はこの端末に保存され、最近の文書からいつでも開けます。',
    ],
  },
} as const

export function WorkOrderGuide({ step, t, onStart, onSkip, onInsert, onFinish }: {
  step: Guide['step']
  t: (typeof guideLabels)[keyof typeof guideLabels]
  onStart: () => void
  onSkip: () => void
  onInsert: (example: string) => void
  onFinish: () => void
}) {
  const titleId = useId()
  const example = step === 1 ? firstExample : step === 3 ? secondExample : undefined
  return (
    <section className="message assistant work-order-guide" aria-labelledby={titleId}>
      <header>
        <h2 id={titleId}>{t.title}</h2>
        {step > 0 && <div className="guide-progress">
          <progress max={4} value={step} aria-labelledby={titleId} />
          <span aria-hidden="true">{step}/4</span>
        </div>}
      </header>
      <p role="status">{t.steps[step]}</p>
      {example && <p lang="ko">{example}</p>}
      <div className="guide-actions">
        {step === 0 && <Button type="button" onClick={onStart}>{t.start}</Button>}
        {example && <Button type="button" onClick={() => onInsert(example)}>{t.insert}</Button>}
        {step === 4 && <Button type="button" onClick={onFinish}>{t.finish}</Button>}
        <Button type="button" variant="ghost" onClick={onSkip}>{t.skip}</Button>
      </div>
    </section>
  )
}
