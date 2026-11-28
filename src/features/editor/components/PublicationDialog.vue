<script setup>
import { computed, ref, watch } from 'vue'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { useToast } from 'primevue/usetoast'
import { useLocale } from '@/core/i18n.js'
import { useWorkspaceStore } from '@/shared/stores/workspace.js'
import { workspaceService } from '@/shared/services/workspace.js'
import { guestService } from '@/shared/services/guest.js'
const props = defineProps({ modelValue: Boolean, project: Object, guest: Boolean })
const emit = defineEmits(['update:modelValue', 'published'])
const { t } = useLocale(),
  workspace = useWorkspaceStore(),
  toast = useToast()
const open = computed({
    get: () => props.modelValue,
    set: (value) => emit('update:modelValue', value),
  }),
  subdomain = ref(''),
  busy = ref(false),
  error = ref('')
watch(
  () => props.modelValue,
  (value) => {
    if (value) {
      subdomain.value = props.project?.publication?.subdomain || ''
      error.value = ''
    }
  },
)
async function publish() {
  if (!props.project) return
  busy.value = true
  error.value = ''
  try {
    const publish = props.guest ? guestService.publish : workspaceService.publish
    const result = await publish(props.project.id, {
      subdomain: subdomain.value,
      expected_revision: props.project.last_revision,
    })
    open.value = false
    toast.add({ severity: 'success', summary: t('Project published'), life: 4000 })
    emit('published', result.data)
    if (!props.guest) workspace.refresh().catch(() => {})
  } catch (failure) {
    error.value =
      failure.errors?.subdomain?.map((message) => t(message)).join(' ') || failure.message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Dialog
    v-model:visible="open"
    modal
    :header="t('Publish your project')"
    :style="{ width: '520px' }"
    :breakpoints="{ '600px': '95vw' }"
    :closable="!busy"
    :close-on-escape="!busy"
    ><form
      id="workspace-publish-form"
      class="admin-editor-form publication-form"
      @submit.prevent="publish"
    >
      <Message v-if="error" severity="error" :closable="false">{{ t(error) }}</Message>
      <p>
        {{
          t(
            'Publication uses the latest saved revision. Future edits remain private until you publish again.',
          )
        }}
      </p>
      <Message v-if="guest" severity="info" :closable="false">{{
        t('Guest temporary link countdown begins after its first successful publication.')
      }}</Message>
      <div class="form-field">
        <label for="project-subdomain">{{ t('Subdomain') }}</label><InputText
          id="project-subdomain"
          v-model="subdomain"
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          minlength="3"
          maxlength="40"
          required
          autocomplete="off"
          :disabled="busy"
        /><small v-if="!guest" class="field-help"
          >{{ subdomain || 'your-project' }}.{{
            workspace.overview?.capabilities.publication_domain
          }}</small
        >
      </div>
    </form>
    <template #footer
      ><Button
        :label="t('Cancel')"
        severity="secondary"
        outlined
        :disabled="busy"
        @click="open = false" /><Button
        type="submit"
        form="workspace-publish-form"
        icon="pi pi-globe"
        :label="t('Publish')"
        :loading="busy" /></template
  ></Dialog>
</template>
