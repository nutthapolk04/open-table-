import { createRouter, createWebHistory } from 'vue-router'

const routes = [
    { path: '/', redirect: '/table/demo' },
    {
        path: '/table/fixed/:tableId',
        name: 'fixed-table',
        component: () => import('./views/FixedTableRedirect.vue')
    },
    {
        path: '/table/:sessionId',
        component: () => import('./views/TableLayout.vue'),
        children: [
            { path: '', name: 'menu', component: () => import('./views/MenuView.vue') },
            { path: 'orders', name: 'orders', component: () => import('./views/OrdersView.vue') }
        ]
    },
    // Catch-all to prevent blank screen
    { path: '/:pathMatch(.*)*', redirect: '/table/demo' }
]

const router = createRouter({
    history: createWebHistory(),
    routes
})

export default router
