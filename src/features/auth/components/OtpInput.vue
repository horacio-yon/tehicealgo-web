<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useLocale } from '@/core/i18n.js'

const props = defineProps({
  disabled: { type: Boolean, default: false },
  invalid: { type: Boolean, default: false },
})
const emit = defineEmits(['complete', 'update:modelValue'])
const { t } = useLocale()
const digits = ref(Array(6).fill(''))
const fields = ref([])
const code = computed(() => digits.value.join(''))
let lastCompleted = ''

function focus(index) {
  fields.value[index]?.focus()
  fields.value[index]?.select?.()
}

function publish() {
  const value = code.value
  emit('update:modelValue', value)
  if (value.length === 6 && /^\d{6}$/.test(value) && value !== lastCompleted) {
    lastCompleted = value
    emit('complete', value)
  } else if (value.length < 6) {
    lastCompleted = ''
  }
}

function updateFromInput(index, event) {
  const input = event.target
  const entered = input.value.replace(/\D/g, '')
  const next = [...digits.value]

  if (entered.length > 1) {
    const start = entered.length === 6 ? 0 : index
    const values = entered.slice(0, 6 - start).split('')
    values.forEach((digit, offset) => {
      next[start + offset] = digit
    })
    const focusIndex = Math.min(start + values.length, 5)
    digits.value = next
    publish()
    focus(focusIndex)
    return
  }

  next[index] = entered.slice(-1)
  digits.value = next
  publish()
  if (entered && index < 5) focus(index + 1)
}

function onPaste(event, index) {
  const pasted = event.clipboardData?.getData('text')?.replace(/\D/g, '') || ''
  if (!pasted) return
  event.preventDefault()
  const next = [...digits.value]
  const start = pasted.length === 6 ? 0 : index
  pasted
    .slice(0, 6 - start)
    .split('')
    .forEach((digit, offset) => {
      next[start + offset] = digit
    })
  digits.value = next
  publish()
  focus(Math.min(start + pasted.length, 5))
}

function onKeydown(event, index) {
  if (event.key === 'Backspace' && !digits.value[index] && index > 0) {
    event.preventDefault()
    digits.value[index - 1] = ''
    publish()
    focus(index - 1)
  } else if (event.key === 'ArrowLeft' && index > 0) {
    event.preventDefault()
    focus(index - 1)
  } else if (event.key === 'ArrowRight' && index < 5) {
    event.preventDefault()
    focus(index + 1)
  }
}

function clear() {
  digits.value = Array(6).fill('')
  lastCompleted = ''
  publish()
  nextTick(() => focus(0))
}

watch(
  () => props.disabled,
  (disabled) => {
    if (!disabled) nextTick(() => focus(0))
  },
)

onMounted(() => nextTick(() => focus(0)))
defineExpose({ clear, focusFirst: () => focus(0) })
</script>

<template>
  <div class="otp-input" role="group" :aria-label="t('emailVerification.codeGroup')">
    <input
      v-for="(_, index) in digits"
      :key="index"
      :ref="(element) => (fields[index] = element)"
      :value="digits[index]"
      type="text"
      inputmode="numeric"
      pattern="[0-9]*"
      maxlength="6"
      :autocomplete="index === 0 ? 'one-time-code' : 'off'"
      :aria-label="t('emailVerification.digitLabel', { number: index + 1 })"
      :aria-invalid="invalid ? 'true' : 'false'"
      :disabled="disabled"
      :data-otp-index="index"
      @input="updateFromInput(index, $event)"
      @paste="onPaste($event, index)"
      @keydown="onKeydown($event, index)"
    />
  </div>
</template>

<style scoped>
.otp-input {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: clamp(7px, 1.5vw, 13px);
  width: min(100%, 424px);
  margin-inline: auto;
}

.otp-input input {
  width: 100%;
  min-width: 0;
  min-height: 68px;
  aspect-ratio: 0.9;
  padding: 0;
  border: 1.5px solid var(--public-border);
  border-radius: 15px;
  outline: none;
  background: var(--public-surface);
  color: var(--public-text);
  text-align: center;
  font: 700 clamp(21px, 4vw, 29px) / 1 var(--public-body-font);
  box-shadow: inset 0 1px 2px rgb(50 20 80 / 3%);
  transition:
    border-color 150ms ease,
    box-shadow 150ms ease;
}

.otp-input input:focus-visible {
  border-color: var(--public-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--public-accent) 24%, transparent);
}

.otp-input input[aria-invalid='true'] {
  border-color: var(--public-error);
}

.otp-input input:disabled {
  opacity: 0.68;
}

@media (max-width: 440px) {
  .otp-input {
    gap: 6px;
  }

  .otp-input input {
    min-height: 54px;
    border-radius: 11px;
  }
}
</style>
