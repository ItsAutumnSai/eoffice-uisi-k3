/// <reference types="vite/client" />
import 'vue-router';

declare module 'vue-router' {
  interface RouteMeta {
    /** Reachable without signing in. */
    public?: boolean;
    /** Only for admins. */
    admin?: boolean;
    /** Highlighted sidebar item. */
    nav?: 'home' | 'buat' | 'dokumen' | 'korin' | 'admin';
    /** Default breadcrumb; a page may change it (see stores/ui). */
    crumb?: string;
  }
}
