const express = require('express');
const router = express.Router();
const zoneController = require('../controllers/zoneController');
const menuController = require('../controllers/menuController');
const sessionController = require('../controllers/sessionController');
const debugController = require('../controllers/debugController');
const qrController = require('../controllers/qrController');
const orderingController = require('../controllers/orderingController');
const deviceController = require('../controllers/deviceController');
const billController = require('../controllers/billController');
const kitchenController = require('../controllers/kitchenController');
const settingsController = require('../controllers/settingsController');

// Debug/Admin Routes
router.post('/debug/seed', debugController.runSeed);

// Zone & Table Routes
router.get('/zones', zoneController.getZones);
router.post('/zones', zoneController.createZone);
router.get('/tables', zoneController.getTables);
router.post('/tables', zoneController.createTable);
router.delete('/zones/:id', zoneController.deleteZone);
router.delete('/tables/:id', zoneController.deleteTable);
router.patch('/tables/:id', zoneController.updateTable);
router.patch('/zones/:id', zoneController.updateZone);

// Menu & Category & Tier Routes
router.get('/categories', menuController.getCategories);
router.post('/categories', menuController.createCategory);
router.get('/tiers', menuController.getTiers);
router.post('/tiers', menuController.createTier);
router.post('/menus', menuController.createMenu);
router.patch('/menus/:id/status', menuController.updateMenuStatus);

// Session & Order Routes
router.get('/sessions/:id', sessionController.getSessionById);
router.post('/sessions/open', sessionController.openSession);
router.post('/sessions/close', sessionController.closeSession);
router.post('/orders', orderingController.placeOrder);
router.post('/sessions/move', sessionController.moveSession);
router.post('/sessions/merge', sessionController.mergeSessions);
router.get('/tables/:tableId/session/active', sessionController.getActiveSessionByTable);
router.get('/tables/:id/qr-image', qrController.generateTableQR);

router.get('/tiers/:id/menu', menuController.getTierMenu);
router.get('/menus', menuController.getAllMenus);

// Table ordering flow (table -> cashier -> kitchen -> bill), statuses as in UPOS V3
router.get('/sessions/:id/menu', orderingController.getSessionMenu);
router.get('/orders/pending', orderingController.listPending);
router.put('/orders/items/send-kitchen', orderingController.sendKitchen);
router.put('/orders/items/sending', orderingController.markSending);
router.put('/orders/items/served', orderingController.markServed);
router.post('/orders/items/cancel', orderingController.cancelItems);
router.get('/kitchen/items', kitchenController.listKitchenItems);
router.put('/orders/items/kitchen-done', orderingController.kitchenDone);
router.put('/orders/items/printed', kitchenController.markPrinted);
router.get('/kitchens', kitchenController.listKitchens);
router.post('/kitchens', kitchenController.createKitchen);
router.patch('/kitchens/:id', kitchenController.updateKitchen);
router.patch('/menus/:id/kitchen', kitchenController.setMenuKitchen);
router.get('/sessions/:id/bill', billController.getBill);
router.post('/sessions/:id/checkout', billController.checkout);
router.post('/bills/:id/confirm', billController.confirmPayment);
router.post('/bills/:id/cancel-payment', billController.cancelPayment);
router.get('/bills', billController.listBills);
router.get('/bills/:id', billController.getBillById);
router.post('/bills/:id/void', billController.voidBill);
router.patch('/sessions/:id', sessionController.updateSession);
router.post('/sessions/combine-tables', sessionController.combineTables);
router.post('/sessions/:id/ungroup', sessionController.ungroupSession);
router.get('/settings', settingsController.getSettings);
router.patch('/settings', settingsController.updateSettings);
router.post('/sessions/:id/service-requests', orderingController.requestService);
router.get('/service-requests', orderingController.listServiceRequests);
router.patch('/service-requests/:id/resolve', orderingController.resolveServiceRequest);

// Phones joining a table: late joiners wait for the cashier
router.post('/sessions/:id/join', deviceController.join);
router.get('/device-requests', deviceController.listRequests);
router.patch('/device-requests/:id/approve', deviceController.approve);
router.patch('/device-requests/:id/reject', deviceController.reject);

module.exports = router;
