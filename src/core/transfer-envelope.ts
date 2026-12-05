import { reviewVersion, stable } from './trade-review'

import { transferContract, transferSupport } from './codec-support'

const { id: format, version: formatVersion } = transferContract
export const protection = 'P256-ES256-ECDH-HKDF-SHA256-A256GCM-v1'
const utf8 = new TextEncoder()
const decode = new TextDecoder('utf-8', { fatal: true })
const maxBytes = 512 * 1024

export type TransferType = typeof transferSupport[number]['type']['typeName']
export type ReceiptStatus = 'received' | 'rejected' | 'confirmed'
export type PublicTransferKey = {
  address: string; version: number; signing: string; encryption: string; fingerprint: string
}
export type TransferKey = { publicKey: PublicTransferKey; signing: CryptoKey; encryption: CryptoKey }
type PayloadBase = { id: string; from: string; to: string; issuedAt: number }
export type TransferPayload = PayloadBase & (
  | { kind: 'document'; invite: string; expiresAt: number; document: unknown }
  | { kind: 'receipt'; documentHash: string; status: ReceiptStatus }
)

const p256 = { namedCurve: 'P-256' }
const signature = { name: 'ECDSA', hash: 'SHA-256' }

function bytes(value: string, length?: number) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4) throw new Error('invalid-base64')
  const result = Uint8Array.from(atob(value), c => c.charCodeAt(0))
  if (length !== undefined && result.length !== length || base64(result) !== value) throw new Error('invalid-base64')
  return result
}

function base64(value: ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const data = new Uint8Array(value)
  let result = ''
  for (const octet of data) result += String.fromCharCode(octet)
  return btoa(result)
}

export async function generateTransferKey(address = crypto.randomUUID(), version = 1): Promise<TransferKey> {
  const signing = await crypto.subtle.generateKey({ name: 'ECDSA', ...p256 }, false, ['sign', 'verify'])
  const encryption = await crypto.subtle.generateKey({ name: 'ECDH', ...p256 }, false, ['deriveBits'])
  const material = {
    address, version,
    signing: base64(await crypto.subtle.exportKey('raw', signing.publicKey)),
    encryption: base64(await crypto.subtle.exportKey('raw', encryption.publicKey)),
  }
  return {
    publicKey: { ...material, fingerprint: await reviewVersion(material) },
    signing: signing.privateKey, encryption: encryption.privateKey,
  }
}

export type StoredTransferKey = { publicKey: PublicTransferKey; signing: JsonWebKey; encryption: JsonWebKey; recovery?: string }

export async function generateStoredTransferKey(address: string, version: number): Promise<StoredTransferKey> {
  const signing = await crypto.subtle.generateKey({ name: 'ECDSA', ...p256 }, true, ['sign', 'verify'])
  const encryption = await crypto.subtle.generateKey({ name: 'ECDH', ...p256 }, true, ['deriveBits'])
  const material = { address, version,
    signing: base64(await crypto.subtle.exportKey('raw', signing.publicKey)),
    encryption: base64(await crypto.subtle.exportKey('raw', encryption.publicKey)) }
  return { publicKey: { ...material, fingerprint: await reviewVersion(material) },
    signing: await crypto.subtle.exportKey('jwk', signing.privateKey),
    encryption: await crypto.subtle.exportKey('jwk', encryption.privateKey),
    recovery: base64(crypto.getRandomValues(new Uint8Array(32))) }
}

export async function openStoredTransferKey(stored: StoredTransferKey): Promise<TransferKey> {
  const [signing, encryption] = await Promise.all([
    crypto.subtle.importKey('jwk', stored.signing, { name: 'ECDSA', ...p256 }, false, ['sign']),
    crypto.subtle.importKey('jwk', stored.encryption, { name: 'ECDH', ...p256 }, false, ['deriveBits']),
  ])
  return { publicKey: stored.publicKey, signing, encryption }
}

async function boxKey(secret: CryptoKey, publicBytes: string, header: unknown, salt: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey('raw', bytes(publicBytes, 65), { name: 'ECDH', ...p256 }, false, [])
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: key }, secret, 256)
  const seed = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: utf8.encode(stable(header)) },
    seed, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  )
}

function parseCanonical<T>(text: string): T {
  if (utf8.encode(text).length > maxBytes) throw new Error('file-too-large')
  const parsed = JSON.parse(text) as T
  if (stable(parsed) !== text) throw new Error('invalid-serialization')
  return parsed
}

function exactKeys(value: object, keys: string[]) {
  const actual = Object.keys(value)
  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key))
}

export function sameTransferKey(a: PublicTransferKey, b: PublicTransferKey) {
  return stable(a) === stable(b)
}

export async function protectTransfer(payload: TransferPayload, sender: TransferKey, recipient: PublicTransferKey) {
  if (payload.from !== sender.publicKey.address || payload.to !== recipient.address || payload.from === payload.to) {
    throw new Error('wrong-recipient')
  }
  const ephemeral = await crypto.subtle.generateKey({ name: 'ECDH', ...p256 }, false, ['deriveBits'])
  const salt = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const header = {
    format, formatVersion, protection, to: recipient.address, recipientVersion: recipient.version,
    ephemeral: base64(await crypto.subtle.exportKey('raw', ephemeral.publicKey)), salt: base64(salt), iv: base64(iv),
  }
  const body = { format, formatVersion, protection, senderVersion: sender.publicKey.version,
    recipientVersion: recipient.version, payload }
  const hash = await reviewVersion(body)
  const signed = stable({ body, hash })
  const proof = base64(await crypto.subtle.sign(signature, sender.signing, utf8.encode(signed)))
  const key = await boxKey(ephemeral.privateKey, recipient.encryption, header, salt)
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(stable(header)) },
    key, utf8.encode(stable({ body, hash, proof })))
  const file = stable({ header, ciphertext: base64(ciphertext) })
  if (utf8.encode(file).length > maxBytes) throw new Error('file-too-large')
  return { file, hash }
}

export async function readTransfer(file: string, recipient: TransferKey,
  findSender: (address: string, version: number) => Promise<PublicTransferKey>) {
  const { header, ciphertext } = parseCanonical<{
    header: { format: string; formatVersion: number; protection: string; to: string; recipientVersion: number;
      ephemeral: string; salt: string; iv: string }; ciphertext: string
  }>(file)
  if (stable({ header, ciphertext }) !== file || header?.format !== format || header.formatVersion !== formatVersion
    || header.protection !== protection) throw new Error('unsupported-envelope')
  if (!exactKeys(header, ['format', 'formatVersion', 'protection', 'to', 'recipientVersion', 'ephemeral', 'salt', 'iv'])) {
    throw new Error('invalid-envelope')
  }
  if (header.to !== recipient.publicKey.address || header.recipientVersion !== recipient.publicKey.version) {
    throw new Error('wrong-recipient')
  }
  const iv = bytes(header.iv, 12)
  const key = await boxKey(recipient.encryption, header.ephemeral, header, bytes(header.salt, 32))
  const plaintext = decode.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv,
    additionalData: utf8.encode(stable(header)) }, key, bytes(ciphertext)))
  const { body, hash, proof } = parseCanonical<{
    body: { format: string; formatVersion: number; protection: string; senderVersion: number;
      recipientVersion: number; payload: TransferPayload }; hash: string; proof: string
  }>(plaintext)
  const { payload } = body
  const payloadKeys = ['kind', 'id', 'from', 'to', 'issuedAt']
  if (payload?.kind === 'document') payloadKeys.push('invite', 'expiresAt', 'document')
  else if (payload?.kind === 'receipt') payloadKeys.push('documentHash', 'status')
  else throw new Error('unsupported-kind')
  if (!exactKeys(payload, payloadKeys)
    || !exactKeys(body, ['format', 'formatVersion', 'protection', 'senderVersion', 'recipientVersion', 'payload'])
    || stable({ body, hash, proof }) !== plaintext || body.format !== format || body.formatVersion !== formatVersion
    || body.protection !== protection || body.recipientVersion !== header.recipientVersion
    || payload.to !== header.to || payload.from === payload.to || await reviewVersion(body) !== hash) {
    throw new Error('invalid-envelope')
  }
  const sender = await findSender(payload.from, body.senderVersion)
  if (sender.address !== payload.from || sender.version !== body.senderVersion) throw new Error('untrusted-sender')
  const verifier = await crypto.subtle.importKey('raw', bytes(sender.signing, 65), { name: 'ECDSA', ...p256 }, false, ['verify'])
  if (!await crypto.subtle.verify(signature, verifier, bytes(proof, 64), utf8.encode(stable({ body, hash })))) {
    throw new Error('invalid-signature')
  }
  return { payload, hash, sender }
}


const recoveryFormat = 'kata-exchange-recovery'

export async function protectExchangeRecovery(stored: StoredTransferKey, checkpoint: string, state: unknown) {
  if (!stored.recovery) throw new Error('recovery-key-unavailable')
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const header = { format: recoveryFormat, version: 1, address: stored.publicKey.address, key: stored.publicKey.version,
    checkpoint, iv: base64(iv) }
  const secret = await crypto.subtle.importKey('raw', bytes(stored.recovery, 32), 'AES-GCM', false, ['encrypt'])
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(stable(header)) },
    secret, utf8.encode(stable(state)))
  const file = stable({ header, ciphertext: base64(ciphertext) })
  if (utf8.encode(file).length > maxBytes) throw new Error('file-too-large')
  return file
}

export async function openExchangeRecovery(stored: StoredTransferKey, checkpoint: string, file: string): Promise<unknown> {
  if (!stored.recovery) throw new Error('recovery-key-unavailable')
  const { header, ciphertext } = parseCanonical<{
    header: { format: string; version: number; address: string; key: number; checkpoint: string; iv: string };
    ciphertext: string
  }>(file)
  if (header?.format !== recoveryFormat || header.version !== 1 || header.address !== stored.publicKey.address
    || header.key !== stored.publicKey.version || header.checkpoint !== checkpoint) throw new Error('recovery-checkpoint-mismatch')
  const secret = await crypto.subtle.importKey('raw', bytes(stored.recovery, 32), 'AES-GCM', false, ['decrypt'])
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(header.iv, 12),
    additionalData: utf8.encode(stable(header)) }, secret, bytes(ciphertext))
  return parseCanonical(decode.decode(plaintext))
}
