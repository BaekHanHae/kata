import { useId, useRef, useState, type FormEvent } from 'react'
import { createCellArchive, InvalidCellArchiveError, type ImportFailure } from '../core/cell-archive'
import { importCellArchive, listDocuments, type DocumentRecord } from '../core/store'
import { Button } from './ui/button'

const labels = {
  en: {
    title: 'Cell data', download: 'Export cell', upload: 'Import into cell', file: 'Kata JSON file',
    exported: 'Cell exported.', working: 'Working…', imported: 'Added', failures: 'Failed',
    badFile: 'Choose a valid Kata cell JSON file.', invalid: 'This file is not a valid Kata cell archive.',
    io: 'Could not read the file or cell. Try again.', sync: 'Could not refresh the current cell. Check the connection and try again.',
    row: 'Document',
    reasons: {
      record: 'Invalid document ID, type, or timestamps.', duplicate: 'Duplicate ID in the file.',
      schema: 'Unsupported or missing type definition.', fields: 'Invalid document fields.',
      missing: 'The reference target is absent from the file.', dependency: 'The referenced document could not be added.',
      targetType: 'The reference target must be an estimate.', cycle: 'The document is in or depends on a reference cycle.',
      save: 'The document could not be saved.',
    },
  },
  ko: {
    title: '셀 데이터', download: '셀 내보내기', upload: '셀에 가져오기', file: '카타 JSON 파일',
    exported: '셀을 내보냈습니다.', working: '처리 중…', imported: '추가', failures: '실패',
    badFile: '카타 셀 JSON 파일을 선택하세요.', invalid: '올바른 카타 셀 파일 형식이 아닙니다.',
    io: '파일이나 셀을 읽지 못했습니다. 다시 시도하세요.', sync: '현재 셀을 새로 고치지 못했습니다. 연결을 확인한 뒤 다시 시도하세요.',
    row: '문서',
    reasons: {
      record: '문서 ID, 타입 또는 시각이 잘못되었습니다.', duplicate: '파일 안에 같은 ID가 여러 개 있습니다.',
      schema: '타입 정의가 없거나 지원되지 않습니다.', fields: '문서 칸의 값이 잘못되었습니다.',
      missing: '참조 대상이 파일 안에 없습니다.', dependency: '참조한 문서를 추가하지 못했습니다.',
      targetType: '근거 견적은 견적서여야 합니다.', cycle: '순환 참조가 있거나 순환 참조에 의존합니다.',
      save: '문서를 저장하지 못했습니다.',
    },
  },
  ja: {
    title: 'セルデータ', download: 'セルをエクスポート', upload: 'セルにインポート', file: 'Kata JSONファイル',
    exported: 'セルをエクスポートしました。', working: '処理中…', imported: '追加', failures: '失敗',
    badFile: 'KataのセルJSONファイルを選択してください。', invalid: 'Kataのセルファイル形式が正しくありません。',
    io: 'ファイルまたはセルを読み込めませんでした。再試行してください。', sync: 'セルを更新できませんでした。接続を確認して再試行してください。',
    row: '文書',
    reasons: {
      record: '文書ID、型、または日時が正しくありません。', duplicate: 'ファイル内のIDが重複しています。',
      schema: '型定義がないか、サポートされていません。', fields: '文書の項目に誤りがあります。',
      missing: '参照先がファイルに含まれていません。', dependency: '参照先の文書を追加できませんでした。',
      targetType: '参照先は見積書である必要があります。', cycle: '循環参照があるか、循環参照に依存しています。',
      save: '文書を保存できませんでした。',
    },
  },
} as const

type Notice = { status: 'working' | 'exported' | 'badFile' | 'invalid' | 'io' | 'sync' }
  | { status: 'imported'; count: number; verified: boolean; cloudVerified?: boolean; failures: ImportFailure[] }

export function CellTransfer({ locale, accountId, onPrepare, onImported, onRestore }: {
  locale: keyof typeof labels
  accountId?: string
  onPrepare: () => Promise<boolean>
  onImported: (records: DocumentRecord[]) => void
  onRestore: (text: string) => Promise<boolean | undefined>
}) {
  const t = labels[locale]
  const id = useId()
  const busy = useRef(false)
  const [notice, setNotice] = useState<Notice>()
  const active = notice?.status === 'working'

  async function transfer(action: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    setNotice({ status: 'working' })
    try {
      if (await onPrepare()) await action()
      else setNotice({ status: 'sync' })
    } catch (error) {
      setNotice({ status: error instanceof InvalidCellArchiveError ? 'invalid' : 'io' })
    } finally {
      busy.current = false
    }
  }

  const download = () => transfer(async () => {
    const data = createCellArchive(await listDocuments(accountId))
    const file = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' })
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = `kata-cell-${new Date().toISOString().slice(0, 10)}.json`
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setNotice({ status: 'exported' })
  })

  const upload = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const file = new FormData(form).get('cell-file')
    if (!(file instanceof File) || !file.name) {
      setNotice({ status: 'badFile' })
      return
    }
    void transfer(async () => {
      const text = await file.text()
      const { inserted, failures, verified } = await importCellArchive(text, accountId)
      const cloudVerified = verified ? await onRestore(text) : undefined
      form.reset()
      if (inserted.length || cloudVerified) onImported(inserted)
      setNotice({ status: 'imported', count: inserted.length, failures, verified, cloudVerified })
    })
  }

  return <section className="cell-transfer" aria-labelledby={id}>
    <h3 id={id}>{t.title}</h3>
    <Button type="button" variant="outline" onClick={() => void download()} disabled={active}>{t.download}</Button>
    <form onSubmit={upload}>
      <label htmlFor={id + '-file'}>{t.file}</label>
      <input id={id + '-file'} name="cell-file" type="file" accept=".json,application/json" required disabled={active} />
      <Button type="submit" disabled={active}>{t.upload}</Button>
    </form>
    <div role="status">
      {notice?.status === 'imported' ? <p>{t.imported} {notice.count} · {t.failures} {notice.failures.length} · {notice.verified
          ? { ko: '로컬 복원 대조 완료', en: 'Local restore verified', ja: 'ローカル復元を照合済み' }[locale]
          : { ko: '복원 불완전', en: 'Restore incomplete', ja: '復元未完了' }[locale]}
          {notice.cloudVerified === true && <> · {{ ko: '서버 복원 대조 완료', en: 'Server restore verified', ja: 'サーバー復元を照合済み' }[locale]}</>}
          {notice.cloudVerified === false && <> · {{ ko: '서버 복원 불완전', en: 'Server restore incomplete', ja: 'サーバー復元未完了' }[locale]}</>}</p>
        : notice && <p>{t[notice.status]}</p>}
    </div>
    {notice?.status === 'imported' && notice.failures.length > 0 && <ul className="archive-failures">
      {notice.failures.map(({ row, id, reason, details }) => <li key={row}>
        <strong>{t.row} {row}{id && ` · ${id}`}</strong>
        <p>{t.reasons[reason]} {details}</p>
      </li>)}
    </ul>}
  </section>
}
