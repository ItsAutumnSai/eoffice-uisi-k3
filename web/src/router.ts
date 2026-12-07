import { createRouter, createWebHashHistory } from 'vue-router';
import AppShell from './components/AppShell.vue';
import { useSession } from './stores/session';
import { useUi } from './stores/ui';
import ApprovedListView from './views/ApprovedListView.vue';
import DocumentDetailView from './views/DocumentDetailView.vue';
import DocumentListView from './views/DocumentListView.vue';
import KorinInboxView from './views/KorinInboxView.vue';
import LoginView from './views/LoginView.vue';
import SsoView from './views/SsoView.vue';
import TemplatePickerView from './views/TemplatePickerView.vue';

// The editor (TipTap) and the admin pages load on first use.
const EditorView = () => import('./views/EditorView.vue');
const AdminView = () => import('./views/AdminView.vue');
const TemplateEditorView = () => import('./views/TemplateEditorView.vue');

// Hash URLs (#/dokumen/5) keep old links working and let Google sign-in return to /#/sso.
export const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: '/login', component: LoginView, meta: { public: true } },
    { path: '/sso', component: SsoView, meta: { public: true } },
    {
      path: '/',
      component: AppShell,
      children: [
        {
          path: '',
          component: DocumentListView,
          props: () => ({ mode: useSession().user?.role === 'HEAD' ? 'queue' : 'mine' }),
          meta: { nav: 'home' },
          // Kepala Kemahasiswaan starts on the approved letters of every division.
          beforeEnter: () => (useSession().user?.role === 'STUDENT_AFFAIRS_HEAD' ? '/disahkan' : true),
        },
        { path: 'surat-saya', component: DocumentListView, props: { mode: 'mine' }, meta: { nav: 'mine', crumb: 'Surat Saya' } },
        { path: 'disahkan', component: ApprovedListView, meta: { nav: 'disahkan', crumb: 'Surat Disahkan', oversight: true } },
        { path: 'dokumen', component: DocumentListView, props: { mode: 'division' }, meta: { nav: 'dokumen', crumb: 'Dokumen Divisi' } },
        {
          path: 'dokumen/:id(\\d+)',
          component: DocumentDetailView,
          props: (route) => ({ id: Number(route.params.id) }),
          meta: { nav: 'dokumen', crumb: 'Detail Dokumen' },
        },
        { path: 'buat', component: TemplatePickerView, meta: { nav: 'buat', crumb: 'Buat Dokumen Baru' } },
        { path: 'buat/kosong', component: EditorView, meta: { nav: 'buat', crumb: 'Buat Dokumen Baru', editor: true } },
        {
          path: 'buat/:templateId(\\d+)',
          component: EditorView,
          props: (route) => ({ templateId: Number(route.params.templateId) }),
          meta: { nav: 'buat', crumb: 'Buat Dokumen Baru', editor: true },
        },
        { path: 'template/baru', component: TemplateEditorView, meta: { nav: 'buat', crumb: 'Template Baru' } },
        {
          path: 'template/:id(\\d+)',
          component: TemplateEditorView,
          props: (route) => ({ id: Number(route.params.id) }),
          meta: { nav: 'buat', crumb: 'Edit Template' },
        },
        {
          path: 'dokumen/:id(\\d+)/edit',
          component: EditorView,
          props: (route) => ({ id: Number(route.params.id) }),
          meta: { nav: 'buat', crumb: 'Edit Dokumen', editor: true },
        },
        { path: 'korin', component: KorinInboxView, meta: { nav: 'korin', crumb: 'Kotak Masuk KORIN' } },
        { path: 'admin', component: AdminView, props: { tab: 'users' }, meta: { nav: 'admin', admin: true, crumb: 'Admin · Pengguna' } },
        { path: 'admin/divisi', component: AdminView, props: { tab: 'divisions' }, meta: { nav: 'admin', admin: true, crumb: 'Admin · Divisi' } },
      ],
    },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
});

router.beforeEach((to) => {
  const session = useSession();
  if (to.meta.public) return to.path === '/login' && session.token ? '/' : true;
  if (!session.token) return '/login';
  if (to.meta.admin && !session.user?.is_admin) return '/';
  if (to.meta.oversight && session.user?.role !== 'STUDENT_AFFAIRS_HEAD') return '/';
  return true;
});

router.afterEach((to) => {
  document.title = 'E-Office UISI';
  useUi().crumb = to.meta.crumb ?? '';
});
