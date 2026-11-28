export async function sessionGuard(to, auth) {
  await auth.bootstrap()
  if (to.meta.requiresAuth && !auth.user)
    return { path: '/login', query: { redirect: to.fullPath } }
  if (to.meta.admin && !auth.canManageTemplates) return '/dashboard'
  if (to.meta.guestOnly && auth.user) return auth.canManageTemplates ? '/admin' : '/dashboard'
}
