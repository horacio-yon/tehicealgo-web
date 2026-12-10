import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { authService } from '@/shared/services/auth.js'
import { useAuthStore } from './auth.js'

export const useEmailVerificationStore = defineStore('emailVerification', () => {
  const status = ref(null)
  const retryAfterSeconds = ref(0)
  const remainingAttempts = ref(null)
  const verified = computed(() => status.value?.email_verified === true)
  const canResend = computed(() => retryAfterSeconds.value === 0)
  let retryAt = 0
  let countdownTimer = null

  function updateCountdown(seconds = 0) {
    retryAt = Date.now() + Math.max(0, Number(seconds) || 0) * 1000
    retryAfterSeconds.value = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000))
    if (countdownTimer !== null) clearInterval(countdownTimer)
    if (retryAfterSeconds.value > 0) {
      countdownTimer = setInterval(() => {
        retryAfterSeconds.value = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000))
        if (retryAfterSeconds.value === 0) {
          clearInterval(countdownTimer)
          countdownTimer = null
        }
      }, 250)
      countdownTimer.unref?.()
    }
  }

  function applyStatus(data = {}) {
    status.value = { ...status.value, ...data }
    updateCountdown(data.retry_after_seconds ?? 0)
    return status.value
  }

  async function refreshStatus() {
    try {
      const response = await authService.emailVerificationStatus()
      return applyStatus(response.data)
    } catch (failure) {
      if (failure.retryAfterSeconds) updateCountdown(failure.retryAfterSeconds)
      throw failure
    }
  }

  async function sendCode() {
    try {
      const response = await authService.sendEmailVerificationCode()
      return applyStatus(response.data)
    } catch (failure) {
      const delivery = failure.data?.data
      if (delivery) applyStatus(delivery)
      if (failure.retryAfterSeconds) updateCountdown(failure.retryAfterSeconds)
      throw failure
    }
  }

  async function verifyCode(code) {
    remainingAttempts.value = null
    try {
      const response = await authService.verifyEmailCode({ code })
      const auth = useAuthStore()
      auth.user = response.data
      await auth.refreshUser()
      status.value = {
        email_verified: true,
        delivery_status: null,
        can_verify: false,
        retry_after_seconds: 0,
        expires_at: null,
      }
      updateCountdown(0)
      return auth.user
    } catch (failure) {
      remainingAttempts.value = failure.data?.remaining_attempts ?? null
      if (failure.retryAfterSeconds) updateCountdown(failure.retryAfterSeconds)
      throw failure
    }
  }

  async function changeEmail(payload) {
    try {
      const response = await authService.changeEmail(payload)
      useAuthStore().user = response.data
      applyStatus({
        email_verified: false,
        can_verify: response.verification_delivery?.status === 'sent',
        delivery_status: response.verification_delivery?.status || 'pending',
        retry_after_seconds: response.verification_delivery?.retry_after_seconds || 0,
      })
      return response
    } catch (failure) {
      const changedEmail = failure.data?.data
      if (changedEmail) useAuthStore().user = changedEmail
      const delivery = failure.data?.verification_delivery
      if (delivery) {
        applyStatus({
          email_verified: false,
          can_verify: delivery.status === 'sent',
          delivery_status: delivery.status,
          retry_after_seconds: delivery.retry_after_seconds || 0,
        })
      }
      if (failure.retryAfterSeconds) updateCountdown(failure.retryAfterSeconds)
      throw failure
    }
  }

  function initializeFromRegistration(delivery) {
    if (!delivery) return
    applyStatus({
      email_verified: false,
      delivery_status: delivery.status,
      can_verify: delivery.status === 'sent',
      retry_after_seconds: delivery.retry_after_seconds || 0,
    })
  }

  function reset() {
    status.value = null
    remainingAttempts.value = null
    updateCountdown(0)
  }

  return {
    status,
    verified,
    canResend,
    retryAfterSeconds,
    remainingAttempts,
    applyStatus,
    refreshStatus,
    sendCode,
    verifyCode,
    changeEmail,
    initializeFromRegistration,
    reset,
  }
})
