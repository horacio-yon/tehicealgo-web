import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/shared/stores/auth.js'
import { sessionGuard } from '@/core/navigation.js'
import { setLocale } from '@/core/i18n.js'
const AdminLayout = () => import('./layouts/AdminLayout.vue')
const AdminOverview = () => import('@/features/admin/views/AdminOverview.vue')
const AdminTemplatesView = () => import('@/features/admin/views/AdminTemplatesView.vue')
const AdminUsersView = () => import('@/features/admin/views/AdminUsersView.vue')
const AdminModuleView = () => import('@/features/admin/views/AdminModuleView.vue')
const UserDashboardLayout = () => import('./layouts/UserDashboardLayout.vue')
const UserWorkspaceView = () => import('@/features/editor/views/UserWorkspaceView.vue')
const UserActivityView = () => import('@/features/editor/views/UserActivityView.vue')
const UserSubscriptionView = () => import('@/features/editor/views/UserSubscriptionView.vue')
const UserSettingsView = () => import('@/features/editor/views/UserSettingsView.vue')
const PaymentNotificationHistory = () =>
  import('@/features/editor/views/PaymentNotificationHistory.vue')
const ProjectEditor = () => import('@/features/editor/views/ProjectEditor.vue')
const GuestProjectEditor = () => import('@/features/editor/views/GuestProjectEditor.vue')
const PlanPricingView = () => import('@/features/landing/views/PlanPricingView.vue')
const VerifyEmailView = () => import('@/features/auth/views/VerifyEmailView.vue')

const empty = { render: () => null }
export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', component: empty, meta: { screen: 'home', seoPage: 'home' } },
    ...['es', 'en'].flatMap((locale) => [
      {
        path: `/${locale}`,
        component: empty,
        meta: { screen: 'home', seoPage: 'home', locale, localizedSeo: true },
      },
      {
        path: `/${locale}/catalog`,
        component: empty,
        meta: { screen: 'catalog', seoPage: 'catalog', locale, localizedSeo: true },
      },
      {
        path: `/${locale}/pricing`,
        component: PlanPricingView,
        meta: { screen: 'pricing', seoPage: 'pricing', locale, localizedSeo: true },
      },
    ]),
    { path: '/terms', component: empty, meta: { screen: 'terms' } },
    { path: '/privacy', component: empty, meta: { screen: 'privacy' } },
    { path: '/refunds', component: empty, meta: { screen: 'refunds' } },
    { path: '/complaints', component: empty, meta: { screen: 'complaints' } },
    {
      path: '/pricing',
      component: PlanPricingView,
      meta: { screen: 'pricing', title: 'Plans and prices', seoPage: 'pricing' },
    },
    {
      path: '/catalog',
      component: empty,
      meta: { screen: 'catalog', seoPage: 'catalog' },
    },
    ...['login', 'register', 'forgot-password', 'reset-password'].map((screen) => ({
      path: '/' + screen,
      component: empty,
      meta: { screen, robots: 'noindex', guestOnly: ['login', 'register'].includes(screen) },
    })),
    {
      path: '/verify-email',
      component: VerifyEmailView,
      meta: {
        screen: 'verify-email',
        requiresAuth: true,
        robots: 'noindex',
        title: 'Verify your email',
      },
    },
    {
      path: '/dashboard',
      component: UserDashboardLayout,
      meta: { screen: 'workspace', requiresAuth: true, robots: 'noindex' },
      children: [
        {
          path: 'payment-return',
          component: () => import('@/features/checkout/views/HostedPaymentReturn.vue'),
          meta: { title: 'Check payment status' },
        },
        {
          path: '',
          component: UserWorkspaceView,
          props: { mode: 'home' },
          meta: { title: 'Home' },
        },
        {
          path: 'templates',
          component: UserWorkspaceView,
          props: { mode: 'projects' },
          meta: { title: 'My templates' },
        },
        {
          path: 'explore',
          component: UserWorkspaceView,
          props: { mode: 'explore' },
          meta: { title: 'Explore' },
        },
        {
          path: 'publications',
          component: UserWorkspaceView,
          props: { mode: 'publications' },
          meta: { title: 'My publications' },
        },
        {
          path: 'purchases',
          component: UserActivityView,
          props: { kind: 'purchases' },
          meta: { title: 'Purchases' },
        },
        {
          path: 'downloads',
          component: UserActivityView,
          props: { kind: 'downloads' },
          meta: { title: 'Downloads' },
        },
        {
          path: 'notifications',
          component: PaymentNotificationHistory,
          props: { admin: false },
          meta: { title: 'notifications.historyTitle' },
        },
        { path: 'subscription', component: UserSubscriptionView, meta: { title: 'Subscription' } },
        { path: 'settings', component: UserSettingsView, meta: { title: 'Settings' } },
      ],
    },
    {
      path: '/editor/projects/:id(\\d+)',
      component: ProjectEditor,
      meta: { screen: 'editor', requiresAuth: true, robots: 'noindex' },
    },
    {
      path: '/guest/projects/:id(\\d+)',
      component: GuestProjectEditor,
      meta: { screen: 'guest-editor', robots: 'noindex' },
    },
    {
      path: '/admin',
      component: AdminLayout,
      meta: { screen: 'admin', requiresAuth: true, admin: true, robots: 'noindex' },
      children: [
        { path: '', name: 'admin', component: AdminOverview, meta: { title: 'Overview' } },
        {
          path: 'templates',
          component: AdminTemplatesView,
          props: { mode: 'templates' },
          meta: { title: 'Manage templates' },
        },
        {
          path: 'categories',
          component: AdminTemplatesView,
          props: { mode: 'categories' },
          meta: { title: 'Categories' },
        },
        {
          path: 'tags',
          component: AdminTemplatesView,
          props: { mode: 'tags' },
          meta: { title: 'Tags' },
        },
        { path: 'users', component: AdminUsersView, meta: { title: 'Users' } },
        {
          path: 'notifications',
          component: PaymentNotificationHistory,
          props: { admin: true },
          meta: { title: 'notifications.historyTitle' },
        },
        ...['roles', 'purchases', 'payments', 'plans', 'settings'].map((section) => ({
          path: section,
          component: AdminModuleView,
          props: { section },
          meta: { title: section[0].toUpperCase() + section.slice(1) },
        })),
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior(to, from, saved) {
    return saved || (to.path !== from.path ? { top: 0 } : undefined)
  },
})
router.beforeEach((to) => {
  if (to.meta.locale) setLocale(to.meta.locale)
  return sessionGuard(to, useAuthStore())
})
