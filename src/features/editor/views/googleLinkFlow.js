import { authService } from '@/shared/services/auth.js'

export async function startGoogleLinkFlow(service = authService) {
  try {
    const result = await service.googleLink()

    return { status: 'authorized', redirectUrl: result?.redirect_url }
  } catch (failure) {
    if (failure?.data?.error !== 'email_control_required') throw failure

    const delivery = await service.sendGoogleLinkEmailCode()

    return { status: 'email_confirmation_required', delivery }
  }
}

export async function verifyGoogleLinkEmailCode(code, service = authService) {
  const result = await service.verifyGoogleLinkEmailCode({ code })
  if (result?.verified !== true) throw new Error('Email confirmation was not completed.')

  const link = await service.googleLink()

  return { status: 'authorized', redirectUrl: link?.redirect_url }
}
