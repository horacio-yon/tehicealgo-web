import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adminService } from '../src/services/admin.js'

test('updates and restores a version editable schema through the admin API', async (context) => {
  const previousDocument = globalThis.document
  globalThis.document = { cookie: 'XSRF-TOKEN=csrf%20token' }
  const requests = []
  context.after(() => {
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
  })
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options })
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  })

  const schema = [{ key: 'title', label: 'Title', type: 'text', default: 'Welcome' }]
  await adminService.updateVersionSchema(12, 8, schema)
  await adminService.restoreVersionSchema(12, 8)

  const updates = requests.filter((request) => request.options.method === 'PUT')
  const restores = requests.filter((request) => request.options.method === 'POST')

  assert.equal(updates.length, 1)
  assert.equal(updates[0].url, '/api/v1/admin/templates/12/versions/8/editable-schema')
  assert.deepEqual(JSON.parse(updates[0].options.body), { editable_schema: schema })
  assert.equal(updates[0].options.headers['X-XSRF-TOKEN'], 'csrf token')
  assert.equal(restores.length, 1)
  assert.equal(restores[0].url, '/api/v1/admin/templates/12/versions/8/editable-schema/restore')
})

test('lists creates and deletes admin test projects through template-scoped endpoints', async (context) => {
  const previousDocument = globalThis.document
  globalThis.document = { cookie: 'XSRF-TOKEN=csrf-token' }
  const requests = []
  context.after(() => {
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
  })
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options })
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  })

  await adminService.testProjects(12)
  await adminService.createTestProject(12, { name: 'Test project' })
  await adminService.deleteTestProject(12, 40)

  const projectRequests = requests.filter((request) => request.url.includes('/test-projects'))
  assert.deepEqual(
    projectRequests.map((request) => request.url),
    [
      '/api/v1/admin/templates/12/test-projects',
      '/api/v1/admin/templates/12/test-projects',
      '/api/v1/admin/templates/12/test-projects/40',
    ],
  )
  assert.equal(projectRequests[1].options.method, 'POST')
  assert.deepEqual(JSON.parse(projectRequests[1].options.body), { name: 'Test project' })
  assert.equal(projectRequests[2].options.method, 'DELETE')
})
