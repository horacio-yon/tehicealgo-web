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
  useGeneratedLink = ref(false),
  busy = ref(false),
  error = ref('')
const canChooseCustomSubdomain = computed(
  () => !props.guest && Boolean(workspace.overview?.capabilities?.custom_publication_subdomain),
)
const publishedCustomSubdomain = computed(() =>
  props.project?.publication?.is_custom_subdomain ? props.project.publication.subdomain || '' : '',
)
const hasPublishedCustomSubdomain = computed(() => Boolean(publishedCustomSubdomain.value))
const isChangingPublishedSubdomain = computed(
  () =>
    hasPublishedCustomSubdomain.value &&
    !useGeneratedLink.value &&
    Boolean(subdomain.value.trim()) &&
    subdomain.value.trim() !== publishedCustomSubdomain.value,
)
watch(
  () => props.modelValue,
  (value) => {
    if (value) {
      const publication = props.project?.publication
      subdomain.value = publication?.is_custom_subdomain ? publication.subdomain || '' : ''
      useGeneratedLink.value = false
      error.value = ''
    }
  },
)
function switchToGeneratedLink() {
  useGeneratedLink.value = true
  subdomain.value = ''
}
function keepCustomSubdomain() {
  useGeneratedLink.value = false
  subdomain.value = publishedCustomSubdomain.value
}
async function publish() {
  if (!props.project) return
  busy.value = true
  error.value = ''
  try {
    const publish = props.guest ? guestService.publish : workspaceService.publish
    const payload = {
      expected_revision: props.project.last_revision,
    }
    if (useGeneratedLink.value) payload.subdomain = null
    else if (canChooseCustomSubdomain.value && subdomain.value.trim()) {
      payload.subdomain = subdomain.value.trim()
    }
    const result = await publish(props.project.id, payload)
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
      <div v-if="canChooseCustomSubdomain && !useGeneratedLink" class="form-field">
        <label for="project-subdomain">{{ t('Custom subdomain (optional)') }}</label>
        <InputText
          id="project-subdomain"
          v-model="subdomain"
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          minlength="3"
          maxlength="40"
          autocomplete="off"
          :disabled="busy"
        />
        <small v-if="subdomain" class="field-help">
          {{ subdomain }}.{{ workspace.overview?.capabilities.publication_domain }}
        </small>
        <small v-else-if="hasPublishedCustomSubdomain" class="field-help">
          {{ t('Leave empty to keep the current custom link.') }}
        </small>
        <small v-else-if="project?.publication" class="field-help">
          {{ t('Leave empty to keep the current generated link.') }}
        </small>
        <small v-else class="field-help">{{
          t('Leave empty to use a generated private link.')
        }}</small>
        <Message v-if="isChangingPublishedSubdomain" severity="warn" :closable="false">
          {{ t('Changing the published subdomain will make the current URL stop working.') }}
        </Message>
      </div>
      <Message
        v-else-if="useGeneratedLink && hasPublishedCustomSubdomain"
        severity="warn"
        :closable="false"
      >
        {{
          t(
            'Switching to a generated link will replace the custom subdomain, so its current URL will stop working.',
          )
        }}
        <Button
          type="button"
          link
          size="small"
          data-keep-custom-subdomain
          :label="t('Keep the current custom subdomain')"
          :disabled="busy"
          @click="keepCustomSubdomain"
        />
      </Message>
      <Message v-else-if="hasPublishedCustomSubdomain" severity="info" :closable="false">
        {{
          t(
            'Your current custom link will be kept. Changing its name requires an active subscription.',
          )
        }}
      </Message>
      <Message v-else severity="info" :closable="false">
        {{ t('Your link is generated automatically on the isolated publication domain.') }}
      </Message>
      <Button
        v-if="hasPublishedCustomSubdomain && !useGeneratedLink && !guest"
        type="button"
        link
        size="small"
        data-use-generated-link
        :label="t('Use a generated link')"
        :disabled="busy"
        @click="switchToGeneratedLink"
      />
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
