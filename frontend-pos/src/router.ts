import { createRouter, createWebHistory } from "vue-router";
import { FEATURES } from "./utils/features";

const routes = [
  { path: "/", redirect: "/tables" },
  {
    path: "/tables",
    name: "tables",
    component: () => import("./views/TablesView.vue"),
  },
  {
    path: "/tables/zone/:zone",
    name: "zone-tables",
    component: () => import("./views/ZoneTablesView.vue"),
  },
  {
    path: "/order/:id",
    name: "order",
    component: () => import("./views/OrderView.vue"),
  },
  {
    path: "/queue",
    name: "queue",
    component: () => import("./views/QueueView.vue"),
  },
  {
    path: "/kitchen",
    name: "kitchen",
    component: () => import("./views/KitchenView.vue"),
  },
  {
    path: "/bills",
    name: "bills",
    // hidden while FEATURES.billsPage is off; the view itself is kept
    ...(FEATURES.billsPage
      ? { component: () => import("./views/BillsView.vue") }
      : { redirect: "/" }),
  },
  {
    path: "/settings",
    name: "settings",
    component: () => import("./views/SettingsView.vue"),
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

export default router;
