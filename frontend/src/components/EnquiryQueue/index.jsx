// Header "Enquiry forms" button (user ask 2026-12-18): enquiry forms go to the
// Sales Team Leaders FIRST and never into Leads. A centred window lists every
// form as an accordion: "To call" holds forms nobody has called since they
// were filled; once a call is made (from here or anywhere) the form moves to
// "History" with every call since the form. Call = the normal manual dial
// (the TL's auto dialer stays stopped during it); Done saves outcome + notes.
// Backend: services/sales/enquiryQueue.js. Live over the websocket.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { Modal, Empty, Skeleton, Select, Input, message, notification } from 'antd';
import {
  FormOutlined,
  PhoneOutlined,
  CheckOutlined,
  ClockCircleOutlined,
  SearchOutlined,
  ReloadOutlined,
  CloseOutlined,
  DownOutlined,
  HistoryOutlined,
  AppstoreOutlined,
  CalendarOutlined,
  FieldTimeOutlined,
  PhoneFilled,
  CustomerServiceOutlined,
  CheckCircleOutlined,
  MoonOutlined,
  BookOutlined,
  RocketOutlined,
  UserOutlined,
  ReadOutlined,
  BankOutlined,
  IdcardOutlined,
  WalletOutlined,
  TranslationOutlined,
  EnvironmentOutlined,
  MailOutlined,
  GlobalOutlined,
  TagOutlined,
  InfoCircleOutlined,
  EditOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  BellOutlined,
  NumberOutlined,
  TrophyOutlined,
} from '@ant-design/icons';
import { selectCurrentAdmin } from '@/redux/auth/selectors';
import { request } from '@/request';
import { getSocket } from '@/socket';
import '../TaskTargets/taskTargets.css';
import './enquiryQueue.css';

const VIEW_ROLES = ['owner', 'Super Admin', 'Admin', 'Sales Manager', 'Team Leader'];
// named callers: the forms are split 50 / 50 between them, each sees only
// their own (keep in step with EXTRA_USERS in backend/src/services/sales/enquiryQueue.js)
const EXTRA_USERS = ['tanisha.tanu@careerlabconsulting.com', 'ruby.vishwakarma@careerlabconsulting.com']; // Rubi back 2026-12-18 13:10

const istDay = (d) => new Date(new Date(d).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const when = (d) => {
  if (!d) return '';
  const m = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const t = new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
  const today = istDay(Date.now());
  const yday = istDay(Date.now() - 864e5);
  const day = istDay(d);
  return day === today ? `Today ${t}` : day === yday ? `Yesterday ${t}` : new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const fullName = (u) => (u ? `${u.name || ''} ${u.surname || ''}`.trim() : '');
const initials = (n) =>
  String(n || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0].toUpperCase())
    .join('');

const wasCalled = (r) => (r.calls && r.calls.length > 0) || r.status === 'done';
const dur = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s || 0}s`);

// one form = one accordion row; the answers + call history open below it
function Row({ r, open, onToggle, onCall, onDone, calling }) {
  const called = wasCalled(r);
  const done = r.status === 'done';
  const facts = [
    ['Program', r.programInterest, <BookOutlined />],
    ['Wants to start', r.howSoonToStart, <RocketOutlined />],
    ['Right now', r.persona, <UserOutlined />],
    ['Qualification', r.highestQualification || r.education, <ReadOutlined />],
    ['College / Company', r.college, <BankOutlined />],
    ['Course / Role', r.profile, <IdcardOutlined />],
    ['CTC', r.currentCtc, <WalletOutlined />],
    ['Age', r.age, <NumberOutlined />],
    ['Language', r.preferredLanguage, <TranslationOutlined />],
    ['City', [r.city, r.state].filter(Boolean).join(', '), <EnvironmentOutlined />],
    ['Email', r.email, <MailOutlined />],
    ['Source', r.source, <GlobalOutlined />],
  ].filter(([, v]) => v);
  const night = (() => {
    const h = new Date(new Date(r.filledAt).getTime() + 5.5 * 3600e3).getUTCHours();
    return r.filledAt && (h < 10 || h >= 20);
  })();
  const lc = r.lastCall;
  const pill = done
    ? [`Done${r.doneByName ? ` · ${r.doneByName}` : ''}`, 'd']
    : called
    ? [lc && lc.answered ? 'Called · connected' : 'Called · not connected', lc && lc.answered ? 'c' : 'n']
    : ['Not called', 'w'];
  return (
    <div className={`eq-acc ${open ? 'open' : ''} st-${pill[1]}`}>
      <div className="eq-acc-hd" role="button" tabIndex={0} onClick={onToggle} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onToggle()}>
        <span className="eq-av">{initials(r.name)}</span>
        <div className="eq-who">
          <div className="eq-name">{r.name || 'No name'}</div>
          <div className="eq-sub">
            <PhoneOutlined /> {r.phone || '—'} <i>·</i> <ClockCircleOutlined /> {when(r.filledAt)}
            {night && (
              <span className="eq-night" title="Filled outside calling hours">
                <MoonOutlined /> Night
              </span>
            )}
          </div>
        </div>
        {r.programInterest && <span className="eq-prog" title={r.programInterest}>{r.programInterest}</span>}
        <span className={`eq-tag ${pill[1]}`}>{pill[0]}</span>
        {!called && (
          <button
            type="button"
            className="eq-btn call sm"
            disabled={!r.phone || calling}
            onClick={(e) => {
              e.stopPropagation();
              onCall(r);
            }}
          >
            <PhoneOutlined /> {calling ? 'Calling…' : 'Call'}
          </button>
        )}
        <DownOutlined className="eq-chev" />
      </div>
      {open && (
        <div className="eq-acc-bd">
          <div className="eq-meta">
            <span>
              <TagOutlined /> {r.kind === 'form' ? (r.lead ? `Has a lead · ${r.stage || '—'}` : 'Not in Leads') : `Lead · ${r.stage || '—'}`}
            </span>
            {r.assignedName && (
              <span title="This form is on this person's list">
                <UserOutlined /> For {r.assignedName}
              </span>
            )}
            {r.outcome && (
              <span className="eq-out">
                <TrophyOutlined /> Outcome: {r.outcome}
              </span>
            )}
          </div>
          {facts.length > 0 && (
            <div className="eq-facts">
              {facts.map(([k, v, ic]) => (
                <div key={k} className="eq-fact">
                  <i className="eq-fact-ic">{ic}</i>
                  <div>
                    <span>{k}</span>
                    <b title={String(v)}>{v}</b>
                  </div>
                </div>
              ))}
            </div>
          )}
          {(r.details || []).length > 0 && (
            <div className="eq-msg">
              <InfoCircleOutlined /> {r.details.join(' · ')}
            </div>
          )}
          {r.notes && (
            <div className="eq-msg notes">
              <EditOutlined /> {r.notes}
            </div>
          )}
          {called && (
            <div className="eq-hist">
              <div className="eq-hist-t">
                <HistoryOutlined /> Call history since the form
              </div>
              {(r.calls || []).length === 0 ? (
                <div className="eq-hist-e">No call logged — marked done.</div>
              ) : (
                r.calls.map((c, i) => (
                  <div key={i} className={`eq-hist-r ${c.answered ? 'ok' : ''}`}>
                    <span className="dot" />
                    <b>{c.agentName || '—'}</b>
                    <span>{c.answered ? `Connected · ${dur(c.duration)}` : c.status || 'Not connected'}</span>
                    {c.disposition && <span className="disp">{c.disposition}</span>}
                    <em>{when(c.at)}</em>
                  </div>
                ))
              )}
            </div>
          )}
          <div className="eq-ft">
            <span className={`eq-last ${lc && lc.answered ? 'ok' : ''}`}><ClockCircleOutlined /> {lc ? `Last call ${when(lc.at)}` : 'Not called yet'}</span>
            <span className="eq-btns">
              <button type="button" className="eq-btn call" disabled={!r.phone || calling} onClick={() => onCall(r)}>
                <PhoneOutlined /> {calling ? 'Calling…' : called ? 'Call again' : 'Call'}
              </button>
              {!done && (
                <button type="button" className="eq-btn" onClick={() => onDone(r)}>
                  <CheckOutlined /> Done
                </button>
              )}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export default function EnquiryQueueButton() {
  const me = useSelector(selectCurrentAdmin);
  const allowed = !!me && (VIEW_ROLES.includes(me.role) || EXTRA_USERS.includes(String(me.email || '').toLowerCase()));
  const [pending, setPending] = useState(0);
  const [night, setNight] = useState(0);
  const [hold, setHold] = useState({ on: false });
  const [holdBusy, setHoldBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(null);
  const [calling, setCalling] = useState(null);
  const [day, setDay] = useState('all'); // all | today | yesterday
  const [tab, setTab] = useState('todo'); // todo | history
  const [doneOnly, setDoneOnly] = useState(false);
  const [openIds, setOpenIds] = useState({});
  const [q, setQ] = useState('');
  const [outcomes, setOutcomes] = useState([]);
  const [closing, setClosing] = useState(null); // { row, outcome, notes, busy }

  const applySummary = useCallback((x) => {
    setPending(x.pending || 0);
    setNight(x.night || 0);
    if (x.hold) setHold(x.hold);
  }, []);
  // returns the summary so the "new lead" alert can name the person
  const loadCount = useCallback(
    () =>
      request
        .get({ entity: 'enquiry-queue/count' })
        .then((r) => {
          if (r && r.success) {
            applySummary(r.result);
            return r.result;
          }
          return null;
        })
        .catch(() => null),
    [applySummary]
  );
  const loadList = useCallback(() => {
    request
      .get({ entity: 'enquiry-queue' })
      .then((r) => {
        if (r && r.success) {
          setRows(r.result.rows || []);
          applySummary(r.result);
          setOutcomes(r.result.outcomes || []);
        } else setRows([]);
      })
      .catch(() => setRows([]));
  }, [applySummary]);

  useEffect(() => {
    if (!allowed) return undefined;
    // on login: forms that came in overnight and nobody called yet
    loadCount().then((x) => {
      if (!x || !x.pending || sessionStorage.getItem('eq-night-shown') === istDay(Date.now())) return;
      sessionStorage.setItem('eq-night-shown', istDay(Date.now()));
      notification.warning({
        key: 'eq-night',
        icon: <MoonOutlined style={{ color: '#6d28d9' }} />,
        message: x.night ? `${x.night} enquiry lead${x.night > 1 ? 's' : ''} came at night` : `${x.pending} enquiry lead${x.pending > 1 ? 's' : ''} waiting`,
        description: `${x.pending} not called yet — please call them first.`,
        btn: (
          <button type="button" className="eq-btn call sm" onClick={() => (notification.destroy('eq-night'), setOpen(true))}>
            <PhoneOutlined /> Open & call
          </button>
        ),
        duration: 0,
        placement: 'topRight',
      });
    });
    const iv = setInterval(() => !document.hidden && loadCount(), 60000);
    const sock = getSocket();
    const onChange = (e) => {
      loadCount().then((x) => {
        if (!(e && e.kind === 'new')) return;
        const n = x && x.newest;
        // a named caller is told only about the forms given to them
        if (!n || (e.id && n.id !== e.id)) return;
        notification.info({
          key: 'eq-new',
          icon: <BellOutlined style={{ color: '#0e7490' }} />,
          message: 'New lead came — please call',
          description: n ? `${n.name || 'Someone'} (${n.phone || '—'}) just filled the enquiry form. ${x.pending} waiting.` : 'Someone just filled the enquiry form.',
          btn: (
            <button type="button" className="eq-btn call sm" onClick={() => (notification.destroy('eq-new'), setOpen(true))}>
              <PhoneOutlined /> Call now
            </button>
          ),
          duration: 0,
          placement: 'topRight',
        });
      });
    };
    if (sock) sock.on('enquiry:queue', onChange);
    return () => {
      clearInterval(iv);
      if (sock) sock.off('enquiry:queue', onChange);
    };
  }, [allowed, loadCount]);

  // window open → load and stay live
  useEffect(() => {
    if (!open) return undefined;
    setRows(null);
    loadList();
    const sock = getSocket();
    if (sock) sock.on('enquiry:queue', loadList);
    return () => sock && sock.off('enquiry:queue', loadList);
  }, [open, loadList]);

  const stats = useMemo(() => {
    const list = rows || [];
    const today = istDay(Date.now());
    const yday = istDay(Date.now() - 864e5);
    return {
      all: list.length,
      today: list.filter((r) => r.filledAt && istDay(r.filledAt) === today).length,
      yesterday: list.filter((r) => r.filledAt && istDay(r.filledAt) === yday).length,
      notCalled: list.filter((r) => !wasCalled(r)).length,
      called: list.filter((r) => wasCalled(r)).length,
      done: list.filter((r) => r.status === 'done').length,
    };
  }, [rows]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const want = day === 'today' ? istDay(Date.now()) : day === 'yesterday' ? istDay(Date.now() - 864e5) : null;
    return (rows || []).filter((r) => {
      if (tab === 'todo' ? wasCalled(r) : !wasCalled(r)) return false;
      if (tab === 'history' && doneOnly && r.status !== 'done') return false;
      if (want && !(r.filledAt && istDay(r.filledAt) === want)) return false;
      if (!s) return true;
      return [r.name, r.phone, r.email, r.city, r.programInterest, r.college, r.profile].some((v) => String(v || '').toLowerCase().includes(s));
    });
  }, [rows, day, tab, doneOnly, q]);

  if (!allowed) return null;

  const call = async (r) => {
    setCalling(r._id);
    const x = await request.post({ entity: 'calling/manual/dial', jsonData: { phone: r.phone, contactName: r.name, fromDialer: true } }).catch(() => null);
    setCalling(null);
    if (!x || !x.success) return message.error((x && x.message) || 'Could not start the call.');
    // move it to History at once (here and, via the socket, for other Team Leaders)
    const who = fullName(me);
    setRows((list) => (list || []).map((y) => (y._id === r._id ? { ...y, calls: [{ agentName: who, status: 'Dialling', at: new Date().toISOString() }, ...(y.calls || [])] } : y)));
    request.post({ entity: `enquiry-queue/${r._id}/called`, jsonData: {} }).catch(() => {});
    setTimeout(loadList, 4000);
    if (x.result && x.result.tel) window.location.href = x.result.tel;
    message.success(x.message || 'Calling — you will be connected once they pick up. Update the lead in the call window.');
    return null;
  };
  const toggleHold = async () => {
    setHoldBusy(true);
    const x = await request.post({ entity: 'enquiry-queue/hold', jsonData: { on: !hold.on } }).catch(() => null);
    setHoldBusy(false);
    if (!x || !x.success) return message.error((x && x.message) || 'Could not change the auto dialer.');
    setHold({ on: !!(x.result && x.result.on), at: new Date().toISOString() });
    message[x.result && x.result.on === !hold.on ? 'success' : 'info'](x.message);
    return null;
  };
  const done = (r) => setClosing({ row: r, outcome: undefined, notes: '', busy: false });
  const saveDone = async () => {
    const c = closing;
    if (!c) return;
    if (c.row.kind === 'form' && !c.outcome) return message.warning('Pick what happened on the call.');
    setClosing({ ...c, busy: true });
    const x = await request
      .post({ entity: `enquiry-queue/${c.row._id}/done`, jsonData: { kind: c.row.kind, outcome: c.outcome, notes: c.notes } })
      .catch(() => null);
    if (!x || !x.success) message.warning((x && x.message) || 'Could not mark it done.');
    setClosing(null);
    loadList();
    return null;
  };

  const CHIPS = [
    { k: 'all', label: 'All forms', n: stats.all, icon: <AppstoreOutlined />, on: day === 'all', go: () => setDay('all') },
    { k: 'today', label: 'Today', n: stats.today, icon: <CalendarOutlined />, on: day === 'today', go: () => setDay('today') },
    { k: 'yesterday', label: 'Yesterday', n: stats.yesterday, icon: <FieldTimeOutlined />, on: day === 'yesterday', go: () => setDay('yesterday') },
    { k: 'notCalled', label: 'Not called', n: stats.notCalled, icon: <PhoneFilled />, on: tab === 'todo', go: () => setTab('todo') },
    { k: 'called', label: 'Called', n: stats.called, icon: <CustomerServiceOutlined />, on: tab === 'history' && !doneOnly, go: () => {
        setTab('history');
        setDoneOnly(false);
      },
    },
    { k: 'done', label: 'Done', n: stats.done, icon: <CheckCircleOutlined />, on: tab === 'history' && doneOnly, go: () => {
        setTab('history');
        setDoneOnly(true);
      },
    },
  ];

  return (
    <>
      <button
        type="button"
        className={`tt-btn eq-hbtn ${pending ? 'has' : 'plain'} ${hold.on ? 'holding' : ''}`}
        onClick={() => setOpen(true)}
        title={`${pending} enquiry form(s) not called yet${night ? ` · ${night} came at night` : ''}${hold.on ? ' · your auto dialer is stopped' : ''}`}
      >
        {hold.on ? <PauseCircleOutlined /> : <FormOutlined />} {hold.on ? 'Calling enquiries' : 'Enquiry forms'} <b>{pending}</b>
        {night > 0 && (
          <span className="eq-hnight">
            <MoonOutlined /> {night}
          </span>
        )}
      </button>
      <Modal open={open} onCancel={() => setOpen(false)} footer={null} centered width={1040} className="eq-modal" closable={false} destroyOnClose>
        <div className="eq-head">
          <div className="eq-head-ic">
            <FormOutlined />
          </div>
          <div>
            <div className="eq-head-t">Enquiry forms</div>
            <div className="eq-head-s">Every enquiry form · kept out of Leads so Team Leaders call first</div>
          </div>
          <div className="eq-head-btns">
            <button type="button" className="eq-refresh" onClick={loadList} title="Refresh">
              <ReloadOutlined />
            </button>
            <button type="button" className="eq-refresh" onClick={() => setOpen(false)} title="Close">
              <CloseOutlined />
            </button>
          </div>
        </div>

        <div className="eq-stats">
          {CHIPS.map((c) => (
            <button key={c.k} type="button" className={`eq-stat ${c.on ? 'on' : ''} k-${c.k}`} onClick={c.go}>
              <span className="eq-stat-ic">{c.icon}</span>
              <span className="eq-stat-tx">
                <b>{rows === null ? '–' : c.n}</b>
                <span>{c.label}</span>
              </span>
            </button>
          ))}
        </div>

        <div className={`eq-holdbar ${hold.on ? 'on' : ''}`}>
          <span className="eq-holdbar-ic">{hold.on ? <PauseCircleOutlined /> : <PlayCircleOutlined />}</span>
          <div className="eq-holdbar-tx">
            {hold.on ? (
              <>
                <b>Auto dialer stopped — you are calling enquiry leads · {pending} left</b>
                <span>It starts again by itself once every form is called.</span>
              </>
            ) : (
              <>
                <b>Auto dialer is running{pending ? ` · ${pending} enquiry lead${pending > 1 ? 's' : ''} waiting` : ''}</b>
                <span>Stop it to call these forms first — it starts again by itself when all are called.</span>
              </>
            )}
          </div>
          <button type="button" className={`eq-btn ${hold.on ? 'call' : 'stop'}`} disabled={holdBusy} onClick={toggleHold}>
            {hold.on ? <PlayCircleOutlined /> : <PauseCircleOutlined />} {hold.on ? 'Start auto dialer' : 'Stop auto dialer'}
          </button>
        </div>

        <div className="eq-tabs">
          <button type="button" className={tab === 'todo' ? 'on' : ''} onClick={() => setTab('todo')}>
            <PhoneOutlined /> To call <b>{stats.notCalled}</b>
          </button>
          <button type="button" className={tab === 'history' ? 'on' : ''} onClick={() => {
              setTab('history');
              setDoneOnly(false);
            }}>
            <HistoryOutlined /> History <b>{stats.called}</b>
          </button>
        </div>

        <div className="eq-search">
          <SearchOutlined />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, email, city, program…" />
        </div>

        <div className="eq-body">
          {rows === null ? (
            <Skeleton active paragraph={{ rows: 6 }} />
          ) : shown.length === 0 ? (
            <Empty description={tab === 'todo' ? (rows.length ? 'Every form here has been called — see History.' : 'No enquiry form yet.') : 'No called form yet.'} />
          ) : (
            <div className="eq-list">
              {shown.map((r, i) => (
                <Row
                  key={r._id}
                  r={r}
                  open={openIds[r._id] === undefined ? i === 0 : openIds[r._id]}
                  onToggle={() => setOpenIds((o) => ({ ...o, [r._id]: !(o[r._id] === undefined ? i === 0 : o[r._id]) }))}
                  calling={calling === r._id}
                  onCall={call}
                  onDone={done}
                />
              ))}
            </div>
          )}
        </div>
      </Modal>
      <Modal
        open={!!closing}
        onCancel={() => setClosing(null)}
        onOk={saveDone}
        okText="Save & mark done"
        confirmLoading={closing && closing.busy}
        centered
        width={440}
        title={closing ? `Done — ${closing.row.name || closing.row.phone}` : ''}
        destroyOnClose
      >
        {closing && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>What happened on the call{closing.row.kind === 'form' ? ' *' : ''}</div>
              <Select
                style={{ width: '100%' }}
                placeholder="Pick the outcome"
                value={closing.outcome}
                onChange={(v) => setClosing({ ...closing, outcome: v })}
                options={outcomes.map((o) => ({ value: o, label: o }))}
              />
            </div>
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Notes</div>
              <Input.TextArea rows={4} value={closing.notes} onChange={(e) => setClosing({ ...closing, notes: e.target.value })} placeholder="What they said, next step…" />
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
