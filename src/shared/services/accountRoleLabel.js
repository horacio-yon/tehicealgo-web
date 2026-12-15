export function accountRoleLabel(role, translate) {
  if (typeof role !== 'string' || !role.trim()) return ''

  const normalizedRole = role.trim().toLocaleLowerCase()
  if (normalizedRole === 'invitado' || normalizedRole === 'guest') {
    return translate('Standard user')
  }

  return translate(role)
}
