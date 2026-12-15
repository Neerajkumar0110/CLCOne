const crypto = require('crypto');
const MeetingProvider = require('./MeetingProvider');
const { lmsConfig } = require('../../../config/lms');
const { ensureWelcomeSlideUrl } = require('./welcomeSlide');

// Real BigBlueButton rooms. Uses the BBB API directly:
//   GET <bbb.url>/api/<call>?<params>&checksum=<HASH(call + params + secret)>
// Responses are XML; BBB's are flat enough for a tiny regex parser.
//
// role -> BBB: moderator => role=MODERATOR (+ moderatorPW), viewer => VIEWER.

function xmlVal(xml, tag) {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml || '');
  return m ? m[1].trim() : undefined;
}
function xmlAll(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g');
  let m;
  while ((m = re.exec(xml || ''))) out.push(m[1]);
  return out;
}

class BigBlueButtonProvider extends MeetingProvider {
  constructor(cfg = lmsConfig.bbb) {
    super();
    this.cfg = cfg;
  }

  get name() {
    return 'bigbluebutton';
  }
  get ready() {
    return !!(this.cfg.url && this.cfg.secret);
  }

  _checksum(call, query) {
    const algo = this.cfg.checksumAlgo === 'sha256' ? 'sha256' : 'sha1';
    return crypto.createHash(algo).update(call + query + this.cfg.secret).digest('hex');
  }

  // Build a signed API URL. `params` is a plain object.
  _url(call, params) {
    const query = new URLSearchParams(params).toString();
    const checksum = this._checksum(call, query);
    return `${this.cfg.url}/api/${call}?${query}&checksum=${checksum}`;
  }

  async _call(call, params) {
    if (!this.ready) throw new Error('BigBlueButton is not configured (BBB_URL / BBB_SECRET).');
    const url = this._url(call, params);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.cfg.timeoutMs || 10000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      const text = await res.text();
      const returncode = xmlVal(text, 'returncode');
      if (returncode && returncode !== 'SUCCESS') {
        const err = new Error(`BBB ${call} failed: ${xmlVal(text, 'messageKey')} — ${xmlVal(text, 'message')}`);
        err.bbb = { messageKey: xmlVal(text, 'messageKey'), message: xmlVal(text, 'message') };
        throw err;
      }
      return { text, xmlVal: (t) => xmlVal(text, t), xmlAll: (t) => xmlAll(text, t) };
    } finally {
      clearTimeout(timer);
    }
  }

  async ensureRoom(session, ctx = {}) {
    const meetingId = session.meetingId || `clc-${session._id}`;
    const modPW = session.moderatorPW || crypto.randomBytes(9).toString('hex');
    const attPW = session.attendeePW || crypto.randomBytes(9).toString('hex');
    const base = lmsConfig.meeting.crmBaseUrl || '';
    const record = ctx.record !== undefined ? !!ctx.record : this.cfg.record;

    // Already running (the lifecycle tick opened it at the scheduled time, or the
    // teacher pressed Start / Join again): BBB would ignore a second `create`
    // for a running meeting except for one thing — it re-downloads and
    // re-converts the 31-page welcome PDF into the live class every time
    // (seen 9 Dec: create at 14:02:40 re-uploaded slide.pdf into a meeting
    // running since 14:00). Skip it; same meetingId / passwords as before.
    if (session.meetingId && session.moderatorPW && session.attendeePW && (await this.isRunning(session)) === true) {
      return { meetingId, roomName: session.roomName || session.title, moderatorPW: modPW, attendeePW: attPW, alreadyRunning: true };
    }

    const params = {
      name: session.roomName || session.title || `Class ${meetingId}`,
      meetingID: meetingId,
      moderatorPW: modPW,
      attendeePW: attPW,
      record: record ? 'true' : 'false',
      // recording follows the configured policy — no manual start needed
      autoStartRecording: record ? 'true' : 'false',
      // recording runs the whole class — a teacher could stop it by mistake and the class
      // ended with "No recording was made" (LMS testing report #26)
      allowStartStopRecording: record ? 'false' : 'true',
      welcome: `Welcome to ${session.title || 'the class'}.`,
      meta_source: 'clc-crm',
      meta_courseName: session.courseTitle || '',
      meta_batchName: session.batchName || '',
      meta_crmSessionId: String(session._id),
      // FUNC-04: learner cameras must reach the staff whatever the server
      // defaults say — cameras are never locked at room creation, and
      // moderators (trainer / Support) always see every webcam
      lockSettingsDisableCam: 'false',
    };
    if (base) params.logoutURL = `${base}/api/lms/live/left?s=${session._id}`;
    if (session.scheduledEnd) {
      const mins = Math.max(15, Math.round((new Date(session.scheduledEnd) - Date.now()) / 60000) + 30);
      params.duration = String(mins);
    }

    // Replace BBB's bundled "Welcome To BigBlueButton" demo deck with a
    // branded title slide naming the class's trainer, so the whiteboard
    // never opens on generic BBB marketing content.
    const welcomeSlideUrl = await ensureWelcomeSlideUrl({
      meetingId,
      courseTitle: session.courseTitle,
      batchName: session.batchName || session.title,
      teacherName: session.teacherName,
      crmBaseUrl: base,
    });
    if (welcomeSlideUrl) {
      params.preUploadedPresentation = welcomeSlideUrl;
      params.preUploadedPresentationOverrideDefault = 'true';
    }

    const r = await this._call('create', params);
    return {
      meetingId,
      roomName: params.name,
      moderatorPW: modPW,
      attendeePW: attPW,
      providerData: {
        internalMeetingID: r.xmlVal('internalMeetingID'),
        createTime: r.xmlVal('createTime'),
        voiceBridge: r.xmlVal('voiceBridge'),
      },
    };
  }

  async getJoinUrl(session, { role = 'viewer', fullName = 'Guest', userId, embedded = false } = {}) {
    const meetingId = session.meetingId || `clc-${session._id}`;
    const params = {
      fullName,
      meetingID: meetingId,
      role: role === 'moderator' ? 'MODERATOR' : 'VIEWER',
      redirect: 'true',
    };
    // Older BBB wants the password rather than role=; send both for safety.
    params.password = role === 'moderator' ? session.moderatorPW : session.attendeePW;
    if (userId) params.userID = String(userId);
    // BBB's per-panel fullscreen puts just that panel on the screen — the
    // bottom bar with the mic is outside it. Hide it for webcams only (a
    // candidate fullscreened a face and couldn't unmute). Screen share and
    // slides keep it: learners must be able to blow the teacher's screen up
    // to read code (Esc brings the mic bar back). BBB 3.0 data-test hooks:
    // webcamsFullscreenButton is the webcam menu item; the screen-share /
    // external-video button also renders as webcamFullscreenButton, so that
    // one is only hidden inside the webcam list.
    params['userdata-bbb_custom_style'] =
      '[data-test="webcamsFullscreenButton"],[data-test="webcamVideoList"] [data-test="webcamFullscreenButton"]{display:none!important}' +
      // A stray click-drag / double-click / Ctrl+A inside the class selected
      // the whole page and Chrome painted its blue selection colour over the
      // teacher's screen share ("some people see a blue screen", 2026-11-25).
      // Nothing in the class view is selectable; chat text and every input
      // still are.
      'body,body *{-webkit-user-select:none!important;user-select:none!important}' +
      'input,textarea,[contenteditable="true"],[contenteditable="true"] *,[data-test="chatMessages"] *,[data-test="chatUserMessageText"],[data-test="chatUserMessageText"] *{-webkit-user-select:text!important;user-select:text!important}' +
      'video::selection,canvas::selection,img::selection{background:transparent!important}';
    // Inside the learner's class board: no Messages / Notes / Users side
    // panel and no button to open it — the board's own Chat tab is the class
    // chat (mirrored into BBB public chat, see sendChatMessage). A new tab
    // gets the full BBB client.
    if (embedded) {
      params['userdata-bbb_show_participants_on_login'] = 'false';
      params['userdata-bbb_show_public_chat_on_login'] = 'false';
      params['userdata-bbb_override_default_locale'] = 'en';
      params['userdata-bbb_custom_style'] +=
        'button[aria-label^="Users and messages toggle"],[data-test="userListContainer"],div:has(> button[aria-label^="Users and messages toggle"]) .icon-bbb-right_arrow,div:has(> button[aria-label^="Users and messages toggle"]) .icon-bbb-left_arrow{display:none!important}';
    }
    const query = new URLSearchParams(params).toString();
    const checksum = this._checksum('join', query);
    return `${this.cfg.url}/api/join?${query}&checksum=${checksum}`;
  }

  // Post a line into the meeting's public chat (BBB 2.7+ sendChatMessage) —
  // the board chat is mirrored here so people in the full BBB client see it.
  async sendChatMessage(session, message, userName) {
    if (!session.meetingId) return { ok: false };
    try {
      await this._call('sendChatMessage', { meetingID: session.meetingId, message: String(message).slice(0, 500), userName: String(userName || 'Class chat').slice(0, 60) });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async endRoom(session) {
    if (!session.meetingId) return { ok: true };
    try {
      await this._call('end', { meetingID: session.meetingId, password: session.moderatorPW });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  async isRunning(session) {
    if (!session.meetingId) return null;
    try {
      const r = await this._call('isMeetingRunning', { meetingID: session.meetingId });
      return r.xmlVal('running') === 'true';
    } catch (e) {
      return null;
    }
  }

  async getParticipants(session) {
    if (!session.meetingId) return null;
    try {
      const r = await this._call('getMeetingInfo', {
        meetingID: session.meetingId,
        password: session.moderatorPW,
      });
      return r.xmlAll('attendee').map((a) => ({
        userId: xmlVal(a, 'userID'),
        name: xmlVal(a, 'fullName'),
        role: xmlVal(a, 'role'),
        // FUNC-04 debug: is the camera / mic actually shared from their side
        hasVideo: xmlVal(a, 'hasVideo') === 'true',
        hasVoice: xmlVal(a, 'hasJoinedVoice') === 'true',
        listenOnly: xmlVal(a, 'isListeningOnly') === 'true',
      }));
    } catch (e) {
      return null;
    }
  }

  // getRecordings — poll for a session's recording after it ends.
  //
  // A <recording> can carry several <format> blocks inside its <playback> —
  // typically "presentation" (the slides+webcam HTML player, what we use for
  // Watch) and, only on servers with video-format export enabled,
  // "video"/"podcast" (an actual single .mp4/.webm file). This server
  // doesn't run that export step, so that format never shows up — but BBB
  // always keeps the raw per-user webcam recording it composites the
  // presentation player from (camera + audio, no slides), at a predictable
  // published-file path, so that's used as the download fallback when no
  // proper video/podcast format is offered. Total output size (bytes) comes
  // back as the recording's own top-level <size> on BBB versions that
  // report it.
  async getRecordings(session) {
    const meetingId = session.meetingId;
    if (!meetingId) return [];
    // state=any: also list recordings BBB is still processing, so a slow or
    // stuck job isn't mistaken for "no recording was made" (11 Nov 2026).
    const r = await this._call('getRecordings', { meetingID: meetingId, state: 'any' });
    return Promise.all(
      r.xmlAll('recording').map(async (rec) => {
        const playbackBlock = /<playback>([\s\S]*?)<\/playback>/.exec(rec);
        const playback = playbackBlock ? playbackBlock[1] : '';
        const formats = /<format>[\s\S]*?<\/format>/g;
        const blocks = playback.match(formats) || [];
        const parsed = blocks.map((b) => ({
          type: xmlVal(b, 'type'),
          url: xmlVal(b, 'url'),
        }));
        const presentation = parsed.find((f) => f.type === 'presentation') || parsed[0];
        // A directly-playable media file — only present when the BBB server
        // has a video/podcast export format enabled.
        const downloadable = parsed.find((f) => f.type === 'video' || f.type === 'podcast');
        const sizeBytes = Number(xmlVal(rec, 'size')) || undefined;
        const recordID = xmlVal(rec, 'recordID');

        let downloadUrl = downloadable && (await this._videoFile(downloadable.url));
        if (!downloadUrl && recordID && /^(published|unpublished)$/.test(xmlVal(rec, 'state') || 'published')) {
          downloadUrl = await this._rawWebcamFallback(recordID);
        }

        return {
          recordID,
          state: xmlVal(rec, 'state'), // processing | processed | published | unpublished | deleted
          published: xmlVal(rec, 'published') === 'true',
          startTime: Number(xmlVal(rec, 'startTime')) || undefined,
          endTime: Number(xmlVal(rec, 'endTime')) || undefined,
          durationMin:
            Number(xmlVal(rec, 'endTime')) && Number(xmlVal(rec, 'startTime'))
              ? Math.round((Number(xmlVal(rec, 'endTime')) - Number(xmlVal(rec, 'startTime'))) / 60000)
              : undefined,
          playbackUrl: presentation && presentation.url,
          downloadUrl,
          sizeBytes,
          type: presentation && presentation.type,
        };
      })
    );
  }

  // The "video" format's <url> is its folder/player page (…/playback/video/
  // <recordID>/), not the file itself — the single composited mp4 (screen
  // share + slides + webcams + audio) sits inside it as video-0.m4v (webm on
  // some builds). Hand out the file so Download saves the whole class.
  async _videoFile(url) {
    if (!url || !url.endsWith('/')) return url;
    for (const name of ['video-0.m4v', 'video-0.mp4', 'video-0.webm']) {
      if (await this._exists(url + name)) return url + name;
    }
    return url;
  }

  async _exists(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const head = await fetch(url, { method: 'HEAD', signal: ctrl.signal });
      return head.ok;
    } catch (e) {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  // BBB publishes the raw webcam track the presentation player composites
  // from at this fixed path regardless of whether video-format export is
  // configured — checked with a HEAD request rather than assumed, since a
  // deskshare-only class (camera off throughout) never produces one.
  async _rawWebcamFallback(recordID) {
    const origin = String(this.cfg.url || '').replace(/\/bigbluebutton\/?$/, '');
    if (!origin) return undefined;
    const candidate = `${origin}/presentation/${recordID}/video/webcams.webm`;
    return (await this._exists(candidate)) ? candidate : undefined;
  }

  // Verify an incoming BBB webhook payload's checksum (if configured to send one).
  verifyWebhook(rawBody, providedChecksum) {
    if (!providedChecksum) return true; // some setups rely on network trust only
    const algo = this.cfg.checksumAlgo === 'sha256' ? 'sha256' : 'sha1';
    const expected = crypto.createHash(algo).update(String(rawBody || '') + this.cfg.secret).digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(providedChecksum)));
    } catch (e) {
      return false;
    }
  }
}

module.exports = BigBlueButtonProvider;
