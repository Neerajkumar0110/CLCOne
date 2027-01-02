const mongoose = require('mongoose');
const graph = require('../../../../utils/metaGraphClient');
const { decryptedPageToken } = require('./_helpers');

// Meta's field_data[].name values vary by field type — normalize before
// matching so "Full Name", "full_name" and "FULL_NAME" all hit the same key.
function normalize(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const FIELD_SYNONYMS = {
  name: ['fullname', 'name'],
  email: ['email'],
  phone: ['phonenumber', 'phone', 'whatsapp', 'whatsappnumber'],
  budgetRange: ['budgetrange', 'budget'],
  howSoonToStart: ['howsoontostart', 'howsoon'],
  message: ['message'],
};

function mapFieldData(fieldData) {
  const byNormalizedName = {};
  (fieldData || []).forEach((f) => {
    byNormalizedName[normalize(f.name)] = (f.values && f.values[0]) || '';
  });

  const mapped = {};
  Object.entries(FIELD_SYNONYMS).forEach(([leadField, synonyms]) => {
    const hit = synonyms.map(normalize).find((s) => byNormalizedName[s] !== undefined);
    if (hit !== undefined && byNormalizedName[hit]) mapped[leadField] = byNormalizedName[hit];
  });
  return mapped;
}

// GET /public/webhooks/facebook — Meta's verification handshake. Must
// respond with the raw hub.challenge value when hub.verify_token matches.
const verifyWebhook = (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.META_WEBHOOK_VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.status(403).json({ success: false, result: null, message: 'Webhook verification failed' });
};

// Fetches the full lead from Meta and saves it as a Lead — shared by the
// live webhook handler and the retry job (backend/src/jobs/facebookWebhookRetry.js).
async function processWebhookLog(log) {
  const FacebookWebhookLog = mongoose.model('FacebookWebhookLog');
  const Lead = mongoose.model('Lead');

  log.processingStatus = 'processing';
  await log.save();

  // Multiple Facebook Pages can be connected at once — match THIS lead's
  // own page_id to its real connection, never just "whichever is active"
  // (that would silently attribute every lead to the wrong Page/Ad Account
  // the moment a second account gets connected).
  const FacebookConnection = mongoose.model('FacebookConnection');
  const conn = await FacebookConnection.findOne({ removed: false, pageId: log.pageId }).exec();
  const pageToken = decryptedPageToken(conn);
  if (!conn || conn.status !== 'connected' || !pageToken) {
    log.processingStatus = 'failed';
    log.errorMessage = 'No connected Facebook account found for this Page.';
    log.retryCount += 1;
    log.nextRetryAt = new Date(Date.now() + Math.min(2 ** log.retryCount, 60) * 60 * 1000);
    await log.save();
    return;
  }

  try {
    // Duplicate-proof: a leadgen_id we've already turned into a Lead is a no-op.
    const existing = await Lead.findOne({ facebookLeadId: log.leadgenId }).exec();
    if (existing) {
      log.processingStatus = 'processed';
      log.leadId = existing._id;
      log.processedAt = Date.now();
      await log.save();
      return;
    }

    const leadData = await graph.getLeadData({ leadgenId: log.leadgenId, pageAccessToken: pageToken });
    const mapped = mapFieldData(leadData.field_data);
    const fbCreatedAt = leadData.created_time ? new Date(leadData.created_time) : undefined;
    const formName = (log.payload && log.payload.form_name) || undefined;

    // Same person already in the CRM (most often an earlier Excel import of
    // this very Facebook lead): don't create a second copy — tag the existing
    // lead with the Facebook ids and leave its stage/owner/history alone.
    const phoneKey = Lead.normalizePhone ? Lead.normalizePhone(mapped.phone) : '';
    if (phoneKey && phoneKey.length >= 10) {
      const samePerson = await Lead.findOne({ removed: false, phoneNormalized: phoneKey }).exec();
      if (samePerson) {
        if (!samePerson.facebookLeadId) {
          await Lead.updateOne(
            { _id: samePerson._id, facebookLeadId: { $exists: false } },
            {
              $set: {
                facebookLeadId: log.leadgenId,
                pageId: log.pageId,
                metaFormId: log.formId,
                metaFormName: formName,
                metaAdId: leadData.ad_id ? String(leadData.ad_id) : undefined,
                facebookCreatedAt: fbCreatedAt,
                metaPlatform: leadData.platform || undefined,
                metaCampaignId: leadData.campaign_id ? String(leadData.campaign_id) : undefined,
                metaCampaignName: leadData.campaign_name || undefined,
                metaAdsetName: leadData.adset_name || undefined,
                metaAdName: leadData.ad_name || undefined,
              },
            }
          ).catch(() => {});
        }
        log.processingStatus = 'processed';
        log.leadId = samePerson._id;
        log.processedAt = Date.now();
        log.errorMessage = 'Already in CRM (same phone) — linked, not duplicated.';
        await log.save();
        return;
      }
    }

    const lead = new Lead({
      name: mapped.name || 'Facebook Lead',
      phone: mapped.phone,
      email: mapped.email,
      budgetRange: mapped.budgetRange,
      howSoonToStart: mapped.howSoonToStart,
      message: mapped.message,
      source: 'Facebook Ads',
      status: 'New',
      stage: 'New Lead',
      subStatus: 'Meta', // Lead Stages › New Lead › Meta (Facebook / Instagram lead form)
      // Lands in New Lead — the Lead Pool's pinned #1 stage,
      // dialled before any other (jobs/leadPoolSyncTick.js). Still unassigned
      // 24h later → moved to Fresh Leads (jobs/facebookLeadOwnerTick.js).
      color: '#1877F2',
      facebookLeadId: log.leadgenId,
      pageId: log.pageId,
      metaFormId: log.formId,
      adAccountId: conn.adAccountId,
      metaAdId: leadData.ad_id ? String(leadData.ad_id) : undefined,
      metaFormName: formName,
      facebookCreatedAt: fbCreatedAt,
      metaPlatform: leadData.platform || undefined,
      metaCampaignId: leadData.campaign_id ? String(leadData.campaign_id) : undefined,
      metaCampaignName: leadData.campaign_name || undefined,
      metaAdsetName: leadData.adset_name || undefined,
      metaAdName: leadData.ad_name || undefined,
      // A FRESH inquiry gets an instant call from the next free active agent
      // (services/calling/instantLeads.js). Old leads pulled in by a backfill
      // don't — they go to the normal pipeline.
      ...(!fbCreatedAt || Date.now() - fbCreatedAt.getTime() < 2 * 60 * 60 * 1000
        ? { instantDispatch: { status: 'pending', at: new Date() } }
        : {}),
      rawMetaData: leadData,
    });

    try {
      await lead.save();
    } catch (saveErr) {
      // Race with another delivery of the same webhook — the unique+sparse
      // index on facebookLeadId is the second line of defense.
      if (saveErr.code === 11000) {
        const raced = await Lead.findOne({ facebookLeadId: log.leadgenId }).exec();
        log.leadId = raced ? raced._id : undefined;
      } else {
        throw saveErr;
      }
    }

    log.processingStatus = 'processed';
    log.leadId = log.leadId || lead._id;
    log.processedAt = Date.now();
    log.errorMessage = undefined;
    await log.save();
    try {
      require('../../../../socket').emitLeadEvent('lead:new', { id: String(log.leadId), name: lead.name, source: 'Facebook Ads', hasPhone: !!lead.phone, at: new Date() });
    } catch (_) {
      /* no socket in scripts */
    }
  } catch (err) {
    log.processingStatus = log.retryCount + 1 >= 5 ? 'failed' : 'retrying';
    log.errorMessage = err.message;
    log.retryCount += 1;
    log.nextRetryAt = new Date(Date.now() + Math.min(2 ** log.retryCount, 60) * 60 * 1000);
    await log.save();
  }
}

// POST /public/webhooks/facebook — Meta's leadgen event notification. Always
// acknowledge fast (Step 16: "treat the webhook as the trigger" — the full
// lead is fetched separately, right here, before responding). Failures are
// logged and picked up by the retry job rather than lost.
const receiveWebhook = async (req, res) => {
  const FacebookWebhookLog = mongoose.model('FacebookWebhookLog');
  const entries = req.body.entry || [];

  const logs = [];
  for (const entry of entries) {
    for (const change of entry.changes || []) {
      if (change.field !== 'leadgen') continue;
      const value = change.value || {};
      logs.push(
        new FacebookWebhookLog({
          pageId: value.page_id,
          formId: value.form_id,
          leadgenId: value.leadgen_id,
          eventType: 'leadgen',
          payload: value,
        })
      );
    }
  }

  await Promise.all(logs.map((l) => l.save()));
  // Acknowledge immediately — processing happens after the response so a
  // slow Graph API call never risks Meta's webhook timeout/retry storm.
  res.status(200).json({ success: true, result: null, message: 'Received' });

  for (const log of logs) {
    processWebhookLog(log).catch(() => {}); // errors are already captured on the log itself
  }

  // Real-time ad chats: Messenger (object "page") and Instagram DMs (object
  // "instagram") deliver entry[].messaging[] — every customer message
  // becomes / refreshes its chat lead the moment Meta sends it.
  // jobs/facebookChatPoller.js is the 20-second safety net for anything missed.
  handleMessagingEvents(req.body).catch((e) => console.error('[facebook webhook] chat event failed:', e.message));
};

async function handleMessagingEvents(body) {
  const entries = (body && body.entry) || [];
  if (!entries.some((e) => Array.isArray(e.messaging) && e.messaging.length)) return;
  const FacebookConnection = mongoose.model('FacebookConnection');
  const { upsertChatLead } = require('../../../../services/marketing/chatLeads');
  const isIg = body.object === 'instagram';
  for (const entry of entries) {
    const conn = isIg
      ? (await FacebookConnection.findOne({ removed: false, status: 'connected', instagramAccountId: String(entry.id) }).exec()) ||
        (await FacebookConnection.findOne({ removed: false, status: 'connected', pageId: { $nin: [null, ''] } }).sort({ active: -1 }).exec())
      : await FacebookConnection.findOne({ removed: false, pageId: String(entry.id) }).exec();
    for (const ev of entry.messaging || []) {
      const sender = ev.sender && String(ev.sender.id);
      const ownId = String(entry.id);
      // only the customer's side: skip echoes of our own replies / reads / deliveries
      if (!sender || sender === ownId || (ev.message && ev.message.is_echo)) continue;
      if (!ev.message && !ev.postback && !ev.referral) continue;
      const text = (ev.message && (ev.message.text || (ev.message.attachments ? '[attachment]' : ''))) || (ev.postback && ev.postback.title) || '';
      const referral = ev.referral || (ev.message && ev.message.referral) || (ev.postback && ev.postback.referral) || null;
      let name;
      const token = conn ? decryptedPageToken(conn) : null;
      if (token) {
        try {
          const p = await graph.graphRequest(`/${sender}`, { params: { fields: isIg ? 'name,username' : 'first_name,last_name,name', access_token: token } });
          name = p.name || [p.first_name, p.last_name].filter(Boolean).join(' ') || p.username;
        } catch (_) {
          /* profile needs pages_messaging — the lead is created without a name */
        }
      }
      await upsertChatLead({
        channel: isIg ? 'instagram' : 'messenger',
        conversationId: sender,
        name,
        text,
        at: ev.timestamp ? new Date(Number(ev.timestamp)) : new Date(),
        pageId: conn ? conn.pageId : undefined,
        adAccountId: conn ? conn.adAccountId : undefined,
        adId: referral && referral.ad_id,
      });
    }
  }
}

module.exports = { verifyWebhook, receiveWebhook, processWebhookLog, mapFieldData, handleMessagingEvents };
