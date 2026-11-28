<script setup>
defineProps({ message: { type: String, required: true } })
</script>

<template>
  <svg class="auth-gift-artwork" viewBox="0 0 460 290" fill="none">
    <defs>
      <linearGradient id="gift-front" x2="1" y2="1" gradientUnits="objectBoundingBox">
        <stop stop-color="var(--public-art-lilac)" />
        <stop offset="1" stop-color="var(--gift-fold)" />
      </linearGradient>
      <linearGradient id="gift-side" x2="1" y2="0.8" gradientUnits="objectBoundingBox">
        <stop stop-color="var(--gift-fold)" />
        <stop offset="1" stop-color="var(--gift-deep)" />
      </linearGradient>
      <linearGradient id="gift-satin" x2="1" y2="0.5" gradientUnits="objectBoundingBox">
        <stop stop-color="var(--gift-ribbon-shadow)" />
        <stop offset="0.53" stop-color="var(--public-callout-accent)" />
        <stop offset="1" stop-color="var(--gift-ribbon-shadow)" />
      </linearGradient>
      <pattern id="gift-grain" width="4" height="4" patternUnits="userSpaceOnUse">
        <path
          d="M-1 4 4-1M2 5l3-3"
          stroke="var(--public-art-lilac-ink)"
          stroke-opacity=".18"
          stroke-width=".35"
        />
      </pattern>
      <radialGradient id="gift-contact">
        <stop stop-color="var(--gift-contact)" stop-opacity=".75" />
        <stop offset="1" stop-color="var(--gift-contact)" stop-opacity="0" />
      </radialGradient>
    </defs>

    <ellipse cx="241" cy="254" rx="165" ry="29" fill="url(#gift-contact)" />
    <path d="m89 151 142-53 141 53-145 67Z" fill="var(--gift-deep)" />
    <path d="m104 153 128-45 126 45-131 60Z" fill="var(--gift-contact)" />
    <path d="m108 153 120 39 126-39" stroke="var(--gift-fold)" stroke-opacity=".7" />

    <g data-reveal>
      <path d="m183 99 143-8 6 100-143 12Z" fill="var(--gift-deep)" />
      <rect x="178" y="88" width="145" height="111" rx="3" fill="var(--public-art-olive)" />
      <rect
        x="184"
        y="94"
        width="133"
        height="99"
        rx="1"
        stroke="var(--gift-ribbon-shadow)"
        stroke-opacity=".7"
      />
      <path
        d="M250 105v19m-9.5-9.5h19m-16-6.5 13 13m0-13-13 13"
        stroke="var(--public-art-olive-ink)"
        stroke-width=".7"
      />
      <foreignObject x="192" y="130" width="117" height="51">
        <p class="auth-gift-note">{{ message }}</p>
      </foreignObject>
    </g>

    <path d="m89 151 138 50v68L89 217Z" fill="url(#gift-front)" />
    <path d="m227 201 145-50v65l-145 53Z" fill="url(#gift-side)" />
    <path d="m89 151 138 50 145-50v65l-145 53-138-52Z" fill="url(#gift-grain)" />
    <path
      d="m89 151 138 50 145-50M227 201v68"
      stroke="var(--public-art-lilac)"
      stroke-opacity=".87"
    />
    <path d="m145 171 25 9v67l-25-10Zm153 6 25-9v66l-25 9Z" fill="url(#gift-satin)" />
    <path
      d="m149 173 0 65m17-59v65m137-69v66m16-73v66"
      stroke="var(--public-art-olive)"
      stroke-opacity=".46"
      stroke-width=".75"
    />

    <g transform="translate(-42 -70) rotate(-12 228 146)" data-open>
      <path d="m81 143 150-55 149 55-153 56Z" fill="url(#gift-front)" />
      <path d="m81 143 146 56v12L81 155Z" fill="var(--gift-fold)" />
      <path d="m227 199 153-56v12l-153 56Z" fill="var(--gift-deep)" />
      <path d="m81 143 150-55 149 55-153 56Z" fill="url(#gift-grain)" />
      <path d="m81 143 146 56 153-56" stroke="var(--public-art-lilac)" />
      <path d="m138 122 24-9 150 54-25 9Zm6 45 151-55 24 9-151 56Z" fill="url(#gift-satin)" />
      <path
        d="m222 142-40 7-19 30 17-4 11 13 12-27 24-11Zm8 0 28 4 32 19-3-14 16-5-42-12-23 2Z"
        fill="url(#gift-satin)"
      />
      <path
        d="M228 140c-23-31-48-40-53-22-4 12 20 25 53 22Zm0 0c12-30 46-46 55-32 10 17-21 34-55 32Z"
        fill="url(#gift-satin)"
        stroke="var(--gift-ribbon-shadow)"
        stroke-width="1.2"
      />
      <path
        d="M226 137c-20-16-39-21-44-17 5 8 23 14 44 17Zm5 1c17-20 40-29 45-25-1 10-25 20-45 25Z"
        fill="var(--gift-ribbon-shadow)"
        fill-opacity=".7"
      />
      <ellipse cx="229" cy="140" rx="9" ry="6" fill="url(#gift-satin)" />
    </g>
  </svg>
</template>
