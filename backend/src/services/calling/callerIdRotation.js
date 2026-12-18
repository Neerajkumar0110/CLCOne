const { callingConfig } = require('../../config/calling');

// Outbound caller-ID rotation (user request 2026-11-12): every customer call
// goes out from the next of our Plivo numbers in turn — call 1 from number 1,
// call 2 from number 2, … then back to the first. The numbers are
// CLOUD_CALL_CALLER_IDS (comma-separated, digits with country code); with
// one or none listed, every call uses CLOUD_CALL_CALLER_ID as before.
//
// Only for legs that ring a CUSTOMER — legs that ring our own users keep the
// default number. One backend process runs the dialer, so an in-memory
// counter is enough (a restart just starts again from the first number).
let turn = 0;

function callerIdPool() {
  const list = callingConfig.cloud.callerIds.filter(Boolean);
  return list.length ? list : [callingConfig.cloud.callerId].filter(Boolean);
}

// Strict turn by turn over ALL the numbers (user ask 2026-12-18): call 1
// from number 1, call 2 from number 2 … call 5 from number 5, then number 1
// again — every number carries the same share and no number takes two calls
// in a row. (2026-11-17 to 12-18 a customer was pinned to one number; that
// rule is gone. `customerPhone` is kept in the signature for the callers.)
// eslint-disable-next-line no-unused-vars
function nextCallerId(customerPhone) {
  const list = callerIdPool();
  if (!list.length) return callingConfig.cloud.callerId || undefined;
  const id = list[turn % list.length];
  turn = (turn + 1) % 1e9;
  return id;
}

module.exports = { nextCallerId, callerIdPool };
