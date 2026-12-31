const mongoose = require('mongoose');

// Dashboard › "Every tab at a glance" (user ask 2026-12-31): one place that shows
// the data behind each sidebar tab a Support / management user has — LMS,
// Support Manager and Admin & Ops — with a breakdown (pie), a second breakdown
// (bar) and a day-by-day trend (line). Clicking a tile or a chart slice lists the
// matching rows (GET /lms/tabs-overview/:key/rows).
//
// Each entry names the collection behind the tab, the date that puts a row in a
// period, the fields it is broken down by and the columns of its row list. A
// collection that isn't loaded on this server is left out, never an error.

const TABS = [
  // ── my work (only the signed-in person's own rows) ──
  { key: 'self-task', label: 'Self Task', section: 'My work', path: '/self-task', model: 'SelfTaskDoc', date: 'created', own: true, scope: (me) => ({ owner: oid(me._id) }), pie: 'kind', bar: 'status', cols: [['title', 'Title'], ['kind', 'Kind'], ['status', 'Status'], ['priority', 'Priority'], ['due', 'Due', 'date'], ['updated', 'Updated', 'date']] },
  { key: 'tasks', label: 'Tasks', section: 'My work', path: '#tasks', model: 'ErpTask', date: 'created', own: true, scope: (me) => ({ assignee: oid(me._id) }), pie: 'status', alert: { field: 'status', value: ['open', 'Open', 'pending', 'Pending', 'in_progress', 'In progress'], label: 'open' }, cols: [['data.title', 'Task'], ['status', 'Status'], ['data.due', 'Due', 'date'], ['created', 'Given', 'date'], ['updated', 'Updated', 'date']] },
  // ── LMS ──
  { key: 'courses', label: 'Internships', section: 'LMS', path: '/lms/courses', model: 'Course', date: 'created', pie: 'status', bar: 'category', cols: [['title', 'Internship'], ['category', 'Category'], ['level', 'Level'], ['mode', 'Mode'], ['status', 'Status'], ['created', 'Created', 'date']] },
  { key: 'announcements', label: 'Announcements', section: 'LMS', path: '/lms/announcements', model: 'LmsAnnouncement', date: 'created', pie: 'priority', bar: 'audience', cols: [['title', 'Title'], ['teacherName', 'By'], ['audience', 'Audience'], ['priority', 'Priority'], ['created', 'Sent', 'date']] },
  { key: 'policies', label: 'Policies', section: 'LMS', path: '/lms/policies', model: 'PolicyDocument', date: 'created', pie: 'status', bar: 'category', cols: [['title', 'Policy'], ['category', 'Category'], ['audience', 'Audience'], ['status', 'Status'], ['effectiveDate', 'Effective', 'date']] },
  { key: 'policy-acks', label: 'Policy acknowledgements', section: 'LMS', path: '/lms/policies', model: 'PolicyAcknowledgement', date: 'created', pie: 'status', bar: 'policyTitle', alert: { field: 'status', value: 'pending', label: 'pending' }, cols: [['studentName', 'Learner'], ['policyTitle', 'Policy'], ['status', 'Status'], ['acknowledgedAt', 'Acknowledged', 'date'], ['created', 'Sent', 'date']] },
  { key: 'eligibility', label: 'Eligibility', section: 'LMS', path: '/lms/eligibility', model: 'EligibilityRule', date: 'created', pie: 'courseTitle', cols: [['courseTitle', 'Internship'], ['created', 'Created', 'date'], ['updated', 'Updated', 'date']] },
  { key: 'projects', label: 'Projects', section: 'LMS', path: '/lms/projects', model: 'Project', date: 'created', pie: 'status', bar: 'batch', alert: { field: 'status', value: ['submitted', 'in_review'], label: 'to review' }, cols: [['title', 'Project'], ['studentName', 'Learner'], ['batch', 'Batch'], ['mentorName', 'Mentor'], ['status', 'Status'], ['dueDate', 'Due', 'date']] },
  { key: 'project-allocations', label: 'Project allocations', section: 'LMS', path: '/lms/projects', model: 'LmsProjectAllocation', date: 'created', pie: 'status', bar: 'batch', cols: [['briefTitle', 'Brief'], ['learnerName', 'Learner'], ['groupName', 'Group'], ['batch', 'Batch'], ['status', 'Status'], ['deadline', 'Deadline', 'date']] },
  { key: 'project-requests', label: 'Project requests', section: 'LMS', path: '/lms/projects', model: 'ProjectRequest', date: 'created', pie: 'status', bar: 'batch', alert: { field: 'status', value: 'pending', label: 'pending' }, cols: [['learnerName', 'Learner'], ['briefTitle', 'Brief'], ['batch', 'Batch'], ['status', 'Status'], ['decidedByName', 'Decided by'], ['created', 'Asked', 'date']] },
  { key: 'assignments', label: 'Assignments', section: 'LMS', path: '/lms/assignments', model: 'Assignment', date: 'created', pie: 'submissionType', bar: 'batch', cols: [['title', 'Assignment'], ['batch', 'Batch'], ['teacherName', 'Teacher'], ['submissionType', 'Type'], ['dueDate', 'Due', 'date']] },
  { key: 'submissions', label: 'Assignment submissions', section: 'LMS', path: '/lms/assignments', model: 'AssignmentSubmission', date: 'created', pie: 'status', bar: 'result', alert: { field: 'status', value: 'submitted', label: 'to evaluate' }, cols: [['studentName', 'Learner'], ['status', 'Status'], ['result', 'Result'], ['evaluatedByName', 'Evaluated by'], ['submittedAt', 'Submitted', 'date']] },
  { key: 'study-material', label: 'Study Material', section: 'LMS', path: '/lms/study-material', model: 'StudyMaterial', date: 'created', pie: 'kind', bar: 'batch', cols: [['title', 'Material'], ['kind', 'Kind'], ['batch', 'Batch'], ['teacherName', 'Teacher'], ['created', 'Uploaded', 'date']] },
  { key: 'feedback', label: 'Feedback Centre', section: 'LMS', path: '/lms/feedback', model: 'WeeklyFeedback', date: 'created', pie: 'kind', bar: 'batch', cols: [['studentName', 'Learner'], ['kind', 'Kind'], ['batch', 'Batch'], ['teacherName', 'Teacher'], ['created', 'Given', 'date']] },
  { key: 'feedback-actions', label: 'Feedback actions', section: 'LMS', path: '/lms/feedback', model: 'FeedbackAction', date: 'created', pie: 'status', bar: 'fromCategory', cols: [['fromCategory', 'From'], ['teacherName', 'Teacher'], ['status', 'Status'], ['due', 'Due', 'date']] },
  { key: 'learner-360', label: 'Learner 360', section: 'LMS', path: '/lms/learner-360', model: 'LmsScoreSnapshot', date: 'computedAt', pie: 'batch', cols: [['batch', 'Batch'], ['computedAt', 'Scored', 'date']] },
  { key: 'assessment', label: 'Assessment', section: 'LMS', path: '/lms/assessment-dashboard', model: 'AssessmentAttempt', date: 'startedAt', pie: 'status', bar: 'testType', alert: { field: 'status', value: 'SUSPENDED', label: 'suspended' }, cols: [['candidateName', 'Candidate'], ['candidateBatch', 'Batch'], ['testType', 'Test'], ['status', 'Status'], ['score', 'Score', 'num'], ['startedAt', 'Started', 'date']] },
  { key: 'curriculum', label: 'Curriculum Tracker', section: 'LMS', path: '/lms/curriculum', model: 'BatchChapterProgress', date: 'created', pie: 'status', bar: 'batchName', alert: { field: 'status', value: 'PENDING', label: 'pending' }, cols: [['batchName', 'Batch'], ['status', 'Status'], ['completedAt', 'Delivered', 'date'], ['created', 'Added', 'date']] },
  // ── Support Manager ──
  { key: 'sm-dashboard', label: 'Support dashboard', section: 'Support Manager', path: '/support-mgr/dashboard', model: 'Ticket', date: 'created', mirror: true, pie: 'stage', bar: 'source', cols: [['subject', 'Subject'], ['stage', 'Stage'], ['source', 'From'], ['ownerName', 'Owner'], ['status', 'Status'], ['created', 'Raised', 'date']] },
  { key: 'tickets', label: 'Tickets', section: 'Support Manager', path: '/support-mgr/tickets', model: 'Ticket', date: 'created', pie: 'status', bar: 'priority', alert: { field: 'status', value: ['Open', 'In Progress'], label: 'unresolved' }, cols: [['subject', 'Subject'], ['category', 'Category'], ['priority', 'Priority'], ['status', 'Status'], ['raisedByName', 'Raised by'], ['created', 'Raised', 'date']] },
  { key: 'cbt', label: 'Computer Basic Test', section: 'Support Manager', path: '/support-mgr/cbt', model: 'LmsCbtAttempt', date: 'created', pie: 'status', bar: 'flag', cols: [['name', 'Learner'], ['batch', 'Batch'], ['plan', 'Plan'], ['status', 'Status'], ['flag', 'Result'], ['submittedAt', 'Submitted', 'date']] },
  { key: 'practice', label: 'Practice tracker', section: 'Support Manager', path: '/support-mgr/practice', model: 'LmsPracticeAttempt', date: 'created', pie: 'batch', bar: 'exerciseTitle', cols: [['learnerName', 'Learner'], ['exerciseTitle', 'Exercise'], ['batch', 'Batch'], ['created', 'Tried', 'date']] },
  { key: 'attendance', label: 'Attendance', section: 'Support Manager', path: '/support-mgr/attendance', model: 'AttendanceRecord', date: 'date', pie: 'status', bar: 'batch', alert: { field: 'status', value: 'Absent', label: 'absent' }, cols: [['student', 'Learner'], ['batch', 'Batch'], ['status', 'Status'], ['markedBy', 'Marked'], ['date', 'Date', 'date']] },
  { key: 'comms', label: 'Communications', section: 'Support Manager', path: '/support-mgr/comms', model: 'EmailDeliveryLog', date: 'sentAt', pie: 'status', bar: 'templateKey', alert: { field: 'status', value: 'failed', label: 'failed' }, cols: [['recipient', 'To'], ['subject', 'Subject'], ['templateKey', 'Template'], ['status', 'Status'], ['sentAt', 'Sent', 'date']] },
  { key: 'certificates', label: 'Certificates', section: 'Support Manager', path: '/support-mgr/certificates', model: 'Certificate', date: 'created', pie: 'status', bar: 'type', cols: [['student', 'Learner'], ['title', 'Certificate'], ['type', 'Type'], ['status', 'Status'], ['issuedOn', 'Issued', 'date']] },
  { key: 'learners', label: 'Learners', section: 'Support Manager', path: '/support-mgr/learners', model: 'Student', date: 'created', pie: 'status', bar: 'feeStatus', cols: [['name', 'Learner'], ['course', 'Course'], ['batch', 'Batch'], ['status', 'Status'], ['feeStatus', 'Fee'], ['enrolledOn', 'Enrolled', 'date']] },
  { key: 'batches', label: 'Batches & scheduler', section: 'Support Manager', path: '/support-mgr/classes', model: 'Batch', date: 'created', pie: 'status', bar: 'mode', cols: [['name', 'Batch'], ['course', 'Course'], ['mode', 'Mode'], ['status', 'Status'], ['startDate', 'Starts', 'date'], ['endDate', 'Ends', 'date']] },
  { key: 'live-classes', label: 'Live classes', section: 'Support Manager', path: '/support-mgr/live-classes', model: 'LmsLiveSession', date: 'scheduledStart', pie: 'status', bar: 'batchName', cols: [['title', 'Class'], ['batchName', 'Batch'], ['teacherName', 'Teacher'], ['status', 'Status'], ['scheduledStart', 'Scheduled', 'date']] },
  { key: 'calendar', label: 'Calendar', section: 'Support Manager', path: '/support-mgr/calendar', model: 'LiveClass', date: 'scheduledAt', pie: 'status', bar: 'mode', cols: [['title', 'Class'], ['batch', 'Batch'], ['mode', 'Mode'], ['status', 'Status'], ['scheduledAt', 'When', 'date']] },
  { key: 'recordings', label: 'Recordings', section: 'Support Manager', path: '/support-mgr/recordings', model: 'LiveRecording', date: 'created', pie: 'status', bar: 'batchName', alert: { field: 'status', value: 'FAILED', label: 'failed' }, cols: [['className', 'Class'], ['batchName', 'Batch'], ['teacherName', 'Teacher'], ['status', 'Status'], ['startedAt', 'Recorded', 'date']] },
  { key: 'inactive', label: 'Inactive learners', section: 'Support Manager', path: '/support-mgr/inactive', model: 'LmsEngagementAlert', date: 'created', pie: 'status', bar: 'queue', alert: { field: 'status', value: 'open', label: 'open' }, cols: [['learnerName', 'Learner'], ['batch', 'Batch'], ['mentorName', 'Mentor'], ['severity', 'Severity'], ['status', 'Status'], ['lastActive', 'Last active', 'date']] },
  { key: 'extension-desk', label: 'Extension desk', section: 'Support Manager', path: '/support-mgr/extension-desk', model: 'LmsProjectAllocation', date: 'created', filter: { 'extension.status': { $exists: true } }, pie: 'extension.status', bar: 'batch', alert: { field: 'extension.status', value: 'pending', label: 'pending' }, cols: [['learnerName', 'Learner'], ['briefTitle', 'Brief'], ['batch', 'Batch'], ['extension.status', 'Extension'], ['deadline', 'Deadline', 'date']] },
  { key: 'study-hours', label: 'Study hours', section: 'Support Manager', path: '/support-mgr/study-hours', model: 'LmsActivityDay', date: 'firstAt', pie: 'batch', cols: [['email', 'Learner'], ['batch', 'Batch'], ['date', 'Day'], ['activeSec', 'Active sec', 'num'], ['logins', 'Logins', 'num'], ['score', 'Score', 'num']] },
  // ── Admin & Ops ──
  { key: 'approvals', label: 'Ops approvals', section: 'Admin & Ops', path: '/admin-ops/approvals', model: 'LmsApproval', date: 'created', pie: 'status', bar: 'type', alert: { field: 'status', value: 'pending', label: 'pending' }, cols: [['type', 'Request'], ['learnerName', 'Learner'], ['requestedByName', 'Asked by'], ['status', 'Status'], ['decidedByName', 'Decided by'], ['created', 'Asked', 'date']] },
  { key: 'kpis', label: 'Management KPIs', section: 'Admin & Ops', path: '/admin-ops/kpis', model: 'Student', date: 'created', mirror: true, pie: 'status', bar: 'course', cols: [['name', 'Learner'], ['course', 'Course'], ['batch', 'Batch'], ['status', 'Status'], ['enrolledOn', 'Enrolled', 'date']] },
  { key: 'reports', label: 'Reports & exports', section: 'Admin & Ops', path: '/admin-ops/reports', model: 'AuditLog', date: 'created', filter: { module: 'export' }, pie: 'entityType', bar: 'performedByName', cols: [['meta.report', 'Report'], ['performedByName', 'By'], ['performedByRole', 'Role'], ['meta.rows', 'Rows', 'num'], ['created', 'When', 'date']] },
  { key: 'automation', label: 'Automation', section: 'Admin & Ops', path: '/admin-ops/automation', model: 'LmsWebhookEvent', date: 'receivedAt', pie: 'status', bar: 'eventName', alert: { field: 'status', value: ['failed', 'dead'], label: 'failed' }, cols: [['eventName', 'Event'], ['status', 'Status'], ['receivedAt', 'Received', 'date'], ['processedAt', 'Processed', 'date']] },
  { key: 'security', label: 'Security & audit', section: 'Admin & Ops', path: '/admin-ops/security', model: 'AuditLog', date: 'created', pie: 'module', bar: 'action', cols: [['module', 'Module'], ['action', 'Action'], ['entityType', 'On'], ['performedByName', 'By'], ['performedByRole', 'Role'], ['created', 'When', 'date']] },
  { key: 'evidence', label: 'Evidence repository', section: 'Admin & Ops', path: '/admin-ops/evidence', model: 'AuditLog', date: 'created', mirror: true, filter: { module: { $ne: 'export' } }, pie: 'module', bar: 'performedByName', cols: [['module', 'Module'], ['action', 'Action'], ['reason', 'Reason'], ['performedByName', 'By'], ['created', 'When', 'date']] },
  { key: 'finance', label: 'Finance & payments', section: 'Admin & Ops', path: '/admin-ops/finance', model: 'Payment', date: 'date', pie: 'currency', cols: [['number', 'No.', 'num'], ['amount', 'Amount', 'num'], ['currency', 'Currency'], ['ref', 'Reference'], ['description', 'Note'], ['date', 'Date', 'date']] },
  { key: 'roles', label: 'Roles & permissions', section: 'Admin & Ops', path: '/admin-ops/roles', model: 'Admin', date: 'created', pie: 'role', bar: 'subRole', cols: [['name', 'Name'], ['role', 'Role'], ['subRole', 'Sub-role'], ['jobTitle', 'Job title'], ['lastSeenAt', 'Last seen', 'date']] },
  { key: 'health', label: 'System health', section: 'Admin & Ops', path: '/admin-ops/health', model: 'LmsSyncJob', date: 'created', pie: 'status', bar: 'kind', alert: { field: 'status', value: ['failed', 'dead'], label: 'failed' }, cols: [['kind', 'Job'], ['status', 'Status'], ['runAfter', 'Run after', 'date'], ['created', 'Queued', 'date']] },
  { key: 'ai-assistant', label: 'AI assistant', section: 'Admin & Ops', path: '/admin-ops/ai-assistant', model: 'AiUsage', date: 'created', pie: 'role', bar: 'mode', cols: [['userName', 'User'], ['role', 'Role'], ['mode', 'Mode'], ['model', 'Model'], ['inputTokens', 'In tokens', 'num'], ['outputTokens', 'Out tokens', 'num'], ['created', 'When', 'date']] },
  // ── Learner Growth ──
  { key: 'engagement', label: 'Engagement rules', section: 'Learner Growth', path: '/learner-growth/engagement', model: 'LmsMentorRemark', date: 'created', pie: 'tone', bar: 'byName', cols: [['text', 'Remark'], ['tone', 'Tone'], ['byName', 'By'], ['created', 'When', 'date']] },
  // ── Messenger ──
  { key: 'team-chat', label: 'Team Chat', section: 'Messenger', path: '/messenger/team-chat', model: 'Message', date: 'created', own: true, scope: (me) => ({ $or: [{ from: oid(me._id) }, { to: oid(me._id) }] }), pie: 'via', cols: [['text', 'Message'], ['via', 'Via'], ['readAt', 'Read', 'date'], ['created', 'Sent', 'date']] },
  { key: 'whatsapp', label: 'WhatsApp', section: 'Messenger', path: '/messenger/whatsapp', model: 'WhatsAppMessage', date: 'at', pie: 'direction', bar: 'status', alert: { field: 'status', value: 'failed', label: 'failed' }, cols: [['customerNumber', 'Number'], ['direction', 'Direction'], ['type', 'Type'], ['status', 'Status'], ['at', 'When', 'date']] },
  { key: 'sms', label: 'SMS', section: 'Messenger', path: '/messenger/sms', model: 'MessengerConversation', date: 'created', filter: { channel: 'SMS' }, pie: 'status', bar: 'priority', alert: { field: 'status', value: 'Open', label: 'open' }, cols: [['subject', 'Conversation'], ['assignedTo', 'Assigned'], ['status', 'Status'], ['priority', 'Priority'], ['lastMessageAt', 'Last message', 'date']] },
  { key: 'email', label: 'Email', section: 'Messenger', path: '/messenger/email', model: 'MessengerConversation', date: 'created', filter: { channel: 'Email' }, pie: 'status', bar: 'priority', alert: { field: 'status', value: 'Open', label: 'open' }, cols: [['subject', 'Conversation'], ['assignedTo', 'Assigned'], ['status', 'Status'], ['priority', 'Priority'], ['lastMessageAt', 'Last message', 'date']] },
  { key: 'broadcasts', label: 'Broadcasts', section: 'Messenger', path: '/messenger/broadcasts', model: 'MessengerBroadcast', date: 'created', pie: 'status', bar: 'channel', cols: [['name', 'Broadcast'], ['channel', 'Channel'], ['status', 'Status'], ['scheduledAt', 'Scheduled', 'date'], ['sentAt', 'Sent', 'date']] },
  { key: 'contacts', label: 'Contacts', section: 'Messenger', path: '/messenger/contacts', model: 'MessengerContact', date: 'created', pie: 'lifecycleStage', bar: 'consent', cols: [['name', 'Contact'], ['lifecycleStage', 'Stage'], ['consent', 'Consent'], ['lastChannel', 'Last channel'], ['lastContactedAt', 'Last contacted', 'date']] },
];

// HR panel (user ask 2026-12-31): the same dashboard over HR's own sidebar — the HRMS 360
// groups (frontend/src/config/hr360Nav.js), each tab on the collection its screen reads.
const HR_PATH = (g, k) => `/hr/${g}/${k}`;
const HR_TABS = [
  // ── My work ──
  { key: 'hr-self-task', label: 'Self Task', section: 'My work', path: '/self-task', model: 'SelfTaskDoc', date: 'created', own: true, scope: (me) => ({ owner: oid(me._id) }), pie: 'kind', bar: 'status', cols: [['title', 'Title'], ['kind', 'Kind'], ['status', 'Status'], ['priority', 'Priority'], ['due', 'Due', 'date'], ['updated', 'Updated', 'date']] },
  { key: 'hr-tasks', label: 'Tasks', section: 'My work', path: '#tasks', model: 'ErpTask', date: 'created', own: true, scope: (me) => ({ assignee: oid(me._id) }), pie: 'status', alert: { field: 'status', value: ['open', 'Open', 'pending', 'Pending', 'in_progress', 'In progress'], label: 'open' }, cols: [['data.title', 'Task'], ['status', 'Status'], ['data.due', 'Due', 'date'], ['created', 'Given', 'date'], ['updated', 'Updated', 'date']] },
  // ── People & organization ──
  { key: 'hr-employees', label: 'Employee directory', section: 'People & organization', path: HR_PATH('people', 'employees'), model: 'Admin', date: 'created', filter: { role: { $nin: ['Student'] }, isTestAccount: { $ne: true } }, pie: 'role', bar: 'jobTitle', cols: [['name', 'Name'], ['email', 'Email'], ['role', 'Role'], ['jobTitle', 'Job title'], ['lastSeenAt', 'Last seen', 'date'], ['created', 'Joined CRM', 'date']] },
  { key: 'hr-erp-profiles', label: 'Employee ERP profiles', section: 'People & organization', path: HR_PATH('people', 'employees'), model: 'ErpProfile', date: 'updated', pie: 'department', bar: 'agentConsent', cols: [['admin', 'Employee'], ['employeeCode', 'Code'], ['department', 'Department'], ['designation', 'Designation'], ['shiftName', 'Shift'], ['joiningDate', 'Joined', 'date']] },
  { key: 'hr-hr-records', label: 'HR employee records', section: 'People & organization', path: HR_PATH('people', 'employees'), model: 'Employee', date: 'created', pie: 'department', bar: 'status', cols: [['name', 'Employee'], ['employeeId', 'ID'], ['department', 'Department'], ['designation', 'Designation'], ['status', 'Status'], ['dateOfJoining', 'Joined', 'date']] },
  { key: 'hr-movements', label: 'Employee movements', section: 'People & organization', path: HR_PATH('people', 'movements'), model: 'HrMovement', date: 'created', pie: 'status', bar: 'movementType', alert: { field: 'status', value: 'Pending', label: 'pending' }, cols: [['employee', 'Employee'], ['movementType', 'Movement'], ['field', 'Field'], ['fromValue', 'From'], ['toValue', 'To'], ['status', 'Status'], ['effectiveDate', 'Effective', 'date']] },
  { key: 'hr-documents', label: 'Document vault', section: 'People & organization', path: HR_PATH('people', 'documents'), model: 'HrDocument', date: 'created', pie: 'docType', bar: 'status', cols: [['employee', 'Employee'], ['docType', 'Document'], ['title', 'Title'], ['status', 'Status'], ['expiryDate', 'Expires', 'date'], ['created', 'Uploaded', 'date']] },
  // ── Talent acquisition ──
  { key: 'hr-recruitment', label: 'Recruitment pipeline', section: 'Talent acquisition', path: HR_PATH('talent-acquisition', 'recruitment'), model: 'Candidate', date: 'created', pie: 'stage', bar: 'source', cols: [['name', 'Candidate'], ['email', 'Email'], ['role', 'Job'], ['stage', 'Stage'], ['source', 'Source'], ['interviewDate', 'Interview', 'date']] },
  { key: 'hr-interviews', label: 'Interviews & assessments', section: 'Talent acquisition', path: HR_PATH('talent-acquisition', 'interviews'), model: 'HrInterview', date: 'created', pie: 'status', bar: 'department', alert: { field: 'status', value: 'Scheduled', label: 'scheduled' }, cols: [['candidate.name', 'Candidate'], ['position', 'Position'], ['department', 'Department'], ['source', 'Source'], ['status', 'Status'], ['created', 'Added', 'date']] },
  { key: 'hr-join-forms', label: 'Onboarding forms', section: 'Talent acquisition', path: HR_PATH('talent-acquisition', 'onboarding'), model: 'HrJoinForm', date: 'created', pie: 'status', bar: 'invite.department', alert: { field: 'status', value: 'Submitted', label: 'to approve' }, cols: [['invite.name', 'Joiner'], ['invite.department', 'Department'], ['invite.designation', 'Position'], ['status', 'Status'], ['submittedAt', 'Submitted', 'date'], ['created', 'Sent', 'date']] },
  { key: 'hr-onboarding', label: 'Onboarding & probation', section: 'Talent acquisition', path: HR_PATH('talent-acquisition', 'onboarding'), model: 'HrOnboarding', date: 'created', pie: 'status', bar: 'department', cols: [['employee', 'Employee'], ['department', 'Department'], ['buddy', 'Buddy'], ['progress', 'Progress %', 'num'], ['status', 'Status'], ['joiningDate', 'Joining', 'date']] },
  { key: 'hr-aptitude', label: 'Aptitude & Hiring', section: 'Talent acquisition', path: HR_PATH('talent-acquisition', 'aptitude-hiring'), model: 'HireCandidate', date: 'created', pie: 'status', bar: 'college', cols: [['name', 'Student'], ['email', 'Email'], ['college', 'College'], ['course', 'Course'], ['status', 'Status'], ['created', 'Registered', 'date']] },
  // ── Time & attendance ──
  { key: 'hr-work-tracker', label: 'Work & Leave Tracker', section: 'Time & attendance', path: HR_PATH('time', 'work-tracker'), model: 'ErpSession', date: 'loginAt', pie: 'status', bar: 'role', alert: { field: 'status', value: 'needs_review', label: 'to review' }, cols: [['adminName', 'Employee'], ['role', 'Role'], ['dayKey', 'Day'], ['status', 'Status'], ['loginAt', 'Login', 'date'], ['logoutAt', 'Logout', 'date']] },
  { key: 'hr-attendance', label: 'Attendance console', section: 'Time & attendance', path: HR_PATH('time', 'attendance'), model: 'WorkSession', date: 'loginAt', pie: 'startSource', bar: 'role', cols: [['adminName', 'Employee'], ['role', 'Role'], ['dayKey', 'Day'], ['startSource', 'Started by'], ['loginAt', 'Login', 'date'], ['logoutAt', 'Logout', 'date']] },
  { key: 'hr-register', label: 'Attendance register', section: 'Time & attendance', path: HR_PATH('time', 'attendance'), model: 'HrAttendance', date: 'date', pie: 'status', bar: 'department', alert: { field: 'status', value: 'Absent', label: 'absent' }, cols: [['employee', 'Employee'], ['department', 'Department'], ['shift', 'Shift'], ['status', 'Status'], ['workedHours', 'Hours', 'num'], ['date', 'Date', 'date']] },
  { key: 'hr-roster', label: 'Shift roster', section: 'Time & attendance', path: HR_PATH('time', 'roster'), model: 'ShiftRoster', date: 'created', pie: 'shiftName', bar: 'department', cols: [['employee', 'Employee'], ['shiftName', 'Shift'], ['startTime', 'Starts'], ['endTime', 'Ends'], ['weekOff', 'Week off'], ['fromDate', 'From', 'date']] },
  { key: 'hr-sunday-roster', label: 'Sunday roster', section: 'Time & attendance', path: HR_PATH('time', 'roster'), model: 'SundayRoster', date: 'created', pie: 'plan', bar: 'compensation', cols: [['adminName', 'Employee'], ['sundayKey', 'Sunday'], ['restDayKey', 'Rest day'], ['plan', 'Plan'], ['compensation', 'Compensation'], ['byName', 'By']] },
  { key: 'hr-corrections', label: 'Punches & regularization', section: 'Time & attendance', path: HR_PATH('time', 'punches'), model: 'AttendanceCorrection', date: 'created', pie: 'revisedStatus', bar: 'originalStatus', cols: [['adminName', 'Employee'], ['dayKey', 'Day'], ['originalStatus', 'Was'], ['revisedStatus', 'Now'], ['reason', 'Reason'], ['created', 'When', 'date']] },
  { key: 'hr-overdue', label: 'Overdue callbacks & demos', section: 'Time & attendance', path: HR_PATH('time', 'work-tracker'), model: 'OverdueTask', date: 'created', pie: 'kind', bar: 'status', alert: { field: 'status', value: 'open', label: 'open' }, cols: [['adminName', 'Employee'], ['leadName', 'Lead'], ['kind', 'Kind'], ['status', 'Status'], ['dueAt', 'Was due', 'date']] },
  { key: 'hr-policy-cases', label: 'Policy cases', section: 'Time & attendance', path: HR_PATH('time', 'work-tracker'), model: 'PolicyCase', date: 'created', pie: 'topic', bar: 'status', cols: [['adminName', 'Employee'], ['type', 'Type'], ['topic', 'Topic'], ['status', 'Status'], ['decidedByName', 'Decided by'], ['created', 'Raised', 'date']] },
  { key: 'hr-timesheets', label: 'Timesheets & projects', section: 'Time & attendance', path: HR_PATH('time', 'timesheets'), model: 'Timesheet', date: 'date', pie: 'status', bar: 'department', cols: [['employee', 'Employee'], ['project', 'Project'], ['task', 'Task'], ['hours', 'Hours', 'num'], ['status', 'Status'], ['date', 'Date', 'date']] },
  { key: 'hr-leave', label: 'Leave management', section: 'Time & attendance', path: HR_PATH('time', 'leave'), model: 'LeaveRequest', date: 'created', pie: 'status', bar: 'leaveType', alert: { field: 'status', value: 'Pending', label: 'pending' }, cols: [['employee', 'Employee'], ['leaveType', 'Type'], ['days', 'Days', 'num'], ['status', 'Status'], ['fromDate', 'From', 'date'], ['toDate', 'To', 'date']] },
  // ── Payroll & finance ──
  { key: 'hr-payroll', label: 'Payroll workbench', section: 'Payroll & finance', path: HR_PATH('payroll-finance', 'payroll'), model: 'Payslip', date: 'created', pie: 'status', bar: 'department', cols: [['employee', 'Employee'], ['payPeriod', 'Period'], ['grossEarnings', 'Gross', 'num'], ['netPay', 'Net pay', 'num'], ['status', 'Status'], ['payDate', 'Paid', 'date']] },
  { key: 'hr-expenses', label: 'Expenses & reimbursements', section: 'Payroll & finance', path: HR_PATH('payroll-finance', 'expenses'), model: 'ExpenseClaim', date: 'created', pie: 'status', bar: 'category', alert: { field: 'status', value: 'Submitted', label: 'to approve' }, cols: [['employee', 'Employee'], ['title', 'Claim'], ['category', 'Category'], ['amount', 'Amount', 'num'], ['status', 'Status'], ['expenseDate', 'Spent', 'date']] },
  { key: 'hr-loans', label: 'Loans & advances', section: 'Payroll & finance', path: HR_PATH('payroll-finance', 'expenses'), model: 'LoanAdvance', date: 'created', pie: 'status', bar: 'type', cols: [['employee', 'Employee'], ['type', 'Type'], ['amount', 'Amount', 'num'], ['outstanding', 'Outstanding', 'num'], ['status', 'Status'], ['requestDate', 'Asked', 'date']] },
  // ── Talent & experience ──
  { key: 'hr-performance', label: 'Performance & goals', section: 'Talent & experience', path: HR_PATH('talent', 'performance'), model: 'Appraisal', date: 'created', pie: 'status', bar: 'ratingLabel', cols: [['employee', 'Employee'], ['cycle', 'Cycle'], ['reviewer', 'Reviewer'], ['ratingLabel', 'Rating'], ['status', 'Status'], ['reviewPeriodEnd', 'Due', 'date']] },
  { key: 'hr-learning', label: 'Learning & development', section: 'Talent & experience', path: HR_PATH('talent', 'learning'), model: 'TrainingProgram', date: 'created', pie: 'status', bar: 'category', cols: [['title', 'Program'], ['category', 'Category'], ['trainer', 'Trainer'], ['enrolled', 'Enrolled', 'num'], ['status', 'Status'], ['startDate', 'Starts', 'date']] },
  { key: 'hr-announcements', label: 'Engagement — announcements', section: 'Talent & experience', path: HR_PATH('talent', 'engagement'), model: 'Announcement', date: 'created', pie: 'status', bar: 'category', cols: [['title', 'Title'], ['category', 'Category'], ['audience', 'Audience'], ['publishedBy', 'By'], ['status', 'Status'], ['publishDate', 'Published', 'date']] },
  { key: 'hr-recognition', label: 'Engagement — recognition', section: 'Talent & experience', path: HR_PATH('talent', 'engagement'), model: 'Recognition', date: 'created', pie: 'awardType', bar: 'status', cols: [['employee', 'Employee'], ['awardType', 'Award'], ['givenBy', 'Given by'], ['points', 'Points', 'num'], ['status', 'Status'], ['date', 'Date', 'date']] },
  { key: 'hr-helpdesk', label: 'HR service desk', section: 'Talent & experience', path: HR_PATH('talent', 'helpdesk'), model: 'HrTicket', date: 'created', pie: 'status', bar: 'priority', alert: { field: 'status', value: ['Open', 'In Progress'], label: 'unresolved' }, cols: [['raisedBy', 'Raised by'], ['subject', 'Subject'], ['category', 'Category'], ['priority', 'Priority'], ['status', 'Status'], ['raisedOn', 'Raised', 'date']] },
  // ── Operations ──
  { key: 'hr-assets', label: 'Assets & inventory', section: 'Operations', path: HR_PATH('operations', 'assets'), model: 'HrAsset', date: 'created', pie: 'status', bar: 'category', cols: [['assetTag', 'Asset'], ['category', 'Category'], ['assignedTo', 'Assigned to'], ['condition', 'Condition'], ['status', 'Status'], ['issueDate', 'Issued', 'date']] },
  { key: 'hr-exit', label: 'Separation & alumni', section: 'Operations', path: HR_PATH('operations', 'exit'), model: 'ExitRecord', date: 'created', pie: 'status', bar: 'exitType', cols: [['employee', 'Employee'], ['department', 'Department'], ['exitType', 'Type'], ['reason', 'Reason'], ['status', 'Status'], ['lastWorkingDay', 'Last day', 'date']] },
  // ── Automation & insights ──
  { key: 'hr-blueprint', label: 'Screen records', section: 'Automation & insights', path: HR_PATH('automation', 'reports'), model: 'Hr360Record', date: 'created', pie: 'screen', bar: 'status', cols: [['screen', 'Screen'], ['status', 'Status'], ['createdBy', 'Added by'], ['updatedBy', 'Updated by'], ['created', 'Added', 'date']] },
  // ── Settings & governance ──
  { key: 'hr-security', label: 'Identity & security', section: 'Settings & governance', path: HR_PATH('governance', 'security'), model: 'LoginActivity', date: 'loginAt', pie: 'deviceType', bar: 'browser', alert: { field: 'newDevice', value: true, label: 'new device' }, cols: [['adminName', 'Employee'], ['browser', 'Browser'], ['os', 'OS'], ['deviceType', 'Device'], ['durationSeconds', 'Seconds', 'num'], ['loginAt', 'Login', 'date']] },
  { key: 'hr-audit', label: 'Audit & history', section: 'Settings & governance', path: HR_PATH('governance', 'audit'), model: 'ErpAudit', date: 'at', pie: 'action', bar: 'actorName', cols: [['employeeName', 'Employee'], ['action', 'Action'], ['actorName', 'By'], ['dayKey', 'Day'], ['reason', 'Reason'], ['at', 'When', 'date']] },
  { key: 'hr-holidays', label: 'Policy & master — holidays', section: 'Settings & governance', path: HR_PATH('governance', 'master'), model: 'Holiday', date: 'date', pie: 'type', bar: 'day', cols: [['name', 'Holiday'], ['type', 'Type'], ['day', 'Day'], ['year', 'Year', 'num'], ['date', 'Date', 'date']] },
];
// which sidebar a request is for: HR always gets its own; others may ask ?set=hr
const setOf = (q = {}, me = {}) => ((me && me.role === 'HR') || q.set === 'hr' ? 'hr' : '');

const TZ = 'Asia/Kolkata';
// models live on per-database connections (config/multiDb.js), not on the
// default one, so mongoose.modelNames() is empty in the server: ask for the model
const has = (name) => {
  try {
    return !!mongoose.model(name);
  } catch {
    return false;
  }
};
const M = (name) => mongoose.model(name);
const BASE = { removed: { $ne: true } };
const oid = (id) => (mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(String(id)) : new mongoose.Types.ObjectId('000000000000000000000000'));
const baseOf = (t, me) => ({ ...BASE, ...(t.filter || {}), ...(t.scope ? t.scope(me || {}) : {}) });
const getPath = (o, k) => String(k).split('.').reduce((x, part) => (x == null ? undefined : x[part]), o);
const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });
const asIn = (v) => (Array.isArray(v) ? { $in: v } : v);

// days 0 = all time; otherwise the last N IST days including today
function windowOf(days) {
  const n = Math.max(0, Math.min(365, Math.round(Number(days) || 0)));
  if (!n) return { days: 0, from: null, prevFrom: null };
  const today = new Date(`${dayKey(new Date())}T00:00:00+05:30`);
  const from = new Date(today.getTime() - (n - 1) * 864e5);
  return { days: n, from, prevFrom: new Date(from.getTime() - n * 864e5) };
}
// the period of a request (2026-12-31): ?from=YYYY-MM-DD&to=YYYY-MM-DD (IST days, both included —
// Yesterday and Custom) or ?days=N (Today = 1, 15, 30, 90, 180, 365; 0 = all time)
const DAY_RX = /^\d{4}-\d{2}-\d{2}$/;
function windowQ(q = {}) {
  if (DAY_RX.test(String(q.from || ''))) {
    const toKey = DAY_RX.test(String(q.to || '')) && q.to >= q.from ? q.to : q.from;
    const to = new Date(new Date(`${toKey}T00:00:00+05:30`).getTime() + 864e5);
    const len = Math.max(1, Math.min(366 * 3, Math.round((to - new Date(`${q.from}T00:00:00+05:30`)) / 864e5)));
    const from = new Date(to.getTime() - len * 864e5);
    return { days: len, from, to, prevFrom: new Date(from.getTime() - len * 864e5) };
  }
  return windowOf(q.days === undefined ? 30 : q.days);
}
// rows from `from` up to `to` (open end when no `to`) — a row whose date field is empty
// (older rows, imports) is placed by the time inside its _id, so every row of a tab counts
const idAt = (d) => mongoose.Types.ObjectId.createFromTime(Math.floor(new Date(d).getTime() / 1000));
function between(t, from, to) {
  const r = { $gte: from, ...(to ? { $lt: to } : {}) };
  const ir = { $gte: idAt(from), ...(to ? { $lt: idAt(to) } : {}) };
  return { $or: [{ [t.date]: r }, { [t.date]: null, _id: ir }] };
}
const andIn = (match, clause) => (clause ? { ...match, $and: [...(match.$and || []), clause] } : match);
const inRange = (t, w) => (w.from ? between(t, w.from, w.to) : null);
// the day a row belongs to: its date field, else its _id time
const dayExpr = (t) => ({ $dateToString: { format: '%Y-%m-%d', date: { $ifNull: [`$${t.date}`, { $toDate: '$_id' }] }, timezone: TZ } });

async function breakdown(t, field, match) {
  if (!field) return [];
  const rows = await M(t.model).aggregate([{ $match: match }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 12 }]);
  return rows.map((r) => ({ label: r._id === null || r._id === undefined || r._id === '' ? '(none)' : String(r._id), value: r.n }));
}

async function trend(t, w, me) {
  // all time → the last 30 days of the trend
  const from = w.from || new Date(Date.now() - 29 * 864e5);
  const rows = await M(t.model).aggregate([
    { $match: andIn(baseOf(t, me), between(t, from, w.to)) },
    { $group: { _id: dayExpr(t), n: { $sum: 1 } } },
  ]);
  const by = new Map(rows.map((r) => [r._id, r.n]));
  const out = [];
  const end = w.to ? new Date(w.to.getTime() - 1) : new Date();
  for (let d = new Date(from); d <= end; d = new Date(d.getTime() + 864e5)) {
    const k = dayKey(d);
    if (!out.length || out[out.length - 1].label !== k) out.push({ label: k, value: by.get(k) || 0 });
  }
  // every tab gets the same days (the "all tabs" chart adds them day by day); the screen
  // hides the empty days before the first row (TabsOverview trimLead)
  return out;
}

// the same learner / thing shows once (2026-12-31, user ask) — the person field of the tab, else its first column
const PERSON = ['studentName', 'learnerName', 'candidateName', 'student', 'email', 'recipient', 'customerNumber', 'userName', 'adminName', 'employee', 'employeeName', 'raisedBy', 'candidate.name', 'invite.name'];
const GROUP_OF = { 'learner-360': 'crmUser', cbt: 'name', 'hr-erp-profiles': 'admin', 'hr-assets': 'assignedTo', 'hr-employees': 'email' };
// a group field that holds an id: the details window asks with the id as text, cast it back
const oidPath = (t, f) => { try { const p = M(t.model).schema.path(f); return !!p && p.instance === 'ObjectId'; } catch { return false; } };
const groupOf = (t) => GROUP_OF[t.key] || (t.cols.find((c) => PERSON.includes(c[0])) || t.cols[0] || [])[0] || null;
const SECRET = /password|salt|token|otp|secret|hash|apikey|api_key/i;
// a full record for the details window: every field, nothing secret, long lists cut
function clean(v, depth = 0) {
  if (v == null) return v;
  if (v instanceof Date) return v.toISOString();
  if (isOid(v)) return undefined; // a bare id says nothing to a person
  if (Array.isArray(v)) {
    if (depth > 2) return `${v.length} items`;
    const list = v.slice(0, 20).map((x) => clean(x, depth + 1)).filter((x) => x !== undefined);
    return list.length ? list : undefined;
  }
  if (typeof v === 'object') {
    if (depth > 2) return '…';
    const o = {};
    for (const [k, x] of Object.entries(v)) {
      if (SECRET.test(k) || k === '__v' || k === '_id') continue;
      const c = clean(x, depth + 1);
      if (c !== undefined) o[k] = c;
    }
    return Object.keys(o).length ? o : undefined;
  }
  return typeof v === 'string' && v.length > 1500 ? `${v.slice(0, 1500)}…` : v;
}

// raw database ids never show (2026-12-31, user ask): a field that points at another record
// (schema ref) shows that record's name / title; any other bare id is dropped
const isOid = (v) => !!v && (v._bsontype === 'ObjectId' || (typeof v === 'string' && /^[0-9a-f]{24}$/i.test(v)));
const labelOf = (d) => (d ? `${d.name || ''} ${d.surname || ''}`.trim() || d.title || d.subject || d.fullName || d.studentName || d.learnerName || d.batchName || d.number || d.code || d.email || '' : '');
const refPaths = (model) => {
  const out = [];
  M(model).schema.eachPath((p, st) => {
    const ref = (st.options && st.options.ref) || (st.caster && st.caster.options && st.caster.options.ref) || (st.options && Array.isArray(st.options.type) && st.options.type[0] && st.options.type[0].ref);
    if (ref && typeof ref === 'string' && p !== '_id') out.push([p, ref]);
  });
  return out;
};
async function nameRefs(model, docs) {
  if (!docs.length) return docs;
  let paths = [];
  try {
    paths = refPaths(model);
  } catch (e) {
    return docs;
  }
  const want = new Map(); // ref model → Set(ids)
  for (const [p, ref] of paths) {
    for (const d of docs) {
      const v = getPath(d, p);
      (Array.isArray(v) ? v : [v]).filter(isOid).forEach((id) => {
        if (!want.has(ref)) want.set(ref, new Set());
        want.get(ref).add(String(id));
      });
    }
  }
  const names = new Map(); // "Ref:id" → label
  await Promise.all(
    [...want.entries()].map(async ([ref, ids]) => {
      let Model;
      try {
        Model = M(ref);
      } catch (e) {
        return;
      }
      const rows = await Model.find({ _id: { $in: [...ids].slice(0, 2000) } }).select('name surname title subject fullName studentName learnerName batchName number code email').lean().catch(() => []);
      rows.forEach((r) => names.set(`${ref}:${r._id}`, labelOf(r)));
    })
  );
  const setPath = (o, p, v) => {
    const parts = p.split('.');
    let x = o;
    for (let i = 0; i < parts.length - 1; i += 1) {
      if (x == null || typeof x !== 'object') return;
      x = x[parts[i]];
    }
    if (x && typeof x === 'object') x[parts[parts.length - 1]] = v;
  };
  for (const d of docs) {
    for (const [p, ref] of paths) {
      const v = getPath(d, p);
      if (Array.isArray(v)) setPath(d, p, v.map((id) => (isOid(id) ? names.get(`${ref}:${id}`) || null : id)).filter((x) => x != null));
      else if (isOid(v)) setPath(d, p, names.get(`${ref}:${v}`) || null);
    }
  }
  return docs;
}

async function one(t, w, { detail = false, me } = {}) {
  const B = baseOf(t, me);
  const match = andIn(B, inRange(t, w));
  const [total, period, prev, alert] = await Promise.all([
    M(t.model).countDocuments(B),
    w.from ? M(t.model).countDocuments(match) : null,
    w.from ? M(t.model).countDocuments(andIn(B, between(t, w.prevFrom, w.from))) : null,
    t.alert ? M(t.model).countDocuments({ ...B, [t.alert.field]: asIn(t.alert.value) }) : null,
  ]);
  const out = {
    key: t.key,
    label: t.label,
    section: t.section,
    path: t.path,
    mirror: !!t.mirror, // same data as another tab: shown, but not added to the totals
    own: !!t.own, // only the signed-in person's rows
    total,
    period: period === null ? total : period,
    prev,
    alert: t.alert ? { count: alert, label: t.alert.label } : null,
    pieField: t.pie || null,
    barField: t.bar || null,
    cols: t.cols.map(([key, label, type]) => ({ key, label, type: type || 'text' })),
  };
  if (detail) {
    const [pie, bar, line] = await Promise.all([breakdown(t, t.pie, match), breakdown(t, t.bar, match), trend(t, w, me)]);
    Object.assign(out, { pie, bar, line });
  } else {
    // the tile's mini breakdown: the top 4 of its pie field
    out.pie = await breakdown(t, t.pie, match).then((r) => r.slice(0, 4));
  }
  return out;
}

// the exact order of the sidebar (sub-entries such as Policy acknowledgements sit after their tab)
const ORDER = ['self-task', 'tasks', 'courses', 'announcements', 'policies', 'policy-acks', 'eligibility', 'projects', 'project-allocations', 'project-requests', 'assignments', 'submissions', 'study-material', 'feedback', 'feedback-actions', 'learner-360', 'assessment', 'curriculum', 'approvals', 'kpis', 'reports', 'automation', 'security', 'evidence', 'finance', 'roles', 'health', 'ai-assistant', 'sm-dashboard', 'tickets', 'cbt', 'practice', 'attendance', 'comms', 'certificates', 'learners', 'batches', 'live-classes', 'calendar', 'recordings', 'extension-desk', 'inactive', 'study-hours', 'engagement', 'team-chat', 'whatsapp', 'sms', 'email', 'broadcasts', 'contacts'];
const rank = (k) => (ORDER.indexOf(k) < 0 ? 999 : ORDER.indexOf(k));
const visible = (set = '') => (set === 'hr' ? HR_TABS.filter((t) => has(t.model)) : TABS.filter((t) => has(t.model)).sort((a, b) => rank(a.key) - rank(b.key)));

// every tab: tile numbers (+ the first one's charts so the page opens with something)
// ~50 tabs × a few queries take seconds on Atlas: keep each answer for a minute
// per person and period (fresh=1, the Refresh button, skips it)
const CACHE = new Map();
const TTL = 60 * 1000;
async function overview(q = {}, me = {}) {
  const ck = `${setOf(q, me)}|${q.days}|${q.from || ''}|${q.to || ''}|${q.trend}|${(me && me._id) || ''}`;
  const hit = CACHE.get(ck);
  if (hit && q.fresh !== '1' && Date.now() - hit.at < TTL) return hit.value;
  const value = await build(q, me);
  if (CACHE.size > 200) CACHE.clear();
  CACHE.set(ck, { at: Date.now(), value });
  return value;
}

async function build(q = {}, me = {}) {
  const w = windowQ(q);
  const withTrend = q.trend === '1';
  const tabs = await Promise.all(
    visible(setOf(q, me)).map(async (t) => {
      try {
        const o = await one(t, w, { me });
        // the combined line chart: every tab's day-by-day counts
        if (withTrend) o.line = await trend(t, w, me);
        return o;
      } catch (e) {
        console.error('[tabs-overview]', t.key, e.message);
        return { key: t.key, label: t.label, section: t.section, path: t.path, error: true, total: 0, period: 0, cols: [] };
      }
    })
  );
  return { days: w.days, from: w.from, to: w.to || null, tabs };
}

// one tab: pie + bar breakdowns and the daily line
async function tab(key, q = {}, me = {}) {
  const t = visible(setOf(q, me)).find((x) => x.key === key);
  if (!t) throw Object.assign(new Error('Unknown tab.'), { status: 404 });
  return one(t, windowQ(q), { detail: true, me });
}

// the rows behind a tile / a chart slice (?field=status&value=Open, ?day=YYYY-MM-DD)
async function rows(key, q = {}, me = {}) {
  const t = visible(setOf(q, me)).find((x) => x.key === key);
  if (!t) throw Object.assign(new Error('Unknown tab.'), { status: 404 });
  const w = windowQ(q);
  let match = andIn(baseOf(t, me), inRange(t, w));
  const allowed = [t.pie, t.bar, t.alert && t.alert.field].filter(Boolean);
  const eqOf = (v) => (String(v) === '(none)' ? { $in: [null, ''] } : String(v));
  if (q.field && allowed.includes(q.field) && q.value !== undefined) match[q.field] = eqOf(q.value);
  // several filters at once: ?f_status=Open&f_priority=High (only the tab's chart fields)
  for (const f of allowed) if (q[`f_${f}`] !== undefined && q[`f_${f}`] !== '') match[f] = eqOf(q[`f_${f}`]);
  if (q.alert === '1' && t.alert) match[t.alert.field] = asIn(t.alert.value);
  const gField = groupOf(t);
  if (q.gv !== undefined && gField) match[gField] = q.gv === '(none)' ? { $in: [null, ''] } : (gField === 'crmUser' || oidPath(t, gField)) && mongoose.isValidObjectId(q.gv) ? new mongoose.Types.ObjectId(q.gv) : String(q.gv);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(q.day || ''))) {
    const s = new Date(`${q.day}T00:00:00+05:30`);
    match = andIn(match, between(t, s, new Date(s.getTime() + 864e5)));
  }
  // free-text search over the tab's text columns
  const text = String(q.q || '').trim().slice(0, 80);
  if (text) {
    const rx = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const textCols = t.cols.filter((c) => !c[2]).map((c) => c[0]);
    if (textCols.length) match.$and = [...(match.$and || []), { $or: textCols.map((k) => ({ [k]: rx })) }];
  }
  const limit = Math.max(1, Math.min(500, Number(q.limit) || 100));
  const skip = Math.max(0, Math.min(100000, Number(q.skip) || 0));
  const select = [...new Set([...t.cols.map((c) => c[0]), t.date, ...(gField ? [gField] : [])])].join(' ');
  const shape = (r) => {
    const o = { id: String(r._id) };
    for (const [k] of t.cols) {
      const v = getPath(r, k);
      o[k] = Array.isArray(v) ? v.join(', ') : v === undefined ? null : v;
    }
    return o;
  };
  const colsOut = t.cols.map(([k, label, type]) => ({ key: k, label, type: type || 'text' }));
  const head = { key: t.key, label: t.label, path: t.path, filterFields: [...new Set([t.pie, t.bar].filter(Boolean))], groupField: gField, groupLabel: ((t.cols.find((c) => c[0] === gField) || [])[1]) || (gField === 'crmUser' ? 'Learner' : '') };
  // the names behind a learner id (Learner 360 rows only carry crmUser)
  const namesOf = async (ids) => {
    if (gField !== 'crmUser' || !ids.length) return new Map();
    const a = await M('Admin').find({ _id: { $in: ids.filter((x) => mongoose.isValidObjectId(String(x))) } }).select('name surname email').lean();
    return new Map(a.map((x) => [String(x._id), `${x.name || ''} ${x.surname || ''}`.trim() || x.email]));
  };
  if (q.group === '1' && gField && q.gv === undefined) {
    const sortDate = { [t.date]: -1, _id: -1 };
    const [agg, cnt] = await Promise.all([
      M(t.model).aggregate([{ $match: match }, { $sort: sortDate }, { $group: { _id: `$${gField}`, n: { $sum: 1 }, doc: { $first: '$$ROOT' } } }, { $sort: { [`doc.${t.date}`]: -1, 'doc._id': -1 } }, { $skip: skip }, { $limit: limit }]).allowDiskUse(true),
      M(t.model).aggregate([{ $match: match }, { $group: { _id: `$${gField}` } }, { $count: 'n' }]).allowDiskUse(true),
    ]);
    const names = await namesOf(agg.map((g) => g._id));
    await nameRefs(t.model, agg.map((g) => g.doc));
    const records = await M(t.model).countDocuments(match);
    return {
      ...head,
      grouped: true,
      count: (cnt[0] && cnt[0].n) || 0,
      records,
      skip,
      shown: agg.length,
      cols: gField === 'crmUser' ? [{ key: '_name', label: 'Learner', type: 'text' }, ...colsOut] : colsOut,
      rows: agg.map((g) => ({ ...shape(g.doc), id: `g:${g._id == null || g._id === '' ? '(none)' : String(g._id)}`, _n: g.n, _gv: g._id == null || g._id === '' ? '(none)' : String(g._id), ...(gField === 'crmUser' ? { _name: names.get(String(g._id)) || '—' } : {}) })),
    };
  }
  // one group's records, every field (the details window)
  if (q.gv !== undefined && q.full === '1') {
    const docs = await M(t.model).find(match).sort({ [t.date]: -1, _id: -1 }).limit(200).lean();
    const names = await namesOf(docs.map((d) => d.crmUser).filter(Boolean));
    const ids = docs.map((d) => d.crmUser);
    await nameRefs(t.model, docs);
    docs.forEach((d, i) => { if (ids[i] && names.get(String(ids[i]))) d.crmUser = names.get(String(ids[i])); });
    return { ...head, count: await M(t.model).countDocuments(match), cols: colsOut, rows: docs.map((d) => ({ ...shape(d), _full: clean(d), ...(d.crmUser ? { _name: names.get(String(d.crmUser)) || '' } : {}) })) };
  }
  const [list, count] = await Promise.all([M(t.model).find(match).select(select).sort({ [t.date]: -1, _id: -1 }).skip(skip).limit(limit).lean(), M(t.model).countDocuments(match)]);
  await nameRefs(t.model, list);
  return {
    key: t.key,
    label: t.label,
    path: t.path,
    count,
    skip,
    shown: list.length,
    filterFields: [...new Set([t.pie, t.bar].filter(Boolean))],
    cols: t.cols.map(([k, label, type]) => ({ key: k, label, type: type || 'text' })),
    rows: list.map((r) => {
      const o = { id: String(r._id) };
      for (const [k] of t.cols) {
        const v = getPath(r, k);
        o[k] = Array.isArray(v) ? v.join(', ') : v === undefined ? null : v;
      }
      return o;
    }),
  };
}

module.exports = { TABS, HR_TABS, overview, tab, rows, windowOf };
