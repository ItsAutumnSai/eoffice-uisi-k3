import { createRouter, createWebHashHistory } from 'vue-router';
import AppShell from './components/AppShell.vue';
import { useSession } from './stores/session';
import { useUi } from './stores/ui';
import ApprovedListView from './views/ApprovedListView.vue';
import ArchiveView from './views/ArchiveView.vue';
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
          meta: { nav: 'home', workspace: true },
        },
        { path: 'disahkan', component: ApprovedListView, props: { processed: false }, meta: { nav: 'disahkan', crumb: 'Surat Masuk', oversight: true } },
        {
          path: 'disahkan/riwayat',
          component: ApprovedListView,
          props: { processed: true },
          meta: { nav: 'riwayat', crumb: 'Riwayat Diproses', oversight: true },
        },
        { path: 'dokumen', component: DocumentListView, props: { mode: 'division' }, meta: { nav: 'dokumen', crumb: 'Dokumen Divisi', workspace: true } },
        {
          path: 'dokumen/:id(\\d+)',
          component: DocumentDetailView,
          props: (route) => ({ id: Number(route.params.id) }),
          meta: { nav: 'dokumen', crumb: 'Detail Dokumen' },
        },
        { path: 'buat', component: TemplatePickerView, meta: { nav: 'buat', crumb: 'Buat Dokumen Baru', workspace: true } },
        { path: 'buat/kosong', component: EditorView, meta: { nav: 'buat', crumb: 'Buat Dokumen Baru', editor: true, workspace: true } },
        {
          path: 'buat/:templateId(\\d+)',
          component: EditorView,
          props: (route) => ({ templateId: Number(route.params.templateId) }),
          meta: { nav: 'buat', crumb: 'Buat Dokumen Baru', editor: true, workspace: true },
        },
        { path: 'template/baru', component: TemplateEditorView, meta: { nav: 'buat', crumb: 'Template Baru', workspace: true } },
        {
          path: 'template/:id(\\d+)',
          component: TemplateEditorView,
          props: (route) => ({ id: Number(route.params.id) }),
          meta: { nav: 'buat', crumb: 'Edit Template', workspace: true },
        },
        {
          path: 'dokumen/:id(\\d+)/edit',
          component: EditorView,
          props: (route) => ({ id: Number(route.params.id) }),
          meta: { nav: 'buat', crumb: 'Edit Dokumen', editor: true, workspace: true },
        },
        { path: 'arsip', component: ArchiveView, meta: { nav: 'arsip', crumb: 'Arsip', filters: true, workspace: true } },
        { path: 'korin', component: KorinInboxView, meta: { nav: 'korin', crumb: 'Kotak Masuk KORIN', workspace: true } },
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
  const oversight = session.user?.role === 'STUDENT_AFFAIRS_HEAD';
  if (to.meta.oversight && !oversight) return '/';
  // Kepala Kemahasiswaan has no division workspace; their start page is Surat Masuk.
  if (to.meta.workspace && oversight) return '/disahkan';
  return true;
});

router.afterEach((to) => {
  document.title = 'E-Office UISI';
  useUi().crumb = to.meta.crumb ?? '';
});
