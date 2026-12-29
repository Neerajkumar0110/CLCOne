const express = require('express');
const { catchErrors } = require('../../handlers/errorHandlers');
const router = express.Router();

const appControllers = require('../../controllers/appControllers');
const { routesList } = require('../../models/utils');
const { singleStorageUpload } = require('../../middlewares/uploadMiddleware');

// Team Leader (2026-12-06): Quotes / Orders list only their own + their team's
// records (owner name); one team member via ?agent=. Everyone else unchanged.
const TL_OWNER_SCOPED = ['salesquote', 'salesorder'];
function teamLeaderOwnerScoped(entity, controller) {
  const wrap = (method, scopedFn) => async (req, res) => {
    if (!req.admin || req.admin.role !== 'Team Leader') return controller[method](req, res);
    const mongoose = require('mongoose');
    const { resolveScope, memberNarrowing } = require('../../services/access/salesScope');
    const { teamMemberNames } = await resolveScope(req.admin);
    const names = teamMemberNames && teamMemberNames.length ? teamMemberNames : [req.admin.name];
    const one = memberNarrowing(req, names);
    const modelName = mongoose.modelNames().find((n) => n.toLowerCase() === entity);
    return require('../../services/access/scopedCrud')[scopedFn](mongoose.model(modelName), req, res, { owner: one ? one : { $in: names } });
  };
  return { ...controller, list: wrap('list', 'scopedPaginatedList'), listAll: wrap('listAll', 'scopedListAll'), search: wrap('search', 'scopedSearch'), filter: wrap('filter', 'scopedFilter') };
}

const routerApp = (entity, controllerIn) => {
  const controller = TL_OWNER_SCOPED.includes(entity) ? teamLeaderOwnerScoped(entity, controllerIn) : controllerIn;
  router.route(`/${entity}/create`).post(catchErrors(controller['create']));
  router.route(`/${entity}/read/:id`).get(catchErrors(controller['read']));
  router.route(`/${entity}/update/:id`).patch(catchErrors(controller['update']));
  router.route(`/${entity}/delete/:id`).delete(catchErrors(controller['delete']));
  router.route(`/${entity}/search`).get(catchErrors(controller['search']));
  router.route(`/${entity}/list`).get(catchErrors(controller['list']));
  router.route(`/${entity}/listAll`).get(catchErrors(controller['listAll']));
  router.route(`/${entity}/filter`).get(catchErrors(controller['filter']));
  router.route(`/${entity}/summary`).get(catchErrors(controller['summary']));

  if (entity === 'invoice' || entity === 'quote' || entity === 'payment') {
    router.route(`/${entity}/mail`).post(catchErrors(controller['mail']));
  }

  if (entity === 'quote') {
    router.route(`/${entity}/convert/:id`).get(catchErrors(controller['convert']));
  }

  if (entity === 'lead') {
    router
      .route(`/${entity}/import`)
      .post(
        singleStorageUpload({ entity: 'lead', fieldName: 'file', fileType: 'default' }),
        catchErrors(controller['import'])
      );
    router.route(`/${entity}/export`).get(catchErrors(controller['export']));
    router.route(`/${entity}/team-stats`).get(catchErrors(controller['teamStats']));
    router.route(`/${entity}/stage-stats`).get(catchErrors(controller['stageStats']));
    router.route(`/${entity}/by-stage`).get(catchErrors(controller['byStage']));
    router.route(`/${entity}/my-contacts`).get(catchErrors(controller['myContacts']));
    router.route(`/${entity}/assign-owner`).post(catchErrors(controller['assignOwner']));
    router.route(`/${entity}/full-detail`).get(catchErrors(controller['fullDetail']));
    // Marketing › Capture Form (Overview / All Leads / Sources / Form Builder)
    // — leadController/insights.js + captureForm.js
    router.route(`/${entity}/insights`).get(catchErrors(controller['insights']));
    router.route(`/${entity}/insights/list`).get(catchErrors(controller['insightsList']));
    router.route(`/${entity}/insights/export`).get(catchErrors(controller['insightsExport']));
    router.route(`/${entity}/insights/note`).post(catchErrors(controller['insightsNote']));
    router.route(`/${entity}/capture-form`).get(catchErrors(controller['captureFormGet'])).put(catchErrors(controller['captureFormSave']));
  }

  if (entity === 'team') {
    router.route(`/${entity}/mine`).get(catchErrors(controller['mine']));
    router.route(`/${entity}/all`).get(catchErrors(controller['all']));
    router.route(`/${entity}/my-pool`).get(catchErrors(controller['myPool']));
    router.route(`/${entity}/my-add`).post(catchErrors(controller['myAdd']));
    router.route(`/${entity}/my-remove`).post(catchErrors(controller['myRemove']));
  }

  if (entity === 'call') {
    router.route(`/${entity}/agent-stats`).get(catchErrors(controller['agentStats']));
  }

  if (entity === 'ticket') {
    router.route(`/${entity}/mine`).get(catchErrors(controller['mine']));
    router.route(`/${entity}/stats`).get(catchErrors(controller['stats']));
    router.route(`/${entity}/category-counts`).get(catchErrors(controller['categoryCounts']));
  }

  if (entity === 'message') {
    router
      .route(`/${entity}/upload`)
      .post(
        singleStorageUpload({ entity: 'message', fieldName: 'file', fileType: 'default' }),
        catchErrors(controller['uploadMessage'])
      );
    router.route(`/${entity}/thread/:userId`).get(catchErrors(controller['thread']));
    router.route(`/${entity}/conversations`).get(catchErrors(controller['conversations']));
    router.route(`/${entity}/linked`).get(catchErrors(controller['linked']));
    router.route(`/${entity}/find`).get(catchErrors(controller['find']));
    router.route(`/${entity}/link-targets`).get(catchErrors(controller['linkTargets']));
    router.route(`/${entity}/read-all`).patch(catchErrors(controller['markAllRead']));
    // Team Chat groups (LMS testing report #40)
    router.route(`/${entity}/groups`).get(catchErrors(controller['groupList'])).post(catchErrors(controller['groupCreate']));
    router.route(`/${entity}/groups/:id/thread`).get(catchErrors(controller['groupThread']));
    router.route(`/${entity}/groups/:id/send`).post(catchErrors(controller['groupSend']));
    router.route(`/${entity}/groups/:id/members`).post(catchErrors(controller['groupMembers']));
  }

  if (entity === 'notification') {
    router.route(`/${entity}/mine`).get(catchErrors(controller['mine']));
    // admins' "All users" bell tab (controller existed, route was never mounted → 404 every 30s)
    router.route(`/${entity}/all`).get(catchErrors(controller['all']));
    router.route(`/${entity}/read-all`).patch(catchErrors(controller['markAllRead']));
    router.route(`/${entity}/:id/read`).patch(catchErrors(controller['markRead']));
  }

  if (entity === 'loginactivity') {
    router.route(`/${entity}/detail/:adminId`).get(catchErrors(controller['detail']));
  }
};

routesList.forEach(({ entity, controllerName }) => {
  const controller = appControllers[controllerName];
  routerApp(entity, controller);
});

// Dashboard has no Mongoose model of its own — it's a read-only aggregate
// over Call/Lead/Team, so it doesn't go through the generic routerApp/CRUD wiring.
router.route('/dashboard/summary').get(catchErrors(appControllers.dashboardController.summary));

// Same story — a read-only aggregate over Call/Payment/Team, not a model of its own.
router.route('/performance/summary').get(catchErrors(appControllers.performanceController.summary));
router.route('/performance/org-tree').get(catchErrors(appControllers.performanceController.orgTree));

// Monthly target vs. actual, scoped to the caller's sales-hierarchy chain
// (see services/access/salesHierarchy.js) — Target IS a real model (unlike
// the aggregates above), so this gets a normal GET/POST pair instead of just
// a summary route.
router.route('/performance/targets').get(catchErrors(appControllers.targetController.summary));
router.route('/performance/targets').post(catchErrors(appControllers.targetController.upsert));

// Same story again — aggregates over Call/Lead/Payment/Client/Team. Both
// endpoints self-restrict to management roles inside the controller (see
// reportController/summary.js), unlike dashboard/performance which degrade
// gracefully for everyone else.
router.route('/report/summary').get(catchErrors(appControllers.reportController.summary));
router.route('/report/number-lookup').get(catchErrors(appControllers.reportController.numberLookup));

// Same story again — no model of its own, just live process/DB info for the About page.
router.route('/about/info').get(catchErrors(appControllers.aboutController.info));

// Presence heartbeat — no model of its own, just stamps Admin.lastSeenAt and
// returns who's currently online. Polled by the client instead of a socket
// (serverless can't hold a persistent socket.io connection).
// .default fallback: Vercel's Rolldown build lazy-wraps local requires (see
// the note in backend/api/index.js) — reading `.default` unwraps it; on a
// plain Node run `.default` is undefined and we use the module as-is.
const presenceControllerMod = require('../../controllers/appControllers/operation/presenceController/index');
const presenceController = presenceControllerMod.default || presenceControllerMod;
router.route('/presence/ping').post(catchErrors(presenceController.ping));

// B2B / B2C lock (services/access/businessScope.js): a user with a Business
// Segment only ever reads their own segment on every dashboard below. The
// frontend asks /business-scope to hide the other segment's controls.
const { lockedBusinessType, enforceBusinessLock } = require('../../services/access/businessScope');
router.use(['/sales-dashboard', '/marketing-hub', '/analytics'], enforceBusinessLock);
router.route('/business-scope').get((req, res) =>
  res.status(200).json({ success: true, result: { locked: lockedBusinessType(req.admin) }, message: 'ok' })
);

// Sales B2B/B2C combined dashboard — aggregates Lead/Call/CallRecord scoped
// to teams matching a "System" filter (Team.businessType/region/systemType),
// + manual monthly cost rows (SalesCost) for the CAC / ROI ratios.
const salesDashMod = require('../../controllers/appControllers/sales/salesDashboardController/index');
const salesDash = salesDashMod.default || salesDashMod;
router.route('/sales-dashboard/summary').get(catchErrors(salesDash.summary));
router.route('/sales-dashboard/marketing').get(catchErrors(salesDash.marketingSummary));
router.route('/sales-dashboard/config').get(catchErrors(salesDash.config));
router.route('/sales-dashboard/team/:id').patch(catchErrors(salesDash.setTeamSystem));
router.route('/sales-dashboard/cost').post(catchErrors(salesDash.upsertCost));
router.route('/sales-dashboard/cost/:id').delete(catchErrors(salesDash.deleteCost));

// Marketing Analytics Hub — ~60 config-driven dashboards (config/marketingDashboards.js).
// Leaves are computed from real CRM data (leads by channel/region, campaigns) or
// from manual monthly metric rows (MarketingMetric) with ratios derived from
// METRIC_TEMPLATES formulas. No model of its own for the aggregate reads.
const marketingHubMod = require('../../controllers/appControllers/marketing/marketingHubController/index');
const marketingHub = marketingHubMod.default || marketingHubMod;
router.route('/marketing-hub/tree').get(catchErrors(marketingHub.tree));
router.route('/marketing-hub/dashboard/:key').get(catchErrors(marketingHub.dashboard));
router.route('/marketing-hub/metrics/:key').get(catchErrors(marketingHub.listMetrics));
router.route('/marketing-hub/metrics/:key').post(catchErrors(marketingHub.saveMetric));
router.route('/marketing-hub/metrics/:key/:id').delete(catchErrors(marketingHub.deleteMetric));
// Premium marketing-intelligence add-ons: cross-channel rollup, side-by-side
// comparison (India/USA · B2B/B2C · Human/AI), and drill-through record lists.
router.route('/marketing-hub/master').get(catchErrors(marketingHub.master));
router.route('/marketing-hub/compare').get(catchErrors(marketingHub.compare));
router.route('/marketing-hub/rows/:key').get(catchErrors(marketingHub.rows));

// Advanced Analytics — one shared shell, 9 module dashboards (overview,
// leads, customers, interns, calls, deals, quotes, orders, products).
// :module/summary returns the uniform {kpis,ratios,charts,funnel,table,facets}
// payload; :module/rows backs the server-mode data tables (leads, calls).
const analyticsMod = require('../../controllers/appControllers/core/analyticsController/index');
const analytics = analyticsMod.default || analyticsMod;
router.route('/analytics/:module/summary').get(catchErrors(analytics.summary));
router.route('/analytics/:module/rows').get(catchErrors(analytics.rows));

// Pin code -> City/State lookup (see controllers/.../utilsController/pincode.js).
const pincodeController = require('../../controllers/appControllers/core/utilsController/pincode');
router.route('/utils/pincode/:code').get(catchErrors(pincodeController));

module.exports = router;
