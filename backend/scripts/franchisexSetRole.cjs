// Give a FranchiseX website account the admin / superadmin role (or take it back).
// The first Super Admin can only be made here — roles are never accepted from a form.
//
//   node scripts/franchisexSetRole.cjs <email> <user|admin|superadmin>
//   node scripts/franchisexSetRole.cjs --list          (show current admins)
//
// The person must have signed up on the FranchiseX website first. Changing a
// role signs them out everywhere (their sessions are revoked) so the new menu
// loads on the next sign-in. Uses backend/.env (DATABASE) — that is the LIVE DB.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');

(async () => {
  const [email, role] = process.argv.slice(2);
  if (!email) {
    console.log('Usage: node scripts/franchisexSetRole.cjs <email> <user|admin|superadmin> | --list');
    process.exit(1);
  }
  await mongoose.connect(process.env.DATABASE);
  const db = mongoose.connection.useDb('FranchiseX');
  const users = db.collection('franchisexusers');
  if (email === '--list') {
    const rows = await users.find({ role: { $in: ['admin', 'superadmin'] } }).project({ email: 1, fullName: 1, role: 1 }).toArray();
    console.table(rows.map((r) => ({ email: r.email, name: r.fullName, role: r.role })));
    await mongoose.disconnect();
    return;
  }
  if (!['user', 'admin', 'superadmin'].includes(role)) {
    console.log('Role must be user, admin or superadmin.');
    process.exit(1);
  }
  const u = await users.findOne({ email: String(email).trim().toLowerCase(), removed: { $ne: true } });
  if (!u) {
    console.log(`No FranchiseX account with ${email}. Sign up on the website first.`);
    process.exit(1);
  }
  await users.updateOne({ _id: u._id }, { $set: { role, updatedAt: new Date() } });
  await db.collection('franchisexsessions').updateMany({ user: u._id, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: 'role-changed' } });
  await db.collection('franchisexaudits').insertOne({ actorName: 'scripts/franchisexSetRole', actorRole: 'system', action: 'partner.update', target: u.email, detail: { before: { role: u.role || 'user' }, after: { role } }, createdAt: new Date(), updatedAt: new Date() });
  console.log(`${u.email}: role ${u.role || 'user'} → ${role}. Their sessions were ended; they sign in again.`);
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
