export const cookieInventory = Object.freeze([
  {
    name: 'laravel-session',
    providerKey: 'legal.inventory.firstParty',
    purposeKey: 'legal.inventory.session.purpose',
    categoryKey: 'legal.inventory.essential',
    durationKey: 'legal.inventory.session.duration',
    storageKey: 'legal.inventory.cookieHttpOnly',
    consentKey: 'legal.inventory.noConsent',
  },
  {
    name: 'XSRF-TOKEN',
    providerKey: 'legal.inventory.firstParty',
    purposeKey: 'legal.inventory.xsrf.purpose',
    categoryKey: 'legal.inventory.essential',
    durationKey: 'legal.inventory.session.duration',
    storageKey: 'legal.inventory.cookieReadable',
    consentKey: 'legal.inventory.noConsent',
  },
  {
    name: 'anonymous_guest_session',
    providerKey: 'legal.inventory.firstParty',
    purposeKey: 'legal.inventory.guest.purpose',
    categoryKey: 'legal.inventory.essential',
    durationKey: 'legal.inventory.guest.duration',
    storageKey: 'legal.inventory.cookieHttpOnly',
    consentKey: 'legal.inventory.noConsent',
  },
  {
    name: 'js.culqi.com/checkout-js',
    providerKey: 'Culqi',
    purposeKey: 'legal.inventory.culqi.purpose',
    categoryKey: 'legal.inventory.payment',
    durationKey: 'legal.inventory.providerDuration',
    storageKey: 'legal.inventory.externalScript',
    consentKey: 'legal.inventory.userInitiated',
  },
  {
    name: 'PayPal / Mercado Pago hosted checkout',
    providerKey: 'PayPal / Mercado Pago',
    purposeKey: 'legal.inventory.hostedPayment.purpose',
    categoryKey: 'legal.inventory.payment',
    durationKey: 'legal.inventory.providerDuration',
    storageKey: 'legal.inventory.externalDomain',
    consentKey: 'legal.inventory.userInitiated',
  },
])

export const browserStorageInventory = Object.freeze([
  {
    names:
      'manage-template.locale · manage-template.theme · manage-template.user-sidebar · manage-template.sidebar',
    providerKey: 'legal.inventory.firstParty',
    purposeKey: 'legal.inventory.preferences.purpose',
    categoryKey: 'legal.inventory.preferences',
    durationKey: 'legal.inventory.untilCleared',
    storageKey: 'legal.inventory.localStorage',
    consentKey: 'legal.inventory.userSelected',
  },
  {
    names: 'manage-template.guest-device-id · manage-template.guest-claim-token',
    providerKey: 'legal.inventory.firstParty',
    purposeKey: 'legal.inventory.guestStorage.purpose',
    categoryKey: 'legal.inventory.essential',
    durationKey: 'legal.inventory.untilCleared',
    storageKey: 'legal.inventory.localStorage',
    consentKey: 'legal.inventory.noConsent',
  },
  {
    names:
      'manage-template.hosted.* · manage-template.checkout.* · manage-template.guest-recovery-notice',
    providerKey: 'legal.inventory.firstParty',
    purposeKey: 'legal.inventory.checkoutStorage.purpose',
    categoryKey: 'legal.inventory.essential',
    durationKey: 'legal.inventory.tabSession',
    storageKey: 'legal.inventory.sessionStorage',
    consentKey: 'legal.inventory.noConsent',
  },
])
