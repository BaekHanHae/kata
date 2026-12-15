# SHEET-POS-TEMPLATE-1 · isolated trial

Run `node scripts/convert-pos.mjs` from Kata with the original template.json, sample.json and README.md under ~/dev/kata-templates/pos. Run `npm test` and `npm run build`. Regeneration produced identical bytes. Pack pos@1.0.0 is a draft. The four public URLs and checkedAt date come from the README survey. No independent source verification was performed.

## Mapping and losses

10 revision-1 definitions, 108 → 116 fields, 18 → 26 references, 16 lookups. All 17 single-target references remain, including receipt and line self-links. Select options become status choices. Address, reason and notes use text, other source text uses word. Numbers, dates and required flags carry over. No engine changes for this trial.

| Area | Effect and decision |
| --- | --- |
| 활동기록.대상문서 | Nine optional refs preserve all destinations. Multiple selections are possible. True polymorphism needs pack, selector and validation changes (medium). |
| Reference scope | The pack checks target types and examples. Applied definitions omit refTargets. The form offers unrelated documents and generic refs check existence. Enforcing type constraints needs persisted metadata, picker and server checks (medium). |
| appendOnly | Activity rows can be revised. Enforce at every write path before relying on an audit log (high). |
| autoRecordOnStateChange | No automatic events. Atomic event creation and retry deduplication are needed (high). |
| defaultVisible | Activity is not hidden by default. Add visibility preferences if needed (low). |
| duplicateCriteria | No uniqueness checks for 매장코드, 계산대코드+매장, 사원번호, 상품코드, 계산대+개시일시, 영수증번호+매장, 영수증+행번호, 영수증+순서. Concurrent writes and revisions need transactional uniqueness checks (high). |
| Time | 개시일시, 마감일시, 거래일시, 결제일시, 발생일시 and activity 일시 are date-only. Samples already contain dates only. Same-day shift identity and ordering are unsafe. Decide timezone and precision before adding datetime storage, input and search (medium). |
| Accounting | No quantity, tax, discount, rounding, line/receipt total, split payment, change or drawer reconciliation enforcement. Define precision and cross-document checks including how opening cash is counted once (high). |
| Business controls | Completed sale and snapshot immutability, refund signs, caps, repeat refunds, approval roles and shift consistency remain manual. Enforcing them needs lifecycle and authorization checks (high). |

## Evidence

The converter expects one synthetic row per business type. Receipt and cash movement lacked required 계산대근무. Both were linked to the sole example shift. Other sample references were resolved from source codes. No activity sample was supplied.

Node SQLite in memory with a D1 test adapter and isolated fake IndexedDB. Parsing and inspection passed. Preview made zero writes. Apply returned applied, retry already-applied. One pack and ten definitions existed before explicit sample creation. Nine documents saved and synced in template order. React server rendering exposed reference options. All 16 lookup results matched source values or empty optional refs. A confirmed product revision changed the displayed line lookup and local search result while preserving 상품명기록. No browser interaction, remote D1 or production test. Refunds, closing and audit workflows were outside the sample.

Full suite passed 92/92. Build passed with a chunk-size warning. Before operational use decide on time, typed references, audit guarantees, uniqueness and financial controls.
