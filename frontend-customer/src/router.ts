import { createRouter, createWebHistory } from 'vue-router'

// Shared so MenuView can warm the chunk: without it the first "view orders" tap waits for the
// lazy chunk (a second or more on dev / slow phones) while the submitted sheet has already closed.
export const loadOrdersView = () => import('./views/OrdersView.vue')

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
            { path: 'orders', name: 'orders', component: loadOrdersView }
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
