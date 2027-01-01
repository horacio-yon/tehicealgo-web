import test from 'node:test'
import assert from 'node:assert/strict'
import { adminService } from './admin.js'

test('template cover uploads and removals use the authorized template cover endpoints', async (context) => {
  const previousDocument = globalThis.document
  globalThis.document = { cookie: 'XSRF-TOKEN=admin-cover-token' }
  const requests = []
  context.after(() => {
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
  })
  context.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    requests.push({ url, options })
    return url === '/sanctum/csrf-cookie'
      ? new Response(null, { status: 204 })
      : Response.json({ data: { cover: { url: '/api/v1/admin/templates/12/cover/token' } } })
  })

  const form = new FormData()
  form.append('cover', new Blob(['image-data'], { type: 'image/png' }), 'cover.png')
  await adminService.uploadCover(12, form)
  await adminService.removeCover(12)

  const coverEndpoint = '/api/v1/admin/templates/12/cover?locale=es'
  const upload = requests.find(({ url }) => url === coverEndpoint)
  assert.ok(upload, `expected upload request to ${coverEndpoint}`)
  assert.equal(upload.options.method, 'POST')
  assert.equal(upload.options.body, form)
  assert.equal(upload.options.headers['Content-Type'], undefined)
  assert.ok(upload.options.headers['X-XSRF-TOKEN'])
  const remove = requests.find(
    ({ url, options }) => url === coverEndpoint && options.method === 'DELETE',
  )
  assert.ok(remove, `expected removal request to ${coverEndpoint}`)
  assert.equal(remove.options.method, 'DELETE')
})
