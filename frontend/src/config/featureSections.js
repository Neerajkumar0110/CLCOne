// =============================================================================
// FEATURE SECTIONS — Sales, Marketing, Operations, LMS, HR, Messenger.
//
// Each section = one flat sidebar tab -> one page whose sub-areas are in-page
// tabs. A tab is one of:
//   • data tab  — `entity` + `fields[]`  -> <CrudTab> (GET list + Add/Edit/
//                 Delete via the generic IDURAR endpoints). `fields` mirrors
//                 the Mongoose model in backend/src/models/appModels (kept in
//                 sync with backend/scripts/genFeatureModels.cjs).
//   • embed     — `embed` key -> renders an existing app component
//                 (Messenger "Team Chat" reuses pages/Communication TeamChat).
//   • readOnly  — `kpis[]` + `columns[]` -> computed placeholder, no Add/Edit.
//
// field: { name, label, type, options?, required?, table?, group? }
//   type: text | textarea | number | date | time | select | email | tel | url | bool
//   table:false hides it from the list (still in the form)
//   group     is a form section heading
//   compute(values) — for a field whose value is derived from others (e.g.
//                 Batch's Class duration from Start/End time); CrudTab
//                 recalculates it on every form change and writes it in.
// =============================================================================

import dayjs from 'dayjs';
import { hr360Tabs } from './hr360Nav';
import {
  RiseOutlined,
  DatabaseOutlined,
  NotificationOutlined,
  DeploymentUnitOutlined,
  ReadOutlined,
  IdcardOutlined,
  CommentOutlined,
  DashboardOutlined,
  FunnelPlotOutlined,
  DollarOutlined,
  FileTextOutlined,
  ShoppingCartOutlined,
  AppstoreOutlined,
  MailOutlined,
  FilterOutlined,
  BarChartOutlined,
  ProjectOutlined,
  ShopOutlined,
  FileProtectOutlined,
  SafetyCertificateOutlined,
  HeartOutlined,
  CheckSquareOutlined,
  TeamOutlined,
  UserOutlined,
  UserAddOutlined,
  VideoCameraOutlined,
  TrophyOutlined,
  UsergroupAddOutlined,
  ClockCircleOutlined,
  CalendarOutlined,
  WhatsAppOutlined,
  MobileOutlined,
  ContactsOutlined,
  SolutionOutlined,
  FieldTimeOutlined,
  ScheduleOutlined,
  CoffeeOutlined,
  WalletOutlined,
  BankOutlined,
  BookOutlined,
  LaptopOutlined,
  FolderOpenOutlined,
  CustomerServiceOutlined,
  SoundOutlined,
  GiftOutlined,
  LogoutOutlined,
  AuditOutlined,
  ProfileOutlined,
  ExperimentOutlined,
  FormOutlined,
  RocketOutlined,
  AimOutlined,
  BugOutlined,
  FlagOutlined,
  AlertOutlined,
  ControlOutlined,
  ApartmentOutlined,
} from '@ant-design/icons';

/* ---- who each LMS ops section was designed for (Figma yKjb2ncoVnPG9Eqql6zwhI) ----
   A section / tab with `roles` shows only to those roles (sidebar + route);
   everything else keeps the plain module permission. Learner / mentor frames
   live in the Teacher / Student panel (apps/LmsPanelApp), not here. */
const LMS_ADMINS = ['owner', 'Super Admin', 'Admin'];
const LMS_ADMINS_SUPPORT = [...LMS_ADMINS, 'Support'];

/* ---- shared option lists (must match genFeatureModels.cjs) ---- */
const CURRENCY = ['INR', 'USD', 'EUR', 'GBP', 'AED'];
const DEPARTMENTS = ['Sales', 'Marketing', 'Operations', 'Engineering', 'HR', 'Finance', 'Support', 'Training', 'Admin'];

/* ---- field builders ---- */
const T = (name, label, o = {}) => ({ name, label, type: 'text', ...o });
const AREA = (name, label, o = {}) => ({ name, label, type: 'textarea', table: false, ...o });
const NUM = (name, label, o = {}) => ({ name, label, type: 'number', ...o });
const DT = (name, label, o = {}) => ({ name, label, type: 'date', ...o });
const TIME = (name, label, o = {}) => ({ name, label, type: 'time', ...o });
const SEL = (name, label, options, o = {}) => ({ name, label, type: 'select', options, ...o });
// A select whose options come from another entity's live list (e.g. pick a
// Course by title, a Batch by name) instead of a hardcoded array — CrudTab
// fetches `refEntity`, reads `refLabel` off each row (default 'name'), and
// optionally keeps only rows `refFilter` passes.
const REF = (name, label, refEntity, o = {}) => ({ name, label, type: 'select', refEntity, ...o });
const EM = (name, label, o = {}) => ({ name, label, type: 'email', table: false, ...o });
const TEL = (name, label, o = {}) => ({ name, label, type: 'tel', table: false, ...o });
const URLF = (name, label, o = {}) => ({ name, label, type: 'url', table: false, ...o });
const BOOL = (name, label, o = {}) => ({ name, label, type: 'bool', table: false, ...o });
const grp = (group, arr) => arr.map((x) => ({ ...x, group }));

export const FEATURE_SECTIONS = [
  // ===========================================================================
  {
    key: 'sales',
    label: 'Sales',
    module: 'Sales',
    route: '/sales',
    Icon: RiseOutlined,
    blurb: 'Dashboard, pipeline, deals, quotes, orders and forecasting for the sales desk.',
    tabs: [
      {
        key: 'dashboard',
        label: 'Dashboard',
        Icon: BarChartOutlined,
        // Combined System dashboard — advanced ratios by Business/Region/AI,
        // computed from Team-scoped Lead/Call data + manual monthly costs.
        embed: 'salesDashboard',
      },
      {
        key: 'pipeline',
        label: 'Pipeline',
        Icon: FunnelPlotOutlined,
        // Live weighted-funnel board computed from the Deals tab (salesdeal).
        embed: 'salesPipeline',
        blurb: 'Live weighted funnel from your deals.',
      },
      // Leads / Customers live under Sales now. `embed` renders the
      // existing full-featured pages (ads integrations, imports, etc.) inside
      // the section shell — see EMBED in pages/ModuleScaffold. Old top-level
      // routes /leads /customer still resolve for saved links. Calling now
      // lives only in the dedicated Calling module (/calling) — see
      // pages/Calling.
      { key: 'leads', label: 'Leads', Icon: SolutionOutlined, embed: 'leads' },
      { key: 'customers', label: 'Candidates', Icon: CustomerServiceOutlined, embed: 'customer', dashboard: 'customers' },
      {
        key: 'payments',
        label: 'Payments',
        Icon: WalletOutlined,
        // Razorpay fee collection — payment link + QR + email, then a
        // post-payment KYC form. See pages/Payments + /api/payments.
        embed: 'payments',
        blurb: 'Payment links, money collected, finance & KYC.',
      },
      // Sales 360° (attendance, dialer hours, policy, activity) — the same
      // screen as HRMS › Work & Leave Tracker › Sales 360°, here so all of
      // sales sits under one sidebar tab (user ask 2026-11-17).
      { key: 'team-360', label: 'Team & Attendance', Icon: TeamOutlined, embed: 'sales360', blurb: 'Attendance, policy, prospects, targets and compliance.' },
      {
        key: 'deals',
        label: 'Deals',
        Icon: DollarOutlined,
        entity: 'salesdeal',
        dashboard: 'deals',
        fields: [
          ...grp('Overview', [
            T('title', 'Title', { required: true }),
            T('account', 'Account'),
            SEL('pipeline', 'Pipeline', ['Sales', 'Renewal', 'Upsell'], { table: false }),
            SEL('stage', 'Stage', ['Qualification', 'Needs Analysis', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost']),
            T('owner', 'Owner'),
            SEL('source', 'Source', ['Website', 'Referral', 'Cold Call', 'Event', 'Partner', 'Ads', 'Other'], { table: false }),
          ]),
          ...grp('Contact', [
            T('contactName', 'Contact name', { table: false }),
            EM('contactEmail', 'Contact email'),
            TEL('contactPhone', 'Contact phone'),
          ]),
          ...grp('Value', [
            NUM('amount', 'Amount'),
            SEL('currency', 'Currency', CURRENCY, { table: false }),
            NUM('probability', 'Probability %', { table: false }),
            NUM('expectedRevenue', 'Expected revenue', { table: false }),
            DT('closeDate', 'Close date'),
          ]),
          ...grp('Tracking', [
            T('nextStep', 'Next step', { table: false }),
            T('competitors', 'Competitors', { table: false }),
            SEL('lossReason', 'Loss reason', ['Price', 'Timing', 'Features', 'Competitor', 'No Budget', 'No Decision', 'Other'], { table: false }),
            DT('lastActivityDate', 'Last activity', { table: false }),
            T('tags', 'Tags', { table: false }),
            AREA('description', 'Description'),
          ]),
        ],
      },
      {
        key: 'quotes',
        label: 'Quotes',
        Icon: FileTextOutlined,
        entity: 'salesquote',
        dashboard: 'quotes',
        fields: [
          ...grp('Quote', [
            T('number', 'Quote #', { required: true }),
            T('title', 'Title', { table: false }),
            T('account', 'Account'),
            T('deal', 'Deal', { table: false }),
            SEL('status', 'Status', ['Draft', 'Pending Approval', 'Sent', 'Accepted', 'Rejected', 'Expired']),
            T('owner', 'Owner'),
          ]),
          ...grp('Contact', [
            T('contactName', 'Contact name', { table: false }),
            EM('contactEmail', 'Contact email'),
          ]),
          ...grp('Amounts', [
            SEL('currency', 'Currency', CURRENCY, { table: false }),
            NUM('subtotal', 'Subtotal', { table: false }),
            NUM('discount', 'Discount', { table: false }),
            NUM('taxRate', 'Tax %', { table: false }),
            NUM('total', 'Total'),
            DT('issueDate', 'Issue date', { table: false }),
            DT('validTill', 'Valid till'),
          ]),
          ...grp('Notes', [AREA('terms', 'Terms'), AREA('notes', 'Notes')]),
        ],
      },
      {
        key: 'orders',
        label: 'Orders',
        Icon: ShoppingCartOutlined,
        entity: 'salesorder',
        dashboard: 'orders',
        fields: [
          ...grp('Order', [
            T('number', 'Order #', { required: true }),
            T('account', 'Account'),
            T('quoteRef', 'Quote ref', { table: false }),
            SEL('status', 'Status', ['Draft', 'Confirmed', 'Processing', 'Fulfilled', 'Partially Fulfilled', 'Invoiced', 'Cancelled']),
            T('owner', 'Owner', { table: false }),
          ]),
          ...grp('Amounts', [
            SEL('currency', 'Currency', CURRENCY, { table: false }),
            NUM('subtotal', 'Subtotal', { table: false }),
            NUM('tax', 'Tax', { table: false }),
            NUM('shipping', 'Shipping', { table: false }),
            NUM('total', 'Total'),
            SEL('paymentStatus', 'Payment', ['Unpaid', 'Partial', 'Paid']),
            T('invoiceRef', 'Invoice ref', { table: false }),
          ]),
          ...grp('Dates', [
            DT('orderDate', 'Order date'),
            DT('expectedDelivery', 'Expected delivery', { table: false }),
            DT('deliveredDate', 'Delivered date', { table: false }),
          ]),
          ...grp('Addresses', [AREA('billingAddress', 'Billing address'), AREA('shippingAddress', 'Shipping address'), AREA('notes', 'Notes')]),
        ],
      },
      {
        key: 'products',
        label: 'Products',
        Icon: AppstoreOutlined,
        entity: 'product',
        dashboard: 'products',
        fields: [
          ...grp('Product', [
            T('name', 'Name', { required: true }),
            T('sku', 'SKU'),
            T('category', 'Category'),
            SEL('type', 'Type', ['Service', 'Physical', 'Digital', 'Subscription']),
            SEL('status', 'Status', ['Active', 'Inactive', 'Discontinued']),
          ]),
          ...grp('Pricing', [
            NUM('unitPrice', 'Unit price'),
            NUM('costPrice', 'Cost price', { table: false }),
            SEL('currency', 'Currency', CURRENCY, { table: false }),
            NUM('taxRate', 'Tax %', { table: false }),
            SEL('unit', 'Unit', ['Unit', 'Hour', 'Day', 'Month', 'Year', 'License', 'Seat'], { table: false }),
            SEL('billingCycle', 'Billing cycle', ['One-time', 'Monthly', 'Quarterly', 'Yearly'], { table: false }),
          ]),
          ...grp('Inventory', [
            NUM('stockQty', 'Stock qty', { table: false }),
            NUM('reorderLevel', 'Reorder level', { table: false }),
            T('hsnCode', 'HSN code', { table: false }),
            AREA('description', 'Description'),
          ]),
        ],
      },
    ],
  },

  // ===========================================================================
  {
    key: 'marketing',
    label: 'Marketing',
    module: 'Marketing',
    route: '/marketing',
    Icon: NotificationOutlined,
    blurb: 'Campaigns, email/SMS, automation, segments and attribution.',
    tabs: [
      {
        key: 'dashboard',
        label: 'Dashboard',
        Icon: BarChartOutlined,
        // Combined marketing dashboard — cost / ROI ratios by System +
        // per-source ROI. Team-scoped Lead/Call data + monthly SalesCost.
        embed: 'marketingDashboard',
      },
      {
        key: 'analytics-hub',
        label: 'Analytics Hub',
        Icon: DashboardOutlined,
        // ~60 config-driven sub-dashboards (Online Visibility, Web Analytics,
        // Campaigns, ORM, Global Leads Platform, Social & Content, Blog & DA,
        // Email, WhatsApp, Automation, Affiliate, Influencer, Persona) — each
        // India/USA + B2B/B2C + System filters. Real CRM data where it exists
        // (leads by channel/region, campaigns); manual monthly metrics for the
        // rest, with advance ratios derived from formulas. See MarketingHub.
        embed: 'marketingHub',
      },
      {
        key: 'campaigns',
        label: 'Campaigns',
        Icon: NotificationOutlined,
        entity: 'campaign',
        fields: [
          ...grp('Campaign', [
            T('name', 'Name', { required: true }),
            SEL('type', 'Type', ['Email', 'SMS', 'WhatsApp', 'Social', 'Paid Ads', 'Event', 'Webinar', 'Content', 'SEO']),
            SEL('objective', 'Objective', ['Awareness', 'Lead Gen', 'Nurture', 'Conversion', 'Retention'], { table: false }),
            SEL('status', 'Status', ['Draft', 'Scheduled', 'Active', 'Paused', 'Completed', 'Cancelled']),
            T('owner', 'Owner'),
            T('targetAudience', 'Target audience', { table: false }),
          ]),
          ...grp('Schedule & budget', [
            DT('startDate', 'Start date'),
            DT('endDate', 'End date', { table: false }),
            NUM('budget', 'Budget'),
            NUM('actualSpend', 'Actual spend', { table: false }),
            SEL('currency', 'Currency', CURRENCY, { table: false }),
          ]),
          ...grp('Performance', [
            NUM('expectedLeads', 'Expected leads', { table: false }),
            NUM('leads', 'Leads'),
            NUM('conversions', 'Conversions', { table: false }),
            NUM('revenue', 'Revenue', { table: false }),
          ]),
          ...grp('Tracking', [
            T('utmSource', 'UTM source', { table: false }),
            T('utmMedium', 'UTM medium', { table: false }),
            T('utmCampaign', 'UTM campaign', { table: false }),
            AREA('description', 'Description'),
          ]),
        ],
      },
      {
        key: 'email',
        label: 'Email & SMS',
        Icon: MailOutlined,
        entity: 'emailbroadcast',
        fields: [
          ...grp('Broadcast', [
            T('name', 'Name', { required: true }),
            SEL('channel', 'Channel', ['Email', 'SMS', 'WhatsApp']),
            T('subject', 'Subject', { table: false }),
            T('audience', 'Audience'),
            SEL('status', 'Status', ['Draft', 'Scheduled', 'Sending', 'Sent', 'Paused', 'Failed']),
            BOOL('abTest', 'A/B test'),
          ]),
          ...grp('Sender', [
            T('fromName', 'From name', { table: false }),
            T('fromAddress', 'From address', { table: false }),
            T('templateRef', 'Template ref', { table: false }),
          ]),
          ...grp('Send & results', [
            DT('scheduledAt', 'Scheduled at'),
            DT('sentAt', 'Sent at', { table: false }),
            NUM('recipientCount', 'Recipients', { table: false }),
            NUM('sentCount', 'Sent'),
            NUM('deliveredCount', 'Delivered', { table: false }),
            NUM('openCount', 'Opens', { table: false }),
            NUM('clickCount', 'Clicks', { table: false }),
            NUM('bounceCount', 'Bounces', { table: false }),
            NUM('unsubscribeCount', 'Unsubscribes', { table: false }),
          ]),
          ...grp('Content', [AREA('content', 'Content')]),
        ],
      },
      {
        key: 'automation',
        label: 'Automation',
        Icon: DeploymentUnitOutlined,
        entity: 'journey',
        fields: [
          ...grp('Journey', [
            T('name', 'Name', { required: true }),
            SEL('triggerType', 'Trigger', ['Form Submission', 'Tag Added', 'List Join', 'Field Change', 'Date Based', 'Page Visit', 'Manual']),
            T('triggerDetail', 'Trigger detail', { table: false }),
            SEL('status', 'Status', ['Draft', 'Active', 'Paused', 'Archived']),
            T('goal', 'Goal', { table: false }),
            T('owner', 'Owner', { table: false }),
            NUM('steps', 'Steps', { table: false }),
          ]),
          ...grp('Performance', [
            NUM('enrolled', 'Enrolled'),
            NUM('inProgress', 'In progress', { table: false }),
            NUM('completed', 'Completed'),
            NUM('goalMet', 'Goal met', { table: false }),
            NUM('exitCount', 'Exits', { table: false }),
          ]),
          ...grp('Window', [DT('startDate', 'Start date', { table: false }), DT('endDate', 'End date', { table: false }), AREA('notes', 'Notes')]),
        ],
      },
      {
        key: 'segments',
        label: 'Segments',
        Icon: FilterOutlined,
        entity: 'segment',
        fields: [
          ...grp('Segment', [
            T('name', 'Name', { required: true }),
            SEL('type', 'Type', ['Dynamic', 'Static']),
            SEL('status', 'Status', ['Active', 'Archived']),
            SEL('source', 'Source', ['CRM', 'Import', 'Form', 'Manual', 'Integration'], { table: false }),
            T('owner', 'Owner', { table: false }),
            T('description', 'Description', { table: false }),
          ]),
          ...grp('Size', [
            NUM('contactCount', 'Contacts'),
            NUM('marketableCount', 'Marketable', { table: false }),
            NUM('usedInCount', 'Used in', { table: false }),
            DT('lastRefreshed', 'Last refreshed', { table: false }),
            T('tags', 'Tags', { table: false }),
          ]),
          ...grp('Rules', [AREA('criteria', 'Criteria')]),
        ],
      },
      {
        key: 'analytics',
        label: 'Analytics',
        Icon: BarChartOutlined,
        readOnly: true,
        kpis: ['Sessions', 'Leads', 'MQL to SQL %', 'Attributed Revenue'],
        columns: ['Source', 'Sessions', 'Leads', 'Opportunities', 'Revenue', 'ROI'],
      },
      {
        // Every lead source, the capture form and lead quality in one tab:
        // Overview · All Leads · Sources & Capture (links, embed, QR, ad
        // accounts) · Form Builder — pages/CaptureHub over /api/lead/insights
        // + /api/lead/capture-form. Replaced the separate Lead Management tab.
        key: 'capture-form',
        label: 'Capture Form',
        Icon: FormOutlined,
        embed: 'marketingCaptureForm',
      },
    ],
  },

  // ===========================================================================
  {
    key: 'operations',
    label: 'Operations',
    module: 'Operations',
    route: '/operations',
    Icon: DeploymentUnitOutlined,
    blurb: 'Projects, service delivery, procurement, documents and approvals.',
    tabs: [
      {
        key: 'overview',
        label: 'Overview',
        Icon: DashboardOutlined,
        readOnly: true,
        kpis: ['Active Projects', 'On-time %', 'Open Tasks', 'Overdue'],
        columns: ['Project', 'Owner', 'Progress', 'Due', 'Status'],
      },
      {
        key: 'projects',
        label: 'Projects & Tasks',
        Icon: ProjectOutlined,
        entity: 'opsproject',
        fields: [
          ...grp('Project', [
            T('name', 'Name', { required: true }),
            T('code', 'Code', { table: false }),
            T('client', 'Client'),
            SEL('type', 'Type', ['Implementation', 'Consulting', 'Support', 'Internal', 'Retainer'], { table: false }),
            T('owner', 'Owner'),
            T('team', 'Team', { table: false }),
          ]),
          ...grp('Status', [
            SEL('priority', 'Priority', ['Low', 'Medium', 'High', 'Critical']),
            SEL('status', 'Status', ['Planned', 'In Progress', 'On Hold', 'Blocked', 'Completed', 'Cancelled']),
            SEL('healthStatus', 'Health', ['On Track', 'At Risk', 'Off Track'], { table: false }),
            NUM('progress', 'Progress %'),
          ]),
          ...grp('Dates & effort', [
            DT('startDate', 'Start date', { table: false }),
            DT('dueDate', 'Due date'),
            DT('completedDate', 'Completed date', { table: false }),
            NUM('budget', 'Budget', { table: false }),
            NUM('billedAmount', 'Billed', { table: false }),
            NUM('estimatedHours', 'Est. hours', { table: false }),
            NUM('loggedHours', 'Logged hours', { table: false }),
          ]),
          ...grp('Notes', [AREA('description', 'Description')]),
        ],
      },
      {
        key: 'delivery',
        label: 'Service Delivery',
        Icon: DeploymentUnitOutlined,
        entity: 'opsdelivery',
        fields: [
          ...grp('Engagement', [
            T('engagement', 'Engagement', { required: true }),
            T('client', 'Client'),
            T('service', 'Service', { table: false }),
            SEL('stage', 'Stage', ['Kickoff', 'Discovery', 'Build', 'Review', 'UAT', 'Handover', 'Closed']),
            T('owner', 'Owner'),
          ]),
          ...grp('Status', [
            SEL('status', 'Status', ['In Delivery', 'Awaiting Client', 'Blocked', 'On Hold', 'Delivered']),
            SEL('health', 'Health', ['Green', 'Amber', 'Red']),
            BOOL('signedOff', 'Signed off'),
            NUM('cycleTimeDays', 'Cycle time (days)', { table: false }),
          ]),
          ...grp('Dates', [
            DT('startDate', 'Started', { table: false }),
            DT('eta', 'ETA'),
            DT('deliveredDate', 'Delivered date', { table: false }),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'vendors',
        label: 'Vendors & Procurement',
        Icon: ShopOutlined,
        entity: 'vendor',
        fields: [
          ...grp('Vendor', [
            T('name', 'Name', { required: true }),
            T('code', 'Code', { table: false }),
            SEL('category', 'Category', ['IT & Software', 'Marketing', 'Facilities', 'Professional Services', 'Logistics', 'Other']),
            SEL('status', 'Status', ['Active', 'Inactive', 'On Hold', 'Blacklisted']),
            NUM('rating', 'Rating'),
          ]),
          ...grp('Contact', [
            T('contactPerson', 'Contact person', { table: false }),
            EM('contactEmail', 'Email'),
            TEL('contactPhone', 'Phone'),
            URLF('website', 'Website'),
            AREA('address', 'Address'),
          ]),
          ...grp('Commercial', [
            T('gstin', 'GSTIN', { table: false }),
            SEL('paymentTerms', 'Payment terms', ['Net 15', 'Net 30', 'Net 45', 'Net 60', 'Advance', 'On Delivery'], { table: false }),
            SEL('currency', 'Currency', CURRENCY, { table: false }),
            DT('onboardedDate', 'Onboarded', { table: false }),
            DT('contractEnd', 'Contract end', { table: false }),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'documents',
        label: 'Documents & Contracts',
        Icon: FileProtectOutlined,
        entity: 'opsdocument',
        fields: [
          ...grp('Document', [
            T('title', 'Title', { required: true }),
            SEL('type', 'Type', ['Contract', 'MSA', 'NDA', 'SOW', 'Proposal', 'Invoice', 'Policy', 'Report', 'Other']),
            T('category', 'Category', { table: false }),
            SEL('status', 'Status', ['Draft', 'In Review', 'Pending Signature', 'Signed', 'Active', 'Expired', 'Terminated']),
            SEL('confidentiality', 'Confidentiality', ['Public', 'Internal', 'Confidential', 'Restricted'], { table: false }),
            T('version', 'Version', { table: false }),
          ]),
          ...grp('Linked', [
            SEL('linkedType', 'Linked type', ['Client', 'Vendor', 'Project', 'Employee', 'Deal', 'None'], { table: false }),
            T('linkedTo', 'Linked to'),
            T('owner', 'Owner'),
            URLF('fileUrl', 'File URL'),
          ]),
          ...grp('Dates', [
            DT('effectiveDate', 'Effective date', { table: false }),
            DT('expiryDate', 'Expiry'),
            DT('renewalReminderDate', 'Renewal reminder', { table: false }),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'approvals',
        label: 'Approvals',
        Icon: CheckSquareOutlined,
        entity: 'approval',
        fields: [
          ...grp('Request', [
            T('title', 'Title', { required: true }),
            SEL('type', 'Type', ['Discount', 'Purchase Order', 'Expense', 'Leave', 'Budget', 'Contract', 'Hiring', 'Other']),
            T('requestedBy', 'Requested by'),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            SEL('priority', 'Priority', ['Low', 'Normal', 'High', 'Urgent']),
          ]),
          ...grp('Decision', [
            NUM('amount', 'Amount'),
            SEL('currency', 'Currency', CURRENCY, { table: false }),
            T('currentStage', 'Current stage', { table: false }),
            T('approver', 'Approver', { table: false }),
            SEL('status', 'Status', ['Draft', 'Pending', 'In Review', 'Approved', 'Rejected', 'Withdrawn']),
          ]),
          ...grp('Dates', [
            DT('requestedDate', 'Requested date', { table: false }),
            DT('dueDate', 'Due date', { table: false }),
            DT('decisionDate', 'Decision date', { table: false }),
            AREA('justification', 'Justification'),
            AREA('decisionNote', 'Decision note'),
          ]),
        ],
      },
    ],
  },

  // ===========================================================================
  {
    key: 'project-management',
    label: 'Project Management',
    // admins have the same screens in Operations (projects, delivery, approvals) — one place (2026-12-03)
    hideFor: LMS_ADMINS,
    module: 'Project Management',
    route: '/project-management',
    Icon: ProjectOutlined,
    blurb: 'Delivery projects, tasks, service handovers and approvals.',
    tabs: [
      {
        key: 'overview',
        label: 'Overview',
        Icon: DashboardOutlined,
        readOnly: true,
        note: 'Live counts across every project area. Numbers update as records are added in the other tabs.',
        stats: [
          { label: 'Active Projects', entity: 'opsproject', filter: 'status', equal: 'In Progress' },
          { label: 'Planned Projects', entity: 'opsproject', filter: 'status', equal: 'Planned' },
          { label: 'On Hold', entity: 'opsproject', filter: 'status', equal: 'On Hold' },
          { label: 'Blocked', entity: 'opsproject', filter: 'status', equal: 'Blocked' },
          { label: 'Completed Projects', entity: 'opsproject', filter: 'status', equal: 'Completed' },
          { label: 'Total Projects', entity: 'opsproject' },
          { label: 'Deliveries In Progress', entity: 'opsdelivery', filter: 'status', equal: 'In Delivery' },
          { label: 'Awaiting Client', entity: 'opsdelivery', filter: 'status', equal: 'Awaiting Client' },
          { label: 'Delivered', entity: 'opsdelivery', filter: 'status', equal: 'Delivered' },
          { label: 'Approvals Pending', entity: 'approval', filter: 'status', equal: 'Pending' },
          { label: 'Approvals In Review', entity: 'approval', filter: 'status', equal: 'In Review' },
          { label: 'Approved', entity: 'approval', filter: 'status', equal: 'Approved' },
        ],
      },
      {
        key: 'projects',
        label: 'Projects & Tasks',
        Icon: ProjectOutlined,
        entity: 'opsproject',
        fields: [
          ...grp('Project', [
            T('name', 'Name', { required: true }),
            T('code', 'Code', { table: false }),
            T('client', 'Client'),
            SEL('type', 'Type', ['Implementation', 'Consulting', 'Support', 'Internal', 'Retainer'], { table: false }),
            T('owner', 'Owner'),
            T('team', 'Team', { table: false }),
          ]),
          ...grp('Status', [
            SEL('priority', 'Priority', ['Low', 'Medium', 'High', 'Critical']),
            SEL('status', 'Status', ['Planned', 'In Progress', 'On Hold', 'Blocked', 'Completed', 'Cancelled']),
            SEL('healthStatus', 'Health', ['On Track', 'At Risk', 'Off Track'], { table: false }),
            NUM('progress', 'Progress %'),
          ]),
          ...grp('Dates & effort', [
            DT('startDate', 'Start date', { table: false }),
            DT('dueDate', 'Due date'),
            DT('completedDate', 'Completed date', { table: false }),
            NUM('budget', 'Budget', { table: false }),
            NUM('billedAmount', 'Billed', { table: false }),
            NUM('estimatedHours', 'Est. hours', { table: false }),
            NUM('loggedHours', 'Logged hours', { table: false }),
          ]),
          ...grp('Notes', [AREA('description', 'Description')]),
        ],
      },
      {
        key: 'delivery',
        label: 'Service Delivery',
        Icon: DeploymentUnitOutlined,
        entity: 'opsdelivery',
        fields: [
          ...grp('Engagement', [
            T('engagement', 'Engagement', { required: true }),
            T('client', 'Client'),
            T('service', 'Service', { table: false }),
            SEL('stage', 'Stage', ['Kickoff', 'Discovery', 'Build', 'Review', 'UAT', 'Handover', 'Closed']),
            T('owner', 'Owner'),
          ]),
          ...grp('Status', [
            SEL('status', 'Status', ['In Delivery', 'Awaiting Client', 'Blocked', 'On Hold', 'Delivered']),
            SEL('health', 'Health', ['Green', 'Amber', 'Red']),
            BOOL('signedOff', 'Signed off'),
            NUM('cycleTimeDays', 'Cycle time (days)', { table: false }),
          ]),
          ...grp('Dates', [
            DT('startDate', 'Started', { table: false }),
            DT('eta', 'ETA'),
            DT('deliveredDate', 'Delivered date', { table: false }),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'approvals',
        label: 'Approvals',
        Icon: CheckSquareOutlined,
        entity: 'approval',
        fields: [
          ...grp('Request', [
            T('title', 'Title', { required: true }),
            SEL('type', 'Type', ['Discount', 'Purchase Order', 'Expense', 'Leave', 'Budget', 'Contract', 'Hiring', 'Other']),
            T('requestedBy', 'Requested by'),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            SEL('priority', 'Priority', ['Low', 'Normal', 'High', 'Urgent']),
          ]),
          ...grp('Decision', [
            NUM('amount', 'Amount'),
            SEL('currency', 'Currency', CURRENCY, { table: false }),
            T('currentStage', 'Current stage', { table: false }),
            T('approver', 'Approver', { table: false }),
            SEL('status', 'Status', ['Draft', 'Pending', 'In Review', 'Approved', 'Rejected', 'Withdrawn']),
          ]),
          ...grp('Dates', [
            DT('requestedDate', 'Requested date', { table: false }),
            DT('dueDate', 'Due date', { table: false }),
            DT('decisionDate', 'Decision date', { table: false }),
            AREA('justification', 'Justification'),
            AREA('decisionNote', 'Decision note'),
          ]),
        ],
      },
    ],
  },

  // ===========================================================================
  {
    key: 'lms',
    label: 'LMS',
    module: 'LMS',
    route: '/lms',
    Icon: ReadOutlined,
    blurb: 'Internships, batches, candidates, live classes, attendance and certificates.',
    tabs: [
      {
        key: 'overview',
        label: 'Overview',
        Icon: DashboardOutlined,
        // Analytics shell (Interns / Students lens) — progress, attendance,
        // completion. Was a static placeholder before.
        dashboard: 'interns',
      },
      {
        key: 'courses',
        label: 'Internships',
        Icon: ReadOutlined,
        entity: 'course',
        fields: [
          ...grp('Internship', [
            T('title', 'Title', { required: true }),
            // Self-generated from the title (e.g. AI101) — never shown as an input.
            T('code', 'Code', { table: false, hidden: true }),
            SEL('category', 'Category', ['Aptitude', 'Technical', 'Communication', 'Interview Prep', 'Domain', 'Soft Skills', 'Certification']),
            SEL('level', 'Level', ['Beginner', 'Intermediate', 'Advanced'], { table: false }),
            SEL('mode', 'Mode', ['Self-paced', 'Cohort', 'Live', 'Blended'], { table: false }),
            SEL('language', 'Language', ['English', 'Hindi', 'Bilingual'], { table: false }),
            SEL('status', 'Status', ['Draft', 'Published', 'Archived']),
            T('instructor', 'Project Manager'),
          ]),
          ...grp('Structure', [
            NUM('durationHours', 'Duration (months)'),
            // Not manually entered — the real module/lesson counts come from
            // the curriculum built in Course Builder, rating and enrolment
            // are computed from real activity, not typed in at creation.
            NUM('modules', 'Modules', { table: false, hidden: true }),
            NUM('lessons', 'Lessons', { table: false, hidden: true }),
            NUM('rating', 'Rating', { table: false, hidden: true }),
            NUM('enrolledCount', 'Enrolled', { table: false, hidden: true }),
            DT('publishedDate', 'Published date', { table: false }),
          ]),
          ...grp('Pricing', [
            NUM('price', 'Price'),
            NUM('discountPrice', 'Discount price', { table: false }),
            SEL('currency', 'Currency', CURRENCY, { table: false }),
          ]),
          ...grp('Details', [
            URLF('thumbnailUrl', 'Thumbnail URL'),
            T('prerequisites', 'Prerequisites', { table: false }),
            AREA('outcomes', 'Outcomes'),
            AREA('description', 'Description'),
          ]),
        ],
      },
      {
        key: 'batches',
        label: 'Batches',
        hideFor: ['Support'], // in Support Manager › one tab per data
        // owner side: the Support Manager board on the same data is a sub-tab here, not a second menu item (2026-12-03)
        combo: [{ key: 'list', label: 'Batches', self: true }, { key: 'scheduler', label: 'Class scheduler', embed: 'lmsSm_classes', roles: LMS_ADMINS_SUPPORT }],
        Icon: TeamOutlined,
        entity: 'batch',
        fields: [
          ...grp('Batch', [
            // Still self-generates (Program + Project Manager + Start date)
            // when left blank — see Batch.js's pre('validate') hook — but is
            // now a real input so a batch can be named by hand too. Locked
            // once created: every other model that references a batch
            // (Student.batch, LmsBatchRoom.batchName, session.batchName,
            // recurrence.js, …) matches it by this exact string, so renaming
            // an existing batch here would silently orphan all of them.
            T('name', 'Batch Name', {
              placeholder: 'Leave blank to auto-generate from Program + Project Manager',
              lockOnEdit: true,
              // Cascades the new name to every record that matches a batch by
              // this exact string (Student, recordings, live classes, …) —
              // see backend/src/services/lms/batchRename.js.
              renamePath: (id) => `lms/batches/${id}/rename`,
            }),
            // Self-generated from the course (e.g. AI101) — never shown as an input.
            T('code', 'Code', { table: false, hidden: true }),
            REF('course', 'Program', 'course', {
              refLabel: 'title',
              refFilter: (c) => c.status !== 'Archived',
              refDisplay: (c) => `${c.code ? c.code + ' — ' : ''}${c.title}`,
            }),
            SEL('mode', 'Mode', ['Online', 'Offline', 'Hybrid'], { table: false }),
            // Must be an exact Teacher account name — the Teacher Dashboard
            // and Live Classes matching (backend/src/services/lms/
            // liveClassService.js: resolveRole/ensureBatchRoom) look up a
            // batch's live classes by comparing this string to the
            // logged-in teacher's name, so a free-typed value that doesn't
            // match exactly (a typo, extra space, different casing that
            // still reads the same) silently means that teacher never sees
            // the batch. A dropdown of real Teacher accounts removes that
            // whole class of mismatch.
            REF('trainer', 'Project Manager', 'admin', {
              refLabel: 'name',
              refFilter: (a) => a.role === 'Teacher',
              refDisplay: (a) => `${a.name}${a.email ? ' — ' + a.email : ''}`,
              multiple: true,
              hint: 'Pick every project manager account this batch belongs to — each one’s dashboard shows exactly this batch.',
            }),
            // Every Support account — the Batches tab's own equivalent of
            // Project Manager, but for Support rather than Teacher logins.
            REF('coordinator', 'Account Manager', 'admin', {
              table: false,
              refLabel: 'name',
              refFilter: (a) => a.role === 'Support',
              refDisplay: (a) => `${a.name}${a.email ? ' — ' + a.email : ''}`,
            }),
            // Every new batch opens straight for enrollment; it then
            // auto-advances to Running/Completed on its own as Start/End
            // date arrive (backend services/lms/batchLifecycle.js) — this is
            // just the visible starting point, still editable/overridable.
            SEL('status', 'Status', ['Planned', 'Open for Enrollment', 'Running', 'Completed', 'Cancelled'], { default: 'Open for Enrollment' }),
          ]),
          ...grp('Schedule', [
            DT('startDate', 'Start'),
            DT('endDate', 'End', {
              table: false,
              // Suggests Start + the selected Program's duration (in months)
              // the moment either one changes — a plain suggestion, not
              // read-only: only fires on a Program/Start edit, so typing an
              // End date by hand afterward isn't immediately overwritten by
              // some unrelated field change elsewhere in the form.
              compute: (values, refRows, changed) => {
                if (!changed || (!('startDate' in changed) && !('course' in changed))) return undefined;
                if (!dayjs.isDayjs(values.startDate) || !values.startDate.isValid()) return undefined;
                const courseRef = refRows && refRows.course;
                const rows = (courseRef && courseRef.rows) || [];
                const course = rows.find((c) => c[courseRef.labelKey] === values.course);
                const months = course && Number(course.durationHours) > 0 ? Number(course.durationHours) : null;
                if (!months) return undefined;
                return values.startDate.add(months, 'month');
              },
            }),
            T('classDays', 'Class days', { table: false }),      // e.g. Mon,Wed,Fri
            TIME('classTime', 'Start time', { table: false }),   // e.g. 10:00 (field key unchanged)
            TIME('endTime', 'End time', {
              table: false, // e.g. 11:00
              // Auto-fills the moment Start time is set, as Start + whatever's
              // currently in Class duration (min) (90 by default) — a
              // suggestion, not read-only: only fires on a Start-time edit, so
              // typing an End time by hand afterward isn't fought by some
              // unrelated field change elsewhere in the form.
              compute: (values, refRows, changed) => {
                if (!changed || !('classTime' in changed)) return undefined;
                if (!dayjs.isDayjs(values.classTime) || !values.classTime.isValid()) return undefined;
                const durMin = Number(values.classDurationMin) > 0 ? Number(values.classDurationMin) : 90;
                return values.classTime.add(durMin, 'minute');
              },
            }),
            NUM('classDurationMin', 'Class duration (min)', {
              table: false,
              default: 90,
              // Read-only once both times are set — Start/End time decide it.
              compute: (values) => {
                const start = dayjs.isDayjs(values.classTime) && values.classTime.isValid() ? values.classTime.hour() * 60 + values.classTime.minute() : null;
                const end = dayjs.isDayjs(values.endTime) && values.endTime.isValid() ? values.endTime.hour() * 60 + values.endTime.minute() : null;
                if (start == null || end == null || end <= start) return undefined; // leave as manually entered
                return end - start;
              },
            }),
            T('schedule', 'Schedule (free text)', { table: false }),
            T('venue', 'Venue', { table: false }),
            // No manual meeting link — on save, the system auto-creates the
            // live-class schedule (one session per class day) with a unique
            // BigBlueButton room each. See the Live Classes tab +
            // backend services/lms/liveClassService.js + recurrence.js.
          ]),
          ...grp('Seats', [
            NUM('seats', 'Seats'),
            NUM('enrolled', 'Enrolled'),
            NUM('waitlist', 'Waitlist', { table: false }),
            NUM('completionRate', 'Completion %', { table: false }),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'students',
        label: 'Candidates',
        hideFor: ['Support'], // in Support Manager › one tab per data
        // owner side: the Support Manager board on the same data is a sub-tab here, not a second menu item (2026-12-03)
        combo: [{ key: 'list', label: 'All candidates', self: true }, { key: 'status', label: 'Status & import', embed: 'lmsSm_learners', roles: LMS_ADMINS_SUPPORT }],
        Icon: UserOutlined,
        entity: 'student',
        fields: [
          ...grp('Candidate', [
            T('name', 'Name', { required: true }),
            // Required — this is also the email a real login account gets
            // auto-provisioned to (OTP-based, no password) on create.
            EM('email', 'Email', { required: true }),
            TEL('phone', 'Phone', { required: true }), // a candidate needs name + email + phone (2026-12-18)
            TEL('altPhone', 'Alt phone'),
            T('city', 'City', { table: false }),
            T('enrollmentId', 'Enrollment ID', {
              table: false,
              placeholder: 'Auto-generated if left blank',
              hint: 'Leave blank to auto-generate (e.g. AI101) from the internship.',
            }),
          ]),
          ...grp('Enrollment', [
            REF('course', 'Internship', 'course', {
              refLabel: 'title',
              refFilter: (c) => c.status !== 'Archived',
              refDisplay: (c) => `${c.code ? c.code + ' — ' : ''}${c.title}`,
            }),
            REF('batch', 'Batch', 'batch', {
              refLabel: 'name',
              refFilter: (b) => ['Planned', 'Open for Enrollment', 'Running'].includes(b.status),
              refDisplay: (b) => `${b.name}${b.course ? ' — ' + b.course : ''}`,
              hint: 'Only running or upcoming batches are listed.',
            }),
            DT('enrolledOn', 'Enrolled on', { table: false }),
            SEL('status', 'Status', ['Active', 'On Hold', 'Completed', 'Dropped', 'Deferred', 'Suspended', 'Withdrawn', 'Archived']),
            SEL('source', 'Source', ['Website', 'Referral', 'Walk-in', 'Ads', 'Counselor', 'Partner'], { table: false }),
            T('counselor', 'Counselor', { table: false }),
          ]),
          // Not manually entered — these track real activity (attendance,
          // quiz scores, course completion) elsewhere in the LMS, so the
          // create/edit form no longer asks for them.
          ...grp('Progress', [
            NUM('progress', 'Progress %', { hidden: true }),
            NUM('attendancePct', 'Attendance %', { table: false, hidden: true }),
            NUM('avgScore', 'Avg score', { table: false, hidden: true }),
          ]),
          ...grp('Fees', [
            NUM('feeTotal', 'Internship fee (before GST)', { table: false }),
            NUM('feeGrandTotal', 'Total (incl. 18% GST)', {
              table: false,
              hint: 'Internship fee × 1.18 — GST is fixed at 18%.',
              compute: (values) => {
                const base = Number(values.feeTotal);
                return Number.isFinite(base) && base >= 0 ? Math.round(base * 1.18 * 100) / 100 : undefined;
              },
            }),
            NUM('feePaid', 'Fee paid', { table: false }),
            NUM('feeDue', 'Balance due', {
              table: false,
              hint: 'Total (incl. GST) − Fee paid.',
              compute: (values) => {
                const total = Number(values.feeGrandTotal);
                const paid = Number(values.feePaid) || 0;
                return Number.isFinite(total) ? Math.max(0, Math.round((total - paid) * 100) / 100) : undefined;
              },
            }),
            SEL('feeStatus', 'Fee status', ['Paid', 'Partial', 'Unpaid', 'Waived']),
          ]),
          ...grp('Guardian', [
            T('guardianName', 'Guardian name', { table: false }),
            TEL('guardianPhone', 'Guardian phone'),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'classes',
        label: 'Live Classes',
        hideFor: ['Support'], // in Support Manager › one tab per data
        Icon: VideoCameraOutlined,
        // Auto-generated per batch/course. Cards show course, batch, teacher,
        // date/time, lifecycle status (Scheduled/Upcoming/Live/Ended/Recording)
        // + role-aware Start/Join/End/Watch buttons — the meeting URL is never
        // exposed. See pages/Lms/LiveClasses + /api/lms/live-classes.
        embed: 'lmsLiveClasses',
      },
      {
        key: 'calendar',
        label: 'Calendar',
        hideFor: ['Support'], // in Support Manager › one tab per data
        Icon: CalendarOutlined,
        // Month grid of the same auto-generated sessions as Live Classes —
        // every batch's Start/End time + Class days (recurrence.js) already
        // saves its full schedule here automatically, nothing to configure.
        embed: 'lmsCalendar',
      },
      {
        key: 'recordings',
        label: 'Recordings',
        hideFor: ['Support'], // in Support Manager › one tab per data
        // owner side: the Support Manager board on the same data is a sub-tab here, not a second menu item (2026-12-03)
        combo: [{ key: 'library', label: 'Recordings', self: true }, { key: 'recovery', label: 'Recovery & rename', embed: 'lmsSm_recordings', roles: LMS_ADMINS_SUPPORT }],
        Icon: VideoCameraOutlined,
        // Role-scoped: student -> own enrolled courses; teacher -> own classes;
        // admin -> all + manage. See pages/Lms/Recordings + /api/lms/recordings.
        embed: 'lmsRecordings',
      },
      {
        key: 'attendance',
        label: 'Attendance',
        hideFor: ['Support'], // in Support Manager › one tab per data
        // owner side: the Support Manager board on the same data is a sub-tab here, not a second menu item (2026-12-03)
        combo: [{ key: 'dashboard', label: 'Attendance', self: true }, { key: 'escalations', label: 'Corrections & escalations', embed: 'lmsSm_attendance', roles: LMS_ADMINS_SUPPORT }],
        Icon: CheckSquareOutlined,
        // Auto-captured from join/leave events. Admin/teacher -> dashboard
        // (KPIs, filters, table, export). Student -> own attendance only.
        // See pages/Lms/Attendance + /api/lms/{admin,teacher,student}/attendance.
        embed: 'lmsAttendance',
      },
      {
        key: 'announcements',
        label: 'Announcements',
        Icon: SoundOutlined,
        // Broadcast to a course, a batch, or everyone — sending is
        // manager-only (Admin/Super Admin/Support); Teacher/Student only see
        // what's been sent. Previously only reachable from the dedicated
        // Teacher/Student panel (LmsPanelApp) — same class of gap Study
        // Material had before its own embed was added below.
        // See pages/Lms/Announcements + /api/lms/announcements, /api/lms/my/announcements.
        embed: 'lmsAnnouncements',
      },
      {
        key: 'policies',
        label: 'Policies',
        Icon: FileProtectOutlined,
        // Policy & Acknowledgement Centre (spec §12) — admin uploads/versions/
        // publishes policies; publishing auto-creates a pending acknowledgement
        // per applicable student + notifies + auto-reminds until signed.
        // See pages/Lms/Policies + /api/lms/policies, /api/lms/my/policies.
        // One tab (2026-11-24): the policy text here + Admin & Ops' Policy
        // centre (publish → review → approval → re-accept tracking).
        combo: [
          { key: 'policies', label: 'Policies', embed: 'lmsPolicies' },
          { key: 'publish', label: 'Publish & track', embed: 'lmsAo_policies', roles: LMS_ADMINS_SUPPORT },
        ],
      },
      {
        key: 'eligibility',
        label: 'Eligibility',
        Icon: SafetyCertificateOutlined,
        // Eligibility / Placement Readiness Engine (spec §4) — admin-configurable
        // per-course criteria + weights + threshold, computed live per student.
        // See pages/Lms/Eligibility + /api/lms/courses/:id/eligibility-rule,
        // /api/lms/eligibility/course/:id/report, /api/lms/my/eligibility.
        embed: 'lmsEligibility',
      },
      {
        key: 'projects',
        label: 'Projects', // ONE tab for every project screen (2026-12-14): assigning, documents, allocation, requests, automations as inner tabs
        Icon: ProjectOutlined,
        // Project Management Module (spec §10) — individual learner workspace,
        // mentor review/revision cycle, GitHub+deployment URLs, rubric scoring.
        // Confidentiality enforced server-side (owner student + mentor + admin
        // only). See pages/Lms/Projects + /api/lms/projects, /api/lms/my/projects.
        embed: 'lmsProjects',
      },
      {
        key: 'assignments',
        label: 'Assignments',
        Icon: FileTextOutlined,
        // Create, collect and evaluate — Admin/Super Admin/Support/Teacher can
        // all create assignments against any batch (assignments.js's create()
        // already allows a manager to pick any batch, not just ones they
        // train). Previously only reachable from the dedicated Teacher/Student
        // panel (LmsPanelApp) — same class of gap Study Material had before
        // its own embed was added below.
        // See pages/Lms/Assignments + /api/lms/assignments, /api/lms/my/assignments.
        embed: 'lmsAssignments',
      },
      {
        key: 'study-material',
        label: 'Study Material',
        Icon: FolderOpenOutlined,
        // Teacher-uploaded files/links, scoped to a batch. Previously only
        // reachable from the dedicated Teacher/Student panel (LmsPanelApp) —
        // Admin/Support had no way to see or manage it from the CRM side at
        // all. See pages/Lms/StudyMaterial + /api/lms/materials.
        embed: 'lmsStudyMaterial',
      },
      {
        key: 'feedback',
        label: 'Feedback Centre',
        Icon: CommentOutlined,
        // Weekly learner feedback — response rates, non-respondents +
        // reminders, low scores, serious concerns (management only). See
        // pages/Lms/Feedback/FeedbackCentre + /api/lms/feedback/admin/*.
        embed: 'lmsFeedbackCentre',
      },
      {
        key: 'learner-360',
        label: 'Learner 360',
        Icon: ProfileOutlined,
        // Spec §16 Learner 360 report — attendance+curriculum+assessments+
        // project+acknowledgements+eligibility+certificate, one row per
        // student, CSV/XLSX export. See pages/Lms/Learner360.
        // One Learner 360 entry (LMS testing report #11): the batch report, one
        // learner's full 360° and the scoring board were three places.
        combo: [
          { key: 'batch', label: 'Batch report', embed: 'lmsLearner360' },
          { key: 'learner', label: 'One learner', embed: 'lmsGr_lookup' },
          { key: 'scoring', label: '360° & Scoring', embed: 'lmsGr_scoring' },
        ],
      },
      {
        key: 'assessment-dashboard',
        label: 'Assessment',
        Icon: RocketOutlined,
        // Ported 1:1 from the reference project's own candidate landing page
        // ("Welcome, {name}" + the full assessment grid). Same component used
        // on the Teacher/Student sidebars (pages/Lms/AssessmentDashboard) —
        // an unlocked card renders its TestIntro variant in place.
        // One tab (2026-11-24): Test Attempts, Question Bank and Admin & Ops'
        // Assessment rules are its sub-tabs (their own URLs still open).
        combo: [
          { key: 'tests', label: 'Assessments', embed: 'lmsAssessmentDashboard' },
          { key: 'attempts', label: 'Test attempts', embed: 'lmsAttemptsAdmin' },
          { key: 'deadlines', label: 'Deadlines', embed: 'lmsAssessDeadlines', roles: LMS_ADMINS_SUPPORT },
          { key: 'bank', label: 'Question bank', embed: 'lmsQuestionBank' },
          { key: 'rules', label: 'Rules', embed: 'lmsAo_rules', roles: LMS_ADMINS_SUPPORT },
        ],
      },
      {
        key: 'curriculum',
        label: 'Curriculum Tracker',
        Icon: ScheduleOutlined,
        // Batch/track filter, per-unit session delivery status, backed by
        // /api/lms/assessments/admin/curriculum/sessions. See pages/Lms/Curriculum.
        embed: 'lmsCurriculum',
      },
      {
        key: 'attempts',
        label: 'Test Attempts',
        hideInNav: true, // inside LMS › Assessment
        Icon: AuditOutlined,
        // Stat tiles, filters, CSV export, per-topic breakdown, backed by
        // /api/lms/assessments/admin/{summary,attempts}. See pages/Lms/AttemptsAdmin.
        embed: 'lmsAttemptsAdmin',
      },
      {
        key: 'question-bank',
        label: 'Question Bank',
        hideInNav: true, // inside LMS › Assessment
        Icon: DatabaseOutlined,
        // Upload JSON questions into a test, check + import, retire.
        // See pages/Lms/QuestionBank (Admin / Support / Teacher).
        embed: 'lmsQuestionBank',
      },
      {
        key: 'certificates',
        label: 'Certificates',
        hideFor: ['Support'], // in Support Manager › one tab per data
        // owner side: the Support Manager board on the same data is a sub-tab here, not a second menu item (2026-12-03)
        combo: [{ key: 'roster', label: 'Roster, rules & send', self: true }, { key: 'issue', label: 'Approve & issue', embed: 'lmsSm_certificates', roles: LMS_ADMINS_SUPPORT }],
        Icon: TrophyOutlined,
        // One tab for certificates: the Certificate Center page (rules, run,
        // issue, history, external certificates) with the raw records below
        // for edit / revoke. Was two menu items on the same data.
        embed: 'lmsCertificates',
        entity: 'certificate',
        fields: [
          ...grp('Certificate', [
            T('student', 'Candidate', { required: true }),
            T('course', 'Internship'),
            T('batch', 'Batch', { table: false }),
            T('certificateId', 'Certificate ID'),
            T('title', 'Title', { table: false }),
            SEL('type', 'Type', ['Completion', 'Participation', 'Merit', 'Achievement'], { table: false }),
            SEL('status', 'Status', ['Draft', 'Issued', 'Sent', 'Revoked']),
          ]),
          ...grp('Result & dates', [
            T('grade', 'Grade', { table: false }),
            NUM('score', 'Score', { table: false }),
            DT('issuedOn', 'Issued on'),
            DT('validUntil', 'Valid until', { table: false }),
            URLF('verificationUrl', 'Verification URL'),
            T('issuedBy', 'Issued by', { table: false }),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
    ],
  },

  // ===========================================================================
  // Design canvas page 6 (A1–A11), one sub-tab per board in the board's own
  // sidebar order. Same LMS permission it had as an LMS tab. See
  // pages/Lms/AdminOps + /api/lms/admin/ops/*; System health is the same
  // component as before (pages/Lms/SystemHealth).
  {
    key: 'admin-ops',
    roles: LMS_ADMINS_SUPPORT, // Admin & Ops boards — management + Support (LMS testing report 2026-11-26)
    label: 'Admin & Ops',
    module: 'LMS',
    route: '/admin-ops',
    Icon: AuditOutlined,
    blurb: 'Exception approvals, KPIs, reports, automation, audit, evidence, rules, finance, roles, policies and system health.',
    tabs: [
      { key: 'approvals', label: 'Ops approvals', Icon: CheckSquareOutlined, embed: 'lmsAo_approvals' },
      { key: 'kpis', label: 'Management KPIs', Icon: BarChartOutlined, embed: 'lmsAo_kpis' },
      { key: 'reports', label: 'Reports & exports', Icon: FileTextOutlined, embed: 'lmsAo_reports' },
      { key: 'automation', label: 'Automation', Icon: DeploymentUnitOutlined, embed: 'lmsAo_automation' },
      { key: 'security', label: 'Security & audit', Icon: SafetyCertificateOutlined, embed: 'lmsAo_security' },
      { key: 'evidence', label: 'Evidence repository', Icon: FolderOpenOutlined, embed: 'lmsAo_evidence' },
      { key: 'rules', label: 'Assessment rules', Icon: ExperimentOutlined, embed: 'lmsAo_rules', hideInNav: true }, // inside LMS › Assessment
      { key: 'finance', label: 'Finance & payments', Icon: WalletOutlined, embed: 'lmsAo_finance' },
      { key: 'roles', label: 'Roles & permissions', Icon: TeamOutlined, embed: 'lmsAo_roles', roles: LMS_ADMINS },
      { key: 'policies', label: 'Policy centre', Icon: FileProtectOutlined, embed: 'lmsAo_policies', hideInNav: true }, // inside LMS › Policies
      { key: 'health', label: 'System health', Icon: HeartOutlined, embed: 'lmsAo_health', roles: LMS_ADMINS },
      // PDF 2026-12-05 #17 — AI assistant on/off, limits, token usage
      { key: 'ai-assistant', label: 'AI assistant', Icon: DeploymentUnitOutlined, embed: 'lmsAiAdmin', roles: LMS_ADMINS },
    ],
  },

  // ===========================================================================
  // Support Manager (design canvas page 5, S1–S9): the Support role's own
  // section, one screen per board in the board's sidebar order.
  {
    key: 'support-mgr',
    roles: LMS_ADMINS_SUPPORT, // Support Manager boards (2F extension desk, 3D inactive outreach)
    label: 'Support Manager',
    module: 'LMS',
    route: '/support-mgr',
    Icon: CustomerServiceOutlined,
    blurb: 'Today, attendance & escalations, tickets with SLA, communications, certificates, learners, batches & classes, recordings and feedback.',
    tabs: [
      { key: 'dashboard', label: 'Support dashboard', Icon: DashboardOutlined, embed: 'lmsSm_dashboard' },
      // One tab per kind of data (user ask 2026-11-24, Support had each twice):
      // the support board and the LMS screen on the same data are sub-tabs of
      // one tab. `combo` items: { embed } or { ref: '<section>/<tab>' }.
      {
        key: 'tickets',
        label: 'Tickets',
        Icon: CustomerServiceOutlined,
        comboAction: 'supportRequest', // Support only: raise a ticket to owner / Super Admin / Admin (2026-12-04)
        combo: [
          // one list of every ticket (the old 'All tickets' pill showed the same tickets again — removed 2026-12-03)
          { key: 'queue', label: 'Tickets', embed: 'lmsSm_tickets' },
          { key: 'escalations', label: 'Staff escalations', embed: 'lmsSm_escalations' },
        ],
      },
      // Computer Basic Test for newly onboarded learners (IXAI-COMP-03, design
      // canvas Xde5Q4sNVZPvyX71uEGiEi, 2026-12-09): results + practical checklist, setup + question bank
      {
        key: 'cbt',
        label: 'Computer Basic Test',
        Icon: LaptopOutlined,
        combo: [
          { key: 'results', label: 'CBT results', embed: 'lmsCbt_results' },
          { key: 'setup', label: 'Setup & questions', embed: 'lmsCbt_setup' },
        ],
      },
      // learner-wise practice tracker report + coding practice exercises (LMS gaps PDF 2026-12-13 #07)
      {
        key: 'practice',
        label: 'Practice tracker',
        Icon: LaptopOutlined,
        combo: [
          { key: 'report', label: 'Practice report', embed: 'lmsPractice_report' },
          { key: 'exercises', label: 'Coding exercises', embed: 'lmsPractice_exercises' },
        ],
      },
      {
        key: 'attendance',
        label: 'Attendance',
        dupOf: 'attendance', // same data as LMS › attendance — hidden for whoever sees that tab (owner side, 2026-12-03)
        Icon: CheckSquareOutlined,
        combo: [
          { key: 'escalations', label: 'Corrections & escalations', embed: 'lmsSm_attendance' },
          { key: 'dashboard', label: 'Attendance dashboard', ref: 'lms/attendance' },
        ],
      },
      { key: 'comms', label: 'Communications', Icon: MailOutlined, embed: 'lmsSm_comms' },
      {
        key: 'certificates',
        label: 'Certificates',
        dupOf: 'certificates', // same data as LMS › certificates — hidden for whoever sees that tab (owner side, 2026-12-03)
        Icon: TrophyOutlined,
        combo: [
          { key: 'issue', label: 'Approve & issue', embed: 'lmsSm_certificates' },
          { key: 'roster', label: 'Roster, rules & send', ref: 'lms/certificates' },
        ],
      },
      {
        key: 'learners',
        label: 'Learners',
        dupOf: 'students', // same data as LMS › students — hidden for whoever sees that tab (owner side, 2026-12-03)
        Icon: TeamOutlined,
        combo: [
          { key: 'status', label: 'Status & import', embed: 'lmsSm_learners' },
          { key: 'candidates', label: 'Candidates', ref: 'lms/students' },
        ],
      },
      {
        key: 'classes',
        label: 'Batches & scheduler',
        dupOf: 'batches', // same data as LMS › batches — hidden for whoever sees that tab (owner side, 2026-12-03)
        Icon: CalendarOutlined,
        combo: [
          { key: 'scheduler', label: 'Scheduler', embed: 'lmsSm_classes' },
          { key: 'batches', label: 'Batches', ref: 'lms/batches' },
        ],
      },
      // their own sidebar entries — Support found them too deep inside
      // "Batches & classes" (LMS testing report #12, #13)
      { key: 'live-classes', label: 'Live classes', Icon: VideoCameraOutlined, embed: 'lmsLiveClasses', dupOf: 'classes' },
      { key: 'calendar', label: 'Calendar', Icon: CalendarOutlined, embed: 'lmsCalendar', dupOf: 'calendar' },
      {
        key: 'recordings',
        label: 'Recordings',
        dupOf: 'recordings', // same data as LMS › recordings — hidden for whoever sees that tab (owner side, 2026-12-03)
        Icon: VideoCameraOutlined,
        combo: [
          { key: 'library', label: 'Recordings', ref: 'lms/recordings' },
          { key: 'recovery', label: 'Recovery & rename', embed: 'lmsSm_recordings' },
        ],
      },
      // Feedback centre: same screen as LMS › Feedback Centre — kept there only (2026-11-24)
      // LMS Additional Requirements (Figma 2F / 3D / 1B visibility: support sees every 360° read-only)
      { key: 'extension-desk', label: 'Extension desk', Icon: ClockCircleOutlined, embed: 'lmsGr_extensionDesk' },
      { key: 'inactive', label: 'Inactive learners', Icon: AlertOutlined, embed: 'lmsGr_inactive' },
      // PDF 2026-12-05 #21 — weekly active study hours, low-hours list, target
      { key: 'study-hours', label: 'Study hours', Icon: FieldTimeOutlined, embed: 'lmsSm_studyhours' },
      // Learner 360° lookup: same screen as Learner Growth › Learner 360° (it is read-only for Support itself)
    ],
  },

  // ===========================================================================
  // Learner Growth (LMS Additional Requirements, Figma yKjb2ncoVnPG9Eqql6zwhI —
  // admin views 1B, 2A–2E, 2G, 3E). Same LMS permission as the other LMS sections.
  {
    key: 'learner-growth',
    roles: LMS_ADMINS_SUPPORT, // 1B scoring, 3E rules: Admin, Support read-only
    label: 'Learner Growth',
    module: 'LMS',
    route: '/learner-growth',
    Icon: AimOutlined,
    blurb: 'Learner 360° scoring & leaderboard, project allocation with deadline timers, and engagement rules.',
    tabs: [
      { key: 'scoring', label: '360° & Scoring', Icon: AimOutlined, embed: 'lmsGr_scoring', hideInNav: true }, // inside LMS › Learner 360
      { key: 'learner-360', label: 'Learner 360° · one learner', Icon: ProfileOutlined, embed: 'lmsGr_lookup', hideInNav: true }, // inside LMS › Learner 360
      // the three project screens now sit inside LMS › Projects (2026-12-14); old links still open them
      { key: 'projects', label: 'Project allocation (briefs & timers)', Icon: ProjectOutlined, embed: 'lmsGr_projects', roles: LMS_ADMINS_SUPPORT, hideInNav: true },
      // PDF 2026-12-05 #14 — learner project requests + eligibility rules
      { key: 'project-requests', label: 'Project requests', Icon: ProjectOutlined, embed: 'lmsGr_projectRequests', roles: LMS_ADMINS_SUPPORT, hideInNav: true },
      { key: 'automations', label: 'Project automations', Icon: ApartmentOutlined, embed: 'lmsGr_flow', roles: LMS_ADMINS_SUPPORT, hideInNav: true },
      { key: 'engagement', label: 'Engagement rules', Icon: ControlOutlined, embed: 'lmsGr_rules' },
    ],
  },

  // ===========================================================================
  {
    key: 'hr',
    label: 'HRMS',
    module: 'HRMS',
    route: '/hr',
    Icon: IdcardOutlined,
    blurb: 'People, hiring, attendance, leave, payroll and performance.',
    tabs: hr360Tabs([
      {
        key: 'overview',
        label: 'Overview',
        Icon: DashboardOutlined,
        readOnly: true,
        note: 'Live counts across every HR area. Numbers update as records are added in the other tabs.',
        stats: [
          { label: 'Active Employees', entity: 'employee', filter: 'status', equal: 'Active' },
          { label: 'Total Employees', entity: 'employee' },
          { label: 'On Notice Period', entity: 'employee', filter: 'status', equal: 'Notice Period' },
          { label: 'Candidates in Pipeline', entity: 'candidate' },
          { label: 'Offers Out', entity: 'candidate', filter: 'stage', equal: 'Offer' },
          { label: 'Onboarding In Progress', entity: 'hronboarding', filter: 'status', equal: 'In Progress' },
          { label: 'Pending Leave', entity: 'leaverequest', filter: 'status', equal: 'Pending' },
          { label: 'Timesheets to Approve', entity: 'timesheet', filter: 'status', equal: 'Submitted' },
          { label: 'Expenses Submitted', entity: 'expenseclaim', filter: 'status', equal: 'Submitted' },
          { label: 'Loans Repaying', entity: 'loanadvance', filter: 'status', equal: 'Repaying' },
          { label: 'Payslips Paid', entity: 'payslip', filter: 'status', equal: 'Paid' },
          { label: 'Appraisals In Progress', entity: 'appraisal', filter: 'status', equal: 'Manager Review' },
          { label: 'Trainings Running', entity: 'trainingprogram', filter: 'status', equal: 'Running' },
          { label: 'Assets Assigned', entity: 'hrasset', filter: 'status', equal: 'Assigned' },
          { label: 'Assets In Stock', entity: 'hrasset', filter: 'status', equal: 'In Stock' },
          { label: 'Documents Pending', entity: 'hrdocument', filter: 'status', equal: 'Pending' },
          { label: 'Open HR Tickets', entity: 'hrticket', filter: 'status', equal: 'Open' },
          { label: 'Published Announcements', entity: 'announcement', filter: 'status', equal: 'Published' },
          { label: 'Recognitions Awarded', entity: 'recognition', filter: 'status', equal: 'Awarded' },
          { label: 'Exits In Progress', entity: 'exitrecord', filter: 'status', equal: 'Notice Period' },
        ],
      },
      // Live login / breaks / leave approvals (pages/WorkTracker, /api/workday/admin).
      { key: 'work-tracker', label: 'Work & Leave Tracker', Icon: FieldTimeOutlined, embed: 'workTracker' },
      // College Student Assessment & Hiring Portal admin (pages/HireAssessment/admin, /api/hire).
      { key: 'assessment-hiring', label: 'Assessment & Hiring', Icon: AuditOutlined, embed: 'hireAssessment' },
      {
        key: 'users',
        label: 'Users',
        // admins manage every user in User Management (same list) — one place (2026-12-03)
        hideFor: LMS_ADMINS,
        Icon: UserAddOutlined,
        embed: 'hrmsUsers',
        note: 'Create and manage login accounts for every role. Only owner, Super Admin and Admin can add a new user — everyone else with access here can view and filter by role.',
      },
      {
        key: 'employees',
        label: 'Employees',
        Icon: IdcardOutlined,
        entity: 'employee',
        fields: [
          ...grp('Identity', [
            T('name', 'Name', { required: true }),
            T('employeeId', 'Employee ID'),
            EM('email', 'Work email'),
            TEL('phone', 'Phone'),
            EM('personalEmail', 'Personal email'),
            SEL('gender', 'Gender', ['Male', 'Female', 'Other', 'Prefer not to say'], { table: false }),
            DT('dateOfBirth', 'Date of birth', { table: false }),
          ]),
          ...grp('Job', [
            SEL('department', 'Department', DEPARTMENTS),
            T('designation', 'Designation'),
            T('reportingManager', 'Reporting manager', { table: false }),
            SEL('employmentType', 'Type', ['Permanent', 'Contract', 'Probation', 'Intern', 'Consultant']),
            SEL('workLocation', 'Work location', ['Office', 'Remote', 'Hybrid'], { table: false }),
            DT('dateOfJoining', 'Joined'),
            SEL('status', 'Status', ['Active', 'On Leave', 'Notice Period', 'Suspended', 'Resigned', 'Terminated']),
          ]),
          ...grp('Payroll', [
            NUM('ctc', 'CTC', { table: false }),
            SEL('currency', 'Currency', CURRENCY, { table: false }),
            T('bankAccount', 'Bank account', { table: false }),
            T('pan', 'PAN', { table: false }),
            T('uan', 'UAN', { table: false }),
          ]),
          ...grp('Other', [
            T('emergencyContactName', 'Emergency contact', { table: false }),
            TEL('emergencyContactPhone', 'Emergency phone'),
            T('skills', 'Skills', { table: false }),
            AREA('address', 'Address'),
          ]),
        ],
      },
      {
        key: 'recruitment',
        label: 'Recruitment',
        Icon: UsergroupAddOutlined,
        entity: 'candidate',
        fields: [
          ...grp('Candidate', [
            T('name', 'Name', { required: true }),
            EM('email', 'Email'),
            TEL('phone', 'Phone'),
            T('role', 'Role'),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            T('location', 'Location', { table: false }),
          ]),
          ...grp('Pipeline', [
            SEL('stage', 'Stage', ['Applied', 'Screening', 'Shortlisted', 'Interview', 'Assessment', 'Offer', 'Hired', 'Rejected', 'On Hold', 'Withdrawn']),
            SEL('source', 'Source', ['Job Portal', 'Referral', 'LinkedIn', 'Career Page', 'Agency', 'Walk-in', 'Campus'], { table: false }),
            T('recruiter', 'Recruiter'),
            NUM('rating', 'Rating', { table: false }),
            DT('appliedOn', 'Applied on'),
            DT('interviewDate', 'Interview date', { table: false }),
          ]),
          ...grp('Current & expected', [
            T('currentCompany', 'Current company', { table: false }),
            NUM('currentCtc', 'Current CTC', { table: false }),
            NUM('expectedCtc', 'Expected CTC', { table: false }),
            NUM('noticePeriodDays', 'Notice (days)', { table: false }),
            NUM('experienceYears', 'Experience (yrs)', { table: false }),
            URLF('resumeUrl', 'Resume URL'),
            AREA('feedback', 'Feedback'),
          ]),
        ],
      },
      {
        key: 'attendance',
        label: 'Attendance',
        Icon: ClockCircleOutlined,
        entity: 'hrattendance',
        fields: [
          ...grp('Record', [
            T('employee', 'Employee', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            DT('date', 'Date'),
            SEL('shift', 'Shift', ['General', 'Morning', 'Evening', 'Night', 'Flexible'], { table: false }),
            SEL('status', 'Status', ['Present', 'Absent', 'Half Day', 'Work From Home', 'On Leave', 'Holiday', 'Weekend']),
          ]),
          ...grp('Timing', [
            T('clockIn', 'Clock in'),
            T('clockOut', 'Clock out'),
            NUM('workedHours', 'Worked hours'),
            NUM('overtimeHours', 'Overtime hours', { table: false }),
            NUM('lateByMin', 'Late by (min)', { table: false }),
            T('location', 'Location', { table: false }),
            BOOL('regularized', 'Regularized'),
            T('remarks', 'Remarks', { table: false }),
          ]),
        ],
      },
      {
        key: 'leave',
        label: 'Leave',
        Icon: CalendarOutlined,
        entity: 'leaverequest',
        fields: [
          ...grp('Request', [
            T('employee', 'Employee', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            SEL('leaveType', 'Type', ['Casual', 'Sick', 'Earned', 'Unpaid', 'Comp Off', 'Maternity', 'Paternity', 'Bereavement']),
            SEL('status', 'Status', ['Pending', 'Approved', 'Rejected', 'Cancelled', 'Withdrawn']),
          ]),
          ...grp('Duration', [
            DT('fromDate', 'From'),
            DT('toDate', 'To'),
            NUM('days', 'Days'),
            BOOL('halfDay', 'Half day'),
            AREA('reason', 'Reason'),
          ]),
          ...grp('Handling', [
            T('approver', 'Approver', { table: false }),
            DT('appliedOn', 'Applied on', { table: false }),
            DT('decisionDate', 'Decision date', { table: false }),
            TEL('contactDuringLeave', 'Contact during leave'),
            T('handoverTo', 'Handover to', { table: false }),
            T('decisionNote', 'Decision note', { table: false }),
          ]),
        ],
      },
      {
        key: 'payroll',
        label: 'Payroll',
        Icon: DollarOutlined,
        entity: 'payslip',
        fields: [
          ...grp('Payslip', [
            T('employee', 'Employee', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            T('payPeriod', 'Pay period'),
            DT('payDate', 'Pay date'),
            SEL('status', 'Status', ['Draft', 'Processed', 'Paid', 'On Hold']),
            SEL('paymentMode', 'Payment mode', ['Bank Transfer', 'Cheque', 'Cash', 'UPI'], { table: false }),
          ]),
          ...grp('Earnings', [
            SEL('currency', 'Currency', CURRENCY, { table: false }),
            NUM('ctc', 'CTC', { table: false }),
            NUM('basic', 'Basic', { table: false }),
            NUM('hra', 'HRA', { table: false }),
            NUM('allowances', 'Allowances', { table: false }),
            NUM('grossEarnings', 'Gross earnings', { table: false }),
          ]),
          ...grp('Deductions', [
            NUM('pf', 'PF', { table: false }),
            NUM('esi', 'ESI', { table: false }),
            NUM('tds', 'TDS', { table: false }),
            NUM('otherDeductions', 'Other deductions', { table: false }),
            NUM('totalDeductions', 'Total deductions', { table: false }),
          ]),
          ...grp('Net', [
            NUM('netPay', 'Net pay'),
            NUM('paidDays', 'Paid days', { table: false }),
            NUM('lopDays', 'LOP days', { table: false }),
            T('notes', 'Notes', { table: false }),
          ]),
        ],
      },
      {
        key: 'performance',
        label: 'Performance',
        Icon: TrophyOutlined,
        entity: 'appraisal',
        fields: [
          ...grp('Cycle', [
            T('employee', 'Employee', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            T('cycle', 'Cycle'),
            DT('reviewPeriodStart', 'Period start', { table: false }),
            DT('reviewPeriodEnd', 'Period end', { table: false }),
            T('manager', 'Manager'),
            T('reviewer', 'Reviewer', { table: false }),
          ]),
          ...grp('Ratings', [
            NUM('selfRating', 'Self rating', { table: false }),
            NUM('managerRating', 'Manager rating', { table: false }),
            NUM('finalRating', 'Final rating'),
            SEL('ratingLabel', 'Rating label', ['Outstanding', 'Exceeds Expectations', 'Meets Expectations', 'Needs Improvement', 'Unsatisfactory'], { table: false }),
            SEL('status', 'Status', ['Not Started', 'Self Review', 'Manager Review', 'Calibration', 'Completed', 'Acknowledged']),
          ]),
          ...grp('Outcome', [
            BOOL('promotionRecommended', 'Promotion recommended'),
            NUM('incrementPct', 'Increment %', { table: false }),
            AREA('goals', 'Goals'),
            AREA('strengths', 'Strengths'),
            AREA('improvements', 'Improvements'),
            AREA('managerComments', 'Manager comments'),
          ]),
        ],
      },
      {
        key: 'onboarding',
        label: 'Onboarding',
        Icon: SolutionOutlined,
        entity: 'hronboarding',
        fields: [
          ...grp('Joiner', [
            T('employee', 'Employee', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS),
            T('designation', 'Designation', { table: false }),
            T('manager', 'Manager'),
            T('buddy', 'Buddy', { table: false }),
          ]),
          ...grp('Progress', [
            DT('joiningDate', 'Joining date'),
            DT('dueDate', 'Due date', { table: false }),
            SEL('status', 'Status', ['Not Started', 'In Progress', 'Completed', 'Delayed']),
            NUM('progress', 'Progress %'),
          ]),
          ...grp('Checklist', [
            BOOL('docsCollected', 'Docs collected'),
            BOOL('itSetupDone', 'IT setup done'),
            BOOL('assetsIssued', 'Assets issued'),
            BOOL('accessGranted', 'Access granted'),
            BOOL('inductionDone', 'Induction done'),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'timesheets',
        label: 'Timesheets',
        Icon: FieldTimeOutlined,
        entity: 'timesheet',
        fields: [
          ...grp('Entry', [
            T('employee', 'Employee', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            T('project', 'Project'),
            T('task', 'Task', { table: false }),
          ]),
          ...grp('Time', [
            DT('date', 'Date'),
            T('weekOf', 'Week of', { table: false }),
            NUM('hours', 'Hours'),
            BOOL('billable', 'Billable'),
            SEL('status', 'Status', ['Draft', 'Submitted', 'Approved', 'Rejected']),
            T('approver', 'Approver', { table: false }),
            AREA('description', 'Description'),
          ]),
        ],
      },
      {
        key: 'shifts',
        label: 'Shifts & Roster',
        Icon: ScheduleOutlined,
        entity: 'shiftroster',
        fields: [
          ...grp('Assignment', [
            T('employee', 'Employee', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            SEL('shiftName', 'Shift', ['General', 'Morning', 'Evening', 'Night', 'Split']),
            T('location', 'Location', { table: false }),
            SEL('status', 'Status', ['Scheduled', 'Active', 'Swapped', 'Cancelled']),
          ]),
          ...grp('Timing', [
            T('startTime', 'Start time'),
            T('endTime', 'End time'),
            T('weekOff', 'Week off', { table: false }),
            DT('fromDate', 'From', { table: false }),
            DT('toDate', 'To', { table: false }),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'holidays',
        label: 'Holidays',
        Icon: CoffeeOutlined,
        entity: 'holiday',
        fields: [
          ...grp('Holiday', [
            T('name', 'Name', { required: true }),
            DT('date', 'Date'),
            SEL('type', 'Type', ['National', 'Regional', 'Restricted', 'Company']),
            T('day', 'Day', { table: false }),
            NUM('year', 'Year'),
            BOOL('optional', 'Optional'),
          ]),
          ...grp('Scope', [
            T('applicableLocations', 'Applicable locations'),
            AREA('description', 'Description'),
          ]),
        ],
      },
      {
        key: 'expenses',
        label: 'Expenses & Claims',
        Icon: WalletOutlined,
        entity: 'expenseclaim',
        fields: [
          ...grp('Claim', [
            T('employee', 'Employee', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            SEL('category', 'Category', ['Travel', 'Food', 'Accommodation', 'Fuel', 'Office Supplies', 'Client Entertainment', 'Training', 'Other']),
            T('title', 'Title'),
          ]),
          ...grp('Amount', [
            NUM('amount', 'Amount'),
            SEL('currency', 'Currency', CURRENCY, { table: false }),
            DT('expenseDate', 'Expense date', { table: false }),
            DT('claimDate', 'Claim date'),
            SEL('status', 'Status', ['Draft', 'Submitted', 'Approved', 'Rejected', 'Reimbursed']),
          ]),
          ...grp('Settlement', [
            T('approver', 'Approver', { table: false }),
            DT('paymentDate', 'Payment date', { table: false }),
            URLF('receiptUrl', 'Receipt URL'),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'loans',
        label: 'Loans & Advances',
        Icon: BankOutlined,
        entity: 'loanadvance',
        fields: [
          ...grp('Request', [
            T('employee', 'Employee', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            SEL('type', 'Type', ['Salary Advance', 'Personal Loan', 'Emergency Loan', 'Travel Advance']),
            SEL('status', 'Status', ['Requested', 'Approved', 'Disbursed', 'Repaying', 'Closed', 'Rejected']),
          ]),
          ...grp('Amount', [
            NUM('amount', 'Amount'),
            SEL('currency', 'Currency', CURRENCY, { table: false }),
            NUM('tenureMonths', 'Tenure (months)', { table: false }),
            NUM('emi', 'EMI', { table: false }),
            NUM('outstanding', 'Outstanding'),
          ]),
          ...grp('Processing', [
            DT('requestDate', 'Request date', { table: false }),
            T('approver', 'Approver', { table: false }),
            DT('disbursedDate', 'Disbursed date', { table: false }),
            AREA('reason', 'Reason'),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'training',
        label: 'Training & Development',
        Icon: BookOutlined,
        entity: 'trainingprogram',
        fields: [
          ...grp('Program', [
            T('title', 'Title', { required: true }),
            SEL('category', 'Category', ['Onboarding', 'Compliance', 'Technical', 'Leadership', 'Soft Skills', 'Product', 'Safety']),
            SEL('mode', 'Mode', ['Online', 'Classroom', 'Workshop', 'Self-paced', 'External'], { table: false }),
            T('trainer', 'Trainer'),
            T('audience', 'Audience', { table: false }),
            SEL('status', 'Status', ['Planned', 'Open', 'Running', 'Completed', 'Cancelled']),
            BOOL('mandatory', 'Mandatory'),
          ]),
          ...grp('Schedule', [
            DT('startDate', 'Start date'),
            DT('endDate', 'End date', { table: false }),
            NUM('durationHours', 'Duration (hrs)', { table: false }),
            NUM('cost', 'Cost', { table: false }),
          ]),
          ...grp('Participation', [
            NUM('seats', 'Seats', { table: false }),
            NUM('enrolled', 'Enrolled'),
            NUM('completed', 'Completed', { table: false }),
            NUM('completionRate', 'Completion %', { table: false }),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'assets',
        label: 'Assets',
        Icon: LaptopOutlined,
        entity: 'hrasset',
        fields: [
          ...grp('Asset', [
            T('assetTag', 'Asset tag', { required: true }),
            SEL('category', 'Category', ['Laptop', 'Desktop', 'Monitor', 'Phone', 'SIM', 'Access Card', 'Headset', 'Furniture', 'Software License', 'Other']),
            T('model', 'Model'),
            T('serialNumber', 'Serial number', { table: false }),
            SEL('status', 'Status', ['In Stock', 'Assigned', 'In Repair', 'Retired', 'Lost']),
            SEL('condition', 'Condition', ['New', 'Good', 'Fair', 'Damaged', 'Retired'], { table: false }),
          ]),
          ...grp('Assignment', [
            T('assignedTo', 'Assigned to'),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            DT('issueDate', 'Issue date'),
            DT('returnDate', 'Return date', { table: false }),
            NUM('value', 'Value', { table: false }),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'documents',
        label: 'Documents',
        Icon: FolderOpenOutlined,
        entity: 'hrdocument',
        fields: [
          ...grp('Document', [
            T('employee', 'Employee', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('docType', 'Type', ['Offer Letter', 'Appointment Letter', 'Contract', 'ID Proof', 'Address Proof', 'PAN', 'Aadhaar', 'Educational', 'Experience', 'Relieving Letter', 'Payslip', 'Other']),
            T('title', 'Title', { table: false }),
            SEL('status', 'Status', ['Pending', 'Received', 'Verified', 'Rejected', 'Expired']),
            BOOL('confidential', 'Confidential'),
          ]),
          ...grp('Details', [
            URLF('fileUrl', 'File URL'),
            DT('issueDate', 'Issue date', { table: false }),
            DT('expiryDate', 'Expiry date', { table: false }),
            T('uploadedBy', 'Uploaded by', { table: false }),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
      {
        key: 'helpdesk',
        label: 'HR Helpdesk',
        Icon: CustomerServiceOutlined,
        entity: 'hrticket',
        fields: [
          ...grp('Ticket', [
            T('raisedBy', 'Raised by', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            SEL('category', 'Category', ['Payroll', 'Leave', 'Attendance', 'Benefits', 'IT Access', 'Facilities', 'Grievance', 'Policy', 'Other']),
            T('subject', 'Subject'),
            SEL('priority', 'Priority', ['Low', 'Normal', 'High', 'Urgent']),
            SEL('status', 'Status', ['Open', 'In Progress', 'On Hold', 'Resolved', 'Closed']),
          ]),
          ...grp('Handling', [
            T('assignedTo', 'Assigned to'),
            DT('raisedOn', 'Raised on', { table: false }),
            DT('resolvedOn', 'Resolved on', { table: false }),
            AREA('description', 'Description'),
            AREA('resolution', 'Resolution'),
          ]),
        ],
      },
      {
        key: 'announcements',
        label: 'Announcements',
        Icon: SoundOutlined,
        entity: 'announcement',
        fields: [
          ...grp('Announcement', [
            T('title', 'Title', { required: true }),
            SEL('category', 'Category', ['General', 'Policy', 'Event', 'Holiday', 'Payroll', 'Benefits', 'Emergency', 'Celebration']),
            T('audience', 'Audience'),
            T('publishedBy', 'Published by', { table: false }),
            SEL('status', 'Status', ['Draft', 'Scheduled', 'Published', 'Archived']),
          ]),
          ...grp('Publishing', [
            DT('publishDate', 'Publish date'),
            DT('expiryDate', 'Expiry date', { table: false }),
            BOOL('pinned', 'Pinned'),
            BOOL('acknowledgementRequired', 'Acknowledgement required'),
            NUM('readCount', 'Read count', { table: false }),
          ]),
          ...grp('Content', [AREA('body', 'Body')]),
        ],
      },
      {
        key: 'recognition',
        label: 'Recognition',
        Icon: GiftOutlined,
        entity: 'recognition',
        fields: [
          ...grp('Award', [
            T('employee', 'Employee', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            SEL('awardType', 'Award type', ['Employee of the Month', 'Spot Award', 'Team Award', 'Long Service', 'Values Champion', 'Peer Recognition']),
            T('givenBy', 'Given by'),
          ]),
          ...grp('Details', [
            DT('date', 'Date'),
            NUM('points', 'Points'),
            SEL('status', 'Status', ['Nominated', 'Approved', 'Awarded', 'Rejected']),
            SEL('visibility', 'Visibility', ['Public', 'Team', 'Private'], { table: false }),
            AREA('reason', 'Reason'),
          ]),
        ],
      },
      {
        key: 'exit',
        label: 'Exit & Offboarding',
        Icon: LogoutOutlined,
        entity: 'exitrecord',
        fields: [
          ...grp('Exit', [
            T('employee', 'Employee', { required: true }),
            T('employeeId', 'Employee ID', { table: false }),
            SEL('department', 'Department', DEPARTMENTS, { table: false }),
            T('designation', 'Designation', { table: false }),
            SEL('exitType', 'Exit type', ['Resignation', 'Termination', 'Retirement', 'End of Contract', 'Absconding']),
            SEL('reason', 'Reason', ['Better Opportunity', 'Compensation', 'Relocation', 'Personal', 'Higher Studies', 'Work Environment', 'Performance', 'Other'], { table: false }),
          ]),
          ...grp('Timeline', [
            DT('resignationDate', 'Resignation date', { table: false }),
            DT('lastWorkingDay', 'Last working day'),
            NUM('noticePeriodServedDays', 'Notice served (days)', { table: false }),
            SEL('status', 'Status', ['Initiated', 'Notice Period', 'Clearance Pending', 'Exit Interview', 'FnF Pending', 'Completed']),
          ]),
          ...grp('Clearance', [
            BOOL('clearanceIT', 'IT cleared'),
            BOOL('clearanceFinance', 'Finance cleared'),
            BOOL('clearanceHR', 'HR cleared'),
            BOOL('clearanceManager', 'Manager cleared'),
            BOOL('exitInterviewDone', 'Exit interview done'),
          ]),
          ...grp('Settlement', [
            NUM('fnfAmount', 'FnF amount', { table: false }),
            DT('fnfSettledDate', 'FnF settled date', { table: false }),
            BOOL('rehireEligible', 'Rehire eligible'),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
    ]),
  },

  // ===========================================================================
  {
    key: 'messenger',
    label: 'Messenger',
    module: 'Messenger',
    route: '/messenger',
    Icon: CommentOutlined,
    blurb: 'Team chat plus shared WhatsApp, SMS and email inboxes.',
    tabs: [
      { key: 'chat', label: 'Team Chat', Icon: CommentOutlined, embed: 'teamChat' },
      // Real WhatsApp (DeroPo) — pages/WhatsApp. Shown only to users an admin
      // has given WhatsApp access (NavigationContainer + the page re-check).
      { key: 'whatsapp', label: 'WhatsApp', Icon: WhatsAppOutlined, embed: 'whatsapp' },
      {
        key: 'sms',
        label: 'SMS',
        Icon: MobileOutlined,
        entity: 'messengerconversation',
        fixedFilter: { field: 'channel', value: 'SMS' },
        fields: messengerConversationFields('Number'),
      },
      // Email centre — every email the system sends (who / when / how many),
      // editable templates and admin-made scheduled emails: pages/EmailCenter
      // + /api/email-center (admin only).
      { key: 'email', label: 'Email', Icon: MailOutlined, embed: 'emailCenter' },
      {
        key: 'broadcasts',
        label: 'Broadcasts',
        Icon: NotificationOutlined,
        entity: 'messengerbroadcast',
        fields: [
          ...grp('Broadcast', [
            T('name', 'Name', { required: true }),
            SEL('channel', 'Channel', ['WhatsApp', 'SMS', 'Email']),
            T('templateRef', 'Template ref', { table: false }),
            T('audience', 'Audience'),
            SEL('status', 'Status', ['Draft', 'Scheduled', 'Sending', 'Sent', 'Paused', 'Failed', 'Cancelled']),
            T('owner', 'Owner', { table: false }),
          ]),
          ...grp('Send', [
            DT('scheduledAt', 'Scheduled at'),
            DT('sentAt', 'Sent at', { table: false }),
            NUM('recipientCount', 'Recipients', { table: false }),
            NUM('throttlePerMin', 'Throttle / min', { table: false }),
          ]),
          ...grp('Results', [
            NUM('sentCount', 'Sent'),
            NUM('deliveredCount', 'Delivered', { table: false }),
            NUM('readCount', 'Read', { table: false }),
            NUM('replyCount', 'Replies', { table: false }),
            NUM('failedCount', 'Failed', { table: false }),
          ]),
          ...grp('Message', [AREA('message', 'Message'), T('notes', 'Notes', { table: false })]),
        ],
      },
      {
        key: 'contacts',
        label: 'Contacts',
        Icon: ContactsOutlined,
        entity: 'messengercontact',
        fields: [
          ...grp('Contact', [
            T('name', 'Name', { required: true }),
            TEL('phone', 'Phone'),
            EM('email', 'Email'),
            T('company', 'Company', { table: false }),
            SEL('lifecycleStage', 'Lifecycle', ['Lead', 'Prospect', 'Customer', 'Churned'], { table: false }),
            T('owner', 'Owner', { table: false }),
            T('tags', 'Tags', { table: false }),
          ]),
          ...grp('Consent', [
            BOOL('whatsappOptIn', 'WhatsApp opt-in'),
            BOOL('smsOptIn', 'SMS opt-in'),
            BOOL('emailOptIn', 'Email opt-in'),
            SEL('consent', 'Consent', ['Opted-in', 'Opted-out', 'Pending', 'Unknown']),
            DT('consentDate', 'Consent date', { table: false }),
          ]),
          ...grp('Activity', [
            SEL('source', 'Source', ['Manual', 'Import', 'Web Form', 'CRM Sync', 'Inbound Message'], { table: false }),
            DT('lastContactedAt', 'Last contacted'),
            SEL('lastChannel', 'Last channel', ['WhatsApp', 'SMS', 'Email', 'Call'], { table: false }),
            AREA('notes', 'Notes'),
          ]),
        ],
      },
    ],
  },
];

function messengerConversationFields(handleLabel) {
  return [
    ...grp('Conversation', [
      T('contact', 'Contact', { required: true }),
      T('handle', handleLabel),
      T('subject', 'Subject', { table: false }),
      SEL('status', 'Status', ['Open', 'Pending', 'Snoozed', 'Resolved', 'Closed']),
      SEL('priority', 'Priority', ['Low', 'Normal', 'High', 'Urgent']),
    ]),
    ...grp('Assignment', [
      T('assignedTo', 'Assigned to'),
      T('team', 'Team', { table: false }),
      T('tags', 'Tags', { table: false }),
    ]),
    ...grp('Activity', [
      AREA('lastMessage', 'Last message'),
      DT('lastMessageAt', 'Last message at'),
      SEL('lastDirection', 'Last direction', ['Inbound', 'Outbound'], { table: false }),
      NUM('unreadCount', 'Unread', { table: false }),
      NUM('messageCount', 'Messages', { table: false }),
      NUM('firstResponseMin', 'First response (min)', { table: false }),
      BOOL('withinWindow', 'Within 24h window'),
      AREA('notes', 'Notes'),
    ]),
  ];
}

// A tab may itself be a pure grouping node (no embed/entity/dashboard of its
// own, e.g. "Quizzes & Exams") whose `children` are the real, routable
// leaves — nested to any depth, same shape as the Teacher/Student sidebar.
function flattenTabRoutes(tabs, prefix = '') {
  return tabs.flatMap((tab) =>
    tab.children ? flattenTabRoutes(tab.children, `${prefix}${tab.key}/`) : [{ segment: `${prefix}${tab.key}`, tab }]
  );
}

// One route per leaf sub-tab: /<section>/<tab> or /<section>/<group>/<tab>
// for a nested one. Consumed by router/routes.jsx, which also adds a
// /<section> -> first-tab redirect.
// Tabs every CRM user may open even without their section's permission —
// Team Chat is for everyone. WhatsApp has its own access (admin › WhatsApp ›
// Access), not the Messenger permission. The rest of Messenger (SMS, Email,
// Broadcasts) still needs the Messenger permission.
export const OPEN_TABS = { messenger: ['chat', 'whatsapp'] };
export const isOpenTab = (sectionKey, tabKey) => (OPEN_TABS[sectionKey] || []).includes(tabKey);

export const FEATURE_ROUTES = FEATURE_SECTIONS.flatMap((section) =>
  flattenTabRoutes(section.tabs).map(({ segment, tab }) => ({
    path: `${section.route}/${segment}`,
    section,
    tab,
  }))
);

// Resolve a section from a route path like '/hr' or '/hr/employees'.
export function findSection(pathname) {
  const seg = '/' + String(pathname || '').replace(/^\//, '').split('/')[0];
  return FEATURE_SECTIONS.find((s) => s.route === seg) || null;
}

function findTabByParts(tabs, parts) {
  if (!parts.length) return null;
  const [key, ...rest] = parts;
  const tab = tabs.find((t) => t.key === key);
  if (!tab) return null;
  return tab.children ? findTabByParts(tab.children, rest) : tab;
}

// Resolve { section, tab } from a full path like '/hr/employees' or the
// nested '/<section>/<group>/<tab>'.
export function findFeatureTab(pathname) {
  const parts = String(pathname || '').replace(/^\//, '').split('/');
  const section = FEATURE_SECTIONS.find((s) => s.route === '/' + parts[0]);
  if (!section) return null;
  const tab = findTabByParts(section.tabs, parts.slice(1)) || section.tabs[0];
  return { section, tab };
}
