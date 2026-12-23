const mongoose = require('mongoose');
const { BY_CODE } = require('../../../../services/calling/dispositions');
const { getProvider } = require('../../../../services/calling');
const {
  last10,
  notifyAgentCallEvent,
  advanceLeadByPhone,
  agentsOnLiveCalls,
} = require('../../../../services/calling/callingShared');

// Users with a manual dial request in flight. A double-clicked Call button
// used to place the same number twice ~1 s apart — the second leg found the
// customer's phone already ringing and came back "Busy Line".
const dialing = new Set();

// "Call this lead" from a lead row / the agent screen.
//
//  • CALLING_PROVIDER=cloud  → Plivo rings the customer first; once they
//    answer, Plivo hits our answer_url which bridges to the owning agent —
//    a real, recorded, server-placed call. Returns { record, bridged:true }.
//  • otherwise                → device tel: link: the call runs on the
//    agent's own phone / softphone; the CRM just tracks it (contact, timing,
//    disposition, notes, callback). Returns { record, tel:'tel:…' }.

const digits = (s) => String(s || '').replace(/[^\d+]/g, '');
const validPhone = (s) => {
  const d = digits(s).replace(/\+/g, '');
  return d.length >= 8 && d.length <= 15;
};
const secs = (from, to) => Math.max(0, Math.round((to - from) / 1000));

// POST /api/calling/manual/dial  { phone, contactName?, campaign?, callLead? }
const dial = async (req, res) => {
  const CallRecord = mongoose.model('CallRecord');
  const b = req.body || {};
  if (!validPhone(b.phone)) {
    return res.status(400).json({ success: false, result: null, message: 'Enter a valid phone number.' });
  }

  // Not the same customer again and again (redialGuard.dialCheck — 3 calls a
  // day, a gap after a cut / unanswered call, none after 2 cuts, none while
  // someone else is on a call with them). Every "call" button lands here — except the
  // Dialer page (fromDialer): there the agent may redial as often as they want.
  const guard = await require('../../../../services/calling/redialGuard').dialCheck(b.phone, Date.now(), { liveOnly: b.fromDialer === true });
  if (!guard.ok) {
    return res.status(429).json({ success: false, result: { until: guard.until, today: !!guard.today }, message: guard.reason });
  }

  let contactName = b.contactName;
  let campaign = b.campaign || undefined;
  if (b.callLead) {
    const lead = await mongoose.model('CallLead').findById(b.callLead).lean();
    if (lead) {
      contactName = contactName || lead.name;
      campaign = campaign || lead.campaign;
      await mongoose.model('CallLead').updateOne(
        { _id: lead._id },
        { $set: { status: 'Dialing', lastAttemptAt: new Date(), assignedAgent: req.admin._id }, $inc: { attempts: 1 } }
      );
    }
  }

  // Cloud provider (Plivo): place a real call — the provider rings the
  // customer first, then bridges to the owning agent once they answer.
  const provider = getProvider();
  if (provider.name === 'cloud' && typeof provider.placeCall === 'function') {
    // The provider bridges the answered customer to whatever number this
    // agent has on file (plivoAnswer resolves it per call). With no number
    // there is nothing to bridge TO: the customer's phone still rings, they
    // answer, and they sit on hold music until they give up. Refuse here
    // instead — a clear error beats a real call to a real person that was
    // never going to connect.
    if (!last10(b.agentPhone || req.admin.phone || req.admin.mobile || req.admin.contactNumber)) {
      return res.status(400).json({
        success: false,
        result: null,
        message: 'Add your own phone number first — the customer is connected to you on it.',
      });
    }

    // One call at a time: refuse while this user already has a call ringing
    // or connected (a second dial, or the dialer handing them a pool / instant
    // customer mid-call, is what showed up as "failed — Busy Line").
    const me = String(req.admin._id);
    const busyMsg = 'You are already on a call — finish it (and submit the outcome) first.';
    if (dialing.has(me)) return res.status(409).json({ success: false, result: null, message: busyMsg });
    dialing.add(me);
    let r;
    try {
      if ((await agentsOnLiveCalls([req.admin._id])).size) {
        return res.status(409).json({ success: false, result: null, message: busyMsg });
      }
      // Take them off "Available" before the dial goes out so the auto-dialer
      // / Lead Pool can't claim them while Plivo is placing it.
      await mongoose
        .model('AgentCallState')
        .updateOne(
          { agent: req.admin._id, status: 'Available' },
          { $set: { status: 'Ringing', currentCall: null, since: new Date() } }
        );
      r = await provider.placeCall({
        agent: req.admin,
        agentPhone: b.agentPhone || undefined, // per-call override / first-time set
        phone: String(b.phone).trim(),
        contactName: contactName || 'Manual Call',
        callLead: b.callLead || undefined,
        campaign,
      });
    } finally {
      dialing.delete(me);
    }
    // Remember the agent's number for next time if they supplied one (used
    // for CDR agent-attribution matching, not to place this call).
    if (r.ok && b.agentPhone && !req.admin.phone) {
      await mongoose.model('Admin').updateOne({ _id: req.admin._id }, { $set: { phone: String(b.agentPhone).trim() } });
    }
    if (!r.ok) {
      return res.status(502).json({ success: false, result: null, message: r.error || 'Provider could not place the call.' });
    }
    // Pop the agent's in-call modal now rather than up to one poll later —
    // this is the path every "call this contact" button in the CRM takes
    // (Dialer, Callbacks, Call History), so without it the agent watches a
    // blank screen while the customer's phone is already ringing.
    await notifyAgentCallEvent(req.admin._id, 'call:ringing', r.callRecord);
    return res.status(200).json({
      success: true,
      result: { record: r.callRecord, bridged: true },
      message: 'Calling the customer now — they\'ll be connected once they pick up.',
    });
  }

  const now = new Date();
  const rec = await new CallRecord({
    campaign,
    callLead: b.callLead || undefined,
    agent: req.admin._id,
    agentName: `${req.admin.name} ${req.admin.surname || ''}`.trim(),
    contactName: contactName || 'Manual Call',
    phone: String(b.phone).trim(),
    direction: 'Outbound',
    status: 'connected', // device call — CRM can't observe real ring state
    phaseAt: now,
    queuedAt: now,
    answeredAt: now,
    provider: 'manual',
    isMock: false,
    providerCallId: `manual-${now.getTime()}`,
  }).save();

  await notifyAgentCallEvent(req.admin._id, 'call:connected', rec);

  return res.status(200).json({
    success: true,
    result: { record: rec, tel: `tel:${digits(b.phone)}` },
    message: 'Opening your phone dialer — the call runs on your device.',
  });
};

// POST /api/calling/manual/end/:id  { disposition?, notes?, talkSeconds? }
const end = async (req, res) => {
  const CallRecord = mongoose.model('CallRecord');
  const rec = await CallRecord.findOne({ _id: req.params.id, removed: false });
  if (!rec) return res.status(404).json({ success: false, result: null, message: 'Call not found' });
  if (String(rec.agent) !== String(req.admin._id) && req.callingTier === 'agent') {
    return res.status(403).json({ success: false, result: null, message: 'Not your call.' });
  }

  const now = new Date();
  rec.status = 'completed';
  rec.endedAt = now;
  rec.phaseAt = now;
  const provided = Number(req.body.talkSeconds);
  rec.duration = Number.isFinite(provided) && provided >= 0 ? Math.round(provided) : secs(rec.answeredAt || now, now);
  if (req.body.disposition) rec.disposition = req.body.disposition;
  if (req.body.notes != null) rec.notes = req.body.notes;
  // Device calls are not recorded by the CRM.
  rec.recording = { status: 'unavailable', url: null, durationSec: 0 };
  await rec.save();

  if (rec.callLead) {
    const d = req.body.disposition && BY_CODE[req.body.disposition];
    let status = 'Completed';
    if (d) {
      if (d.category === 'callback') status = 'Callback';
      else if (d.category === 'dnc') status = 'DNC';
    }
    await mongoose.model('CallLead').updateOne(
      { _id: rec.callLead },
      { $set: { status, lastDisposition: req.body.disposition || undefined } }
    );
  } else {
    // No CallLead behind this one — it's a raw "call this lead" dial from
    // the Dialer screen's Contacts queue (frontend/src/pages/Calling/
    // Dialer.jsx), which passes only phone/contactName. A lead still on
    // "New Lead" leaves it now, same as an auto-dialer call (callingShared
    // advanceLeadByPhone, which also logs callHistory). Otherwise just
    // stamp callHistory so "Used Leads" (leadController/usedLeads.js) can
    // tell a genuinely-dialled lead apart from one whose stage just
    // happened to be set some other way.
    const phoneNorm = last10(rec.phone);
    if (phoneNorm) {
      const stillNew = await mongoose.model('Lead').exists({ phoneNormalized: phoneNorm, removed: false, stage: 'New Lead' });
      if (stillNew) {
        await advanceLeadByPhone(rec, req.body.disposition, rec.duration > 0 ? 'connected' : null);
      } else {
        const d = req.body.disposition && BY_CODE[req.body.disposition];
        const outcome = d ? d.label : rec.duration > 0 ? 'Connected' : 'No Answer';
        await mongoose.model('Lead').updateOne(
          { phoneNormalized: phoneNorm, removed: false },
          { $push: { callHistory: { outcome, byName: rec.agentName || undefined, at: new Date() } } }
        );
      }
    }
  }

  await notifyAgentCallEvent(req.admin._id, 'call:ended', rec);

  return res.status(200).json({ success: true, result: rec, message: 'Call logged' });
};

module.exports = { dial, end };
