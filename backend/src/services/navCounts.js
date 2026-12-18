const mongoose = require('mongoose');
const { CRM_ADMIN_ROLES } = require('../config/roles');

// Sidebar counts for owner / Super Admin / Admin (user ask 2026-12-18): every
// sidebar tab that receives data shows how many items are waiting there, live.
//
// One query set for everyone (the same numbers for all three roles — they see
// the same CRM). The server recomputes every TICK_MS and pushes `nav:counts`
// over the websocket ('admins' room, see socket.js) only when a number
// changed; GET /api/nav-counts gives a page its first numbers.
//
//   tasks             — tasks submitted and waiting for an admin's review
//   tickets           — tickets not resolved yet (Open + In Progress)
//   websiteEnquiries  — website Contact Us messages still New
//   franchisex        — FranchiseX consultation / investor / brand forms still New
//   salesNewLeads     — leads in the New Lead stage
const TICK_MS = Number(process.env.NAV_COUNTS_TICK_MS || 10000);

const safeCount = async (model, q) => {
  try {
    return await mongoose.model(model).countDocuments(q);
  } catch (e) {
    return 0; // model not on this deployment / db hiccup — no badge rather than an error
  }
};

async function compute() {
  const [tasks, tickets, websiteEnquiries, fxC, fxI, fxB, salesNewLeads] = await Promise.all([
    safeCount('ErpTask', { removed: false, status: 'Submitted' }),
    safeCount('Ticket', { removed: false, status: { $in: ['Open', 'In Progress'] } }),
    safeCount('WebsiteEnquiry', { removed: false, status: 'New' }),
    safeCount('FranchiseXConsultation', { removed: false, status: 'New' }),
    safeCount('FranchiseXInvestor', { removed: false, status: 'New' }),
    safeCount('FranchiseXBrandListing', { removed: false, status: 'New' }),
    safeCount('Lead', { removed: false, stage: 'New Lead' }),
  ]);
  return { tasks, tickets, websiteEnquiries, franchisex: fxC + fxI + fxB, salesNewLeads };
}

let last = null;
let lastJson = '';

async function get() {
  if (!last) {
    last = await compute();
    lastJson = JSON.stringify(last);
  }
  return last;
}

// GET /api/nav-counts
async function route(req, res) {
  if (!req.admin || !CRM_ADMIN_ROLES.includes(req.admin.role)) return res.json({ success: true, result: {} });
  return res.json({ success: true, result: await get() });
}

function start() {
  if (process.env.NAV_COUNTS === '0') return;
  let running = false; // a slow round never overlaps the next one
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const now = await compute();
      const json = JSON.stringify(now);
      last = now;
      if (json !== lastJson) {
        lastJson = json;
        const { getIo } = require('../socket');
        const io = getIo && getIo();
        if (io) io.to('admins').emit('nav:counts', now);
      }
    } catch (e) {
      /* next tick */
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 5000);
  setInterval(tick, TICK_MS);
}

module.exports = { compute, get, route, start };
