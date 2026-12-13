<script setup>
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { useLocale } from '@/core/i18n.js'
import BrandLogo from '@/shared/components/BrandLogo.vue'
import CookiePreferencesPanel from './CookiePreferencesPanel.vue'
import { publicFooterConfig } from '../config/publicFooter.js'

defineProps({ plansAvailable: { type: Boolean, required: true } })

const { t } = useLocale()
const route = useRoute()
const cookiePanelVisible = ref(false)
const phoneNumber = publicFooterConfig.phone.replace(/[^+\d]/g, '')

const contactChannels = [
  {
    icon: 'pi pi-envelope',
    value: publicFooterConfig.email,
    href: publicFooterConfig.email ? `mailto:${publicFooterConfig.email}` : '',
  },
  {
    icon: 'pi pi-phone',
    value: publicFooterConfig.phone,
    href: phoneNumber ? `tel:${phoneNumber}` : '',
    whatsappHref: phoneNumber.startsWith('+') ? `https://wa.me/${phoneNumber.slice(1)}` : '',
  },
].filter((channel) => channel.href)

const socialChannels = [
  { name: 'Instagram', icon: 'pi pi-instagram', href: publicFooterConfig.social.instagram },
  { name: 'TikTok', icon: 'pi pi-tiktok', href: publicFooterConfig.social.tiktok },
  { name: 'YouTube', icon: 'pi pi-youtube', href: publicFooterConfig.social.youtube },
  { name: 'Facebook', icon: 'pi pi-facebook', href: publicFooterConfig.social.facebook },
]

const developerChannel = publicFooterConfig.developerChannel
</script>

<template>
  <footer class="public-footer">
    <div class="public-footer-main public-container">
      <section class="public-footer-brand-block" aria-labelledby="footer-brand-name">
        <RouterLink class="public-footer-brand" to="/" :aria-label="t('brand.name')">
          <BrandLogo id="footer-brand-name" size="large" />
        </RouterLink>
        <p class="public-footer-manifesto">{{ t('publicFooter.manifesto') }}</p>
      </section>

      <nav
        class="public-footer-group public-footer-group--explore"
        :aria-label="t('public.explore')"
      >
        <h2>{{ t('public.explore') }}</h2>
        <div class="public-footer-links">
          <RouterLink to="/catalog"
            ><i class="pi pi-objects-column" aria-hidden="true"></i>
            <span>{{ t('Collection') }}</span></RouterLink
          >
          <a
            href="/#how"
            :aria-current="route.path === '/' && route.hash === '#how' ? 'location' : undefined"
          >
            <i class="pi pi-play" aria-hidden="true"></i>
            <span>{{ t('gifts.how') }}</span>
          </a>
          <RouterLink v-if="plansAvailable" to="/pricing"
            ><i class="pi pi-gift" aria-hidden="true"></i> <span>{{ t('Plans') }}</span></RouterLink
          >
        </div>
      </nav>

      <nav class="public-footer-group public-footer-group--legal" :aria-label="t('public.legal')">
        <h2>{{ t('public.legal') }}</h2>
        <div class="public-footer-links">
          <RouterLink to="/terms" :aria-current="route.path === '/terms' ? 'page' : undefined">
            <i class="pi pi-file" aria-hidden="true"></i>
            <span>{{ t('public.terms') }}</span>
          </RouterLink>
          <RouterLink to="/privacy" :aria-current="route.path === '/privacy' ? 'page' : undefined">
            <i class="pi pi-shield" aria-hidden="true"></i>
            <span>{{ t('legal.privacy.title') }}</span>
          </RouterLink>
          <RouterLink to="/refunds" :aria-current="route.path === '/refunds' ? 'page' : undefined">
            <i class="pi pi-undo" aria-hidden="true"></i>
            <span>{{ t('legal.refunds.title') }}</span>
          </RouterLink>
          <!-- Temporarily hidden until the complaints workflow is operational. Keep this link for reactivation. -->
          <!--
          <RouterLink
            to="/complaints"
            :aria-current="route.path === '/complaints' ? 'page' : undefined"
          >
            <span>{{ t('legal.complaints.title') }}</span>
          </RouterLink>
          -->
        </div>
      </nav>

      <section
        class="public-footer-group public-footer-contact"
        aria-labelledby="footer-contact-title"
      >
        <h2 id="footer-contact-title">{{ t('publicFooter.contact') }}</h2>
        <div v-if="contactChannels.length" class="public-footer-contact-list">
          <div
            v-for="channel in contactChannels"
            :key="channel.href"
            class="public-footer-contact-row"
          >
            <a
              v-if="channel.whatsappHref"
              class="public-footer-whatsapp"
              :href="channel.whatsappHref"
              target="_blank"
              rel="noopener noreferrer"
              :aria-label="`WhatsApp ${channel.value} · ${t('publicFooter.opensNewTab')}`"
            >
              <i class="pi pi-whatsapp" aria-hidden="true"></i>
              <span>{{ channel.value }}</span>
              <i class="pi pi-external-link" aria-hidden="true"></i>
            </a>
            <a v-else :href="channel.href">
              <i :class="channel.icon" aria-hidden="true"></i>
              <span>{{ channel.value }}</span>
            </a>
          </div>
        </div>

        <div class="public-footer-social-block">
          <h3>{{ t('publicFooter.follow') }}</h3>
          <div class="public-footer-socials" role="group" :aria-label="t('publicFooter.follow')">
            <component
              :is="channel.href ? 'a' : 'span'"
              v-for="channel in socialChannels"
              :key="channel.name"
              class="public-footer-social brand-glass"
              :href="channel.href || undefined"
              :target="channel.href ? '_blank' : undefined"
              :rel="channel.href ? 'noopener noreferrer' : undefined"
              :role="channel.href ? undefined : 'img'"
              :aria-label="`${channel.name} · ${t(channel.href ? 'publicFooter.opensNewTab' : 'publicFooter.linkPending')}`"
              :title="
                channel.href ? channel.name : `${channel.name} · ${t('publicFooter.linkPending')}`
              "
            >
              <i :class="channel.icon" aria-hidden="true"></i>
            </component>
          </div>
        </div>
      </section>
    </div>

    <div class="public-footer-bottom public-container">
      <div class="public-footer-meta">
        <small class="public-footer-copyright">
          © {{ new Date().getFullYear() }} {{ t('brand.name') }}
        </small>
        <button class="public-footer-cookie-link" type="button" @click="cookiePanelVisible = true">
          <span>{{ t('publicFooter.cookiePreferences') }}</span>
        </button>
      </div>

      <component
        :is="developerChannel ? 'a' : 'span'"
        class="public-footer-credit"
        :href="developerChannel || undefined"
        :target="developerChannel ? '_blank' : undefined"
        :rel="developerChannel ? 'noopener noreferrer' : undefined"
        :aria-label="
          developerChannel
            ? `${t('publicFooter.developedBy')} ${t('publicFooter.codeaName')}`
            : undefined
        "
      >
        <img
          src="/codea-con-horacio.jpg"
          alt=""
          class="public-footer-credit-logo"
          loading="lazy"
          decoding="async"
        />
        <span class="public-footer-credit-copy">
          <small>{{ t('publicFooter.developedBy') }}</small>
          <strong>{{ t('publicFooter.codeaName') }}</strong>
        </span>
        <i v-if="developerChannel" class="pi pi-external-link" aria-hidden="true"></i>
      </component>
    </div>
    <CookiePreferencesPanel v-model:visible="cookiePanelVisible" />
  </footer>
</template>
