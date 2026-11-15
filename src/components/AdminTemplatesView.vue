<script setup>
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import MultiSelect from 'primevue/multiselect'
import Dialog from 'primevue/dialog'
import Textarea from 'primevue/textarea'
import InputNumber from 'primevue/inputnumber'
import ToggleSwitch from 'primevue/toggleswitch'
import Tag from 'primevue/tag'
import Message from 'primevue/message'
import FileUpload from 'primevue/fileupload'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import { useLocale } from '../i18n.js'
import { adminService } from '../services/admin.js'
import { useAuthStore } from '../stores/auth.js'
import { formatPrice } from '../services/catalog.js'
import { useWorkspaceStore } from '../stores/workspace.js'
import { workspaceService, isolatedPreviewUrl } from '../services/workspace.js'
const props = defineProps({ mode: { type: String, default: 'templates' } })
const { t, locale } = useLocale(), confirm = useConfirm(), toast = useToast(), auth = useAuthStore()
const isTemplates = computed(() => props.mode === 'templates')
const items = ref([]), categories = ref([]), tags = ref([]), total = ref(0), page = ref(1), rows = ref(20)
const query = ref(''), status = ref(null), tier = ref(null), sortField = ref('id'), sortOrder = ref(-1)
const loading = ref(false), busy = ref(false), error = ref(''), errors = ref({}), editing = ref(null), visible = ref(false), formError = ref('')
const defaults = () => ({ name: '', slug: '', description: '', category_id: null, tag_ids: [], is_premium: false, status: 'draft', price_amount_minor: null, price_currency: 'USD', can_customize: true, can_publish: false, can_download: false })
const form = reactive(defaults())
const versions = ref([]), archive = ref(null), entrypoint = ref('index.html'), editableSchema = ref('[]'), uploadError = ref(''), uploadKey = ref(0), projectPreview = ref(''), previewVisible = ref(false)
const workspace = useWorkspaceStore()
let request = 0
const heading = computed(() => t(isTemplates.value ? 'Manage templates' : props.mode === 'categories' ? 'Categories' : 'Tags'))
const statusOptions = computed(() => ['draft','published','archived'].map(value => ({ value, label: t(value) })))
const tierOptions = computed(() => [{ value: 'free', label: t('Free') }, { value: 'premium', label: t('Premium') }])
const currencyScale = computed(() => 10 ** new Intl.NumberFormat('en-US', { style: 'currency', currency: form.price_currency }).resolvedOptions().maximumFractionDigits)
const currencyOptions = computed(() => [...new Set(['USD', 'EUR', 'PEN', form.price_currency])])
const price = computed({ get: () => form.price_amount_minor === null ? null : form.price_amount_minor / currencyScale.value, set: value => { form.price_amount_minor = value === null ? null : Math.round(value * currencyScale.value) } })
const statusSeverity = value => ({ draft: 'secondary', published: 'success', archived: 'warn' })[value] || 'secondary'
function notify(summary) { toast.add({ severity: 'success', summary: t(summary), life: 3500 }) }
async function load(reset = false) {
  if (!auth.canManageTemplates) return
  if (reset) page.value = 1
  const current = ++request; loading.value = true; error.value = ''
  try {
    const result = await adminService.list(props.mode, { page: page.value, per_page: rows.value, q: query.value, sort: sortField.value, direction: sortOrder.value === 1 ? 'asc' : 'desc', ...(isTemplates.value ? { status: status.value || '', tier: tier.value || '' } : {}) })
    if (current !== request) return
    items.value = result.data; total.value = result.meta.total
  } catch (failure) { if (current === request) error.value = failure.message }
  finally { if (current === request) loading.value = false }
}
async function lookup(kind, search = '') {
  try { const result = await adminService.list(kind, { per_page: 50, q: search, sort: 'name', direction: 'asc' }); if (kind === 'categories') categories.value = result.data; else tags.value = result.data }
  catch (failure) { formError.value = failure.message }
}
function edit(item = null) {
  editing.value = item?.id || null
  archive.value = null; versions.value = []; entrypoint.value = 'index.html'; editableSchema.value = '[]'; uploadError.value = ''; uploadKey.value++
  Object.assign(form, defaults())
  if (item) {
    Object.assign(form, { name: item.name, slug: item.slug })
    if (isTemplates.value) {
      const offer = item.prices.find(price => price.is_active)
      Object.assign(form, { description: item.description, category_id: item.category?.id || null, tag_ids: item.tags.map(tag => tag.id), is_premium: item.is_premium, status: item.status, price_amount_minor: offer?.amount_minor ?? null, price_currency: offer?.currency || 'USD', can_customize: offer?.rights?.customize ?? true, can_publish: offer?.rights?.publish ?? false, can_download: offer?.rights?.download ?? false })
      if (item.category && !categories.value.some(category => category.id === item.category.id)) categories.value.push(item.category)
      for (const tag of item.tags) if (!tags.value.some(value => value.id === tag.id)) tags.value.push(tag)
    }
  }
  errors.value = {}; formError.value = ''; visible.value = true
  if (isTemplates.value && item) loadVersions()
}
async function loadVersions() {
  try {
    const response = await adminService.versions(editing.value); versions.value = response.data
    if (versions.value[0]) { entrypoint.value = versions.value[0].entrypoint; editableSchema.value = JSON.stringify(versions.value[0].editable_schema, null, 2) }
  } catch (failure) { uploadError.value = failure.message }
}
async function uploadVersion() {
  if (!archive.value) return
  busy.value = true; uploadError.value = ''
  try {
    let schema
    try { schema = JSON.parse(editableSchema.value) } catch { throw new Error('The editable schema must be a JSON array.') }
    if (!Array.isArray(schema)) throw new Error('The editable schema must be a JSON array.')
    const body = new FormData(); body.append('archive', archive.value); body.append('entrypoint', entrypoint.value); body.append('editable_schema', JSON.stringify(schema))
    await adminService.uploadVersion(editing.value, body); archive.value = null; uploadKey.value++; await loadVersions(); notify('Project version uploaded')
  } catch (failure) { uploadError.value = Object.values(failure.errors || {}).flat().map(message => t(message)).join(' ') || failure.message }
  finally { busy.value = false }
}
async function previewContent() {
  busy.value = true; uploadError.value = ''
  try { await workspace.ensure(); const result = await workspaceService.previewTemplate(editing.value); projectPreview.value = isolatedPreviewUrl(result.data.url, workspace.overview.capabilities.preview_origin); previewVisible.value = true }
  catch (failure) { uploadError.value = failure.message }
  finally { busy.value = false }
}
async function save() {
  busy.value = true; formError.value = ''; errors.value = {}
  try {
    const result = await adminService.save(props.mode, editing.value, isTemplates.value ? { ...form } : { name: form.name, slug: form.slug })
    if (isTemplates.value && !editing.value) { editing.value = result.data.id; await loadVersions() } else visible.value = false
    notify('Changes saved'); await load()
  } catch (failure) { formError.value = failure.message; errors.value = failure.errors || {} }
  finally { busy.value = false }
}
function remove(item) {
  confirm.require({ header: t('Confirm deletion'), message: t(isTemplates.value ? 'Delete this template?' : 'Delete this category or tag?') + ' ' + item.name, icon: 'pi pi-exclamation-triangle', rejectLabel: t('Cancel'), acceptLabel: t('Delete'), acceptProps: { severity: 'danger' }, rejectProps: { severity: 'secondary', outlined: true }, accept: async () => {
    busy.value = true
    try { await adminService.remove(props.mode, item.id); if (items.value.length === 1 && page.value > 1) page.value--; notify('Item deleted'); await load() }
    catch (failure) { toast.add({ severity: 'error', summary: t('The request could not be completed.'), detail: t(failure.message), life: 6000 }) }
    finally { busy.value = false }
  } })
}
async function duplicate(item) {
  busy.value = true
  try { await adminService.duplicate(item.id); notify('Draft duplicated'); await load(true) }
  catch (failure) { toast.add({ severity: 'error', summary: t('The request could not be completed.'), detail: t(failure.message), life: 6000 }) }
  finally { busy.value = false }
}
function clear() { query.value = ''; status.value = null; tier.value = null; load(true) }
function paginate(event) { page.value = event.page + 1; rows.value = event.rows; load() }
function sort(event) { sortField.value = event.sortField || 'id'; sortOrder.value = event.sortOrder || -1; load(true) }
onMounted(() => { load(); if (isTemplates.value) { lookup('categories'); lookup('tags') } })
onUnmounted(() => { request++ })
</script>

<template>
  <section class="admin-page">
    <div class="page-heading"><div><span class="section-kicker">{{ t('Content management') }}</span><h1>{{ heading }}</h1><p>{{ t(isTemplates ? 'Manage your collection, publishing status and offers.' : 'Organize your collection with a consistent taxonomy.') }}</p></div><Button icon="pi pi-plus" :label="t(isTemplates ? 'Create template' : 'Create item')" :disabled="busy || !auth.canManageTemplates" @click="edit()" /></div>
    <Message v-if="error" severity="error" :closable="false"><div class="error-retry"><span>{{ t(error) }}</span><Button :label="t('Try again')" size="small" severity="danger" text @click="load()" /></div></Message>
    <div class="admin-surface">
      <form class="table-toolbar" @submit.prevent="load(true)"><span class="search-input"><i class="pi pi-search"></i><InputText v-model="query" :placeholder="t('Search by name or slug')" :aria-label="t('Search')" maxlength="100" /></span><Select v-if="isTemplates" v-model="status" :options="statusOptions" option-label="label" option-value="value" :placeholder="t('All statuses')" show-clear :aria-label="t('Status')" @change="load(true)" /><Select v-if="isTemplates" v-model="tier" :options="tierOptions" option-label="label" option-value="value" :placeholder="t('All templates')" show-clear :aria-label="t('Collection')" @change="load(true)" /><Button type="submit" icon="pi pi-search" :label="t('Search')" :loading="loading" severity="secondary" outlined /><Button type="button" icon="pi pi-filter-slash" :label="t('Clear filters')" :disabled="loading" severity="secondary" text @click="clear" /></form>
      <DataTable :value="items" data-key="id" lazy paginator :rows="rows" :first="(page - 1) * rows" :total-records="total" :rows-per-page-options="[10,20,50]" :loading="loading" :sort-field="sortField" :sort-order="sortOrder" :row-hover="true" scrollable :table-style="{ minWidth: isTemplates ? '760px' : '500px' }" @page="paginate" @sort="sort">
        <template #empty><div class="table-empty"><span class="empty-icon"><i class="pi pi-inbox"></i></span><h3>{{ t('No results yet') }}</h3><p>{{ t('Create your first item or adjust the filters.') }}</p><Button :label="t('Clear filters')" text @click="clear" /></div></template>
        <Column field="name" :header="t('Name')" sortable><template #body="{ data }"><div class="table-name"><span class="item-monogram">{{ data.name.slice(0, 1).toUpperCase() }}</span><span><strong>{{ data.name }}</strong><small>/{{ data.slug }}</small></span></div></template></Column>
        <Column v-if="isTemplates" :header="t('Category')"><template #body="{ data }"><span class="muted">{{ data.category?.name || t('Uncategorized') }}</span></template></Column>
        <Column v-if="isTemplates" field="status" :header="t('Status')" sortable><template #body="{ data }"><Tag :value="t(data.status)" :severity="statusSeverity(data.status)" rounded /></template></Column>
        <Column v-if="isTemplates" :header="t('Price')"><template #body="{ data }"><span>{{ data.is_premium ? t(formatPrice(data.prices.find(price => price.is_active), locale === 'es' ? 'es-PE' : 'en-US')) : t('Free') }}</span></template></Column>
        <Column :header="t('Actions')" align-frozen="right" frozen><template #body="{ data }"><div class="row-actions"><Button icon="pi pi-pencil" text rounded severity="secondary" :aria-label="t('Edit') + ': ' + data.name" :disabled="busy" @click="edit(data)" /><Button v-if="isTemplates" icon="pi pi-copy" text rounded severity="secondary" :aria-label="t('Duplicate') + ': ' + data.name" :disabled="busy" @click="duplicate(data)" /><Button icon="pi pi-trash" text rounded severity="danger" :aria-label="t('Delete') + ': ' + data.name" :disabled="busy" @click="remove(data)" /></div></template></Column>
      </DataTable>
    </div>
    <Dialog v-model:visible="visible" modal :header="t(editing ? 'Edit item' : isTemplates ? 'Create template' : 'Create item')" class="admin-editor-dialog" :style="{ width: '760px' }" :breakpoints="{ '800px': '95vw' }" :closable="!busy" :close-on-escape="!busy">
      <form id="admin-item-form" class="admin-editor-form" @submit.prevent="save">
        <Message v-if="formError" severity="error" :closable="false">{{ t(formError) }}</Message>
        <div class="editor-section-heading"><span class="step-number">01</span><div><h3>{{ t('Basic information') }}</h3><p>{{ t('A clear identity for your collection.') }}</p></div></div>
        <div class="field-grid"><div class="form-field"><label for="item-name">{{ t('Name') }} <span>*</span></label><InputText id="item-name" v-model="form.name" required maxlength="160" :invalid="!!errors.name" :aria-describedby="errors.name ? 'name-error' : undefined" /><small id="name-error" v-for="message in errors.name" :key="message" class="field-error">{{ t(message) }}</small></div><div class="form-field"><label for="item-slug">{{ t('Slug') }} <span>*</span></label><InputText id="item-slug" v-model="form.slug" required maxlength="160" pattern="[a-z0-9]+(-[a-z0-9]+)*" :invalid="!!errors.slug" /><small class="field-help">{{ t('Lowercase letters, numbers and hyphens.') }}</small><small v-for="message in errors.slug" :key="message" class="field-error">{{ t(message) }}</small></div></div>
        <template v-if="isTemplates"><div class="form-field"><label for="item-description">{{ t('Description') }} <span>*</span></label><Textarea id="item-description" v-model="form.description" rows="4" required maxlength="10000" :invalid="!!errors.description" auto-resize /><small v-for="message in errors.description" :key="message" class="field-error">{{ t(message) }}</small></div><div class="field-grid"><div class="form-field"><label for="item-category">{{ t('Category') }}</label><Select v-model="form.category_id" input-id="item-category" :options="categories" option-label="name" option-value="id" show-clear filter :placeholder="t('Uncategorized')" @filter="lookup('categories', $event.value)" /></div><div class="form-field"><label for="item-tags">{{ t('Tags') }}</label><MultiSelect v-model="form.tag_ids" input-id="item-tags" :options="tags" option-label="name" option-value="id" filter :max-selected-labels="2" :selection-limit="20" @filter="lookup('tags', $event.value)" /></div></div>
        <div class="editor-section-heading"><span class="step-number">02</span><div><h3>{{ t('Publishing and pricing') }}</h3><p>{{ t('Control visibility and the rights included in each offer.') }}</p></div></div>
        <div class="field-grid"><div class="form-field"><label for="item-status">{{ t('Status') }}</label><Select v-model="form.status" input-id="item-status" :options="statusOptions" option-label="label" option-value="value" /></div><div class="switch-field"><div><strong>{{ t('Premium template') }}</strong><small>{{ t('Set a price and configure offer rights.') }}</small></div><ToggleSwitch v-model="form.is_premium" :aria-label="t('Premium template')" /></div></div>
        <div v-if="form.is_premium" class="pricing-fields"><div class="field-grid"><div class="form-field"><label for="price-currency">{{ t('Currency') }}</label><Select v-model="form.price_currency" input-id="price-currency" :options="currencyOptions" /></div><div class="form-field"><label for="price-amount">{{ t('Price') }}</label><InputNumber v-model="price" input-id="price-amount" mode="currency" :currency="form.price_currency" :locale="locale === 'es' ? 'es-PE' : 'en-US'" :min="1 / currencyScale" :max="999999999 / currencyScale" :invalid="!!errors.price_amount_minor" /></div></div><div v-for="right in ['can_customize','can_publish','can_download']" :key="right" class="offer-right"><label :for="right">{{ t(right) }}</label><ToggleSwitch v-model="form[right]" :input-id="right" /></div></div>
        <Message v-if="!editing" severity="secondary" :closable="false">{{ t('Save the template details first to upload its project files.') }}</Message></template>
        <div v-if="Object.keys(errors).some(key => !['name','slug','description'].includes(key))" class="field-error" role="alert"><p v-for="(messages, key) in errors" :key="key">{{ messages.map(message => t(message)).join(' ') }}</p></div>
      </form>
      <section v-if="isTemplates && editing" class="admin-editor-form template-version-form"><div class="editor-section-heading"><span class="step-number">03</span><div><h3>{{ t('Project files and versions') }}</h3><p>{{ t('Each upload creates an immutable version. Existing projects keep their original version.') }}</p></div></div><Message v-if="uploadError" severity="error" :closable="false">{{ t(uploadError) }}</Message><div class="form-field"><label>{{ t('Project ZIP') }}</label><FileUpload :key="uploadKey" mode="basic" accept=".zip" :max-file-size="20971520" custom-upload :auto="false" :choose-label="t('Choose ZIP')" :disabled="busy" @select="archive = $event.files[0]" /><small class="field-help">{{ t('Maximum 20 MB compressed. HTML, CSS, JavaScript and bundled assets only.') }}</small></div><div class="form-field"><label for="version-entrypoint">{{ t('HTML entrypoint') }}</label><InputText id="version-entrypoint" v-model="entrypoint" maxlength="200" :disabled="busy" /></div><div class="form-field"><label for="editable-schema">{{ t('Editable properties JSON') }}</label><Textarea id="editable-schema" v-model="editableSchema" rows="7" :disabled="busy" class="schema-input" /><small class="field-help">{{ t('Use data-editable markers with matching keys. Supported types: text, color and image.') }}</small></div><div class="version-actions"><Button type="button" icon="pi pi-upload" :label="t('Upload new version')" :disabled="!archive" :loading="busy" @click="uploadVersion" /><Button v-if="versions.length" type="button" icon="pi pi-eye" :label="t('Preview')" severity="secondary" outlined :disabled="busy" @click="previewContent" /></div><div v-if="versions.length" class="template-version-list"><div v-for="version in versions.slice(0,5)" :key="version.id"><span>{{ t('Version') }} {{ version.number }} / {{ version.entrypoint }}</span><Tag :value="t('thumbnail.' + version.thumbnail_status)" :severity="version.thumbnail_status === 'ready' ? 'success' : 'secondary'" /></div></div></section>
      <template #footer><Button :label="t('Cancel')" severity="secondary" outlined :disabled="busy" @click="visible = false" /><Button type="submit" form="admin-item-form" icon="pi pi-check" :label="t('Save changes')" :loading="busy" /></template>
    </Dialog>
    <Dialog v-model:visible="previewVisible" modal :header="t('Preview')" :style="{ width: '1100px' }" :breakpoints="{ '1150px': '95vw' }" @hide="projectPreview = ''"><div class="workspace-preview-pane"><iframe v-if="projectPreview" :src="projectPreview" sandbox="allow-scripts" referrerpolicy="no-referrer" :title="t('Isolated template preview')"></iframe></div></Dialog>
  </section>
</template>
