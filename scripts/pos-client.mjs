// Server-side only. This example has no Kata or SQLite imports.
const { KATA_API_URL, KATA_APP_TOKEN } = process.env
if (!KATA_API_URL || !KATA_APP_TOKEN) throw new Error('Source the local API environment first')
async function api(path, body) {
  const response = await fetch(KATA_API_URL + '/api/app/v1' + path, {
    method: body ? 'POST' : 'GET',
    headers: {Authorization:'Bearer ' + KATA_APP_TOKEN, 'Content-Type':'application/json'},
    body: JSON.stringify(body),
    redirect:'error',
  })
  const result = await response.json()
  if (!response.ok) throw new Error(response.status + ' ' + result.code + ' ' + result.field)
  return result
}
const {pack} = await api('/schema')
if (!pack.installed) throw new Error(pack.status)
const list = async type => (await api('/types/pos-' + type + '/documents')).documents
const products = await list('product')
console.log(pack.id, pack.version, products.map(p => p.values.상품명))
if (process.argv.includes('--test-sale')) {
  if (new URL(KATA_API_URL).hostname !== '127.0.0.1') throw new Error('Local test only')
  const idempotencyKey = crypto.randomUUID()
  const operations = []
  for (const ref of ['receipt','line','payment']) {
    const {typeKey,values} = (await list(ref))[0]
    if (ref === 'receipt') values.영수증번호 = idempotencyKey
    else values.영수증 = {$ref:'receipt'}
    operations.push({ref,typeKey,values})
  }
  const sale = () => api('/transactions',{idempotencyKey,operations})
  const first = await sale()
  const retry = await sale()
  const receipt = await api('/types/pos-receipt/documents/' + first.refs.receipt)
  if (receipt.values.영수증번호 !== idempotencyKey || first.refs.receipt !== retry.refs.receipt)
    throw new Error('Replay mismatch')
  console.log('Sale, replay and receipt read passed')
}
