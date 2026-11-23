import type { ReactNode } from 'react'
import type { useCellSync } from '../core/cell-sync'
import { Button } from './ui/button'

export const cellLabels = {
  en: {
    title: 'Personal cell', start: 'Start cloud sync', sync: 'Sync now',
    offer: (count: number) => count ? `Confirm to move ${count} local documents into your personal cell.` : 'Start cloud sync to use your documents on other devices.',
    working: 'Syncing…', failed: 'Sync unavailable. Local saves are kept. Try again when online.',
    report: (up: number, down: number, conflicts: number, rejected: number) =>
      `Uploaded ${up} · Downloaded ${down} · Conflicts ${conflicts} · Rejected ${rejected}`,
    serverWins: 'The cell version was kept for conflicting documents.',
    synced: 'Documents sync to your personal cell.',
  },
  ko: {
    title: '개인 셀', start: '클라우드 동기화 시작', sync: '지금 동기화',
    offer: (count: number) => count ? `확인하면 로컬 문서 ${count}개를 개인 셀로 이관합니다.` : '다른 기기에서도 문서를 사용하려면 동기화를 시작하세요.',
    working: '동기화 중…', failed: '동기화할 수 없습니다. 로컬에 저장된 문서는 연결이 복구되면 다시 동기화할 수 있습니다.',
    report: (up: number, down: number, conflicts: number, rejected: number) =>
      `업로드 ${up} · 다운로드 ${down} · 충돌 ${conflicts} · 거부 ${rejected}`,
    serverWins: '충돌한 문서는 셀의 버전을 유지했습니다.',
    synced: '문서는 개인 셀과 동기화됩니다.',
  },
  ja: {
    title: '個人セル', start: '同期を開始', sync: '今すぐ同期',
    offer: (count: number) => count ? `確認すると、この端末の文書 ${count} 件を個人セルに移行します。` : '他の端末でも文書を使うには同期を開始してください。',
    working: '同期中…', failed: '同期できません。端末には保存されています。接続後に再試行してください。',
    report: (up: number, down: number, conflicts: number, rejected: number) =>
      `アップロード ${up} · ダウンロード ${down} · 競合 ${conflicts} · 拒否 ${rejected}`,
    serverWins: '競合した文書はセルの版を保持しました。',
    synced: '文書は個人セルと同期されます。',
  },
}

export function CellSyncCard({ sync, locale, actions }: {
  sync: ReturnType<typeof useCellSync>
  locale: keyof typeof cellLabels
  actions?: ReactNode
}) {
  const { state } = sync
  const t = cellLabels[locale]
  const report = state.report
  return (
    <section className="cell-sync" aria-labelledby="cell-sync-title">
      <div>
        <h2 id="cell-sync-title">{t.title}</h2>
        {state.exists === false && <p>{t.offer(state.count ?? 0)}</p>}
        <p role="status">
          {state.busy ? t.working : state.failed ? t.failed : report
            ? t.report(report.inserted, report.downloaded, report.conflicts, report.rejected) : ''}
          {!state.busy && !state.failed && !!report?.conflicts && <> {t.serverWins}</>}
        </p>
      </div>
      <div className="cell-actions">
        {(state.exists !== undefined || state.failed) && (
          <Button type="button" variant="outline" disabled={state.busy}
            onClick={state.exists === false ? sync.start : sync.sync}>
            {state.exists === false ? t.start : t.sync}
          </Button>
        )}
        {actions}
      </div>
    </section>
  )
}
