<script setup>
import InputText from 'primevue/inputtext'
import Textarea from 'primevue/textarea'
import Select from 'primevue/select'
import ColorPicker from 'primevue/colorpicker'
import SelectButton from 'primevue/selectbutton'
import Message from 'primevue/message'
import FileUpload from 'primevue/fileupload'
import { computed, reactive } from 'vue'
import { useLocale } from '@/core/i18n.js'
import { isValidExternalAudioUrl } from '../audioDrafts.js'

const props = defineProps({
  name: String,
  overrides: Object,
  fields: Array,
  assets: Array,
  audioAssets: Array,
  audioState: { type: Object, default: () => ({}) },
  maxImageUploadBytes: { type: Number, default: 5 * 1024 * 1024 - 1 },
  disabled: Boolean,
  selected: String,
  prefix: String,
  version: Number,
  revision: Number,
})
const emit = defineEmits(['name', 'property', 'upload', 'audio-state'])
const { t } = useLocale()
const colorFormats = reactive({})
const hexDrafts = reactive({})
const externalAudioOption = '__external_audio_url__'
const colorFormatOptions = [
  { label: 'HEX', value: 'hex' },
  { label: 'RGBA', value: 'rgba' },
]
const colorChannels = [
  { key: 'r', label: 'Red channel', short: 'R', max: 255, step: 1 },
  { key: 'g', label: 'Green channel', short: 'G', max: 255, step: 1 },
  { key: 'b', label: 'Blue channel', short: 'B', max: 255, step: 1 },
  { key: 'a', label: 'Alpha channel', short: 'A', max: 1, step: 0.001 },
]
const imageOptions = computed(() =>
  (props.assets || []).map((path, index) => ({
    value: path,
    label: path.startsWith('uploads/') ? t('Uploaded image') + ' ' + (index + 1) : path,
  })),
)
const audioOptions = computed(() => [
  { value: '', label: t('No background music') },
  ...(props.audioAssets || []).map((path) => ({
    value: path,
    label: t('Audio included in ZIP') + ': ' + path,
  })),
  { value: externalAudioOption, label: t('External audio URL') },
])

function audioValue(field) {
  return props.overrides[field.key] ?? field.default
}

function isExternalAudio(field) {
  const mode = props.audioState[field.key]?.mode
  if (mode === 'external') return true
  if (mode === 'source') return false
  return /^https:\/\//i.test(audioValue(field))
}

function externalAudioUrl(field) {
  const state = props.audioState[field.key]
  if (state?.mode === 'external' && typeof state.draft === 'string') return state.draft
  const value = audioValue(field)
  return /^https:\/\//i.test(value) ? value : ''
}

function invalidExternalAudioUrl(field) {
  const value = externalAudioUrl(field)
  return isExternalAudio(field) && value !== '' && !isValidExternalAudioUrl(value)
}

function audioSourceValue(field) {
  return isExternalAudio(field) ? externalAudioOption : audioValue(field)
}

function selectAudioSource(field, value) {
  if (value === externalAudioOption) {
    const current = audioValue(field)
    const existingDraft = isExternalAudio(field) ? externalAudioUrl(field) : ''
    const draft = existingDraft || (/^https:\/\//i.test(current) ? current : '')
    emit('audio-state', field.key, { mode: 'external', draft })
    if (!draft) emit('property', field.key, '')
    return
  }

  emit('audio-state', field.key, { mode: 'source' })
  emit('property', field.key, value)
}

function updateExternalAudioUrl(field, value) {
  emit('audio-state', field.key, { mode: 'external', draft: value })
  if (value === '' || isValidExternalAudioUrl(value)) emit('property', field.key, value)
}

function linkValue(field) {
  return props.overrides[field.key] ?? field.default
}

function updateLink(field, property, value) {
  emit('property', field.key, { ...linkValue(field), [property]: value })
}

function colorValue(field) {
  return props.overrides[field.key] ?? field.default
}

function colorMode(key) {
  return colorFormats[key] ?? 'hex'
}

function setColorMode(key, mode) {
  colorFormats[key] = mode
  delete hexDrafts[key]
}

function parseColor(value) {
  if (typeof value !== 'string') return { r: 0, g: 0, b: 0, a: 1 }

  const hex = value.match(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i)
  if (hex) {
    const digits =
      hex[1].length === 3 ? [...hex[1]].map((channel) => channel + channel).join('') : hex[1]
    return {
      r: Number.parseInt(digits.slice(0, 2), 16),
      g: Number.parseInt(digits.slice(2, 4), 16),
      b: Number.parseInt(digits.slice(4, 6), 16),
      a: digits.length === 8 ? Number.parseInt(digits.slice(6, 8), 16) / 255 : 1,
    }
  }

  const rgbaPattern = new RegExp(
    '^rgba\\(\\s*(\\d{1,3})\\s*,\\s*(\\d{1,3})\\s*,' +
      '\\s*(\\d{1,3})\\s*,\\s*(0(?:\\.\\d{1,3})?|1(?:\\.0{1,3})?)\\s*\\)$',
    'i',
  )
  const rgba = value.match(rgbaPattern)
  if (rgba) {
    return {
      r: Number(rgba[1]),
      g: Number(rgba[2]),
      b: Number(rgba[3]),
      a: Number(rgba[4]),
    }
  }

  return { r: 0, g: 0, b: 0, a: 1 }
}

function colorParts(field) {
  const color = parseColor(colorValue(field))
  return {
    r: Math.min(255, color.r),
    g: Math.min(255, color.g),
    b: Math.min(255, color.b),
    a: Number(Math.max(0, Math.min(1, color.a)).toFixed(3)),
  }
}

function toHexColor(color) {
  const rgb = [color.r, color.g, color.b]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')
  const alpha = Math.round(color.a * 255)

  return `#${rgb}${alpha < 255 ? alpha.toString(16).padStart(2, '0') : ''}`
}

function hexInputValue(field) {
  return hexDrafts[field.key] ?? toHexColor(colorParts(field))
}

function pickerValue(field) {
  return toHexColor(colorParts(field)).slice(1, 7)
}

function rgbaValue(color) {
  const alpha = Number(color.a.toFixed(3)).toString()
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`
}

function updateHexColor(field, value) {
  hexDrafts[field.key] = value
  emit('property', field.key, value)
}

function updateColorChannel(field, channel, rawValue) {
  if (rawValue === '') return

  const value = Number(rawValue)
  if (!Number.isFinite(value)) return

  const color = colorParts(field)
  color[channel] =
    channel === 'a'
      ? Math.max(0, Math.min(1, value))
      : Math.max(0, Math.min(255, Math.round(value)))

  delete hexDrafts[field.key]
  emit('property', field.key, rgbaValue(color))
}

function updatePickerColor(field, value) {
  const selectedColor = parseColor('#' + String(value).replace('#', ''))
  selectedColor.a = colorParts(field).a

  delete hexDrafts[field.key]
  emit(
    'property',
    field.key,
    colorMode(field.key) === 'rgba' ? rgbaValue(selectedColor) : toHexColor(selectedColor),
  )
}
</script>

<template>
  <div class="editor-properties-content">
    <div class="properties-heading">
      <span class="section-kicker">{{ t('Project details') }}</span>
      <h2>{{ t('Make it yours') }}</h2>
      <p>{{ t('Changes are stored in your project. The original stays intact.') }}</p>
    </div>
    <div class="form-field">
      <label :for="prefix + 'project-name'">{{ t('Project name') }}</label>
      <InputText
        :id="prefix + 'project-name'"
        :model-value="name"
        maxlength="160"
        :disabled="disabled"
        @update:model-value="$emit('name', $event)"
      />
    </div>
    <div class="editor-version-info">
      <span>{{ t('Original version') }} {{ version }}</span>
      <span>{{ t('Saved revision') }} {{ revision }}</span>
    </div>
    <h3 class="properties-section-label">{{ t('Editable properties') }}</h3>
    <Message v-if="!fields?.length" severity="secondary" :closable="false">
      {{ t('This version has no configurable properties.') }}
    </Message>
    <div
      v-for="field in fields"
      :key="field.key"
      class="property-field form-field"
      :class="{ selected: selected === field.key }"
    >
      <label :for="prefix + 'prop-' + field.key">{{ t(field.label) }}</label>
      <Textarea
        v-if="field.type === 'text' && field.multiline"
        :id="prefix + 'prop-' + field.key"
        :model-value="overrides[field.key] ?? field.default"
        :rows="field.multiline ? 6 : 3"
        auto-resize
        :maxlength="field.maxLength ?? (field.multiline ? 2000 : 5000)"
        :disabled="disabled"
        @update:model-value="$emit('property', field.key, $event)"
      />
      <InputText
        v-else-if="field.type === 'text'"
        :id="prefix + 'prop-' + field.key"
        :model-value="overrides[field.key] ?? field.default"
        :maxlength="field.maxLength ?? 5000"
        :disabled="disabled"
        @update:model-value="$emit('property', field.key, $event)"
      />
      <InputText
        v-else-if="field.type === 'date'"
        :id="prefix + 'prop-' + field.key"
        type="date"
        min="1900-01-01"
        max="2100-12-31"
        :model-value="overrides[field.key] ?? field.default"
        :disabled="disabled"
        @update:model-value="$emit('property', field.key, $event)"
      />
      <div v-else-if="field.type === 'link'" class="form-field">
        <label :for="prefix + 'prop-' + field.key + '-label'">{{ t('Link text') }}</label>
        <InputText
          :id="prefix + 'prop-' + field.key + '-label'"
          :model-value="linkValue(field).label"
          maxlength="200"
          :disabled="disabled"
          @update:model-value="updateLink(field, 'label', $event)"
        />
        <label :for="prefix + 'prop-' + field.key + '-url'">{{ t('Link URL') }}</label>
        <InputText
          :id="prefix + 'prop-' + field.key + '-url'"
          :model-value="linkValue(field).url"
          maxlength="2048"
          :disabled="disabled"
          @update:model-value="updateLink(field, 'url', $event)"
        />
      </div>
      <div v-else-if="field.type === 'color'" class="color-property">
        <div class="color-property-toolbar">
          <ColorPicker
            :model-value="pickerValue(field)"
            :disabled="disabled"
            :aria-label="t(field.label)"
            @update:model-value="updatePickerColor(field, $event)"
          />
          <SelectButton
            :model-value="colorMode(field.key)"
            :options="colorFormatOptions"
            option-label="label"
            option-value="value"
            :allow-empty="false"
            :aria-label="t('Color format')"
            :disabled="disabled"
            @update:model-value="setColorMode(field.key, $event)"
          />
        </div>
        <InputText
          v-if="colorMode(field.key) === 'hex'"
          :id="prefix + 'prop-' + field.key"
          :model-value="hexInputValue(field)"
          maxlength="9"
          :disabled="disabled"
          :aria-label="t('HEX color value')"
          @update:model-value="updateHexColor(field, $event)"
        />
        <div v-else class="rgba-color-fields">
          <label v-for="channel in colorChannels" :key="channel.key" class="rgba-color-channel">
            <span>{{ channel.short }}</span>
            <input
              :id="
                channel.key === 'r'
                  ? prefix + 'prop-' + field.key
                  : prefix + 'prop-' + field.key + '-' + channel.key
              "
              class="p-inputtext p-component"
              type="number"
              :min="0"
              :max="channel.max"
              :step="channel.step"
              :value="colorParts(field)[channel.key]"
              :aria-label="t(channel.label)"
              :disabled="disabled"
              @change="updateColorChannel(field, channel.key, $event.target.value)"
            />
          </label>
        </div>
      </div>
      <template v-else-if="field.type === 'image'">
        <Select
          :input-id="prefix + 'prop-' + field.key"
          :model-value="overrides[field.key] ?? field.default"
          :options="imageOptions"
          option-label="label"
          option-value="value"
          filter
          :disabled="disabled"
          @update:model-value="$emit('property', field.key, $event)"
        />
        <FileUpload
          mode="basic"
          custom-upload
          auto
          accept="image/png,image/jpeg,image/webp"
          :max-file-size="maxImageUploadBytes"
          :choose-label="t('Upload image')"
          :disabled="disabled"
          @uploader="$emit('upload', field.key, $event.files[0])"
        />
        <small class="field-help">{{
          t('Use a template image or upload PNG, JPEG or WebP under 5 MiB.')
        }}</small>
      </template>
      <template v-else-if="field.type === 'audio'">
        <Select
          :input-id="prefix + 'prop-' + field.key"
          :model-value="audioSourceValue(field)"
          :options="audioOptions"
          option-label="label"
          option-value="value"
          :disabled="disabled"
          @update:model-value="selectAudioSource(field, $event)"
        />
        <InputText
          v-if="isExternalAudio(field)"
          :id="prefix + 'prop-' + field.key + '-url'"
          type="url"
          inputmode="url"
          autocomplete="url"
          maxlength="2048"
          :model-value="externalAudioUrl(field)"
          :placeholder="t('https://example.com/music.mp3')"
          :disabled="disabled"
          :aria-label="t('HTTPS audio URL')"
          :aria-invalid="invalidExternalAudioUrl(field)"
          @update:model-value="updateExternalAudioUrl(field, $event)"
        />
        <small v-if="invalidExternalAudioUrl(field)" class="field-error" role="alert">{{
          t('Enter a valid HTTPS audio URL.')
        }}</small>
        <small class="field-help">{{
          t(
            'Use a direct HTTPS audio URL or an M4A included in the ZIP. An uploaded MP3 takes priority until removed.',
          )
        }}</small>
      </template>
    </div>
  </div>
</template>
