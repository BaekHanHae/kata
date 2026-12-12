import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, CircleCheck, MessageCircleQuestion, Pause, Play } from 'lucide-react'
import { Tabs } from 'radix-ui'
import { ruleBasedCodec } from '../../src/core/codec'
import { validate, workOrderSchema, type Candidates } from '../../src/core/validator'
import { firstExample, secondExample } from '../../src/core/work-order-examples'
import { cellTables, workflows, faq, fieldLabels, labels, locales, plans, roadmap, text, type Locale } from './copy'
import { articles, docPath, groups, tradeFieldLabels } from './docs'
import { examples, tradeClient, tradeDocuments, tradeItems, tradeName, tradeSource, tradeTotal } from './showcase'
import explainerPoster from './assets/explainer-fields.png?url'
import explainerVideo from './assets/kata-explainer.mp4?url'
import typeVideo from './assets/kata-type.mp4?url'
import typePoster from './assets/kata-type.png?url'
import manageVideo from './assets/kata-manage.mp4?url'
import managePoster from './assets/kata-manage.png?url'
import useVideo from './assets/kata-use.mp4?url'
import usePoster from './assets/kata-use.png?url'
import connectVideo from './assets/kata-connect.mp4?url'
import connectPoster from './assets/kata-connect.png?url'

const appUrl = 'https://kata-13u.pages.dev'
type Theme = 'system' | 'light' | 'dark'
type Translator = (copy: Parameters<typeof text>[1]) => string

export const paths = ['/', '/pricing', ...articles.map(article => docPath(article.slug))]
export function metadata(path: string, locale: Locale) {
  const article = articles.find(item => docPath(item.slug) === path)
  const title = article ? text(locale, article.title) : text(locale, path === '/pricing' ? labels.pricing : labels.title)
  return {
    title: `${title} | Kata`,
    description: article ? text(locale, article.paragraphs[0]) : text(locale, path === '/pricing' ? labels.recipient : labels.subtitle),
  }
}

function StoredFields({ fields, t }: { fields: Candidates; t: Translator }) {
  return <dl className="field-list">
    {Object.entries(fields).map(([key, value]) => <div key={key}>
      <dt>{fieldLabels[key] ? t(fieldLabels[key]) : key}</dt>
      <dd>{Array.isArray(value) ? value.join(' · ') : String(value)}</dd>
    </div>)}
  </dl>
}

const demoExamples = [
  [labels.complete, firstExample],
  [labels.reordered, '할일: 원고 검토, 표 확인; 담당은 나; 기한은 2026-11-29; 제목: 안내문 교정'],
  [labels.missing, secondExample],
] as const

function Demo({ t }: { t: Translator }) {
  const [input, setInput] = useState('')
  const [ready, setReady] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [playing, setPlaying] = useState(true)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [fields, setFields] = useState<Candidates>()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const issues = fields ? validate(workOrderSchema.fields, fields) : []
  const unavailableRef = typeof fields?.참조문서 === 'string' && !!fields.참조문서.trim()
    && !issues.some(issue => issue.field.name === '참조문서')
  const needsClarification = issues.length > 0 || unavailableRef

  function check(text: string) {
    return ruleBasedCodec.extract(text.trim(), new Date().getFullYear())
  }

  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => {
      if (preference.matches) clearTimeout(timer.current)
      setReducedMotion(preference.matches)
    }
    update()
    setReady(true)
    preference.addEventListener('change', update)
    return () => preference.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (!ready || !playing) return
    const complete = demoExamples[0][1]
    const missing = demoExamples[2][1]
    if (reducedMotion) {
      setInput(complete)
      setFields(check(complete))
      return
    }

    const later = (task: () => void, delay: number) => {
      timer.current = setTimeout(task, delay)
    }
    function type(text: string, prefix: string, done: () => void) {
      const characters = Array.from(text)
      let length = 0
      const step = () => {
        length += 1
        setInput(prefix + characters.slice(0, length).join(''))
        if (length < characters.length) later(step, 54)
        else done()
      }
      later(step, 54)
    }
    const begin = () => {
      setInput('')
      setFields(undefined)
      later(() => type(complete, '', () => {
        setFields(check(complete))
        later(() => {
          setInput('')
          setFields(undefined)
          type(missing, '', () => {
            setFields(check(missing))
            later(() => {
              const answer = '\n담당은 나'
              type(answer, missing, () => {
                setFields(check(missing + answer))
                later(begin, 3800)
              })
            }, 2700)
          })
        }, 4100)
      }), 600)
    }
    begin()
    return () => clearTimeout(timer.current)
  }, [ready, playing, reducedMotion])

  function stop() {
    clearTimeout(timer.current)
    setPlaying(false)
  }

  function takeControl(target: EventTarget) {
    if (!(target instanceof Element) || !target.closest('[data-demo-playback]')) stop()
  }

  function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    stop()
    setFields(check(input))
  }

  function insert(example: string) {
    stop()
    setInput(example)
    setFields(undefined)
    inputRef.current?.focus()
  }

  const automatic = ready && playing && !reducedMotion
  return <div className="demo panel" onPointerDownCapture={event => takeControl(event.target)}
    onClickCapture={event => takeControl(event.target)}>
    <div className="demo-header">
      <h2>{t(labels.demo)}</h2>
      {ready && !reducedMotion && <button type="button" className="button outline" data-demo-playback
        aria-label={t(automatic ? labels.pauseDemo : labels.playDemo)}
        onClick={() => automatic ? stop() : setPlaying(true)}>
        {automatic ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
      </button>}
    </div>
    <form action="/" method="post" onSubmit={run}>
      <fieldset disabled={!ready}>
        <label htmlFor="work-order">{t(labels.input)}</label>
        <textarea id="work-order" name="work-order" ref={inputRef} required rows={2}
          aria-describedby="demo-hint" lang="ko" value={input}
          onChange={event => { stop(); setInput(event.target.value); setFields(undefined) }}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }} />
        <div className="actions demo-examples">
          {demoExamples.map(([label, example]) => <button type="button" className="button outline"
            key={example} onClick={() => insert(example)}>{t(label)}</button>)}
        </div>
        <div className="demo-controls">
          <button type="submit" className="button primary">{t(labels.check)}</button>
          <p id="demo-hint" className="muted small">{t(labels.hint)}</p>
        </div>
      </fieldset>
    </form>
    <div className="demo-result" tabIndex={fields ? 0 : undefined} role="status"
      aria-live={automatic ? 'off' : 'polite'} aria-atomic="true">
      {fields && <div className="result">
        <p className={needsClarification ? 'status ask' : 'status pass'}>
          {needsClarification ? <MessageCircleQuestion aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
          {t(needsClarification ? labels.ask : labels.pass)}
        </p>
        {needsClarification && <ul className="issues">
          {issues.map(({ field, code }) => <li key={field.name}>
            <strong>{t(fieldLabels[field.name])}</strong> — {t(code === 'required' ? labels.required : labels.invalid)}
          </li>)}
          {unavailableRef && <li><strong>{t(fieldLabels.참조문서)}</strong> — {t(labels.ref)}</li>}
        </ul>}
        <StoredFields fields={fields} t={t} />
      </div>}
    </div>
    <div className="demo-footer">
      <p className="muted small">{t(labels.privacy)}</p>
      <a className="inline-link" href={appUrl}>{t(labels.continue)} <ArrowRight aria-hidden="true" /></a>
    </div>
  </div>
}

const yen = new Intl.NumberFormat('en-JP', { style: 'currency', currency: 'JPY', maximumFractionDigits: 0 })

function TradeShowcase({ t, dataView }: { t: Translator; dataView: boolean }) {
  return <>
    <p className="small muted">{t(labels.fictionalTrade)} <a href={tradeSource}>{t(labels.exampleSource)}</a></p>
    <div className="grid gap-4 md:grid-cols-2">
      {tradeDocuments.map(entry => <article key={entry.id} id={entry.id} className="panel">
        <h3>{t(entry.type)}</h3>
        <p>{t(tradeName)} · {t(entry.state)}</p>
        <dl className={dataView ? 'field-list' : undefined}>
          <div><dt>{t(labels.client)}</dt><dd>{t(tradeClient)}</dd></div>
          {entry.dates.map(([label, date]) => <div key={date}><dt>{t(label)}</dt><dd><time dateTime={date}>{date}</time></dd></div>)}
          {entry.source && <div><dt>{t(labels.sourceEstimate)}</dt><dd><a href={`#${entry.source}`}>
            {dataView ? `doc:${entry.source}` : t(tradeDocuments[0].type)}
          </a></dd></div>}
          {dataView && tradeItems.map(item => <div key={t(item.name)}>
            <dt>{t(item.name)}</dt><dd>{item.quantity} × {yen.format(item.price)} = {yen.format(item.quantity * item.price)}</dd>
          </div>)}
          <div><dt>{t(labels.total)}</dt><dd>{yen.format(tradeTotal)}</dd></div>
        </dl>
        {!dataView && <ul>{tradeItems.map(item => <li key={t(item.name)}>
          {t(item.name)} · {item.quantity} × {yen.format(item.price)}
        </li>)}</ul>}
      </article>)}
    </div>
  </>
}

function Showcase({ t }: { t: Translator }) {
  const [dataView, setDataView] = useState(false)
  return <section className="section wrap">
    <h2>{t(labels.showcase)}</h2>
    <Tabs.Root defaultValue="0" data-slot="tabs">
      <Tabs.List className="tabs" data-slot="tabs-list" aria-label={t(labels.showcase)}>
        {examples.map((item, index) => <Tabs.Trigger className="tab" key={t(item.name)}
          data-slot="tabs-trigger" value={String(index)}>{t(item.name)}</Tabs.Trigger>)}
      </Tabs.List>
      {examples.map((item, index) => <Tabs.Content key={index} value={String(index)} className="panel document" data-slot="tabs-content">
        <div className="document-top">
          <span className="muted small">{t(labels.sample)}</span>
          <div className="actions">
            <button type="button" className="tab" aria-pressed={!dataView} onClick={() => setDataView(false)}>{t(labels.docView)}</button>
            <button type="button" className="tab" aria-pressed={dataView} onClick={() => setDataView(true)}>{t(labels.dataView)}</button>
          </div>
        </div>
        {'title' in item && item.title && item.fields && item.document ? <>
          <h3>{t(item.title)}</h3>
          {!dataView && <p>{t(item.document)}</p>}
          <dl className={dataView ? 'field-list' : 'field-list readable-fields'}>{item.fields.map(([key, value], fieldIndex) =>
            <div key={t(key)} className={index === 2 && fieldIndex === 1 ? 'approval-decision' : undefined}><dt>{t(key)}</dt><dd>{t(value)}</dd></div>)}</dl>
        </> : <TradeShowcase t={t} dataView={dataView} />}
      </Tabs.Content>)}
    </Tabs.Root>
  </section>
}

function PlanCards({ t }: { t: Translator }) {
  return <div className="plans">{plans.map(plan => <div className="panel plan" key={t(plan.name)}>
    <h3>{t(plan.name)}</h3><p>{t(plan.body)}</p>
    <ul>{plan.features.map(feature => <li key={t(feature)}>{t(feature)}</li>)}</ul>
    <a className="button primary" href={appUrl}>{t(labels.app)}</a>
  </div>)}</div>
}

const workflowMedia = {
  type: [typeVideo, typePoster], manage: [manageVideo, managePoster],
  use: [useVideo, usePoster], connect: [connectVideo, connectPoster],
} as const

function WorkflowSections({ t }: { t: Translator }) {
  return <>
    {workflows.map(workflow => {
      const [video, poster] = workflowMedia[workflow.id]
      const id = 'workflow-' + workflow.id
      return <section className="section wrap workflow" key={id} aria-labelledby={id}>
        <div className="workflow-copy">
          <h2 id={id}>{t(workflow.title)}</h2>
          <p id={id + '-summary'}>{t(workflow.summary)}</p>
          <p>{t(workflow.note)}</p>
          <a className="inline-link" href={docPath(workflow.guide)}>{t(labels.readDocs)} <ArrowRight aria-hidden="true" /></a>
        </div>
        <video controls playsInline preload="none" {...{ loading: 'lazy' }} src={video} poster={poster} width={1920} height={1080}
          aria-labelledby={id} aria-describedby={id + '-summary'} />
      </section>
    })}
    <section className="section band" aria-labelledby="cell-tables-title">
      <div className="wrap">
        <h2 id="cell-tables-title">{t(cellTables.title)}</h2>
        <p>{t(cellTables.body)}</p>
        <div className="cell-tables">
          {cellTables.examples.map(table => <table key={t(table.name)}>
            <caption>{t(table.name)}</caption>
            <thead><tr>{table.columns.map(column => <th scope="col" key={t(column)}>{t(column)}</th>)}</tr></thead>
            <tbody>{table.rows.map(([title, ...cells]) => <tr key={t(title)}>
              <th scope="row">{t(title)}</th>{cells.map(cell => <td key={t(cell)}>{t(cell)}</td>)}
            </tr>)}</tbody>
          </table>)}
        </div>
        <p className="muted small">{t(cellTables.storage)}</p>
      </div>
    </section>
  </>
}

function Landing({ t }: { t: Translator }) {
  return <>
    <section className="wrap hero">
      <div className="hero-copy">
        <h1>{t(labels.title)}</h1><p className="intro">{t(labels.subtitle)}</p>
        <div className="actions hero-actions">
          <a className="button primary" href={appUrl}>{t(labels.app)}</a>
          <a className="button outline" href="/docs">{t(labels.readDocs)}</a>
        </div>
      </div>
      <Demo t={t} />
    </section>
    <Showcase t={t} />
    <section className="section wrap explainer-video" aria-labelledby="explainer-title">
      <div className="explainer-heading">
        <h2 id="explainer-title">{t(labels.explainerTitle)}</h2>
        <time dateTime="PT37S" className="muted small">0:37</time>
      </div>
      <p id="explainer-description">{t(labels.explainerDescription)}</p>
      <video controls playsInline preload="none" src={explainerVideo} poster={explainerPoster}
        width={1920} height={1080} aria-labelledby="explainer-title" aria-describedby="explainer-description" />
    </section>
    <WorkflowSections t={t} />
    <section className="section band">
      <div className="wrap"><h2>{t(labels.rules)}</h2>
        <ul className="checks">{[labels.ruleOne, labels.ruleTwo, labels.ruleThree].map(rule =>
          <li key={t(rule)}><CircleCheck aria-hidden="true" />{t(rule)}</li>)}</ul>
      </div>
    </section>
    <section className="section wrap explainer"><h2>{t(labels.local)}</h2><p>{t(labels.localBody)}</p></section>
    <section className="section band"><div className="wrap explainer"><h2>{t(labels.agent)}</h2><p>{t(labels.agentBody)}</p></div></section>
    <section className="section wrap" aria-labelledby="roadmap-title">
      <h2 id="roadmap-title">{t(roadmap.title)}</h2>
      <p>{t(roadmap.body)}</p>
      <div className="plans">{roadmap.items.map(item => <div className="panel plan" key={t(item.name)}>
        <h3>{t(item.name)}</h3>
        <p className="muted small">{t(item.status)}</p>
        <p>{t(item.body)}</p>
      </div>)}</div>
    </section>
    <section className="section wrap">
      <h2>{t(labels.pricing)}</h2>
      <ul className="summary-plans">{plans.map(plan => <li key={t(plan.name)}>{t(plan.name)}</li>)}</ul>
      <p>{t(labels.recipient)}</p>
      <a className="inline-link" href="/pricing">{t(labels.pricing)} <ArrowRight aria-hidden="true" /></a>
    </section>
    <section className="section band">
      <div className="wrap"><h2>{t(labels.faq)}</h2>
        <div className="faq">{faq.map(([question, answer]) => <details key={t(question)}>
          <summary>{t(question)}</summary><p>{t(answer)}</p>
        </details>)}</div>
      </div>
    </section>
    <section className="section final">
      <div className="wrap final-inner"><h2>{t(labels.final)}</h2><a className="button primary" href={appUrl}>{t(labels.app)}</a></div>
    </section>
  </>
}

function DocsLinks({ t, path }: { t: Translator; path: string }) {
  return <nav aria-label={t(labels.contents)}>{groups.map((group, index) => <div className="doc-group" key={index}>
    {group.label && <p>{t(group.label)}</p>}
    <ul>{group.articles.map(article => {
      const href = docPath(article.slug)
      return <li key={href}><a href={href} aria-current={href === path ? 'page' : undefined}>{t(article.title)}</a></li>
    })}</ul>
  </div>)}</nav>
}

function Docs({ t, path }: { t: Translator; path: string }) {
  const index = articles.findIndex(item => docPath(item.slug) === path)
  const article = articles[index]
  if (!article) return null
  const previous = articles[index - 1]
  const next = articles[index + 1]
  return <div className="wrap docs-layout">
    <aside>
      <div className="desktop-tree"><DocsLinks t={t} path={path} /></div>
      <details className="mobile-tree panel"><summary>{t(labels.contents)}</summary><DocsLinks t={t} path={path} /></details>
    </aside>
    <article className="doc-body">
      <h1>{t(article.title)}</h1>
      {article.paragraphs.map(paragraph => <p key={t(paragraph)}>{t(paragraph)}</p>)}
      {article.steps && <ol>{article.steps.map(step => <li key={t(step)}>{t(step)}</li>)}</ol>}
      {article.typeGuide && <>
        <h2>{t(labels.requiredFields)}</h2>
        <ul>{article.typeGuide.schema.fields.filter(field => field.required).map(field =>
          <li key={field.name}>{t(tradeFieldLabels[field.name] ?? fieldLabels[field.name])}</li>)}</ul>
        <h2>{t(labels.exampleInput)}</h2>
        <div className="panel guide-example" lang="ko"><p>{article.typeGuide.example}</p></div>
        <h2>{t(labels.pitfalls)}</h2>
        {article.typeGuide.pitfalls.map(paragraph => <p key={t(paragraph)}>{t(paragraph)}</p>)}
      </>}
      {!article.slug && <div className="panel guide-example" lang="ko">
        <p>{firstExample}</p>
        {!article.slug && <p>{secondExample}</p>}
      </div>}
      {!article.slug && <a className="button primary" href={appUrl}>{t(labels.app)}</a>}
      <nav className="doc-pagination" aria-label={t(labels.docNavigation)}>
        {previous && <a href={docPath(previous.slug)} rel="prev"><span>{t(labels.previousDoc)}</span>{t(previous.title)}</a>}
        {next && <a href={docPath(next.slug)} rel="next"><span>{t(labels.nextDoc)}</span>{t(next.title)}</a>}
      </nav>
    </article>
  </div>
}

function Preferences({ t, locale, theme, setLocale, setTheme }: {
  t: Translator; locale: Locale; theme: Theme; setLocale: (value: Locale) => void; setTheme: (value: Theme) => void
}) {
  return <div className="preferences">
    <label><span>{t(labels.language)}</span><select value={locale} onChange={event => setLocale(event.target.value as Locale)}>
      <option value="en" lang="en">EN</option><option value="ko" lang="ko">한국어</option><option value="ja" lang="ja">日本語</option>
    </select></label>
    <label><span>{t(labels.theme)}</span><select value={theme} onChange={event => setTheme(event.target.value as Theme)}>
      <option value="system">{t(labels.system)}</option><option value="light">{t(labels.light)}</option><option value="dark">{t(labels.dark)}</option>
    </select></label>
  </div>
}

export function App({ path }: { path: string }) {
  const [locale, setLocale] = useState<Locale>('en')
  const [theme, setTheme] = useState<Theme>('system')
  const t: Translator = copy => text(locale, copy)

  useEffect(() => {
    try {
      const language = localStorage.getItem('kata-home-language')
      const scheme = localStorage.getItem('kata-home-theme')
      if (locales.includes(language as Locale)) setLocale(language as Locale)
      if (scheme === 'dark' || scheme === 'light') setTheme(scheme)
    } catch {}
  }, [])

  useEffect(() => {
    const meta = metadata(path, locale)
    document.documentElement.lang = locale
    document.title = meta.title
    document.querySelector('meta[name="description"]')?.setAttribute('content', meta.description)
  }, [path, locale])

  function updatePreference(key: string, value: string) {
    try { localStorage.setItem(key, value) } catch {}
  }

  function changeTheme(value: Theme) {
    setTheme(value)
    document.documentElement.dataset.theme = value
    updatePreference('kata-home-theme', value)
  }

  const docs = path.startsWith('/docs')
  const nav = (current: boolean) => <>
    <a href="/docs" aria-current={current && docs ? 'page' : undefined}>{t(labels.docs)}</a>
    <a href="/pricing" aria-current={current && path === '/pricing' ? 'page' : undefined}>{t(labels.pricing)}</a>
    <a href={appUrl}>{t(labels.app)}</a>
  </>

  return <div className="site">
    <header className="site-header">
      <div className="wrap header-inner">
        <a className="wordmark" href="/" lang="en"><strong>KATA</strong><span>CONCISE. FAST. ACCURATE.</span></a>
        <nav aria-label="Kata">{nav(true)}</nav>
        <Preferences t={t} locale={locale} theme={theme} setTheme={changeTheme} setLocale={value => {
          setLocale(value)
          updatePreference('kata-home-language', value)
        }} />
      </div>
    </header>
    <main>
      {docs ? <Docs t={t} path={path} /> : path === '/pricing' ?
        <section className="wrap pricing-page"><h1>{t(labels.pricing)}</h1><PlanCards t={t} /></section> : <Landing t={t} />}
    </main>
    <footer><div className="wrap footer-inner"><strong>KATA</strong><nav aria-label={t(labels.contents)}>{nav(false)}</nav></div></footer>
  </div>
}
