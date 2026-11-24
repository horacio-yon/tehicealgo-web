<script setup>
defineProps({
  variant: {
    type: String,
    default: 'wide',
    validator: (value) => ['wide', 'narrow'].includes(value),
  },
})
</script>

<template>
  <div class="page-container" :class="`page-container--${variant}`">
    <slot />
  </div>
</template>
