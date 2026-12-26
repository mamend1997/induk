export const APP_ROUTES = Object.freeze({
  dashboard: "/dashboard",
  siswa: "/data-siswa",
  alumni: "/data-alumni",
  tahun: "/tahun-pelajaran",
  absensi: "/absensi",
  buku: "/buku-induk",
  nilai: "/nilai-semester",
  subjects: "/mata-pelajaran",
  classes: "/data-kelas",
  transferred: "/siswa-pindah",
  exited: "/siswa-keluar",
  foto: "/foto-semester",
  laporan: "/laporan",
  pengaturan: "/pengaturan/identitas-sekolah",
});

export const SETTINGS_ROUTES = Object.freeze({
  identity: "/pengaturan/identitas-sekolah",
  users: "/pengaturan/manajemen-pengguna",
  trash: "/pengaturan/kotak-sampah",
  activity: "/pengaturan/log-aktivitas",
  backup: "/pengaturan/backup-restore",
});

const SETTINGS_TAB_BY_ROUTE = new Map(
  Object.entries(SETTINGS_ROUTES).map(([tab, route]) => [route, tab]),
);
const APP_TAB_BY_ROUTE = new Map(
  Object.entries(APP_ROUTES)
    .filter(([tab]) => tab !== "pengaturan")
    .map(([tab, route]) => [route, tab]),
);

export function routeForPage(tab, settingsTab = "identity") {
  if (tab === "pengaturan") return SETTINGS_ROUTES[settingsTab] || SETTINGS_ROUTES.identity;
  return APP_ROUTES[tab] || APP_ROUTES.dashboard;
}

export function parseAppRoute(pathname) {
  const route = `/${String(pathname || "").split("/").filter(Boolean).join("/")}`;
  if (route === "/pengaturan") {
    return { tab: "pengaturan", settingsTab: "identity", canonicalPath: SETTINGS_ROUTES.identity };
  }
  const settingsTab = SETTINGS_TAB_BY_ROUTE.get(route);
  if (settingsTab) {
    return { tab: "pengaturan", settingsTab, canonicalPath: route };
  }
  const tab = APP_TAB_BY_ROUTE.get(route) || "dashboard";
  return { tab, settingsTab: "identity", canonicalPath: APP_ROUTES[tab] };
}
