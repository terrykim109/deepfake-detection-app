import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateUploadSelection, MAX_UPLOAD_BYTES } from './validateUpload.ts'

// Minimal byte sequences carrying each format's magic header.
const JPEG_BYTES = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]
const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]
const WEBP_BYTES = [
  0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, // "RIFF" + size
  0x57, 0x45, 0x42, 0x50, // "WEBP"
]

function makeFile(bytes, name, type) {
  return new File([Uint8Array.from(bytes)], name, { type })
}

// The validator's decode check uses browser APIs (createImageBitmap /
// Image) that don't exist in Node. Stub them: decode succeeds unless
// `bitmapFails` is set, in which case both paths fail like a corrupt image.
let bitmapFails = false
globalThis.createImageBitmap = async () => {
  if (bitmapFails) throw new Error('undecodable')
  return { close() {} }
}
globalThis.Image = class FakeImage {
  set src(_value) {
    queueMicrotask(() => {
      if (bitmapFails) this.onerror?.()
      else this.onload?.()
    })
  }
}
if (typeof URL.createObjectURL !== 'function') URL.createObjectURL = () => 'blob:test'
if (typeof URL.revokeObjectURL !== 'function') URL.revokeObjectURL = () => {}

test('rejects when no file is selected', async () => {
  for (const input of [[], null, undefined]) {
    const result = await validateUploadSelection(input)
    assert.equal(result.ok, false)
    assert.match(result.message, /No image selected/)
  }
})

test('rejects multiple files', async () => {
  const result = await validateUploadSelection([
    makeFile(JPEG_BYTES, 'a.jpg', 'image/jpeg'),
    makeFile(JPEG_BYTES, 'b.jpg', 'image/jpeg'),
  ])
  assert.equal(result.ok, false)
  assert.match(result.message, /one image at a time/)
})

test('rejects an empty file', async () => {
  const result = await validateUploadSelection([makeFile([], 'a.jpg', 'image/jpeg')])
  assert.equal(result.ok, false)
  assert.match(result.message, /empty/)
})

test('rejects a file over the 10 MB limit', async () => {
  const big = new Uint8Array(MAX_UPLOAD_BYTES + 1)
  const result = await validateUploadSelection([
    new File([big], 'big.jpg', { type: 'image/jpeg' }),
  ])
  assert.equal(result.ok, false)
  assert.match(result.message, /larger than 10 MB/)
})

test('rejects an unsupported extension', async () => {
  const result = await validateUploadSelection([makeFile(JPEG_BYTES, 'a.gif', 'image/jpeg')])
  assert.equal(result.ok, false)
  assert.match(result.message, /not supported/)
})

test('rejects an unsupported MIME type', async () => {
  const result = await validateUploadSelection([makeFile(JPEG_BYTES, 'a.jpg', 'image/gif')])
  assert.equal(result.ok, false)
  assert.match(result.message, /not supported/)
})

test('rejects a file with neither extension nor MIME type', async () => {
  const result = await validateUploadSelection([makeFile(JPEG_BYTES, 'image', '')])
  assert.equal(result.ok, false)
  assert.match(result.message, /not supported/)
})

test('rejects bytes that match no known image format', async () => {
  const result = await validateUploadSelection([
    makeFile([0x68, 0x65, 0x6c, 0x6c, 0x6f], 'a.jpg', 'image/jpeg'), // "hello"
  ])
  assert.equal(result.ok, false)
  assert.match(result.message, /could not read that image/)
})

test('rejects when the extension does not match the file bytes', async () => {
  const result = await validateUploadSelection([makeFile(JPEG_BYTES, 'a.png', 'image/png')])
  assert.equal(result.ok, false)
  assert.match(result.message, /does not match its type/)
})

test('rejects a header-valid but undecodable image', async () => {
  bitmapFails = true
  try {
    const result = await validateUploadSelection([makeFile(JPEG_BYTES, 'a.jpg', 'image/jpeg')])
    assert.equal(result.ok, false)
    assert.match(result.message, /could not open that image/)
  } finally {
    bitmapFails = false
  }
})

test('accepts valid JPEG, PNG, and WEBP files', async () => {
  for (const [bytes, name, type] of [
    [JPEG_BYTES, 'photo.jpg', 'image/jpeg'],
    [PNG_BYTES, 'photo.png', 'image/png'],
    [WEBP_BYTES, 'photo.webp', 'image/webp'],
  ]) {
    const file = makeFile(bytes, name, type)
    const result = await validateUploadSelection([file])
    assert.equal(result.ok, true, `${name} should be accepted`)
    assert.equal(result.file, file)
  }
})

test('accepts the image/jpg MIME alias and parameters', async () => {
  const alias = await validateUploadSelection([makeFile(JPEG_BYTES, 'photo.jpeg', 'image/jpg')])
  assert.equal(alias.ok, true)

  const withParam = await validateUploadSelection([
    makeFile(JPEG_BYTES, 'photo.jpg', 'image/jpeg; charset=binary'),
  ])
  assert.equal(withParam.ok, true)
})
