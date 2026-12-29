const mongoose = require('mongoose');
const { attendancePolicy: POLICY } = require('../../../../config/shiftSchedule');
const { missingDetails } = require('../../../../services/sales/prospectDetails');
const { getProvider, readTick } = require('../../../../services/calling');
const {
  notifyAgentCallEvent,
  last10,
  LIVE_CALL_STATUSES,
} = require('../../../../services/calling/callingShared');
const { BY_CODE } = require('../../../../services/calling/dispositions');
const { resolveStageSub } = require('../../../../config/leadStages');

const provider = () => getProvider();
const actorName = (req) => `${req.admin.name} ${req.admin.surname || ''}`.trim();

async function loadCall(req, res) {
  const CallRecord = mongoose.model('CallRecord');
  const rec = await CallRecord.findOne({ _id: req.params.id, removed: false });
  if (!rec) {
    res.status(404).json({ success: false, result: null, message: 'Call not found' });
    return null;
  }
  // Agents may only act on their own call.
  // (An inbound call they answered and then forwarded still counts as theirs
  // for saving the notes.)
  const tookIt = (rec.inbound?.attempts || []).some((a) => String(a.agent) === String(req.admin._id) && a.result === 'answered');
  if (req.callingTier === 'agent' && String(rec.agent) !== String(req.admin._id) && !tookIt) {
    res.status(403).json({ success: false, result: null, message: 'Not your call.' });
    return null;
  }
  return rec;
}

// GET /api/calling/agent/active — the current user's live call + lead detail.
const active = async (req, res) => {
  await readTick();
  const CallRecord = mongoose.model('CallRecord');
  let rec = await CallRecord.findOne({
    agent: req.admin._id,
    removed: false,
    status: { $in: LIVE_CALL_STATUSES },
  })
    .sort({ phaseAt: -1 })
    .lean();
  // No live call, but the last one's outcome isn't submitted yet → hand it
  // back so the modal reopens (page refresh / closed tab) until they do.
  // Only the in-call modal asks (?pendingOutcome=1) — the dialer pages treat
  // any call here as live.
  let awaitingOutcome = false;
  if (!rec && req.query.pendingOutcome) {
    const st = await mongoose.model('AgentCallState').findOne({ agent: req.admin._id }).select('awaitingOutcome').lean();
    if (st && st.awaitingOutcome) {
      rec = await CallRecord.findOne({ _id: st.awaitingOutcome, removed: false, outcomeAt: null }).lean();
      awaitingOutcome = !!rec;
    }
  }
  if (!rec) return res.status(200).json({ success: true, result: null, message: 'idle' });

  const lead = rec.callLead
    ? await mongoose.model('CallLead').findById(rec.callLead).lean()
    : null;

  let crmLead = null;
  if (lead && lead.crmLead) {
    crmLead = await mongoose.model('Lead').findById(lead.crmLead).lean();
  } else if (rec.phone) {
    const norm = String(rec.phone).replace(/[^\d]/g, '').slice(-10);
    if (norm) {
      crmLead = await mongoose.model('Lead').findOne({ phoneNormalized: norm, removed: false }).lean();
    }
  }

  return res.status(200).json({ success: true, result: { call: rec, lead, crmLead, awaitingOutcome }, message: 'ok' });
};

const answer = async (req, res) => {
  const rec = await loadCall(req, res);
  if (!rec) return;
  const r = await provider().answer(rec);
  if (r.ok) {
    await notifyAgentCallEvent(rec.agent, 'call:connected', r.callRecord || rec);
  }
  return res.status(r.ok ? 200 : 400).json({ success: r.ok, result: r.callRecord, message: r.ok ? 'Connected' : r.error });
};

const hold = async (req, res) => {
  const rec = await loadCall(req, res);
  if (!rec) return;
  const r = await provider().hold({ callRecord: rec, on: !!req.body.on });
  if (r.ok) {
    await notifyAgentCallEvent(rec.agent, 'call:updated', r.callRecord || rec);
  }
  return res.status(r.ok ? 200 : 400).json({ success: r.ok, result: r.callRecord, message: r.ok ? 'ok' : r.error });
};

const mute = async (req, res) => {
  const rec = await loadCall(req, res);
  if (!rec) return;
  const r = await provider().mute({ callRecord: rec, on: !!req.body.on });
  if (r.ok) {
    await notifyAgentCallEvent(rec.agent, 'call:updated', r.callRecord || rec);
  }
  return res.status(r.ok ? 200 : 400).json({ success: r.ok, result: r.callRecord, message: r.ok ? 'ok' : r.error });
};

const note = async (req, res) => {
  const rec = await loadCall(req, res);
  if (!rec) return;
  rec.notes = String(req.body.notes || '');
  await rec.save();
  await notifyAgentCallEvent(rec.agent, 'call:updated', rec);
  return res.status(200).json({ success: true, result: rec, message: 'Note saved' });
};

// POST /api/calling/agent/call/:id/hangup { disposition, notes }
const hangup = async (req, res) => {
  const rec = await loadCall(req, res);
  if (!rec) return;
  const r = await provider().hangup({
    callRecord: rec,
    disposition: req.body.disposition || undefined,
    notes: req.body.notes,
    actorName: actorName(req),
  });
  if (r.ok) {
    await notifyAgentCallEvent(rec.agent, 'call:ended', r.callRecord || rec);
  }
  return res.status(r.ok ? 200 : 400).json({ success: r.ok, result: r.callRecord, message: r.ok ? 'Call ended' : r.error });
};

// POST /api/calling/agent/call/:id/transfer { target, toAgent }
const transfer = async (req, res) => {
  const rec = await loadCall(req, res);
  if (!rec) return;
  let toAgent = null;
  if (req.body.toAgent) {
    toAgent = await mongoose
      .model('Admin')
      .findById(req.body.toAgent)
      .select('name surname phone mobile contactNumber')
      .lean();
  }
  // a Team Leader passes a call only to their own team (admins: anyone in Sales)
  if (toAgent && req.admin.role === 'Team Leader') {
    const ids = await require('../../../../services/whatsapp/teamShare').memberIdsOf(req.admin);
    if (!ids.includes(String(toAgent._id))) {
      return res.status(403).json({ success: false, result: null, message: 'You can transfer only to someone in your team.' });
    }
  }
  const fromAgent = rec.agent;
  const r = await provider().transfer({
    callRecord: rec,
    target: req.body.target || (toAgent ? `${toAgent.name} ${toAgent.surname || ''}`.trim() : 'Queue'),
    toAgent,
    toNumber: req.body.toNumber || undefined,
    actorName: actorName(req),
    by: req.admin,
  });
  if (r.ok && fromAgent) {
    const out = r.callRecord && r.callRecord.toObject ? r.callRecord.toObject() : r.callRecord || rec;
    await notifyAgentCallEvent(fromAgent, 'call:ended', { ...out, transferredAway: true, transferredTo: r.name || out.transferredTo });
  }
  return res.status(r.ok ? 200 : 400).json({
    success: r.ok,
    result: r.callRecord,
    message: r.ok ? `Ringing ${r.name || req.body.target || 'them'} — the customer is moved to them and your line is closed.` : r.error,
  });
};

// POST /api/calling/agent/call/:id/disposition { disposition, notes }
const disposition = async (req, res) => {
  const rec = await loadCall(req, res);
  if (!rec) return;
  if (!req.body.disposition)
    return res.status(400).json({ success: false, result: null, message: 'Pick a disposition.' });
  // If still live, ending + dispositioning in one go.
  if (LIVE_CALL_STATUSES.includes(rec.status)) {
    const r = await provider().hangup({
      callRecord: rec,
      disposition: req.body.disposition,
      notes: req.body.notes,
      actorName: actorName(req),
    });
    if (r.ok) {
      await notifyAgentCallEvent(rec.agent, 'call:ended', r.callRecord || rec);
    }
    return res.status(r.ok ? 200 : 400).json({ success: r.ok, result: r.callRecord, message: r.ok ? 'Disposition saved' : r.error });
  }
  rec.disposition = req.body.disposition;
  if (req.body.notes != null) rec.notes = req.body.notes;
  await rec.save();
  if (rec.instantLead) await require('../../../../services/calling/instantLeads').settleInstantLead(rec);
  await notifyAgentCallEvent(rec.agent, 'call:ended', rec);
  return res.status(200).json({ success: true, result: rec, message: 'Disposition saved' });
};

// POST /api/calling/agent/call/:id/callback { scheduledAt, notes, assignedAgent }
const scheduleCallback = async (req, res) => {
  const CallRecord = mongoose.model('CallRecord');
  const CallCallback = mongoose.model('CallCallback');
  const rec = await CallRecord.findOne({ _id: req.params.id, removed: false }).lean();
  if (!rec) return res.status(404).json({ success: false, result: null, message: 'Call not found' });
  if (!req.body.scheduledAt)
    return res.status(400).json({ success: false, result: null, message: 'Callback date & time are required.' });

  let assignedAgent = req.admin._id;
  let assignedAgentName = actorName(req);
  if (req.body.assignedAgent) {
    const a = await mongoose.model('Admin').findById(req.body.assignedAgent).select('name surname').lean();
    if (a) {
      assignedAgent = a._id;
      assignedAgentName = `${a.name} ${a.surname || ''}`.trim();
    }
  }

  const cb = await new CallCallback({
    campaign: rec.campaign,
    callLead: rec.callLead,
    callRecord: rec._id,
    contactName: rec.contactName,
    phone: rec.phone,
    scheduledAt: new Date(req.body.scheduledAt),
    notes: req.body.notes,
    assignedAgent,
    assignedAgentName,
    createdBy: req.admin._id,
    createdByName: actorName(req),
  }).save();

  if (rec.callLead) {
    await mongoose.model('CallLead').updateOne({ _id: rec.callLead }, { $set: { status: 'Callback' } });
  }
  return res.status(200).json({ success: true, result: cb, message: 'Callback scheduled' });
};

// POST /api/calling/agent/call/:id/log-details
//
// The one write behind the agent's in-call modal (frontend/src/components/
// ActiveCallModal) — it is called repeatedly while a call is live ("Save
// Details (Keep Call Live)") and once more on hangup, so every branch here
// has to be idempotent: re-saving the same form twice must not duplicate a
// callback, a stage-history entry or a CRM lead.
//
// It fans one form out across three collections: CallRecord (contact name /
// notes / disposition), CallLead (campaign-side status) and the Sales
// `Lead` (qualification detail — requirement, budget, timeline — plus the
// pipeline stage).
const logDetails = async (req, res) => {
  const rec = await loadCall(req, res);
  if (!rec) return;

  const b = req.body || {};
  const {
    contactName,
    email,
    phone,
    city,
    state,
    zipcode,
    country,
    requirement,
    budget,
    howSoonToStart,
    disposition: dispCode,
    notes,
    scheduledCallback,
    hangupCall,
    // Persona detail (see config/leadPersonas.js — frontend-only options,
    // free-text on the Lead model) + stage-specific capture dates.
    persona,
    age,
    highestQualification,
    gender,
    education,
    profile,
    currentCtc,
    painPoint,
    preferredLanguage,
    college,
    techBackground,
    programInterest,
    consent,
    meetingAt,
    futureFollowUpAt,
  } = b;

  // Section 12: details first, then Prospects. Anything saved earlier counts.
  if (POLICY.requireDetailsForProspect && (b.stage === 'Prospects' || (!b.stage && dispCode && BY_CODE[dispCode] && BY_CODE[dispCode].crmStage.stage === 'Prospects'))) {
    const tail = last10(phone || rec.phone);
    const saved = tail ? await mongoose.model('Lead').findOne({ removed: false, phoneNormalized: tail }).lean() : null;
    const merged = { ...(saved || {}), ...Object.fromEntries(Object.entries(b).filter(([, v]) => v)), name: contactName || (saved && saved.name) || rec.contactName, phone: phone || rec.phone, budgetRange: budget || (saved && saved.budgetRange), remarks: notes || (saved && saved.remarks), source: (saved && saved.source) || 'Calling' };
    const missing = missingDetails(merged).filter((x) => x !== 'Email' && x !== 'Next follow-up');
    if (missing.length) return res.status(400).json({ success: false, result: null, message: `Fill these before marking a prospect: ${missing.join(', ')}.` });
  }

  // Talked 3 minutes or more (user ask 2026-12-29): the customer's real name and email are a
  // must before the outcome is submitted — a placeholder like "WhatsApp user" does not count.
  if (b.submitOutcome && !(hangupCall && LIVE_CALL_STATUSES.includes(rec.status))) {
    const talk = rec.answeredAt ? Number(rec.duration) || Math.round(((rec.endedAt ? new Date(rec.endedAt) : new Date()) - new Date(rec.answeredAt)) / 1000) : 0;
    if (talk >= 180) {
      const nm = String(contactName || '').trim();
      const placeholder = !nm || /^(whatsapp|instagram|facebook|messenger)\s*user$|^unknown|^customer$|^lead$|^n\/?a$|^\+?\d[\d\s-]*$/i.test(nm);
      const em = String(email || '').trim();
      const badEmail = !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em);
      const miss = [placeholder && "the customer's full name", badEmail && 'a valid email'].filter(Boolean);
      if (miss.length) return res.status(400).json({ success: false, result: null, message: `You talked ${Math.floor(talk / 60)} min — fill ${miss.join(' and ')} before you submit.` });
    }
  }

  if (contactName) rec.contactName = String(contactName).trim();
  if (notes != null) rec.notes = String(notes);
  if (dispCode) rec.disposition = dispCode;

  const isLive = LIVE_CALL_STATUSES.includes(rec.status);
  let hangupResult = null;
  if (hangupCall && isLive) {
    // hangup() persists `rec` itself, including the fields just assigned.
    hangupResult = await provider().hangup({
      callRecord: rec,
      disposition: dispCode || rec.disposition,
      notes: notes != null ? notes : rec.notes,
      actorName: actorName(req),
    });
  } else {
    await rec.save();
    // Facebook lead: a final outcome (wrong number, not interested…) saved
    // after the call stops its automatic re-dials.
    if (rec.instantLead && dispCode) {
      await require('../../../../services/calling/instantLeads').settleInstantLead(rec);
    }
  }

  const disp = dispCode ? BY_CODE[dispCode] : null;

  // Update CallLead if linked
  let callLead = null;
  if (rec.callLead) {
    callLead = await mongoose.model('CallLead').findById(rec.callLead);
    if (callLead) {
      if (contactName) callLead.name = String(contactName).trim();
      if (email) callLead.email = String(email).trim();
      if (notes) callLead.notes = notes;
      if (dispCode) callLead.lastDisposition = dispCode;
      if (disp) {
        if (disp.category === 'callback') callLead.status = 'Callback';
        else if (disp.category === 'dnc') callLead.status = 'DNC';
        else callLead.status = 'Completed';
      }
      await callLead.save();
    }
  }

  // The (stage, subStatus) pair the agent asked for, coerced to a pair
  // config/leadStages.js actually allows — the Lead model's own pre-save
  // hook would otherwise silently reset an unknown stage to "New Lead".
  // With no stage on the form, the disposition's own mapping is the default.
  const wantsStage = b.stage || (disp && disp.crmStage.stage);
  const wantsSub = b.subStatus || (!b.stage && disp ? disp.crmStage.subStatus : undefined);
  const target = wantsStage ? resolveStageSub({ stage: wantsStage, subStatus: wantsSub }) : null;

  // Update or bridge CRM Lead
  const Lead = mongoose.model('Lead');
  let crmLead = null;
  const phoneNormalized = last10(phone || rec.phone);

  if (callLead && callLead.crmLead) {
    crmLead = await Lead.findById(callLead.crmLead);
  } else if (phoneNormalized) {
    crmLead = await Lead.findOne({ removed: false, phoneNormalized });
  }

  // For the live-demo hook below: only a NEW "Demo Booked" or a changed day
  // books/emails — re-saving an old booked lead must not mail anyone.
  const prevDemoSub = crmLead ? crmLead.subStatus : null;
  const prevMeetingMs = crmLead && crmLead.meetingAt ? new Date(crmLead.meetingAt).getTime() : null;

  // Only spawn a NEW pipeline lead when the call earned one — either the
  // disposition shows real interest (same rule as callingShared's
  // CRM_BRIDGE_CATEGORIES, so an auto-dialled and a hand-dialled call
  // bridge alike) or the agent actually captured qualification detail. A
  // bare NO_ANSWER / WRONG_NUMBER call must not pollute the pipeline.
  const qualified = !!(requirement || budget || howSoonToStart || email || city);
  const worthBridging = (disp && ['sale', 'callback'].includes(disp.category)) || qualified;

  if (!crmLead && worthBridging && (contactName || rec.contactName)) {
    crmLead = new Lead({
      name: (contactName || rec.contactName || 'Lead').trim(),
      phone: phone || rec.phone,
      email: email ? String(email).trim() : undefined,
      city: city ? String(city).trim() : undefined,
      state: state ? String(state).trim() : undefined,
      zipcode: zipcode ? String(zipcode).trim() : undefined,
      country: country ? String(country).trim() : undefined,
      budgetRange: budget || undefined,
      howSoonToStart: howSoonToStart || undefined,
      message: requirement || undefined,
      remarks: notes || undefined,
      persona: persona || undefined,
      age: age || undefined,
      highestQualification: highestQualification || undefined,
      gender: gender || undefined,
      education: education || undefined,
      profile: profile || undefined,
      currentCtc: currentCtc || undefined,
      painPoint: painPoint || undefined,
      preferredLanguage: preferredLanguage || undefined,
      college: college || undefined,
      techBackground: techBackground || undefined,
      programInterest: programInterest || undefined,
      consent: consent || undefined,
      meetingAt: meetingAt || undefined,
      futureFollowUpAt: futureFollowUpAt || undefined,
      source: 'Calling',
      stage: target ? target.stage : 'Connected Leads',
      subStatus: target ? target.subStatus : '1st Discussion Done - Qualified',
      assignedUser: req.admin._id,
      assignedUserName: actorName(req),
      callHistory:
        notes || dispCode
          ? [
              {
                outcome: disp ? disp.label : dispCode || 'Connected',
                notes: notes || undefined,
                byName: actorName(req),
                at: new Date(),
              },
            ]
          : [],
    });
    if (crmLead.stage === 'Enrolled') crmLead.enrolledAt = crmLead.enrolledAt || new Date();
    await crmLead.save();
    if (callLead) {
      callLead.crmLead = crmLead._id;
      await callLead.save();
    }
  } else if (crmLead) {
    if (contactName) crmLead.name = String(contactName).trim();
    if (email) crmLead.email = String(email).trim();
    if (city) crmLead.city = String(city).trim();
    if (state) crmLead.state = String(state).trim();
    if (zipcode) crmLead.zipcode = String(zipcode).trim();
    if (country) crmLead.country = String(country).trim();
    if (budget) crmLead.budgetRange = budget;
    if (howSoonToStart) crmLead.howSoonToStart = howSoonToStart;
    if (requirement) crmLead.message = requirement;
    if (notes) crmLead.remarks = notes;
    if (persona) crmLead.persona = persona;
    if (age) crmLead.age = age;
    if (highestQualification) crmLead.highestQualification = highestQualification;
    if (gender) crmLead.gender = gender;
    if (education) crmLead.education = education;
    if (profile) crmLead.profile = profile;
    if (currentCtc) crmLead.currentCtc = currentCtc;
    if (painPoint) crmLead.painPoint = painPoint;
    if (preferredLanguage) crmLead.preferredLanguage = preferredLanguage;
    if (college) crmLead.college = college;
    if (techBackground) crmLead.techBackground = techBackground;
    if (programInterest) crmLead.programInterest = programInterest;
    if (consent) crmLead.consent = consent;
    if (meetingAt) crmLead.meetingAt = meetingAt;
    if (futureFollowUpAt) crmLead.futureFollowUpAt = futureFollowUpAt;

    // Re-saving the same form must not append a no-op stage change.
    if (target && (target.stage !== crmLead.stage || target.subStatus !== crmLead.subStatus)) {
      const fromStage = crmLead.stage;
      const fromSubStatus = crmLead.subStatus;
      crmLead.stage = target.stage;
      crmLead.subStatus = target.subStatus;
      if (target.stage === 'Enrolled' && !crmLead.enrolledAt) crmLead.enrolledAt = new Date();
      crmLead.stageHistory.push({
        fromStage,
        fromSubStatus,
        toStage: target.stage,
        toSubStatus: target.subStatus,
        changedBy: req.admin._id,
        changedByName: actorName(req),
        remarks: notes ? `Call outcome: ${notes}` : `Call disposition: ${dispCode || 'Updated'}`,
        at: new Date(),
      });
    }

    // No disposition picked: say "Connected" only when the call really connected
    // (same rule as Sales 360 CONNECTED), and never store the provider's raw
    // hangup code (USER_BUSY …) as the remark — a busy line used to read as a
    // connected call with "USER_BUSY" beside it.
    const reallyConnected = !!(rec && rec.answeredAt && rec.agentLegAnswered !== false && rec.duration > 0);
    const cleanNotes = notes && /^[A-Z][A-Z_]+$/.test(String(notes).trim()) ? undefined : notes;
    if (dispCode || cleanNotes) {
      crmLead.callHistory.push({
        outcome: disp ? disp.label : dispCode || (reallyConnected ? 'Connected' : 'Not connected'),
        notes: cleanNotes || undefined,
        byName: actorName(req),
        at: new Date(),
      });
    }
    await crmLead.save();
  }

  // Live demo: "Demo Booked" with a day → seat the customer in that day's
  // 6–7 PM demo and email the join links to customer, agent and Team Leader
  // (services/sales/demoBookings.js). Mail goes out in the background.
  // No day picked → the next demo (today's if it hasn't ended, else the next
  // Mon–Sat) — a "Demo Booked" without a booking used to send nothing.
  let demo = null;
  if (
    crmLead &&
    crmLead.stage === 'Demo Booking' &&
    crmLead.subStatus === 'Demo Booked' &&
    (prevDemoSub !== 'Demo Booked' || (meetingAt && new Date(meetingAt).getTime() !== prevMeetingMs))
  ) {
    const demoBookings = require('../../../../services/sales/demoBookings');
    demo = { date: demoBookings.demoDateFor(meetingAt || null), noCustomerEmail: !crmLead.email };
    demoBookings.bookDemoSafe({ leadId: crmLead._id, meetingAt: meetingAt || null, actor: req.admin, callRecordId: rec._id });
  }

  // Scheduled callback — one pending CallCallback per call record, updated
  // in place, so saving the form twice doesn't queue the same follow-up
  // twice.
  //
  // A callback-category disposition with no time is a promise with no date
  // on it: nothing would appear in the Callbacks queue and nobody would ever
  // call back. The UI makes the agent pick a time, so this only catches API
  // callers that don't — fall back to an hour out rather than drop it.
  //
  // The form pre-fills the lead's existing callback time, so it used to come
  // back on every save — with "Not Interested" / DNC too — and re-book that
  // (already past) time, which the callback dialer rang at once: Abhay
  // Chaudhary got 5 calls in 33 min. A final outcome books nothing (and
  // cancels what's pending, below); a time in the past isn't a new promise.
  let callbackAt = disp && disp.final ? null : scheduledCallback;
  if (callbackAt && new Date(callbackAt).getTime() < Date.now() - 60 * 1000) callbackAt = null;
  if (!callbackAt && disp && disp.category === 'callback') {
    callbackAt = new Date(Date.now() + 60 * 60 * 1000);
  }
  if (disp && disp.final) {
    const digits10 = String(phone || rec.phone || '').replace(/\D/g, '').slice(-10);
    const or = [{ callRecord: rec._id }];
    if (rec.callLead) or.push({ callLead: rec.callLead });
    if (digits10.length === 10) or.push({ phone: { $regex: `${digits10}$` } });
    await mongoose
      .model('CallCallback')
      .updateMany(
        { removed: false, status: 'Pending', $or: or },
        { $set: { status: 'Cancelled', completedAt: new Date(), updated: new Date() } }
      );
    if (crmLead && crmLead.callBackAt) {
      crmLead.callBackAt = null;
      await crmLead.save();
    }
  }

  if (callbackAt) {
    const at = new Date(callbackAt);
    if (!Number.isNaN(at.getTime())) {
      const CallCallback = mongoose.model('CallCallback');
      await CallCallback.findOneAndUpdate(
        { callRecord: rec._id, removed: false, status: 'Pending' },
        {
          $set: {
            campaign: rec.campaign,
            callLead: rec.callLead,
            callRecord: rec._id,
            contactName: contactName || rec.contactName,
            phone: phone || rec.phone,
            scheduledAt: at,
            notes: notes || `Follow-up for ${requirement || 'inquiry'}`,
            assignedAgent: req.admin._id,
            assignedAgentName: actorName(req),
            updated: new Date(),
          },
          $setOnInsert: { createdBy: req.admin._id, createdByName: actorName(req) },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );

      if (crmLead) {
        crmLead.callBackAt = at;
        await crmLead.save();
      }
      if (callLead) {
        callLead.status = 'Callback';
        await callLead.save();
      }
    }
  }

  const updatedRec = hangupResult?.callRecord || rec;
  const isEnded = ['completed', 'transferred', 'cancelled'].includes(updatedRec.status);

  // "Submit Outcome & Close" on an ended call — the agent is now free for
  // their next call (tick() rolls Wrapup → Available on its next pass).
  // "End Call & Save" with a response picked is the outcome too: before,
  // that left the user parked in Wrapup with no next call.
  const outcomeGiven = b.submitOutcome || (hangupCall && dispCode);
  if (outcomeGiven && !LIVE_CALL_STATUSES.includes(updatedRec.status)) {
    const at = new Date();
    await mongoose.model('CallRecord').updateOne({ _id: rec._id }, { $set: { outcomeAt: at } });
    updatedRec.outcomeAt = at;
    if (rec.agent) {
      await mongoose
        .model('AgentCallState')
        .updateOne({ agent: rec.agent, awaitingOutcome: rec._id }, { $set: { awaitingOutcome: null } });
      // Outcome saved → free for the next customer right now, and dial it
      // now rather than on the next heartbeat.
      await mongoose
        .model('AgentCallState')
        .updateOne(
          { agent: rec.agent, status: 'Wrapup', awaitingOutcome: null },
          { $set: { status: 'Available', currentCall: null, since: new Date() } }
        );
      try {
        const p = require('../../../../services/calling').getProvider();
        if (p.kick) p.kick();
      } catch (_) {}
    }
  }
  await notifyAgentCallEvent(rec.agent, isEnded ? 'call:ended' : 'call:updated', updatedRec);

  return res.status(200).json({
    success: true,
    result: { call: updatedRec, lead: callLead, crmLead, demo },
    message: isEnded ? 'Call ended and details saved!' : 'Call details updated successfully!',
  });
};

module.exports = {
  active,
  answer,
  hold,
  mute,
  note,
  hangup,
  transfer,
  disposition,
  scheduleCallback,
  logDetails,
};
