// HRMS 360 record engine — field schema of every Figma screen that keeps its own
// records (HRMS.pdf blueprint, 2026-12-27). One collection (Hr360Record, hrmsDb) holds
// them all: { screen, data, status }. The column order follows the Figma screen
// (spec.generated.js → records.columns); `hidden` fields feed filters / the form only.
//
// Field DSL  'key|Label|type|options'   (a leading * on key = required)
//   types: text · long · person · date · number · money · pct · hours · enum · status · bool
//   options for enum: 'A,B,C'
// KPI DSL    [type, arg]   type: count · sum · pct · avg · due7 · overdue
//   count: filter {field: value|[values]}           sum/avg: field key (+ filter)
//   pct:   [numeratorFilter, denominatorFilter]      due7/overdue: date field key
// charts     pie / bar: field key grouped, trend: date field (last 6 months)

const DEPTS = require('../../config/onboardingForm').DEPARTMENTS.join(','); // CLC Employee Onboarding Form (2026-12-28)
const COMMON_HIDDEN = ['department|Department|enum|' + DEPTS, 'company|Company|text', 'location|Location|text', 'notes|Notes|long'];

// generic status set for screens whose Figma tabs are Active / Pending / Approved / In progress
const GEN = 'Active,Pending,Approved,In progress,Completed,Rejected,On hold';
const GOV = 'Ready,In progress,Overdue,Pending review,Completed';

const S = {
  // ---------------------------------------------------------------- Talent acquisition
  recruitment: {
    noun: 'Candidate',
    fields: ['*candidate|Candidate|text', '*job|Job|text', 'source|Source|enum|Career page,Referral,Job board,LinkedIn,Campus,Walk-in,Agency,Assessment portal', 'recruiter|Recruiter|person', 'interviewDate|Interview date|date', 'stage|Stage|enum|Applied,Screening,Interview,Offer,Hired,Rejected,On hold', 'status|Status|status', 'email|Email|text|hidden', 'phone|Phone|text|hidden'],
    statuses: 'Active,On hold,Hired,Rejected,Withdrawn',
    tabField: 'stage',
    kpis: [['count', { status: 'Active' }, 'Active candidates'], ['count', null, 'Applicants'], ['count', { stage: 'Interview' }], ['pct', [{ stage: 'Hired' }, { stage: ['Offer', 'Hired'] }]]],
    charts: { pie: 'stage', bar: 'source', trend: 'interviewDate' },
  },
  requisitions: {
    noun: 'Requisition',
    fields: ['*requisition|Requisition|text', '*jobTitle|Job title|text', 'department|Department|enum|' + DEPTS, 'hiringManager|Hiring manager|person', 'positions|Positions|number', 'budget|Budget|money', 'status|Status|status', 'reqType|Type|enum|New role,Replacement|hidden', 'justification|Business case|long|hidden', 'filled|Filled|number|hidden'],
    statuses: GEN,
    kpis: [['count', { status: ['Active', 'In progress'] }], ['count', { status: 'Pending' }], ['sum', 'positions'], ['sum', 'filled']],
    charts: { pie: 'status', bar: 'department', trend: 'created' },
  },
  interviews: {
    noun: 'Interview',
    fields: ['*candidate|Candidate|text', 'role|Role|text', 'panel|Panel|text', 'interviewDate|Interview date|date', 'assessment|Assessment|enum|Not needed,Sent,Taken,Passed,Failed', 'scorecard|Scorecard|enum|Pending,Strong yes,Yes,No,Strong no', 'status|Status|status', 'job|Job|text|hidden', 'recruiter|Recruiter|person|hidden', 'interviewer|Interviewer|person|hidden', 'feedback|Feedback|long|hidden'],
    statuses: 'Active,Pending,Approved,In progress,Completed,Cancelled',
    kpis: [['count', { status: ['Active', 'Pending'] }, 'Scheduled'], ['count', { status: 'Completed' }], ['count', { scorecard: 'Pending' }], ['count', { assessment: ['Sent', 'Taken', 'Passed', 'Failed'] }]],
    charts: { pie: 'scorecard', bar: 'assessment', trend: 'interviewDate' },
  },
  offers: {
    noun: 'Offer',
    fields: ['*candidate|Candidate|text', 'role|Role|text', 'proposedCtc|Proposed CTC|money', 'offerDate|Offer date|date', 'joiningDate|Joining date|date', 'bgv|BGV|enum|Not started,Consent pending,In progress,Clear,Discrepancy', 'status|Status|status', 'job|Job|text|hidden', 'recruiter|Recruiter|person|hidden', 'offerStatus|Offer status|enum|Draft,Released,Accepted,Declined,Revoked|hidden'],
    statuses: 'Active,Pending,Approved,In progress,Accepted,Declined,Joined',
    kpis: [['count', { offerStatus: ['Released', 'Accepted', 'Declined'] }], ['count', { offerStatus: 'Accepted' }], ['count', { bgv: ['Consent pending', 'In progress'] }], ['due7', 'joiningDate', 'Joining in 7 days']],
    charts: { pie: 'offerStatus', bar: 'bgv', trend: 'offerDate' },
  },
  career: {
    noun: 'Job posting',
    fields: ['*job|Job|text', 'department|Department|enum|' + DEPTS, 'location|Location|text', 'applications|Applications|number', 'source|Source|enum|Career page,Referral,Job board,LinkedIn,Campus,Internal', 'closingDate|Closing date|date', 'status|Status|status', 'referrals|Referrals|number|hidden', 'talentPool|Talent pool|number|hidden', 'description|Job description|long|hidden'],
    statuses: 'Active,Pending,Approved,In progress,Closed',
    kpis: [['count', { status: 'Active' }], ['sum', 'referrals'], ['sum', 'applications'], ['sum', 'talentPool']],
    charts: { pie: 'source', bar: 'department', trend: 'closingDate' },
  },
  onboarding: {
    noun: 'Joiner',
    fields: ['*employee|Employee|person', 'joiningDate|Joining date|date', 'checklist|Checklist|pct', 'itSetup|IT setup|enum|Not started,Requested,Ready', 'assets|Assets|enum|Not started,Requested,Issued', 'probationEnd|Probation end|date', 'status|Status|status', 'hrOwner|HR owner|person|hidden', 'buddy|Buddy|person|hidden', 'department|Department|enum|' + DEPTS + '|hidden'],
    statuses: 'Pre-boarding,In progress,Day-1 ready,Probation,Confirmed',
    kpis: [['count', null, 'New joiners'], ['count', { status: 'Day-1 ready' }], ['count', { status: ['Pre-boarding', 'In progress'] }], ['due7', 'probationEnd', 'Probation due (7 days)']],
    charts: { pie: 'status', bar: 'itSetup', trend: 'joiningDate' },
    steps: { field: 'status', order: ['Pre-boarding', 'In progress', 'Day-1 ready', 'Probation', 'Confirmed'] },
  },

  // ---------------------------------------------------------------- Time & attendance
  attendance: {
    noun: 'Attendance entry',
    fields: ['*employee|Employee|person', 'shift|Shift|text', 'scheduledIn|Scheduled in|text', 'actualIn|Actual in|text', 'actualOut|Actual out|text', 'break|Break|text', 'workingHours|Working hours|hours', 'status|Status|status', 'date|Date|date|hidden'],
    statuses: 'Present,Absent,Late arrival,Missing punch,Half day,On leave,WFH',
    kpis: [['count', { status: ['Present', 'Late arrival', 'WFH'] }], ['count', { status: 'Absent' }], ['count', { status: 'Late arrival' }], ['count', { status: 'Missing punch' }]],
    charts: { pie: 'status', bar: 'shift', trend: 'date' },
  },
  roster: {
    noun: 'Roster row',
    fields: ['*employee|Employee|person', 'shift|Shift|enum|General 10:00–19:00,Morning 07:00–16:00,Evening 13:00–22:00,Night 22:00–07:00,Flexible', 'mon|Monday|text', 'tue|Tuesday|text', 'wed|Wednesday|text', 'thu|Thursday|text', 'fri|Friday|text', 'status|Status|status', 'weekOf|Week of|date|hidden', 'swapRequested|Swap requested|bool|hidden', 'overtimeHours|Overtime hours|hours|hidden'],
    statuses: GEN,
    kpis: [['count', { status: ['Active', 'Approved'] }, 'Rows covered'], ['count', { status: 'Pending' }, 'Unassigned'], ['count', { swapRequested: true }], ['sum', 'overtimeHours']],
    charts: { pie: 'shift', bar: 'status', trend: 'weekOf' },
  },
  punches: {
    noun: 'Punch',
    fields: ['*employee|Employee|person', 'punchDate|Punch date|date', 'inOut|In/out|text', 'source|Source|enum|Web,Mobile,Dialer login,Desktop agent,Biometric,Manual', 'device|Device|text', 'exception|Exception|enum|None,Missing punch,Late,Early exit,Duplicate,Geo exception', 'status|Status|status', 'shift|Shift|text|hidden', 'reason|Correction reason|long|hidden'],
    statuses: GEN,
    kpis: [['count', null, 'Punches'], ['count', { exception: 'Missing punch' }], ['count', { status: 'Pending' }, 'Correction requests'], ['count', { exception: 'Duplicate' }, 'Sync / duplicate issues']],
    charts: { pie: 'source', bar: 'exception', trend: 'punchDate' },
  },
  timesheets: {
    noun: 'Timesheet entry',
    fields: ['*employee|Employee|person', '*project|Project|text', 'task|Task|text', 'date|Date|date', 'billable|Billable hours|hours', 'nonBillable|Non-billable hours|hours', 'status|Status|status', 'client|Client|text|hidden', 'department|Department|enum|' + DEPTS + '|hidden'],
    statuses: 'Active,Pending,Approved,In progress,Rejected',
    kpis: [['sumOf', ['billable', 'nonBillable'], 'Logged hours'], ['sum', 'billable'], ['ratio', ['billable', ['billable', 'nonBillable']], 'Utilization %'], ['count', { status: 'Pending' }]],
    charts: { pie: 'project', bar: 'employee', trend: 'date' },
  },
  leave: {
    noun: 'Leave request',
    fields: ['*employee|Employee|person', '*leaveType|Leave type|enum|Casual,Sick,Earned,Comp-off,Maternity,Paternity,Bereavement,Unpaid,Half day', 'startDate|Start date|date', 'endDate|End date|date', 'days|Days|number', 'balance|Balance|number', 'approver|Approver|person', 'status|Status|status', 'reason|Reason|long|hidden'],
    statuses: 'Pending,Approved,Rejected,Cancelled',
    kpis: [['today', ['startDate', 'endDate', { status: 'Approved' }], 'On leave today'], ['count', { status: 'Pending' }], ['sum', 'days', 'Days taken'], ['count', { leaveType: 'Comp-off' }, 'Comp-off requests']],
    charts: { pie: 'leaveType', bar: 'status', trend: 'startDate' },
  },
  ledger: {
    noun: 'Leave ledger row',
    fields: ['*employee|Employee|person', '*leaveType|Leave type|enum|Casual,Sick,Earned,Comp-off,Unpaid', 'opening|Opening|number', 'accrued|Accrued|number', 'used|Used|number', 'adjustment|Adjustment|number', 'closing|Closing|number', 'status|Status|status', 'year|Year|text|hidden'],
    statuses: GEN,
    kpis: [['sum', 'opening'], ['sum', 'accrued'], ['sum', 'used'], ['sum', 'closing']],
    charts: { pie: 'leaveType', bar: 'employee', trend: 'created' },
    computed: { closing: (d) => (Number(d.opening) || 0) + (Number(d.accrued) || 0) - (Number(d.used) || 0) + (Number(d.adjustment) || 0) },
  },

  // ---------------------------------------------------------------- Payroll & finance (money fields restricted to payroll roles)
  payroll: {
    noun: 'Payroll line',
    sensitive: true,
    fields: ['*employee|Employee|person', 'payGroup|Pay group|enum|Monthly staff,Sales incentive,Interns,Consultants', 'payableDays|Payable days|number', 'gross|Gross pay|money', 'deductions|Deductions|money', 'netPay|Net pay|money', 'variance|Variance|pct', 'status|Status|status', 'period|Pay period|text|hidden', 'employerCost|Employer cost|money|hidden'],
    statuses: 'Draft,Validation failed,Ready for review,Approved,Paid',
    kpis: [['sum', 'gross', null, true], ['sum', 'netPay', null, true], ['sum', 'employerCost', null, true], ['count', { status: 'Validation failed' }, 'Exceptions']],
    charts: { pie: 'status', bar: 'payGroup', trend: 'created' },
    computed: { netPay: (d) => (d.gross !== undefined && d.deductions !== undefined ? (Number(d.gross) || 0) - (Number(d.deductions) || 0) : d.netPay) },
    steps: { field: 'status', order: ['Draft', 'Validation failed', 'Ready for review', 'Approved', 'Paid'] },
    // maker-checker: the person who prepared a line cannot approve or pay it
    checker: ['Approved', 'Paid'],
  },
  salary: {
    noun: 'Salary structure',
    sensitive: true,
    fields: ['*employee|Employee|person', 'payGroup|Pay group|enum|Monthly staff,Sales incentive,Interns,Consultants', 'structure|Salary structure|text', 'monthlyCtc|Monthly CTC|money', 'annualCtc|Annual CTC|money', 'effectiveDate|Effective date|date', 'status|Status|status', 'grade|Grade|text|hidden', 'basic|Basic|money|hidden', 'hra|HRA|money|hidden', 'special|Special allowance|money|hidden'],
    statuses: GEN,
    kpis: [['sum', 'annualCtc', null, true], ['distinct', 'structure', 'Salary structures'], ['count', { status: 'Pending' }, 'Pending revisions'], ['distinct', 'payGroup', 'Pay groups']],
    charts: { pie: 'payGroup', bar: 'structure', trend: 'effectiveDate' },
    computed: { annualCtc: (d) => (d.monthlyCtc && !d.annualCtc ? Number(d.monthlyCtc) * 12 : d.annualCtc) },
    checker: ['Approved'],
  },
  payments: {
    noun: 'Payment',
    sensitive: true,
    fields: ['*paymentId|Payment ID|text', '*employee|Employee|person', 'bankRef|Bank reference|text', 'netPay|Net pay|money', 'paymentDate|Payment date|date', 'reconciliation|Reconciliation|enum|Pending,Matched,Mismatch', 'status|Status|status', 'bank|Bank|text|hidden', 'company|Company|text|hidden'],
    statuses: 'Paid,Pending,Failed,Reconciled',
    kpis: [['sum', 'netPay', { status: 'Pending' }, true, 'Payments due'], ['count', { status: 'Paid' }], ['count', { status: 'Failed' }], ['count', { reconciliation: ['Pending', 'Mismatch'] }, 'Unreconciled']],
    charts: { pie: 'status', bar: 'reconciliation', trend: 'paymentDate' },
    checker: ['Paid', 'Reconciled'],
  },
  tax: {
    noun: 'Tax declaration',
    sensitive: true,
    fields: ['*employee|Employee|person', 'regime|Tax regime|enum|New regime,Old regime', 'proofs|Proofs|enum|Not submitted,Submitted,Verified,Rejected', 'pf|PF eligibility|enum|Eligible,Not eligible,Opted out', 'esi|ESI eligibility|enum|Eligible,Not eligible', 'tds|TDS|money', 'status|Status|status', 'legalEntity|Legal entity|text|hidden', 'state|State|text|hidden', 'declared|Declared investments|money|hidden'],
    statuses: GEN,
    kpis: [['count', null, 'Declarations'], ['count', { proofs: ['Not submitted', 'Submitted'] }, 'Pending proofs'], ['count', { pf: 'Eligible' }, 'PF eligible'], ['sum', 'tds', null, true, 'TDS this year']],
    charts: { pie: 'regime', bar: 'proofs', trend: 'created' },
  },
  settlement: {
    noun: 'F&F case',
    sensitive: true,
    fields: ['*employee|Employee|person', 'lastWorkingDay|Last working day|date', 'salaryDues|Salary dues|money', 'leaveEncashment|Leave encashment|money', 'recoveries|Recoveries|money', 'netSettlement|Net settlement|money', 'status|Status|status', 'exitDate|Exit date|date|hidden', 'gratuity|Gratuity|money|hidden'],
    statuses: GEN,
    kpis: [['count', { status: ['Active', 'Pending', 'In progress'] }, 'Open cases'], ['sum', 'netSettlement', { status: ['Approved'] }, true, 'Due settlements'], ['count', { status: 'Completed' }], ['count', { status: 'On hold' }, 'Exceptions']],
    charts: { pie: 'status', bar: 'employee', trend: 'lastWorkingDay' },
    computed: { netSettlement: (d) => (Number(d.salaryDues) || 0) + (Number(d.leaveEncashment) || 0) + (Number(d.gratuity) || 0) - (Number(d.recoveries) || 0) },
    checker: ['Approved', 'Completed'],
  },
  benefits: {
    noun: 'Benefit enrolment',
    fields: ['*employee|Employee|person', '*plan|Benefit plan|enum|Group medical,Group accident,Term life,Meal card,Transport,Telephone', 'coverage|Coverage|money', 'nominee|Nominee|text', 'enrollmentDate|Enrollment date|date', 'renewalDate|Renewal date|date', 'status|Status|status', 'claims|Claims|number|hidden'],
    statuses: GEN,
    kpis: [['distinct', 'employee', 'Employees enrolled'], ['count', { status: 'Pending' }, 'Open enrolments'], ['sum', 'claims'], ['due30', 'renewalDate', 'Renewals due (30 days)']],
    charts: { pie: 'plan', bar: 'status', trend: 'enrollmentDate' },
  },
  expenses: {
    noun: 'Expense claim',
    fields: ['*claimId|Claim ID|text', '*employee|Employee|person', 'category|Category|enum|Travel,Food,Stay,Fuel / mileage,Internet,Client meeting,Training,Other', 'amount|Amount|money', 'receipt|Receipt|enum|Attached,Missing', 'approver|Approver|person', 'status|Status|status', 'expenseDate|Expense date|date|hidden', 'policyException|Policy exception|bool|hidden'],
    statuses: 'Active,Pending,Approved,In progress,Rejected,Reimbursed',
    kpis: [['sum', 'amount', null, false, 'Total claims (₹)'], ['count', { status: 'Pending' }], ['sum', 'amount', { status: 'Reimbursed' }, false, 'Reimbursed (₹)'], ['count', { policyException: true }]],
    charts: { pie: 'category', bar: 'status', trend: 'expenseDate' },
    checker: ['Approved', 'Reimbursed'],
  },
  travel: {
    noun: 'Travel request',
    fields: ['*request|Request|text', '*employee|Employee|person', 'destination|Destination|text', 'travelDates|Travel dates|text', 'advance|Advance|money', 'approver|Approver|person', 'status|Status|status', 'startDate|Start date|date|hidden', 'settled|Settled|bool|hidden', 'purpose|Purpose|long|hidden'],
    statuses: GEN,
    kpis: [['count', { status: ['Active', 'Approved', 'In progress'] }, 'Open trips'], ['sum', 'advance', null, false, 'Travel advances (₹)'], ['count', { status: 'Pending' }], ['count', { settled: false, status: 'Completed' }, 'Unsettled']],
    charts: { pie: 'status', bar: 'destination', trend: 'startDate' },
  },

  // ---------------------------------------------------------------- Talent & experience
  performance: {
    noun: 'Goal / review',
    fields: ['*employee|Employee|person', '*goal|Goal / review|text', 'target|Target|text', 'progress|Progress|pct', 'dueDate|Due date|date', 'reviewer|Reviewer|person', 'status|Status|status', 'cycle|Review cycle|enum|Q1,Q2,Q3,Q4,H1,H2,Annual|hidden', 'rating|Rating|enum|Outstanding,Exceeds,Meets,Below,Unsatisfactory|hidden', 'kind|Type|enum|Goal / OKR,Self review,Manager review,360 feedback,Check-in,Development plan,PIP|hidden'],
    statuses: GEN,
    kpis: [['avg', 'progress', 'Goal completion %'], ['pct', [{ status: 'Completed' }, null], 'Review completion %'], ['due7', 'dueDate', 'Reviews due (7 days)'], ['count', { kind: 'Development plan' }]],
    charts: { pie: 'status', bar: 'kind', trend: 'dueDate' },
  },
  succession: {
    noun: 'Critical role',
    fields: ['*position|Position|text', 'department|Department|enum|' + DEPTS, 'incumbent|Incumbent|person', 'successors|Successor pool|text', 'readiness|Readiness|enum|Ready now,1-2 years,3+ years,No successor', 'reviewDate|Review date|date', 'status|Status|status', 'grade|Grade|text|hidden', 'internalMove|Internal move|bool|hidden'],
    statuses: GEN,
    kpis: [['count', null, 'Critical roles'], ['pct', [{ readiness: ['Ready now', '1-2 years'] }, null], 'Successor coverage %'], ['count', { internalMove: true }], ['count', { status: 'Pending' }, 'Open reviews']],
    charts: { pie: 'readiness', bar: 'department', trend: 'reviewDate' },
  },
  learning: {
    noun: 'Course',
    fields: ['*course|Course|text', 'category|Category|enum|Mandatory,Compliance,POSH,Data security,Safety,Product,Process,Skill,Onboarding', 'trainer|Trainer|person', 'enrolled|Enrolled|number', 'completion|Completion|pct', 'certExpiry|Certification expiry|date', 'status|Status|status', 'hours|Learning hours|hours|hidden'],
    statuses: 'Assigned,In progress,Completed,Overdue',
    kpis: [['avg', 'completion', 'Training completion %'], ['count', { category: ['Mandatory', 'Compliance', 'POSH', 'Safety'], status: ['Assigned', 'In progress', 'Overdue'] }, 'Mandatory training due'], ['sum', 'hours'], ['due30', 'certExpiry', 'Certificates expiring (30 days)']],
    charts: { pie: 'category', bar: 'status', trend: 'certExpiry' },
  },
  engagement: {
    noun: 'Survey / announcement',
    fields: ['*title|Survey / announcement|text', 'audience|Audience|text', 'owner|Owner|person', 'responses|Responses|number', 'closeDate|Close date|date', 'actionsDue|Actions due|number', 'status|Status|status', 'kind|Type|enum|Pulse survey,Engagement survey,eNPS,Onboarding survey,Exit survey,Announcement,Policy update,Recognition|hidden', 'score|Engagement score|number|hidden', 'audienceSize|Audience size|number|hidden'],
    statuses: GEN,
    kpis: [['ratio', ['responses', ['audienceSize']], 'Participation %'], ['avg', 'score', 'Engagement score'], ['count', { status: 'Active', kind: ['Pulse survey', 'Engagement survey', 'eNPS', 'Onboarding survey', 'Exit survey'] }, 'Open surveys'], ['count', { kind: 'Recognition' }, 'Recognitions']],
    charts: { pie: 'kind', bar: 'status', trend: 'closeDate' },
  },
  helpdesk: {
    noun: 'HR ticket',
    fields: ['*ticketId|Ticket ID|text', '*subject|Subject|text', 'requester|Requester|person', 'category|Category|enum|Payroll,Attendance,Leave,Documents,Policy,Benefits,IT,General', 'priority|Priority|enum|Low,Medium,High,Urgent', 'slaDue|SLA due|date', 'status|Status|status', 'assignee|Assignee|person|hidden', 'details|Details|long|hidden'],
    statuses: 'Open,In progress,Overdue,Resolved,Closed',
    kpis: [['count', { status: ['Open', 'In progress', 'Overdue'] }, 'Open tickets'], ['pct', [{ status: ['Resolved', 'Closed'] }, null], 'Resolved %'], ['overdue', 'slaDue', 'Overdue'], ['count', { status: ['Resolved', 'Closed'] }, 'Resolved']],
    charts: { pie: 'category', bar: 'priority', trend: 'slaDue' },
  },
  employeehome: {
    noun: 'My request',
    fields: ['*request|Request|text', 'type|Type|enum|Leave,Attendance correction,Profile update,Payslip / letter,Expense,Asset,IT support,Facilities,Helpdesk,Exit', 'submitted|Submitted|date', 'approver|Approver|person', 'dueDate|Due date|date', 'status|Status|status', 'employee|Employee|person|hidden'],
    statuses: GEN,
    kpis: [['count', { type: 'Leave' }, 'Leave requests'], ['count', null, 'All requests'], ['count', { status: 'Pending' }, 'Pending requests'], ['count', { status: 'Completed' }]],
    charts: { pie: 'type', bar: 'status', trend: 'submitted' },
  },
  managerhome: {
    noun: 'Team member',
    fields: ['*employee|Employee|person', 'shift|Shift|text', 'attendance|Attendance|enum|Present,Absent,On leave,Late,WFH', 'pendingRequests|Pending requests|number', 'goalProgress|Goal progress|pct', 'status|Status|status', 'team|Team|text|hidden', 'probationDue|Probation due|date|hidden'],
    statuses: GEN,
    kpis: [['count', null, 'My team'], ['count', { attendance: ['Present', 'Late', 'WFH'] }, 'Present today'], ['sum', 'pendingRequests', 'Pending approvals'], ['due30', 'probationDue', 'Probation due (30 days)']],
    charts: { pie: 'attendance', bar: 'team', trend: 'probationDue' },
  },

  // ---------------------------------------------------------------- Operations
  assets: {
    noun: 'Asset',
    fields: ['*assetId|Asset ID|text', '*asset|Asset|enum|Laptop,Desktop,Phone,SIM,Headset,ID card,Access card,Monitor,Tools,Other', 'serial|Serial number|text', 'assignee|Assignee|person', 'condition|Condition|enum|New,Good,Fair,Damaged,Lost', 'warrantyExpiry|Warranty expiry|date', 'status|Status|status', 'issueDate|Issue date|date|hidden', 'returnDue|Return due|date|hidden'],
    statuses: 'Assigned,Available,Maintenance,Return due,Retired',
    kpis: [['count', null, 'Total assets'], ['count', { status: 'Assigned' }], ['count', { status: 'Available' }], ['count', { status: 'Return due' }]],
    charts: { pie: 'asset', bar: 'condition', trend: 'issueDate' },
  },
  it: {
    noun: 'Access record',
    fields: ['*employee|Employee|person', '*application|Application|text', 'accessRole|Access role|text', 'owner|Owner|person', 'expiryDate|Expiry date|date', 'accessReview|Access review|enum|Due,Done,Not needed', 'status|Status|status', 'requestType|Request|enum|Joiner,Mover,Leaver,New access,Recertification|hidden'],
    statuses: 'Active,Pending,Approved,In progress,Provisioned,Revoked',
    kpis: [['count', { status: ['Pending', 'In progress'] }, 'Access requests'], ['count', { status: 'Provisioned' }], ['count', { accessReview: 'Due' }, 'Reviews due'], ['count', { requestType: 'Leaver' }, 'Leaver closures']],
    charts: { pie: 'application', bar: 'requestType', trend: 'expiryDate' },
  },
  facilities: {
    noun: 'Facility request',
    fields: ['*request|Request|text', 'employee|Employee|person', 'facility|Facility|enum|Desk / seat,Access card,Parking,Transport,Cafeteria,Uniform,Visitor pass,Office move,Housekeeping', 'location|Location|text', 'owner|Owner|person', 'dueDate|Due date|date', 'status|Status|status'],
    statuses: GEN,
    kpis: [['count', { status: ['Active', 'Pending', 'In progress'] }, 'Open requests'], ['count', { facility: 'Desk / seat', status: ['Approved', 'Completed'] }, 'Allocated desks'], ['count', { facility: 'Access card' }], ['overdue', 'dueDate', 'Overdue tasks']],
    charts: { pie: 'facility', bar: 'status', trend: 'dueDate' },
  },
  sales: {
    noun: 'Sales workforce row',
    fields: ['*employee|Employee|person', 'territory|Territory|text', 'target|Target|money', 'achievement|Achievement|money', 'incentive|Incentive|money', 'attendance|Attendance|pct', 'status|Status|status', 'team|Team|text|hidden', 'manager|Manager|person|hidden'],
    statuses: GEN,
    kpis: [['count', null, 'Sales headcount'], ['ratio', ['achievement', ['target']], 'Target achievement %'], ['avg', 'attendance', 'Field attendance %'], ['sum', 'incentive', null, false, 'Incentives (₹)']],
    charts: { pie: 'territory', bar: 'team', trend: 'created' },
  },
  marketing: {
    noun: 'Staffing row',
    fields: ['*campaign|Campaign|text', 'project|Project|text', 'employee|Employee|person', 'allocation|Allocation|pct', 'cost|Cost|money', 'owner|Owner|person', 'status|Status|status', 'team|Team|text|hidden', 'trainingDue|Training due|bool|hidden'],
    statuses: GEN,
    kpis: [['distinct', 'campaign', 'Campaigns staffed'], ['distinct', 'employee', 'Allocated employees'], ['sum', 'cost', null, false, 'Cost (₹)'], ['count', { trainingDue: true }, 'Training due']],
    charts: { pie: 'campaign', bar: 'status', trend: 'created' },
  },
  operations: {
    noun: 'Workforce plan row',
    fields: ['*team|Team|text', 'plant|Plant / site|text', 'shift|Shift|text', 'required|Required|number', 'available|Available|number', 'skillReadiness|Skill readiness|pct', 'status|Status|status', 'overtime|Overtime hours|hours|hidden'],
    statuses: GEN,
    kpis: [['ratio', ['available', ['required']], 'Shift coverage %'], ['sum', 'available', 'Workforce available'], ['sum', 'overtime', 'Overtime hours'], ['avg', 'skillReadiness', 'Skills ready %']],
    charts: { pie: 'shift', bar: 'team', trend: 'created' },
  },
  procurement: {
    noun: 'Purchase request',
    fields: ['*requestId|Request ID|text', '*equipment|Equipment|text', 'requester|Requester|person', 'vendor|Vendor|text', 'budget|Budget|money', 'poRef|PO reference|text', 'status|Status|status', 'category|Category|enum|Laptop,Phone,Furniture,Software,Stationery,Other|hidden', 'received|Goods received|bool|hidden'],
    statuses: 'Active,Pending,Approved,In progress,PO issued,Received,Rejected',
    kpis: [['count', null, 'Purchase requests'], ['count', { status: 'Pending' }, 'Pending budget'], ['count', { status: ['PO issued', 'Received'] }, 'PO issued'], ['count', { received: true }, 'Goods received']],
    charts: { pie: 'category', bar: 'status', trend: 'created' },
    checker: ['Approved'],
  },
  support: {
    noun: 'Support staffing row',
    fields: ['*employee|Employee|person', 'queue|Queue|text', 'shift|Shift|text', 'skill|Skill|text', 'adherence|Adherence|pct', 'training|Training|enum|Certified,In progress,Due,Expired', 'status|Status|status', 'team|Team|text|hidden'],
    statuses: GEN,
    kpis: [['count', { status: 'Active' }, 'Coverage (agents)'], ['avg', 'adherence', 'Adherence %'], ['count', { training: 'Certified' }, 'Certified agents'], ['count', { training: ['Due', 'Expired'] }, 'Training due']],
    charts: { pie: 'queue', bar: 'training', trend: 'created' },
  },
  safety: {
    noun: 'Safety case',
    fields: ['*caseId|Case|text', 'location|Location|text', 'category|Category|enum|Incident,Near miss,PPE issue,Safety induction,Medical fitness,Corrective action,Mandatory training', 'owner|Owner|person', 'priority|Priority|enum|Low,Medium,High,Critical', 'dueDate|Due date|date', 'status|Status|status', 'details|Details|long|hidden'],
    statuses: GEN,
    kpis: [['count', { category: 'Mandatory training' }, 'Mandatory training'], ['count', { category: 'PPE issue' }, 'PPE issued'], ['count', { category: ['Incident', 'Near miss'], status: ['Active', 'Pending', 'In progress'] }, 'Open incidents'], ['overdue', 'dueDate', 'Actions overdue']],
    charts: { pie: 'category', bar: 'priority', trend: 'dueDate' },
  },
  exit: {
    noun: 'Exit case',
    fields: ['*employee|Employee|person', 'reason|Exit reason|enum|Resignation,Better opportunity,Higher studies,Relocation,Health,Termination,Retirement,Contract end,Absconding', 'lastWorkingDay|Last working day|date', 'handover|Handover|enum|Pending,In progress,Done', 'assetReturn|Asset return|enum|Pending,Partial,Done', 'itClosure|IT closure|enum|Pending,Done', 'status|Status|status', 'exitType|Exit type|enum|Voluntary,Involuntary|hidden', 'rehire|Rehire eligible|bool|hidden', 'interview|Exit interview notes|long|hidden'],
    statuses: 'Notice period,Handover,Clearance,Settlement,Exited',
    kpis: [['count', { status: 'Notice period' }], ['count', { status: ['Handover', 'Clearance'] }, 'Open clearances'], ['count', { status: 'Settlement' }, 'Settlement due'], ['count', { status: 'Exited' }]],
    charts: { pie: 'reason', bar: 'status', trend: 'lastWorkingDay' },
    steps: { field: 'status', order: ['Notice period', 'Handover', 'Clearance', 'Settlement', 'Exited'] },
  },

  // ---------------------------------------------------------------- Automation & insights
  approvals: {
    noun: 'Approval request',
    fields: ['*requestId|Request ID|text', '*requestType|Request type|enum|Leave,Attendance correction,Expense,Travel,Salary revision,Transfer,Promotion,Requisition,Offer,Asset,Access,Exit,Policy', 'employee|Employee|person', 'submitted|Submitted|date', 'approver|Approver|person', 'slaDue|SLA due|date', 'status|Status|status', 'delegate|Delegate|person|hidden', 'comments|Comments|long|hidden'],
    statuses: 'Active,Pending,Approved,In progress,Rejected,Returned',
    kpis: [['count', { status: 'Pending' }], ['mine', 'approver', 'Assigned to me'], ['overdue', 'slaDue', 'Overdue'], ['count', { status: ['Approved', 'Rejected'] }, 'Completed']],
    charts: { pie: 'requestType', bar: 'status', trend: 'submitted' },
  },
  workflow: {
    noun: 'Workflow',
    fields: ['*workflow|Workflow|text', 'trigger|Trigger|enum|Hire,Joining,Transfer,Salary revision,Leave,Attendance exception,Expense,Payroll,Probation,Contract expiry,Exit', 'version|Version|text', 'owner|Owner|person', 'lastRun|Last run|date', 'failedSteps|Failed steps|number', 'status|Status|status', 'steps|Steps (one per line)|long|hidden', 'slaHours|SLA hours|number|hidden', 'runs|Running instances|number|hidden', 'slaBreaches|SLA breaches|number|hidden'],
    statuses: GEN,
    kpis: [['count', { status: 'Active' }, 'Active workflows'], ['sum', 'runs', 'Running instances'], ['sum', 'failedSteps'], ['sum', 'slaBreaches']],
    charts: { pie: 'trigger', bar: 'status', trend: 'lastRun' },
  },
  notifications: {
    noun: 'Notification / task',
    fields: ['*title|Notification / task|text', 'module|Module|text', 'recipient|Recipient|person', 'channel|Channel|enum|In-app,Email,SMS,WhatsApp,Push', 'dueDate|Due date|date', 'priority|Priority|enum|Low,Medium,High,Urgent', 'status|Status|status', 'read|Read|bool|hidden', 'actionRequired|Action required|bool|hidden'],
    statuses: 'Active,Pending,Approved,In progress,Delivered,Failed',
    kpis: [['count', { read: false }, 'Unread'], ['count', { actionRequired: true }], ['overdue', 'dueDate', 'Overdue'], ['count', { status: 'Delivered' }]],
    charts: { pie: 'channel', bar: 'module', trend: 'dueDate' },
  },
  reports: {
    noun: 'Report',
    fields: ['*report|Report|text', 'dataSource|Data source|enum|Employees,Attendance,Leave,Payroll,Recruitment,Performance,Learning,Expenses,Exit,Helpdesk', 'owner|Owner|person', 'schedule|Schedule|enum|None,Daily,Weekly,Monthly', 'format|Format|enum|CSV,XLSX,PDF', 'lastRun|Last run|date', 'status|Status|status', 'recipients|Recipients|text|hidden', 'exports|Exports|number|hidden', 'failures|Delivery failures|number|hidden'],
    statuses: GEN,
    kpis: [['count', null, 'Saved reports'], ['count', { schedule: ['Daily', 'Weekly', 'Monthly'] }, 'Scheduled reports'], ['sum', 'exports'], ['sum', 'failures', 'Delivery failures']],
    charts: { pie: 'dataSource', bar: 'format', trend: 'lastRun' },
  },
  dashbuilder: {
    noun: 'Dashboard',
    fields: ['*dashboard|Dashboard|text', 'owner|Owner|person', 'audience|Audience|enum|Leadership,HR,Payroll,Finance,Department heads,Managers,Employees', 'widgets|Widgets|number', 'updated|Updated|date', 'visibility|Visibility|enum|Private,Shared,Organisation', 'status|Status|status', 'dataSource|Data source|text|hidden'],
    statuses: 'Active,Pending,Approved,In progress,Draft',
    kpis: [['count', null, 'Dashboards'], ['count', { visibility: ['Shared', 'Organisation'] }, 'Shared views'], ['sum', 'widgets', 'Widgets'], ['count', { status: 'Draft' }, 'Draft dashboards']],
    charts: { pie: 'audience', bar: 'visibility', trend: 'updated' },
  },
  ai: {
    noun: 'AI use case',
    fields: ['*useCase|Use case|text', 'model|Model version|text', 'risk|Risk|enum|Low,Medium,High', 'owner|Owner|person', 'evaluation|Evaluation|pct', 'humanReview|Human review|enum|Required,Sampled,Not required', 'status|Status|status', 'purpose|Purpose|long|hidden', 'killSwitch|Kill switch tested|bool|hidden', 'incidents|Open incidents|number|hidden'],
    statuses: 'Approved,Review required,Testing,Disabled',
    kpis: [['count', { status: 'Approved' }, 'Active use cases'], ['count', { humanReview: 'Required' }, 'Human reviews'], ['avg', 'evaluation', 'Evaluation score %'], ['sum', 'incidents', 'Open incidents']],
    charts: { pie: 'risk', bar: 'status', trend: 'created' },
  },
  metric: {
    noun: 'Governed metric',
    fields: ['*metric|Metric|text', 'definition|Definition|long', 'source|Source|text', 'owner|Owner|person', 'version|Version|text', 'quality|Quality|pct', 'status|Status|status', 'reconciled|Reconciled|bool|hidden'],
    statuses: GEN,
    kpis: [['count', { status: 'Active' }, 'Governed metrics'], ['count', { reconciled: true }, 'Reconciled datasets'], ['avg', 'quality', 'Average quality %'], ['count', { status: 'Pending' }, 'Pending definitions']],
    charts: { pie: 'source', bar: 'status', trend: 'created' },
  },

  // ---------------------------------------------------------------- Settings & governance
  customfields: {
    noun: 'Field / form',
    fields: ['*name|Field / form|text', 'module|Module|enum|Employee,Recruitment,Onboarding,Attendance,Leave,Payroll,Performance,Learning,Expenses,Assets,Exit', 'type|Type|enum|Text,Number,Date,Dropdown,Checkbox,File,Form', 'required|Required|bool', 'filterable|Filterable|bool', 'version|Version|text', 'status|Status|status', 'options|Dropdown options|long|hidden'],
    statuses: 'Active,Pending,Approved,In progress,Draft,Published',
    kpis: [['count', { type: ['Text', 'Number', 'Date', 'Dropdown', 'Checkbox', 'File'] }, 'Custom fields'], ['count', { type: 'Form', status: 'Published' }, 'Published forms'], ['count', { status: 'Draft' }, 'Draft forms'], ['count', { status: 'Pending' }, 'Pending changes']],
    charts: { pie: 'module', bar: 'type', trend: 'created' },
  },
  roles: {
    noun: 'Role rule',
    fields: ['*role|Role|text', 'scope|Scope|enum|Self,Team,Department,Location,Legal entity,Company', 'view|View|bool', 'edit|Edit|bool', 'approve|Approve|bool', 'export|Export|bool', 'status|Status|status', 'fieldMask|Masked fields|text|hidden', 'reviewDue|Access review due|date|hidden'],
    statuses: GEN,
    kpis: [['count', { status: 'Active' }, 'Active roles'], ['count', null, 'Role rules'], ['due30', 'reviewDue', 'Access reviews (30 days)'], ['count', { export: true }, 'Roles with export']],
    charts: { pie: 'scope', bar: 'status', trend: 'reviewDue' },
  },
  security: {
    noun: 'Security event',
    fields: ['*event|Event / user|text', 'type|Type|enum|Login,Failed login,MFA,Session,Device,Permission change,Export,Incident', 'provider|Provider|text', 'lastActivity|Last activity|date', 'risk|Risk|enum|Low,Medium,High', 'owner|Owner|person', 'status|Status|status', 'device|Device|text|hidden', 'role|Role|text|hidden'],
    statuses: GEN,
    kpis: [['count', { type: 'MFA' }, 'MFA events'], ['count', { type: 'Session', status: 'Active' }, 'Active sessions'], ['count', { type: 'Permission change' }, 'Access reviews'], ['count', { type: 'Incident', status: ['Active', 'Pending', 'In progress'] }, 'Open incidents']],
    charts: { pie: 'type', bar: 'risk', trend: 'lastActivity' },
  },
  compliance: {
    noun: 'Obligation',
    fields: ['*obligation|Obligation|enum|PF / ECR,ESI,Professional Tax,Labour Welfare Fund,TDS / 24Q,Form 16,Gratuity,Bonus,Shops & Establishments,Labour registers,POSH annual report,DPDP review', 'jurisdiction|Jurisdiction|text', 'period|Period|text', 'dueDate|Due date|date', 'owner|Owner|person', 'evidence|Evidence|enum|Missing,Uploaded,Verified', 'status|Status|status', 'legalEntity|Legal entity|text|hidden', 'state|State|text|hidden', 'challan|Challan / receipt no.|text|hidden', 'ruleVersion|Rule version|text|hidden'],
    statuses: GOV,
    kpis: [['due30', 'dueDate', 'Upcoming (30 days)'], ['overdue', 'dueDate', 'Overdue'], ['distinct', 'ruleVersion', 'Rule versions'], ['count', { evidence: 'Verified' }, 'Reconciled']],
    charts: { pie: 'obligation', bar: 'status', trend: 'dueDate' },
  },
  privacy: {
    noun: 'Privacy record',
    fields: ['*record|Request / record|text', 'purpose|Purpose|text', 'dataCategory|Data category|enum|Identity,Contact,Bank,Tax,Health,Biometric,Location,Performance,Disciplinary,Candidate', 'owner|Owner|person', 'slaDue|SLA due|date', 'retention|Retention|text', 'status|Status|status', 'requestType|Request type|enum|Access,Correction,Erasure,Grievance,Consent withdrawal,Breach,Retention action,Legal hold|hidden'],
    statuses: GOV,
    kpis: [['count', { requestType: ['Access', 'Correction', 'Erasure', 'Grievance', 'Consent withdrawal'], status: ['In progress', 'Pending review', 'Overdue'] }, 'Open rights requests'], ['count', { requestType: 'Retention action' }, 'Retention actions'], ['count', { requestType: 'Legal hold' }, 'Legal holds'], ['count', { requestType: 'Breach' }, 'Incidents']],
    charts: { pie: 'dataCategory', bar: 'requestType', trend: 'slaDue' },
  },
  integrations: {
    noun: 'Integration',
    fields: ['*integration|Integration|text', 'system|System|enum|Identity / SSO,Biometric,Bank,Accounting / ERP,Email,SMS / WhatsApp,E-sign,Job boards,BGV,LMS,Statutory portal,Calling', 'lastSync|Last sync|date', 'successRate|Success rate|pct', 'queueDepth|Queue depth|number', 'owner|Owner|person', 'status|Status|status', 'provider|Provider|text|hidden', 'severity|Severity|enum|Low,Medium,High|hidden', 'failedEvents|Failed events|number|hidden', 'runbook|Runbook|long|hidden'],
    statuses: 'Connected,Syncing,Retrying,Failed,Planned',
    kpis: [['count', { status: ['Connected', 'Syncing'] }, 'Connected services'], ['avg', 'successRate', 'Success rate %'], ['sum', 'queueDepth'], ['sum', 'failedEvents']],
    charts: { pie: 'system', bar: 'status', trend: 'lastSync' },
  },
  audit: {
    noun: 'Audit event',
    fields: ['*eventId|Event ID|text', 'actor|Actor|text', 'module|Module|text', 'action|Action|text', 'record|Record|text', 'timestamp|Timestamp|date', 'status|Status|status'],
    statuses: GEN,
    kpis: [['today1', 'timestamp', 'Events today'], ['count', { module: ['Payroll', 'Salary', 'Bank'] }, 'Sensitive changes'], ['count', { action: 'export' }, 'Exports'], ['count', { action: 'permission' }, 'Permission changes']],
    charts: { pie: 'module', bar: 'action', trend: 'timestamp' },
  },
  imports: {
    noun: 'Import / export job',
    fields: ['*jobId|Job ID|text', 'file|File|text', 'operation|Operation|enum|Import,Export', 'records|Records|number', 'validInvalid|Valid / invalid|text', 'owner|Owner|person', 'status|Status|status', 'module|Module|text|hidden', 'failedRows|Failed rows|number|hidden'],
    statuses: GEN,
    kpis: [['count', { operation: 'Import' }, 'Imports'], ['sum', 'records', 'Records'], ['sum', 'failedRows'], ['count', { operation: 'Export' }, 'Exports']],
    charts: { pie: 'operation', bar: 'module', trend: 'created' },
  },
  platform: {
    noun: 'Tenant / service',
    fields: ['*name|Tenant / service|text', 'plan|Plan|text', 'region|Region|text', 'usage|Usage|text', 'health|Health|enum|Healthy,Degraded,Down', 'owner|Owner|person', 'status|Status|status', 'environment|Environment|enum|Production,Test,Development|hidden', 'backup|Backup status|enum|OK,Failed,Not configured|hidden'],
    statuses: GEN,
    kpis: [['count', null, 'Tenants / services'], ['count', { status: 'Active' }], ['pct', [{ health: 'Healthy' }, null], 'Service health %'], ['count', { backup: 'OK' }, 'Backups OK']],
    charts: { pie: 'health', bar: 'environment', trend: 'created' },
  },
  release: {
    noun: 'Release gate',
    fields: ['*gate|Gate|text', 'phase|Phase|enum|Discovery,Design,Architecture,Foundation,Core HR MVP,Department workflows,Talent modules,Migration & launch,Optimize', 'owner|Owner|person', 'evidence|Evidence|text', 'dueDate|Due date|date', 'approval|Approval|enum|Pending,Approved,Rejected', 'status|Status|status', 'priority|Priority|enum|P0,P1,P2|hidden', 'risk|Open risk|bool|hidden', 'testing|Testing|enum|Not started,In progress,Passed,Failed|hidden'],
    statuses: GOV,
    kpis: [['count', { priority: 'P0' }, 'P0 gates'], ['count', { testing: 'Passed' }, 'Testing passed'], ['count', { risk: true }, 'Open risks'], ['count', { approval: 'Approved' }, 'Approvals']],
    charts: { pie: 'phase', bar: 'approval', trend: 'dueDate' },
  },
  master: {
    noun: 'Policy / master',
    fields: ['*name|Policy / master|text', 'module|Module|enum|Attendance,Leave,Shift,Overtime,Payroll,Expense,Travel,Probation,Notice period,Document retention,Holiday,Grade,Department,Location,Letter template', 'company|Company|text', 'version|Version|text', 'effectiveDate|Effective date|date', 'owner|Owner|person', 'status|Status|status', 'policyType|Policy type|enum|Policy,Master,Template|hidden', 'content|Content / rules|long|hidden'],
    statuses: 'Active,Pending,Approved,In progress,Published,Draft',
    kpis: [['count', { policyType: 'Policy', status: ['Active', 'Published'] }, 'Published policies'], ['count', { policyType: 'Master' }, 'Masters'], ['count', { status: 'Pending' }, 'Pending versions'], ['count', { policyType: 'Template', status: ['Active', 'Published'] }, 'Active templates']],
    charts: { pie: 'module', bar: 'policyType', trend: 'effectiveDate' },
  },
};

// ---------- expand the DSL into plain objects (also sent to the screens via /schema)
function parseField(s) {
  const [rawKey, label, type = 'text', opt, flag] = String(s).split('|');
  const required = rawKey.startsWith('*');
  const key = rawKey.replace(/^\*/, '');
  const f = { key, label, type, required };
  if (type === 'enum') f.options = String(opt || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (opt === 'hidden' || flag === 'hidden') f.hidden = true;
  return f;
}
const SCHEMA = {};
for (const [screen, s] of Object.entries(S)) {
  const fields = s.fields.map(parseField);
  for (const c of COMMON_HIDDEN.map(parseField)) if (!fields.some((f) => f.key === c.key)) fields.push({ ...c, hidden: true });
  const statusField = fields.find((f) => f.type === 'status');
  const statuses = String(s.statuses).split(',').map((x) => x.trim());
  if (statusField) statusField.options = statuses;
  SCHEMA[screen] = { screen, noun: s.noun, fields, statuses, tabField: s.tabField || 'status', kpis: s.kpis, charts: s.charts, steps: s.steps, sensitive: !!s.sensitive, checker: s.checker || [], computed: s.computed || {} };
}

// what the browser needs (no functions)
function publicSchema() {
  const out = {};
  for (const [k, s] of Object.entries(SCHEMA)) {
    const { computed, ...rest } = s;
    out[k] = { ...rest, computed: Object.keys(computed) };
  }
  return out;
}

module.exports = { SCHEMA, publicSchema, DEPTS };
