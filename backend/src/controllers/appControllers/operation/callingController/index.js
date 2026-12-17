// Calling / call-center controller — mock-first, Plivo for real calls. All
// telephony goes through services/calling (getProvider()), never inline.
const meta = require('./meta');
const dashboard = require('./dashboard');
const campaigns = require('./campaigns');
const importLeads = require('./importLeads');
const agentActions = require('./agentActions');
const history = require('./history');
const callbacks = require('./callbacks');
const recordings = require('./recordings');
const reports = require('./reports');
const manualDial = require('./manualDial');
const supportDial = require('./supportDial');
const ivrFlows = require('./ivrFlows');
const leadPool = require('./leadPool');
const prospectSend = require('./prospectSend');
const teamActivity = require('./teamActivity');
const missedCalls = require('./missedCalls');

module.exports = {
  status: meta.status,
  meta: meta.meta,
  dashboard,

  campaignList: campaigns.list,
  campaignRead: campaigns.read,
  campaignCreate: campaigns.create,
  campaignUpdate: campaigns.update,
  campaignAction: campaigns.action,
  campaignRemove: campaigns.remove,

  leadImport: importLeads.importLeads,
  leadCreate: importLeads.createLead,
  leadList: importLeads.listLeads,

  agentActive: agentActions.active,
  agentAnswer: agentActions.answer,
  agentHold: agentActions.hold,
  agentMute: agentActions.mute,
  agentNote: agentActions.note,
  agentHangup: agentActions.hangup,
  agentTransfer: agentActions.transfer,
  agentDisposition: agentActions.disposition,
  agentScheduleCallback: agentActions.scheduleCallback,
  agentLogDetails: agentActions.logDetails,

  manualDial: manualDial.dial,
  manualEnd: manualDial.end,
  supportDial: supportDial.dial,

  historyList: history.list,

  callbackList: callbacks.list,
  callbackCreate: callbacks.create,
  callbackUpdate: callbacks.update,

  recordingList: recordings.list,
  recordingRead: recordings.read,
  recordingStream: recordings.stream,

  reportSummary: reports.summary,

  ivrFlowList: ivrFlows.list,
  ivrFlowRead: ivrFlows.read,
  ivrFlowCreate: ivrFlows.create,
  ivrFlowUpdate: ivrFlows.update,
  ivrFlowRemove: ivrFlows.remove,

  leadPoolToggle: leadPool.toggle,
  leadPoolStatus: leadPool.status,
  leadPoolSetStage: leadPool.setStage,
  leadPoolBreakStart: leadPool.breakStart,
  leadPoolUsedLeads: leadPool.usedLeads,
  leadPoolStageStats: leadPool.stageStats,
  ...require('./unreachedNew'),
  myCallDetail: leadPool.myCallDetail,
  prospectRecipients: prospectSend.recipients,
  sendProspect: prospectSend.send,
  leadPoolSetConnectMode: leadPool.setConnectMode,
  leadPoolLineConnect: leadPool.lineConnect,
  browserPhoneCredentials: leadPool.browserCredentials,
  browserPhoneReady: leadPool.browserReady,
  teamActivityList: teamActivity.list,
  teamActivitySetPool: teamActivity.setPool,
  teamActivitySetAutoStart: teamActivity.setAutoStart,

  missedCallsSummary: missedCalls.summary,
};
