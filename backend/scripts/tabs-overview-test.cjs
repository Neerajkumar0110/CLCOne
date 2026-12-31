// Support dashboard · every tab (services/lms/tabsOverview.js) on an in-memory MongoDB.
// Run: node scripts/tabs-overview-test.cjs   (needs the mongodb-memory-server dev package)
const path = require('path');
const B = path.join(__dirname, '..') + '/';
const mongoose = require(B + 'node_modules/mongoose');
const { MongoMemoryServer } = require(B + 'node_modules/mongodb-memory-server');
const assert = require('assert');
const glob = require('fs');

(async () => {
  const srv = await MongoMemoryServer.create();
  await mongoose.connect(srv.getUri());
  // same boot as server.js: models live on per-database connections (config/multiDb.js)
  require(B + 'src/config/multiDb').installMultiDbRouting();
  const { globSync } = require(B + 'node_modules/glob');
  for (const f of globSync('src/models/**/*.js', { cwd: B })) require(path.join(B, f));
  assert.strictEqual(mongoose.modelNames().length, 0); // why tabsOverview must not use modelNames()
  const TO = require(B + 'src/services/lms/tabsOverview');
  const me = { _id: new mongoose.Types.ObjectId() };
  await mongoose.model('SelfTaskDoc').collection.insertMany([{ owner: me._id, kind: 'note', title: 'mine', created: new Date() }, { owner: new mongoose.Types.ObjectId(), kind: 'note', title: 'not mine', created: new Date() }]);
  await mongoose.model('Message').collection.insertMany([{ from: me._id, text: 'hi', created: new Date() }, { from: new mongoose.Types.ObjectId(), text: 'other', created: new Date() }]);
  const T = mongoose.model('Ticket').collection;
  const now = Date.now();
  await T.insertMany([
    { subject: 'a', status: 'Open', priority: 'High', category: 'Tech', created: new Date(now - 2 * 864e5), removed: false },
    { subject: 'b', status: 'Resolved', priority: 'Low', category: 'Tech', created: new Date(now - 1 * 864e5), removed: false },
    { subject: 'c', status: 'Open', priority: 'Low', created: new Date(now - 40 * 864e5), removed: false },
    { subject: 'gone', status: 'Open', created: new Date(now), removed: true },
  ]);
  await mongoose.model('Student').collection.insertMany([{ name: 'S1', status: 'Active', feeStatus: 'Paid', created: new Date(), removed: false }]);

  const ov = await TO.overview({ days: 30 }, me);
  const t = ov.tabs.find((x) => x.key === 'tickets');
  assert.strictEqual(ov.tabs.filter((x) => x.error).length, 0, 'no tab errors');
  assert.strictEqual(t.total, 3); // removed left out
  assert.strictEqual(t.period, 2); // 40-day-old one outside 30 days
  assert.strictEqual(t.alert.count, 2); // unresolved, all time
  assert.deepStrictEqual(t.pie.map((x) => x.label).sort(), ['Open', 'Resolved']);
  console.log('tabs:', ov.tabs.length, ov.tabs.map((x) => `${x.key}:${x.period}`).join(' '));

  const d = await TO.tab('tickets', { days: 30 });
  assert.strictEqual(d.line.length, 30);
  assert.strictEqual(d.line.reduce((s, x) => s + x.value, 0), 2);
  assert.ok(d.bar.find((x) => x.label === 'High'));
  const all = await TO.tab('tickets', { days: 0 });
  assert.strictEqual(all.period, 3);

  const r = await TO.rows('tickets', { days: 30, field: 'status', value: 'Open' });
  assert.strictEqual(r.count, 1);
  assert.strictEqual(r.rows[0].subject, 'a');
  const r2 = await TO.rows('tickets', { days: 0, field: 'category', value: '(none)' });
  assert.strictEqual(r2.count, 3); // category is not a chart field of Tickets → the filter is ignored
  const r3 = await TO.rows('tickets', { days: 0, alert: '1' });
  assert.strictEqual(r3.count, 2);
  const r4 = await TO.rows('tickets', { days: 30, day: new Date(now - 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) });
  assert.strictEqual(r4.count, 1);
  await assert.rejects(TO.rows('nope', {}), (e) => e.status === 404);
  const r5 = await TO.rows('tickets', { days: 0, f_status: 'Open', f_priority: 'Low' });
  assert.strictEqual(r5.count, 1);
  const r6 = await TO.rows('tickets', { days: 0, q: 'B' });
  assert.strictEqual(r6.count, 1);
  const r7 = await TO.rows('tickets', { days: 0, limit: 1, skip: 1 });
  assert.strictEqual(r7.shown, 1); assert.strictEqual(r7.count, 3);
  assert.deepStrictEqual(r7.filterFields, ['status', 'priority']);
  const ot = await TO.overview({ days: 7, trend: '1' });
  const tt = ot.tabs.find((x) => x.key === 'tickets');
  assert.strictEqual(tt.line.length, 7); assert.strictEqual(tt.line.reduce((a, x) => a + x.value, 0), 2);
  assert.strictEqual(ov.tabs.find((x) => x.key === 'self-task').period, 1);
  assert.strictEqual(ov.tabs.find((x) => x.key === 'team-chat').period, 1);
  const st = await TO.rows('self-task', { days: 0, q: 'mine' }, me);
  assert.strictEqual(st.count, 1); assert.strictEqual(st.rows[0].title, 'mine');
  const tc = await TO.rows('team-chat', { days: 0, q: 'hi' }, me);
  assert.strictEqual(tc.count, 1);
  assert.ok(ov.tabs.find((x) => x.key === 'kpis').mirror);
  console.log('order:', ov.tabs.map((x) => x.section).filter((v, i, a) => a.indexOf(v) === i).join(' > '));
  // a row with no date field counts by its _id time (older rows / imports)
  await mongoose.model('Certificate').collection.insertOne({ title: 'no date', status: 'Issued', removed: false });
  const ov2 = await TO.overview({ days: 7 }, me);
  assert.strictEqual(ov2.tabs.find((x) => x.key === 'certificates').period, 1);
  const c2 = await TO.rows('certificates', { days: 7, f_status: 'Issued' }, me);
  assert.strictEqual(c2.count, 1);
  const cd = await TO.tab('certificates', { days: 7 }, me);
  assert.strictEqual(cd.line.reduce((a, x) => a + x.value, 0), 1);
  // previous period (30–60 days ago) holds the 40-day-old ticket
  assert.strictEqual(t.prev, 1);
  console.log('all tabs-overview checks passed');
  await mongoose.disconnect();
  await srv.stop();
})().catch((e) => {
  console.error('FAILED', e);
  process.exit(1);
});
