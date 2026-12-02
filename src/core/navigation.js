export async function sessionGuard(to, auth) {
  if (!to.meta.requiresAuth && !to.meta.guestOnly) {
    void auth.bootstrap()
    return
  }

  await auth.bootstrap()
  if (to.meta.requiresAuth && !auth.user)
    return { path: '/login', query: { redirect: to.fullPath } }
  if (to.meta.admin && !auth.canManageTemplates) return '/dashboard'
  if (to.meta.guestOnly && auth.user) return auth.canManageTemplates ? '/admin' : '/dashboard'
}
