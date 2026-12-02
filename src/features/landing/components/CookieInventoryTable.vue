<script setup>
import { useLocale } from '@/core/i18n.js'
import { browserStorageInventory, cookieInventory } from '../legal/cookieInventory.js'

const { t } = useLocale()
const rows = [...cookieInventory, ...browserStorageInventory]
</script>

<template>
  <div class="cookie-inventory-wrap">
    <table class="cookie-inventory">
      <caption>
        {{
          t('legal.inventory.caption')
        }}
      </caption>
      <thead>
        <tr>
          <th scope="col">{{ t('legal.inventory.name') }}</th>
          <th scope="col">{{ t('legal.inventory.provider') }}</th>
          <th scope="col">{{ t('legal.inventory.purpose') }}</th>
          <th scope="col">{{ t('legal.inventory.category') }}</th>
          <th scope="col">{{ t('legal.inventory.duration') }}</th>
          <th scope="col">{{ t('legal.inventory.storage') }}</th>
          <th scope="col">{{ t('legal.inventory.consent') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.name || row.names">
          <th scope="row" :data-label="t('legal.inventory.name')">
            {{ row.name || row.names }}
          </th>
          <td :data-label="t('legal.inventory.provider')">
            {{ row.providerKey.startsWith('legal.') ? t(row.providerKey) : row.providerKey }}
          </td>
          <td :data-label="t('legal.inventory.purpose')">{{ t(row.purposeKey) }}</td>
          <td :data-label="t('legal.inventory.category')">{{ t(row.categoryKey) }}</td>
          <td :data-label="t('legal.inventory.duration')">{{ t(row.durationKey) }}</td>
          <td :data-label="t('legal.inventory.storage')">{{ t(row.storageKey) }}</td>
          <td :data-label="t('legal.inventory.consent')">{{ t(row.consentKey) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
