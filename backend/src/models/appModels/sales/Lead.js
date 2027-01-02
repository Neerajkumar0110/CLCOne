const mongoose = require('mongoose');
const { STAGE_NAMES, resolveStageSub, defaultSubStatus, newLeadOriginSub } = require('../../../config/leadStages');

// One entry per stage / sub-status change — the full audit trail the UI
// renders in the lead detail panel.
const stageHistorySchema = new mongoose.Schema(
  {
    fromStage: String,
    fromSubStatus: String,
    toStage: String,
    toSubStatus: String,
    changedBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    changedByName: String,
    // A move the system made when a call ended (changedByName 'System'): whose
    // call it was, so the lead stays on that user's boards.
    onCallOf: String,
    remarks: String,
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

// Lightweight call log kept on the lead itself (separate from the global
// Call model, which is telephony-driven). Populated from the lead panel.
const callLogSchema = new mongoose.Schema(
  {
    outcome: String, // Connected / No Answer / Busy / Wrong Number / ...
    notes: String,
    byName: String,
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const schema = new mongoose.Schema({
  removed: {
    type: Boolean,
    default: false,
  },
  enabled: {
    type: Boolean,
    default: true,
  },

  name: {
    type: String,
    required: true,
  },
  phone: String,
  // Last 10 digits of `phone`, kept in sync by the hooks below. Indexed so
  // bulk import / inbound-call matching can dedupe by phone with a bounded
  // `$in` query instead of scanning the whole collection.
  phoneNormalized: { type: String, index: true },
  email: { type: String, index: true },
  source: String,

  // ── Pipeline ──────────────────────────────────────────────────────────
  // `stage` + `subStatus` are the real fields (dependent dropdowns in the
  // UI). `status` is a denormalised mirror ("<stage> - <subStatus>") kept
  // in sync by the hooks below so older code that reads `lead.status`
  // keeps working. Validation of the (stage, subStatus) pair lives in the
  // lead create/update controllers + config/leadStages.js.
  stage: {
    type: String,
    enum: STAGE_NAMES,
    default: 'New Lead',
    index: true,
  },
  subStatus: {
    type: String,
    default: 'Assigned to BDE After Connecting with Candidate (By Auto Dialer)',
    index: true,
  },
  status: {
    type: String,
    default: 'New Lead',
  },

  // When `stage` last changed (not sub-status-only edits).
  stageUpdatedAt: { type: Date, default: Date.now },
  lastContactAt: Date,
  nextFollowUpAt: Date,

  // Stage-specific captured detail.
  callBackAt: Date, // Call Back — mandatory date + time
  meetingAt: Date, // Sales Meeting — Meeting Scheduled / Rescheduled
  futureFollowUpAt: Date, // Future Prospects — expected follow-up date
  enrolledAt: Date, // Enrolled — registration date
  registrationLink: String, // Opportunity → Registration Link Shared
  registrationLinkSharedAt: Date,

  // Ownership + free-text.
  assignedUser: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
  assignedUserName: String,
  // When management sent this used lead back to a pipeline stage from Used
  // Leads (leadController/usedLeads.js moveToStage). Until a later call, it
  // shows in Lead Stages again instead of Used Leads → "Not with any user".
  usedReleasedAt: Date,
  // Every owner change made through Lead Owner (leadController/
  // assignOwner.js): who it moved from/to, who did it, when.
  ownerHistory: {
    type: [
      {
        _id: false,
        fromName: String,
        to: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
        toName: String,
        byName: String,
        at: { type: Date, default: Date.now },
      },
    ],
    default: [],
  },
  remarks: String,

  stageHistory: { type: [stageHistorySchema], default: [] },
  callHistory: { type: [callLogSchema], default: [] },

  // CLC-POL-001 section 7: a prospect counts only once a Team Leader (never
  // the executive who raised it) has called and recorded the outcome here.
  // owner = whoever moved the lead into Prospects; `at` = the day it counts.
  prospectVerification: {
    status: { type: String, enum: ['verified', 'rejected'] },
    owner: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    ownerName: String,
    by: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    byName: String,
    at: Date,
    notes: String,
    callFound: Boolean, // the reviewer's own call to this number is on record
    checks: { genuine: Boolean, suitable: Boolean, interested: Boolean },
    // Sales Manager level only: why it was verified despite a failed check.
    exception: String,
    missingAtVerify: [String],
  },
  // Who the prospect was sent to from My Calls, one row per person.
  prospectHandoffs: {
    type: [
      {
        _id: false,
        to: { type: mongoose.Schema.ObjectId, ref: 'Admin', index: true },
        toName: String,
        toRole: String,
        by: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
        byName: String,
        note: String,
        at: { type: Date, default: Date.now },
      },
    ],
    default: [],
  },

  // Team name (matches Team.name) this lead has been assigned/contributed to.
  team: String,
  position: String,
  color: String,
  image: String,

  // Optional location / secondary-contact detail — mainly from bulk imports.
  alternatePhone: String,
  city: String,
  state: String,
  country: String,
  zipcode: String,

  // Persona detail — captured by the agent during/after a call (see
  // config/leadPersonas.js for the dropdown options; ActiveCallModal is the
  // primary place these get filled in). All optional/free-form on the
  // model itself — the dropdown constraint lives entirely in the UI, same
  // as every other free-text field here, so an old import or a future
  // option tweak never fails a write.
  persona: String, // e.g. "Student / Fresher", "Working Professional"
  // An age BAND off the Personas table ("18-25", "21-35", "21-40", "24-45"),
  // not a number — the business records the band, and a plain number would
  // lose which persona row the lead came from. String (not an enum) so an
  // older lead that stored a bare number, or a future band, still reads back.
  age: String,
  highestQualification: String,
  gender: String,
  education: String, // e.g. "Tech. Graduate" — options depend on `persona`
  profile: String, // free text — the candidate's current role/designation
  currentCtc: String, // free text — "Current CTC / Monthly Income", not a fixed range
  painPoint: String, // e.g. "Job into AI", "Upgradation for High CTC"
  preferredLanguage: String,
  // CLC-POL-001 section 12 mandatory details.
  college: String, // college or current organisation
  techBackground: String, // Technical | Non-technical
  programInterest: String,
  consent: String, // communication preference / consent

  importBatch: { type: mongoose.Schema.ObjectId, ref: 'LeadImportBatch' },

  // Set once this lead has been queued into the Instant Lead Pool auto-
  // dialer (services/calling — see leadPoolSyncTick.js), so the sync job
  // never queues the same lead twice.
  autoDialerQueuedAt: Date,

  // Capture-form custom questions (Website + Facebook Lead Ads).
  budgetRange: String,
  howSoonToStart: String,
  message: String,
  // Answers to the Form Builder's own ("+ Add field") questions, and the
  // capture form's "agree to be contacted" tick.
  formAnswers: { type: [{ key: String, label: String, value: String, _id: false }], default: undefined },
  contactConsent: Boolean,
  // Notes typed in the lead details drawer (Marketing › Capture Form).
  notesLog: {
    type: [{ text: String, by: { type: mongoose.Schema.ObjectId, ref: 'Admin' }, byName: String, at: { type: Date, default: Date.now }, _id: false }],
    default: undefined,
  },

  // Campaign attribution for leads that come in through the hosted
  // landing page / embeddable website form. Populated from the page's
  // query string (?utm_source=…&utm_campaign=…&gclid=…) so every ad's
  // leads are traceable without any ad-platform OAuth — this is what
  // lights up the Marketing Analytics Hub "Global Leads Platform".
  attribution: {
    utmSource: String,
    utmMedium: String,
    utmCampaign: String,
    utmContent: String,
    utmTerm: String,
    gclid: String,
    fbclid: String,
    landingPage: String,
    referrer: String,
  },

  // Facebook/Meta lead-ads tracing.
  facebookLeadId: { type: String, unique: true, sparse: true },
  // Ad chats turned into leads (services/marketing/chatLeads.js): one lead
  // per Messenger / Instagram DM / WhatsApp conversation, with or without a
  // name or phone. "<channel>:<conversation id>".
  chatConversationId: { type: String, unique: true, sparse: true },
  chatChannel: { type: String, enum: ['messenger', 'instagram', 'whatsapp'] },
  chatLastMessage: String,
  chatLastAt: { type: Date, index: true },
  chatStartedAt: Date,
  chatReadAt: Date, // last opened in the CRM chat inbox (unread = chatLastAt after this)
  chatRepliedAt: Date, // last reply sent from the CRM
  // click-to-WhatsApp ad the chat came from (title, text, preview image, post link, ad id) — Ad chat inbox contact panel
  chatAd: { type: mongoose.Schema.Types.Mixed },
  // Messenger / Instagram chat that is NOT a lead (user ask 2026-11-16: only WhatsApp chats and real
  // lead forms become leads). Stored removed:true so no lead list / stage / dialer sees it; the Ad chat
  // inbox still shows and answers it.
  chatOnly: { type: Boolean },
  enquiryAt: Date, // last filled the public enquiry form (corePublicControllers/enquiryForm.js)
  formSentAt: Date, // an agent last sent the enquiry-form link from the Ad chat inbox (the auto-reply's is waWelcomeAt)
  // WhatsApp auto-reply (services/whatsapp/autoReply.js): each sent once per lead
  waWelcomeAt: Date,
  waCurriculumAt: Date,
  pageId: String,
  metaFormId: String,
  adAccountId: String,
  campaignId: { type: mongoose.Schema.ObjectId, ref: 'FacebookCampaign' },
  adsetId: { type: mongoose.Schema.ObjectId, ref: 'FacebookAdSet' },
  adId: { type: mongoose.Schema.ObjectId, ref: 'FacebookAd' },
  // Meta's own ad id (a long number, not a CRM FacebookAd _id — putting it
  // in adId above failed the cast and the whole lead save).
  metaAdId: String,
  // When the person submitted the Facebook form (Meta's created_time — not
  // when the CRM pulled it) and which form. Set on new Facebook leads and on
  // an existing lead a Facebook submission was linked to (same phone).
  facebookCreatedAt: { type: Date, index: true },
  // Set once when a Facebook lead nobody was assigned within 24h was moved
  // to Fresh Leads (jobs/facebookLeadOwnerTick.js) — never moved twice.
  facebookFreshAt: Date,
  // Instant call for a fresh Facebook lead (services/calling/instantLeads.js):
  // pending → waiting for a free active agent; calling → one was given it
  // and the call is on; done → call over (owner kept only if they spoke);
  // expired → nobody active for 24h, left to the normal pipeline.
  instantDispatch: {
    // held = an enquiry-form lead waiting for a Team Leader (enquiryQueue)
    status: { type: String, enum: ['pending', 'calling', 'done', 'expired', 'held'], index: true },
    agent: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    agentName: String,
    at: Date,
    callRecord: { type: mongoose.Schema.ObjectId, ref: 'CallRecord' },
    attempts: { type: Number, default: 0 },
    // A call that didn't reach them (busy / rejected / no answer) puts the
    // lead back to pending with the next try at nextAt — see
    // instantLeads.RETRY_GAPS_MIN.
    nextAt: Date,
  },
  // Enquiry form → Sales Team Leaders first (services/sales/enquiryQueue.js, 2026-12-18):
  // pending = in the TLs' header panel, no auto dialling; done = a TL handled it;
  // released = nobody took it in time → normal dialling.
  enquiryQueue: {
    status: { type: String, enum: ['pending', 'done', 'released'], index: true },
    at: Date,
    doneAt: Date,
    doneBy: { type: mongoose.Schema.ObjectId, ref: 'Admin' },
    doneByName: String,
    releasedAt: Date,
    assignedTo: String, // named enquiry caller this old form belongs to (enquiryQueue.js split)
  },
  metaFormName: String,
  // Where the Facebook lead came from (Meta lead fields): platform fb | ig |
  // an | msg, and the campaign / ad set / ad it came through — for the
  // Capture Form › Facebook dashboard (facebookController/liveCampaigns.js).
  metaPlatform: { type: String, index: true },
  metaCampaignId: { type: String, index: true },
  metaCampaignName: String,
  metaAdsetName: String,
  metaAdName: String,
  rawMetaData: mongoose.Schema.Types.Mixed,

  // Google Ads lead-ads tracing.
  googleLeadId: { type: String, unique: true, sparse: true },
  googleCampaignId: String,
  googleAdGroupId: String,
  googleAdId: String,
  rawGoogleData: mongoose.Schema.Types.Mixed,

  // LinkedIn lead-ads tracing.
  linkedinLeadId: { type: String, unique: true, sparse: true },
  organizationId: String,
  linkedinFormId: String,
  linkedinCampaignId: String,
  linkedinCreativeId: String,
  rawLinkedInData: mongoose.Schema.Types.Mixed,

  created: {
    type: Date,
    default: Date.now,
  },
  updated: {
    type: Date,
    default: Date.now,
  },
});

// Keep stage / subStatus / status internally consistent. stage+subStatus
// are authoritative (they always have at least a schema default); `status`
// is always re-derived from them so older code that reads `lead.status`
// stays correct. A legacy webhook/import that sets only `status: 'New'`
// still lands on stage 'New Lead' via the schema default.
// last 10 digits of a phone string ("+91 70170 55778" -> "7017055778")
function normalizeLeadPhone(p) {
  const d = String(p == null ? '' : p).replace(/\D/g, '');
  return d.length > 10 ? d.slice(-10) : d;
}

// Sales 360°: the responses one user made over a range.
schema.index({ 'stageHistory.changedBy': 1, 'stageHistory.at': -1 });

schema.pre('save', function derivePhoneNormalized(next) {
  if (this.isModified('phone')) {
    const n = normalizeLeadPhone(this.phone);
    this.phoneNormalized = n || undefined;
  }
  next();
});

// insertMany bypasses 'save' middleware — stamp phoneNormalized here too so
// bulk imports get the dedupe key without every call site remembering to.
schema.pre('insertMany', function stampPhoneNormalized(next, docs) {
  if (Array.isArray(docs)) {
    for (const d of docs) {
      if (d && d.phone != null && (d.phoneNormalized == null || d.phoneNormalized === '')) {
        const n = normalizeLeadPhone(d.phone);
        if (n) d.phoneNormalized = n;
      }
    }
  }
  next();
});

schema.pre('save', function syncPipeline(next) {
  const r = resolveStageSub({ stage: this.stage, subStatus: this.subStatus, status: this.status });
  this.stage = r.stage;
  this.subStatus = r.subStatus;
  // New Lead on the plain default sub-status → the sub-status of where it came from
  // (Meta / College / University). A sub-status someone picked by hand is left alone.
  if (r.stage === 'New Lead' && r.subStatus === defaultSubStatus('New Lead')) {
    const own = newLeadOriginSub(this);
    if (own) {
      const o = resolveStageSub({ stage: 'New Lead', subStatus: own });
      this.subStatus = o.subStatus;
      r.status = o.status;
    }
  }
  this.status = r.status;
  if (this.isModified('stage') && !this.isModified('stageUpdatedAt')) {
    this.stageUpdatedAt = new Date();
  }
  next();
});

schema.pre('findOneAndUpdate', function syncPipelineUpdate(next) {
  const u = this.getUpdate() || {};
  const target = u.$set || u;
  if (target.phone !== undefined) {
    const n = normalizeLeadPhone(target.phone);
    target.phoneNormalized = n || undefined;
  }
  if (target.stage !== undefined || target.subStatus !== undefined || target.status !== undefined) {
    const r = resolveStageSub({
      stage: target.stage,
      subStatus: target.subStatus,
      status: target.stage === undefined ? target.status : undefined,
    });
    target.stage = r.stage;
    target.subStatus = r.subStatus;
    target.status = r.status;
  }
  next();
});

const LeadModel = mongoose.model('Lead', schema);
LeadModel.normalizePhone = normalizeLeadPhone;
module.exports = LeadModel;
