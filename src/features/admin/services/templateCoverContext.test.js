import test from 'node:test'
import assert from 'node:assert/strict'
import { createTemplateCoverContext, templateCoverDisplayUrl } from './templateCoverContext.js'

function deferred() {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })

  return { promise, resolve, reject }
}

test('stale upload success cannot replace another template cover or clear its selection', async () => {
  const context = createTemplateCoverContext()
  const pending = deferred()
  const changes = []
  const form = { coverUrl: '/cover/a', selectedFile: 'file-a', error: '', busy: true }
  context.activate(12)
  const operation = context.capture()

  const request = context.run(operation, () => pending.promise, {
    onSuccess: (result) => {
      form.coverUrl = result.url
      form.selectedFile = null
    },
    onError: (error) => changes.push(error.message),
    onFinally: () => {
      form.busy = false
    },
  })

  context.activate(15)
  Object.assign(form, { coverUrl: '/cover/b', selectedFile: 'file-b', error: '', busy: false })
  pending.resolve({ url: '/cover/a-new' })

  assert.deepEqual(await request, { stale: true, succeeded: false })
  assert.deepEqual(form, {
    coverUrl: '/cover/b',
    selectedFile: 'file-b',
    error: '',
    busy: false,
  })
  assert.deepEqual(changes, [])
})

test('stale upload failure skips the error and finally handlers for the new template', async () => {
  const context = createTemplateCoverContext()
  const pending = deferred()
  const changes = []
  const form = { error: '', busy: true }
  context.activate(12)
  const operation = context.capture()

  const request = context.run(operation, () => pending.promise, {
    onError: (error) => {
      form.error = error.message
    },
    onFinally: () => {
      form.busy = false
    },
  })

  context.activate(15)
  Object.assign(form, { error: 'B error', busy: true })
  pending.reject(new Error('A upload failed'))

  assert.deepEqual(await request, { stale: true, succeeded: false })
  assert.deepEqual(form, { error: 'B error', busy: true })
  assert.deepEqual(changes, [])
})

test('a delayed removal confirmation stays bound to its original template and ignores stale results', async () => {
  const context = createTemplateCoverContext()
  const pending = deferred()
  const calls = []
  const form = { coverUrl: '/cover/a', error: '', busy: true }
  context.activate(12)
  const confirmation = context.capture()
  const accept = async () => {
    if (!context.isCurrent(confirmation)) return { stale: true, succeeded: false }

    return context.run(
      confirmation,
      () => {
        calls.push(confirmation.templateId)

        return pending.promise
      },
      {
        onSuccess: () => {
          form.coverUrl = ''
        },
        onError: (error) => {
          form.error = error.message
        },
        onFinally: () => {
          form.busy = false
        },
      },
    )
  }

  assert.equal(confirmation.templateId, 12)
  const request = accept()
  context.activate(15)
  Object.assign(form, { coverUrl: '/cover/b', error: '', busy: false })
  pending.resolve()

  assert.deepEqual(await request, { stale: true, succeeded: false })
  assert.deepEqual(calls, [12])
  assert.deepEqual(form, { coverUrl: '/cover/b', error: '', busy: false })
  assert.deepEqual(await accept(), { stale: true, succeeded: false })
  assert.deepEqual(calls, [12])
})

test('closing a template invalidates pending cover handlers', async () => {
  const context = createTemplateCoverContext()
  const changes = []
  context.activate(12)
  const operation = context.capture()
  context.invalidate()

  const result = await context.run(operation, async () => ({ url: '/cover/a-new' }), {
    onSuccess: () => changes.push('success'),
    onError: () => changes.push('error'),
    onFinally: () => changes.push('finally'),
  })

  assert.deepEqual(result, { stale: true, succeeded: false })
  assert.deepEqual(changes, [])
})

test('cover image URLs use the API origin while local previews keep their blob URL', () => {
  const apiOrigin = 'https://api.example.test'
  const resolveApiUrl = (path) => new URL(path, apiOrigin).href
  const path = '/api/v1/admin/templates/12/cover/version-token'
  const blobUrl = 'blob:https://frontend.example.test/preview-id'

  assert.equal(templateCoverDisplayUrl(path, resolveApiUrl), apiOrigin + path)
  assert.equal(templateCoverDisplayUrl(blobUrl, resolveApiUrl), blobUrl)
  assert.equal(templateCoverDisplayUrl('', resolveApiUrl), '')
})
