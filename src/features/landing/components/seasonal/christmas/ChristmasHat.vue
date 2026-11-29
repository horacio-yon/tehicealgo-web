<script setup>
import './christmas-header.css'
</script>

<template>
  <svg class="christmas-hat" viewBox="0 0 30 22" focusable="false" aria-hidden="true">
    <path d="M4.1 15.5C5.6 9 10.1 4.7 17.2 2.5l4.2 13H4.1Z" fill="#9f334f" />
    <path
      d="M9.2 7.5c2.2-2.1 4.8-3.6 8-4.7l1.1 3.5c-3.1 1-5.5 2.4-7.4 4.4L9.2 7.5Z"
      fill="#c86b78"
    />
    <path
      d="M3.2 14.7c4.1-1.5 11.5-1.8 18.8.1l-.6 3.8c-6.9-1.7-13.5-1.6-18.6.1l.4-4Z"
      fill="#fbf5e9"
    />
    <path d="M4.1 18.3c5.3-1.7 11.4-1.8 17.1-.3" fill="none" stroke="#d8c9b5" stroke-width=".8" />
    <circle cx="23" cy="4.2" r="3.4" fill="#fffaf0" />
    <circle cx="22.2" cy="3.4" r="1.1" fill="#fff" opacity=".86" />
  </svg>
</template>

<style scoped>
.christmas-hat {
  position: absolute;
  z-index: 2;
  top: -5px;
  left: 2px;
  width: 22px;
  height: 18px;
  overflow: visible;
  transform: rotate(-12deg);
  filter: drop-shadow(0 2px 2px rgb(12 7 17 / 32%));
  pointer-events: none;
}
</style>
