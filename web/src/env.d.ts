/// <reference types="vite/client" />
import 'vue-router';

declare module 'vue-router' {
  interface RouteMeta {
    /** Reachable without signing in. */
    public?: boolean;
    /** Only for admins. */
    admin?: boolean;
    /** Only for Kepala Kemahasiswaan. */
    oversight?: boolean;
    /** A division workspace page; Kepala Kemahasiswaan has none. */
    workspace?: boolean;
    /** Highlighted sidebar item. */
    nav?: 'home' | 'disahkan' | 'riwayat' | 'buat' | 'dokumen' | 'arsip' | 'korin' | 'admin';
    /** Default breadcrumb; a page may change it (see stores/ui). */
    crumb?: string;
    /** Both editor routes share one view instance, so saving a new draft keeps the editor. */
    editor?: boolean;
    /** The query holds the page's filters: changing it keeps the page instead of reloading it. */
    filters?: boolean;
  }
}
