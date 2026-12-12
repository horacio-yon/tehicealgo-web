<script setup>
defineProps({
  giftAsset: { type: String, default: '' },
})
</script>

<template>
  <div class="pricing-decorations" aria-hidden="true">
    <img v-if="giftAsset" class="pricing-gift pricing-gift-image" :src="giftAsset" alt="" />
    <!-- Keep a vector fallback for environments that do not provide a gift asset. -->
    <svg v-else class="pricing-gift" viewBox="0 0 190 155" fill="none">
      <defs>
        <linearGradient
          id="pricing-gift-front"
          x1="40"
          y1="65"
          x2="140"
          y2="140"
          gradientUnits="userSpaceOnUse"
        >
          <stop stop-color="#8E52A7" />
          <stop offset="1" stop-color="#51265F" />
        </linearGradient>
        <linearGradient
          id="pricing-gift-side"
          x1="128"
          y1="62"
          x2="166"
          y2="124"
          gradientUnits="userSpaceOnUse"
        >
          <stop stop-color="#6E3D81" />
          <stop offset="1" stop-color="#382044" />
        </linearGradient>
        <linearGradient
          id="pricing-gift-gold"
          x1="55"
          y1="45"
          x2="137"
          y2="92"
          gradientUnits="userSpaceOnUse"
        >
          <stop stop-color="#FFE7A6" />
          <stop offset=".5" stop-color="#E4A947" />
          <stop offset="1" stop-color="#FFF0BC" />
        </linearGradient>
        <filter
          id="pricing-gift-shadow"
          x="12"
          y="12"
          width="165"
          height="140"
          color-interpolation-filters="sRGB"
          filterUnits="userSpaceOnUse"
        >
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>
      <ellipse
        cx="94"
        cy="126"
        rx="67"
        ry="15"
        fill="#A764C8"
        opacity=".26"
        filter="url(#pricing-gift-shadow)"
      />
      <path d="m42 66 83-18 34 18-81 21-36-21Z" fill="#C996E1" stroke="#E7C1F3" stroke-width="2" />
      <path
        d="m78 87 81-21v51l-81 25V87Z"
        fill="url(#pricing-gift-side)"
        stroke="#A96CC0"
        stroke-width="2"
      />
      <path
        d="m42 66 36 21v55L42 117V66Z"
        fill="url(#pricing-gift-front)"
        stroke="#AA70C0"
        stroke-width="2"
      />
      <path d="m95 52 20-4 35 18-19 5-36-19Z" fill="url(#pricing-gift-gold)" />
      <path d="m58 76 10 6v54l-10-6V76Z" fill="url(#pricing-gift-gold)" />
      <path d="m120 76 11-3v51l-11 4V76Z" fill="url(#pricing-gift-gold)" />
      <path
        d="M88 48c-13-6-16-18-9-23 8-5 21 5 27 21m1 0c8-15 24-23 31-16 6 7-2 18-20 25"
        stroke="url(#pricing-gift-gold)"
        stroke-width="9"
        stroke-linecap="round"
      />
      <path d="m104 52 7 1 5 16-12 3-7-16 7-4Z" fill="url(#pricing-gift-gold)" />
      <path
        d="M22 49v17m-8-8h17m116-30v12m-6-6h12"
        stroke="#FFE5A0"
        stroke-linecap="round"
        stroke-width="2"
      />
      <path d="m165 34 2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5Z" fill="#FFE5A0" />
    </svg>
    <svg class="pricing-heart-trail" viewBox="0 0 250 150" fill="none">
      <path
        d="M4 108c40 10 72 10 100-3 20-9 34-24 43-31-10-9-15-19-15-29 0-11 8-19 19-19 9 0 15 6 18 15 3-9 9-15 18-15 11 0 19 8 19 19 0 17-18 32-37 45 15 9 34 16 54 19 15 2 29 0 43-6"
        stroke="currentColor"
        stroke-width="2.1"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  </div>
</template>

<style scoped>
.pricing-decorations {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
}

.pricing-gift {
  position: absolute;
  top: 0;
  left: clamp(0px, 1vw, 20px);
  width: clamp(116px, 13vw, 184px);
  height: auto;
  overflow: visible;
  filter: drop-shadow(0 8px 18px color-mix(in srgb, #b767d2 22%, transparent));
}

.pricing-gift-image {
  width: clamp(116px, 12vw, 164px);
  object-fit: contain;
}

.pricing-heart-trail {
  position: absolute;
  top: 1px;
  right: clamp(0px, 1vw, 20px);
  width: clamp(144px, 17vw, 240px);
  height: auto;
  color: #f3c976;
  filter: drop-shadow(0 0 9px color-mix(in srgb, #f5c66b 28%, transparent));
}

@media (max-width: 900px) {
  .pricing-gift {
    left: 0;
    width: 112px;
    opacity: 0.66;
  }

  .pricing-heart-trail {
    right: 0;
    width: 140px;
    opacity: 0.7;
  }
}

@media (max-width: 640px) {
  .pricing-gift,
  .pricing-heart-trail {
    display: none;
  }
}
</style>
