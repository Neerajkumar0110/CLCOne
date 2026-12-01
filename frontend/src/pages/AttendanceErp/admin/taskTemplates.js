// Ready-made tasks for Task Manager › Assign task › "Start from a template"
// (2026-12-01). Generated from the task CSVs written for the user.
// Each one fills the title, details, panel, time, priority, sheet type and the
// sheet's rows; the admin only picks the employee and the due date.
const TASK_TEMPLATES = [
  {
    "id": "portal-test",
    "name": "Test the Employee Portal (24 checks)",
    "title": "Test the Employee Portal – every feature, one by one",
    "panel": "Employee Portal",
    "timeMin": 240,
    "priority": "High",
    "sheet": "testing",
    "desc": "Test every part of the Employee Portal (/employee) one by one and fill the sheet: one row per check.\nFor each row write what you did (Steps), what should happen (Expected), what really happened (Actual), then set Result: Pass / Fail / Blocked.\nAreas: login & day start, header chips + Today's schedule, Active/Inactive (5 min idle), auto tea break + lunch, Logout only after 8 h, My Attendance timeline + history, Apply/Cancel leave, Calendar, notification bell, Profile photo + details, My Tasks + sheet (rows, columns, image/link, CSV), Submit, and phone view.\nFor every Fail: add a screenshot link in Notes and the exact time it happened.\nDo not test with real leave days – cancel any test leave after checking.\nSubmit the sheet to Owner when all rows are filled.",
    "rows": [
      {
        "case": "Login starts the day",
        "steps": "Log in at /employee/login with your email + OTP",
        "expected": "Portal opens on Dashboard; header shows Active and today's work starts counting"
      },
      {
        "case": "Header chips",
        "steps": "Look at the header: date, shift, next break, status chip",
        "expected": "Shift 10:00–20:30, next break time, status Active; clicking a chip opens Today's schedule"
      },
      {
        "case": "Today's schedule",
        "steps": "Click the status chip",
        "expected": "Modal shows breaks + lunch with times and Done / Next / On it now; worked + remaining hours are right"
      },
      {
        "case": "Inactive after 5 min",
        "steps": "Do not touch keyboard or mouse for 6 minutes",
        "expected": "Status turns Inactive; work time stops; an entry appears in the timeline"
      },
      {
        "case": "Back to active",
        "steps": "Move the mouse after being inactive",
        "expected": "Status goes back to Active within a few seconds; work time continues"
      },
      {
        "case": "Auto tea break",
        "steps": "Stay logged in at the tea-break time (12:00)",
        "expected": "Break starts on its own; dashboard shows the break card and end time; work time stops"
      },
      {
        "case": "Auto lunch",
        "steps": "Stay logged in at 14:00",
        "expected": "Lunch starts on its own for 60 min, then you are Active again"
      },
      {
        "case": "No logout before 8h",
        "steps": "Look for a Logout button before 8 hours of work",
        "expected": "No Logout in the header; schedule says how much work is left"
      },
      {
        "case": "Logout after 8h",
        "steps": "After 8 hours of work, open the header / schedule",
        "expected": "Logout button appears; clicking it asks to confirm and ends the day"
      },
      {
        "case": "Timeline",
        "steps": "Open My Attendance › today",
        "expected": "Coloured timeline shows Active / Inactive / Break / Lunch / Offline with correct times"
      },
      {
        "case": "Attendance history",
        "steps": "Open My Attendance, switch Daily / Weekly / Monthly",
        "expected": "Days, hours and status (Present / Short / Half Day) are shown correctly"
      },
      {
        "case": "Apply leave",
        "steps": "Apply leave › pick type, dates, reason › Submit",
        "expected": "Request saved as Pending; shows in My Leaves; leave balance shown"
      },
      {
        "case": "Cancel leave",
        "steps": "My Leaves › cancel a Pending leave",
        "expected": "Status changes to Cancelled; balance unchanged"
      },
      {
        "case": "Leave calendar",
        "steps": "Open Calendar",
        "expected": "Holidays, your leaves and weekly off show on the right days"
      },
      {
        "case": "Notifications bell",
        "steps": "Click the bell in the header",
        "expected": "Only HRMS notifications with count; Mark as read lowers the count; Mark all read clears it"
      },
      {
        "case": "Profile photo",
        "steps": "Profile › camera icon › upload a photo",
        "expected": "Photo shows in the header and profile right away"
      },
      {
        "case": "Profile details",
        "steps": "Open Profile",
        "expected": "Employee code (CLC-xxxx), department, role, email and phone are correct"
      },
      {
        "case": "My Tasks list",
        "steps": "Open My Tasks",
        "expected": "Tasks given to you show with panel, time, due date, priority and status"
      },
      {
        "case": "Open sheet",
        "steps": "Click Open sheet on a task",
        "expected": "Sheet opens in a new tab with title bar, ribbon, A/B/C columns and row numbers"
      },
      {
        "case": "Edit the sheet",
        "steps": "Add a row, add a column, rename a column, change a column to Image and paste an image URL",
        "expected": "All changes stay after refreshing the tab; image thumbnail opens big on click"
      },
      {
        "case": "Import / export CSV",
        "steps": "Import a CSV, then Export CSV",
        "expected": "Rows come in under matching columns; the exported file has the same data"
      },
      {
        "case": "Submit task",
        "steps": "Submit › choose Owner / Super Admin › add a note › Submit",
        "expected": "Sheet locks; task shows Submitted · waiting for review"
      },
      {
        "case": "Sent back",
        "steps": "Admin sends the task back with a note",
        "expected": "Orange note shows on the task and sheet; button says Submit again; sheet can be edited"
      },
      {
        "case": "Phone / small screen",
        "steps": "Open the portal on a phone",
        "expected": "Menu opens from the burger; nothing is cut off; no sideways scrolling"
      }
    ]
  },
  {
    "id": "portal-ui",
    "name": "Fix the Employee Portal UI (20 items)",
    "title": "Fix the Employee Portal UI design – page by page",
    "panel": "Employee Portal",
    "timeMin": 480,
    "priority": "Medium",
    "sheet": "work",
    "desc": "Go through every page of the Employee Portal (/employee) and make the design clean and consistent. One row per work item in the sheet.\nFor each row: do the fix, set Status = Pass when done (Blocked if you need help), and put before/after screenshot links in Notes.\nRules: same spacing (16px gaps), same heading sizes, same button style, same colour meaning everywhere (green done, amber inactive, violet break, red late, blue class), long text cut with … , works on phone (375px) and in dark mode.\nPages: header, sidebar, Dashboard, Today's schedule, My Attendance, Apply leave, My Leaves, Calendar, bell, Profile, My Tasks, task sheet, dropdowns, empty/loading/error states.\nDo not change how anything works – design only. Show each page on localhost before it goes live.\nSubmit to Owner when all rows are done.",
    "rows": [
      {
        "item": "Spacing and alignment",
        "details": "Every page: same gap between cards (16px), same inner padding, cards line up on the left and right edges; nothing touches the screen edge"
      },
      {
        "item": "Fonts and sizes",
        "details": "One heading size per level (page title, card title, label, small text); no mixed fonts; long names cut with … and show fully on hover"
      },
      {
        "item": "Colours",
        "details": "Same colour means the same thing everywhere: green = active/done, amber = inactive/warning, violet = break/lunch, red = late/fail, blue = in class; check text contrast"
      },
      {
        "item": "Buttons",
        "details": "Primary / secondary / danger buttons look the same on every page (height, radius, shadow, hover, disabled); icons the same size"
      },
      {
        "item": "Header",
        "details": "Logo, date, shift chip, next break, status chip, bell and photo fit in one row on a laptop; nothing overlaps; check at 1280px and 1440px"
      },
      {
        "item": "Sidebar",
        "details": "Active menu item is clearly marked; icons line up; menu opens and closes on phone with the burger"
      },
      {
        "item": "Dashboard",
        "details": "Work ring, KPI cards and week chart are balanced; no empty gaps; break / class / logged-out cards look like the main card"
      },
      {
        "item": "Today's schedule modal",
        "details": "Rows line up (icon, name, time, status pill); modal fits on a phone without scrolling sideways"
      },
      {
        "item": "My Attendance",
        "details": "Timeline colours and legend match; table columns aligned; Daily / Weekly / Monthly tabs look the same as other tabs"
      },
      {
        "item": "Apply leave",
        "details": "Form fields same height; leave type cards align; date pickers and buttons line up; error messages under the field"
      },
      {
        "item": "My Leaves and Calendar",
        "details": "Status badges same style; calendar days readable; today highlighted; holiday and leave colours explained"
      },
      {
        "item": "Notifications bell",
        "details": "Dropdown has shadow, count badge is round and readable, read / unread rows look different, empty state looks good"
      },
      {
        "item": "Profile",
        "details": "Photo, camera button and details are aligned; labels and values in two neat columns; works on phone"
      },
      {
        "item": "My Tasks cards",
        "details": "Card layout: title, details, meta chips and buttons line up; progress bar and Open sheet / Submit buttons same on every card"
      },
      {
        "item": "Task sheet",
        "details": "Green title bar, ribbon, formula bar and grid look like one app; column headers readable; sheet tab and status bar at the bottom"
      },
      {
        "item": "Dropdowns",
        "details": "All dropdowns open in the new style (shadow, search for long lists, tick on the chosen item) — none in the browser's plain style"
      },
      {
        "item": "Empty",
        "details": " loading and error states"
      },
      {
        "item": "Dark mode",
        "details": "Switch to dark mode: every page readable, no white boxes, no dark text on dark background"
      },
      {
        "item": "Phone view",
        "details": "Check every page at 375px width: no sideways scroll, buttons big enough to tap, tables scroll inside their card"
      },
      {
        "item": "Before / after screenshots",
        "details": "For each page add a before and after screenshot link in Notes"
      }
    ]
  },
  {
    "id": "admin-ui",
    "name": "Fix the ERP Admin panel UI (23 items)",
    "title": "Fix the ERP Admin panel UI design – tab by tab",
    "panel": "HRMS",
    "timeMin": 480,
    "priority": "Medium",
    "sheet": "work",
    "desc": "Go through every tab of HRMS › Work & Leave Tracker › Attendance ERP and make the design clean and consistent. One row per work item in the sheet.\nFor each row: do the fix, set Status = Pass when done (Blocked if you need help), and put before/after screenshot links in Notes.\nRules: same spacing (16px gaps), same heading and table sizes, same button and badge style, same colour meaning everywhere (green present/active, amber inactive/short, violet break, red late/absent, blue class), long names cut with … , tables scroll inside their card, works at 1280px, on a tablet and in dark mode.\nTabs: Dashboard, Employees, Attendance, Live Activity, System Tracking, Inactivity Log, Leaves, Leave Calendar, Task Manager, employee detail, Settings.\nDo not change how anything works – design only. Show each tab on localhost before it goes live.\nSubmit to Owner when all rows are done.",
    "rows": [
      {
        "item": "Page header",
        "details": "Work & Leave Tracker title, breadcrumb, 360° Performance / Attendance ERP switch: aligned, same sizes, nothing wraps badly at 1280px"
      },
      {
        "item": "ERP top bar",
        "details": "Attendance ERP card: date / shift / target chips, Now time, search, settings, Live badge and Employee Portal button in one clean row; search full width on phone"
      },
      {
        "item": "Tabs bar",
        "details": "All tabs (Dashboard … Task Manager) fit or scroll smoothly; active tab clearly marked; counts (Inactivity 6, Leaves 1) as round badges; last tab not cut off"
      },
      {
        "item": "Spacing and alignment",
        "details": "Same gap between cards (16px) and same inner padding on every tab; cards line up on both edges"
      },
      {
        "item": "Fonts and sizes",
        "details": "One size per level (tab title, card title, table header, cell, small text); long names cut with … and full name on hover"
      },
      {
        "item": "Colours and badges",
        "details": "Same colour = same meaning on every tab (green active/present, amber inactive/short, violet break, red late/absent, blue class); badges same shape and size"
      },
      {
        "item": "Buttons",
        "details": "Primary / secondary / danger buttons look the same everywhere (height, radius, shadow, hover, disabled)"
      },
      {
        "item": "Dashboard",
        "details": "KPI tiles same height; charts with legend and readable labels; live list rows aligned; no empty gaps"
      },
      {
        "item": "Employees",
        "details": "Table columns aligned (photo + name, code, department, role, status); filters in one row; employee drawer neat on open"
      },
      {
        "item": "Attendance",
        "details": "Day table readable: login, logout, work, status badges in columns; date picker and filters in one row; Manual entry modal fields aligned"
      },
      {
        "item": "Live Activity",
        "details": "Each person row: photo, name, status, since-time, work bar in one line; status colours match the legend; updates without jumping"
      },
      {
        "item": "System Tracking",
        "details": "Laptop / agent rows aligned; online / offline badges clear; event list readable"
      },
      {
        "item": "Inactivity Log",
        "details": "Rows: name, from–to, minutes, laptop state, note, Count as work button aligned; filters on top"
      },
      {
        "item": "Leaves",
        "details": "Leave requests table: type badge, dates, days, status, Approve / Reject buttons aligned; reason readable; decision modal neat"
      },
      {
        "item": "Leave Calendar",
        "details": "Month grid readable; leave colours explained in a legend; today highlighted; works on a small screen"
      },
      {
        "item": "Task Manager",
        "details": "KPI cards in one row; table columns aligned (task, assigned to, panel/time, due, progress, status, actions); tickets panel neat; Assign task modal fields aligned"
      },
      {
        "item": "Employee detail",
        "details": "Detail page / drawer: timeline bar, legend and activity list match the portal timeline colours"
      },
      {
        "item": "Settings",
        "details": "Settings form sections with headings; fields same width; Save bar visible; break list rows aligned"
      },
      {
        "item": "Dropdowns and modals",
        "details": "All dropdowns in the new style (shadow, search, tick); every modal same header, close button and footer buttons"
      },
      {
        "item": "Empty",
        "details": " loading and error states"
      },
      {
        "item": "Dark mode",
        "details": "Every tab readable in dark mode: no white boxes, no dark text on dark background, charts visible"
      },
      {
        "item": "Small screens",
        "details": "Check at 1280px and on a tablet (768px): tables scroll inside their card, no sideways page scroll, buttons not cut off"
      },
      {
        "item": "Before / after screenshots",
        "details": "For each tab add a before and after screenshot link in Notes"
      }
    ]
  },
  {
    "id": "crm-test",
    "name": "Test the whole CRM – admin side (45 checks)",
    "title": "Test the whole CRM from the admin side – module by module",
    "panel": "CRM",
    "timeMin": 480,
    "priority": "High",
    "sheet": "testing",
    "desc": "Log in as admin and test every module of the CRM one by one. One row per check in the sheet: write what you did (Steps), what should happen (Expected), what really happened (Actual), then set Result: Pass / Fail / Blocked.\nModules: login & session, header (theme, bell, chats), Dashboard, Sales (leads, lead pool, dialer, callbacks, reports), Marketing (capture forms, ads), Messenger (WhatsApp, email), Project Management, LMS (courses, batches, live classes, candidates, tests, certificates, policies), Support tickets, HRMS (users, permissions, Work & Leave Tracker, leaves, tasks, recruitment), payments, settings, phone view.\nTHIS IS THE LIVE SYSTEM: use only data named TEST, call/email only your own number/email, never message real customers, never start/end a real class, never collect money, change no live settings.\nFor every Fail: screenshot link + exact time in Notes. Delete all TEST data at the end.\nSubmit to Owner when done.",
    "rows": [
      {
        "case": "Login with OTP",
        "steps": "Open the CRM login › enter admin email › enter the email code",
        "expected": "Dashboard opens; your name and role in the header"
      },
      {
        "case": "Single session",
        "steps": "Log in on a second browser with a non-owner test account",
        "expected": "The first browser is logged out with a clear message"
      },
      {
        "case": "Logout",
        "steps": "Header photo › Logout",
        "expected": "Back to the login page; Back button does not reopen the CRM"
      },
      {
        "case": "Theme and dark mode",
        "steps": "Change the theme picker and the light/dark switch in the header",
        "expected": "Colours change on every page; text stays readable; choice kept after refresh"
      },
      {
        "case": "Sidebar navigation",
        "steps": "Open every sidebar group (Sales, Marketing, Operations, Project Management, LMS, HRMS…) and each item",
        "expected": "Every page opens without error or endless loading; active item is marked"
      },
      {
        "case": "Header notifications",
        "steps": "Click the bell › open one › Mark all read",
        "expected": "Count goes down / clears; clicking opens the right page"
      },
      {
        "case": "Header chats",
        "steps": "Click Messenger / WhatsApp / Instagram icons",
        "expected": "Inbox opens with the right channel; unread counts match"
      },
      {
        "case": "Main dashboard",
        "steps": "Open Dashboard",
        "expected": "All tiles and charts load with numbers; no NaN / blank cards"
      },
      {
        "case": "Leads list",
        "steps": "Sales › Leads: search a name / number, use filters, change page",
        "expected": "Right leads show; counts match the filter; paging works"
      },
      {
        "case": "Create lead",
        "steps": "Add a lead with a TEST name and your own phone",
        "expected": "Lead saved and visible in the list; stage New Lead"
      },
      {
        "case": "Edit lead and stage",
        "steps": "Open the TEST lead › change stage › add a note",
        "expected": "Change saved; history / timeline shows it"
      },
      {
        "case": "Assign lead",
        "steps": "Assign the TEST lead to another user",
        "expected": "Owner changes; that user sees it"
      },
      {
        "case": "Lead Pool",
        "steps": "Lead Pool › pick stages",
        "expected": "Counts per stage show; chip count = Leads page count"
      },
      {
        "case": "Dialer (own number only)",
        "steps": "Start the dialer / click-to-call on the TEST lead with YOUR phone",
        "expected": "Your phone rings; call logged with duration; no real customer called"
      },
      {
        "case": "Callbacks",
        "steps": "Set a callback on the TEST lead for 5 minutes later",
        "expected": "Callback shows in the list and alerts at the time"
      },
      {
        "case": "Call logs and recordings",
        "steps": "Calls › logs: filter by user / date › play a recording",
        "expected": "List correct; recording plays"
      },
      {
        "case": "Sales reports",
        "steps": "Open sales performance / team report with a custom date range",
        "expected": "Numbers load for the range; export works"
      },
      {
        "case": "Capture forms",
        "steps": "Marketing › Capture Form: open a form preview",
        "expected": "Form loads; a TEST submission creates a lead"
      },
      {
        "case": "Ads dashboards",
        "steps": "Open Facebook and Google Ads views",
        "expected": "Accounts and campaigns load or show a clear connection message"
      },
      {
        "case": "WhatsApp inbox",
        "steps": "Messenger › WhatsApp: open a chat (do not message customers)",
        "expected": "Messages load in order; media opens; read status ok"
      },
      {
        "case": "Email centre",
        "steps": "Messenger › Email: open templates and the send log (send only to your own email)",
        "expected": "Templates open with logo frame; test email arrives at your inbox"
      },
      {
        "case": "Projects board",
        "steps": "Project Management: open a board, move a TEST card",
        "expected": "Card moves and stays after refresh"
      },
      {
        "case": "LMS courses",
        "steps": "LMS › Courses: open a course and its curriculum",
        "expected": "Chapters / lessons load; no broken items"
      },
      {
        "case": "LMS batches",
        "steps": "LMS › Batches: open a batch",
        "expected": "Students, schedule and teacher show correctly"
      },
      {
        "case": "Live classes",
        "steps": "LMS › Live classes: open today's list (do NOT start or end a real class)",
        "expected": "Classes with times and status; recordings open for past classes"
      },
      {
        "case": "Candidates",
        "steps": "LMS › Candidates: search a candidate › open detail",
        "expected": "Profile, batch, fee and progress show; batch history visible"
      },
      {
        "case": "Tests and results",
        "steps": "LMS › Assessments: open a test and its results",
        "expected": "Questions and attempts load; scores correct"
      },
      {
        "case": "Certificates",
        "steps": "LMS › Certificates: open the issued list › view one",
        "expected": "Certificate opens; verify link works"
      },
      {
        "case": "Policies",
        "steps": "LMS › Policies: open a policy and its acknowledgements",
        "expected": "Policy text shows; who agreed is listed"
      },
      {
        "case": "Support tickets",
        "steps": "Open Tickets: filter, open one, add an internal note on a TEST ticket",
        "expected": "Ticket detail loads; note saved"
      },
      {
        "case": "User Management list",
        "steps": "HRMS › Users: use search and all filters",
        "expected": "Right users show; counts match; Reset clears filters"
      },
      {
        "case": "Create test user",
        "steps": "Add a TEST user (your alias email) with a role",
        "expected": "User created; login email arrives; shows in list"
      },
      {
        "case": "Second department",
        "steps": "Edit a TEST candidate › add a second department account",
        "expected": "Second account saved; OTP login opens the department account"
      },
      {
        "case": "Permissions",
        "steps": "Change one permission for the TEST user › log in as them",
        "expected": "They see only what is allowed"
      },
      {
        "case": "Disable user",
        "steps": "Disable the TEST user",
        "expected": "They are logged out and cannot log in"
      },
      {
        "case": "Work & Leave Tracker",
        "steps": "HRMS › Work & Leave Tracker › Attendance ERP: open every tab",
        "expected": "Dashboard, Employees, Attendance, Live, System Tracking, Inactivity Log, Leaves, Calendar, Task Manager all load"
      },
      {
        "case": "Employee Portal preview",
        "steps": "Attendance ERP › Employee Portal › pick an employee",
        "expected": "Portal shows that employee's real data; preview is read-only"
      },
      {
        "case": "Leave approval",
        "steps": "Approve / reject a TEST leave",
        "expected": "Status changes; employee gets the notification"
      },
      {
        "case": "Task Manager",
        "steps": "Assign a TEST task with panel + time › open its sheet",
        "expected": "Task listed; sheet opens in a new tab; review Done / Send back works"
      },
      {
        "case": "Payments and fees",
        "steps": "Open payments / fee requests (do not collect money)",
        "expected": "Lists and receipts open; amounts and GST correct"
      },
      {
        "case": "Recruitment",
        "steps": "HRMS › Recruitment: open the pipeline and a candidate",
        "expected": "Stages and details load"
      },
      {
        "case": "Settings",
        "steps": "Open company / app settings (change nothing live)",
        "expected": "Pages load; Save shows a clear message"
      },
      {
        "case": "Phone view",
        "steps": "Open Dashboard, Leads and one LMS page on a phone",
        "expected": "Menu works; no sideways scroll; tables scroll inside cards"
      },
      {
        "case": "Speed",
        "steps": "Note pages that take more than 3 seconds to open",
        "expected": "Every main page opens in under 3 seconds"
      },
      {
        "case": "Clean up",
        "steps": "Delete / disable everything named TEST that you created",
        "expected": "No test data left in the live system"
      }
    ]
  },
  {
    "id": "franchisex",
    "name": "FranchiseX website – test, design, features (34 items)",
    "title": "FranchiseX website – test it, redesign the UI, build the missing features",
    "panel": "Other",
    "panelOther": "FranchiseX website",
    "timeMin": 480,
    "priority": "High",
    "sheet": "work",
    "extraCols": [
      {
        "key": "type",
        "label": "Type",
        "type": "text",
        "w": 110,
        "custom": true
      }
    ],
    "desc": "Website: https://franchisex-eosin.vercel.app/\nThree parts, one row each in the sheet (Type column = Test / Design / Feature / Report):\n1) TEST every page and form – Home, Services, All Franchises, Become a Franchisee, List Your Brand, Contact, Register / Sign in, user dashboard, franchisor dashboard, referral links, support ticket, chat, 404, phone view, speed/SEO. Set Status Pass / Fail, screenshot link in Notes for every Fail.\n2) DESIGN – one design system (colours, fonts, buttons, cards, spacing) in Career Lab branding; redesign Home, franchise listing/detail, forms, dashboards; fix wording and accessibility. Before/after screenshots.\n3) FEATURES – today much of the site is demo / preview-only (no backend). Build: real database + API, login and roles, enquiries into our CRM as leads, brand approval, franchisor leads, referral tracking, tickets with email, admin panel, chat, SEO.\nEnd with the Report row: what passed/failed, what was redesigned, what was built and what is pending. Show on a preview link before going live. Submit to Owner.",
    "rows": [
      {
        "type": "Test",
        "item": "Home page",
        "details": "Open the home page on laptop and phone: hero, Top Brands, Industries, numbers section, Free Consultation block, footer links all load; every button goes to the right page"
      },
      {
        "type": "Test",
        "item": "Header and footer links",
        "details": "Click Home, Services, All Franchises, Become a Franchisee, List Your Brand, Contact, Sign in, footer links: no dead link, no 404, right page each time"
      },
      {
        "type": "Test",
        "item": "Services page",
        "details": "Each service card opens / scrolls correctly; text has no spelling mistakes; Book Your Free Consultation works"
      },
      {
        "type": "Test",
        "item": "All Franchises (/franchise)",
        "details": "Search, filters and sort work; 'No ... match your search' shows for a wrong keyword; Close details / Visit site work on each brand"
      },
      {
        "type": "Test",
        "item": "Become a Franchisee form",
        "details": "Fill every step (Contact & Personal Information → Investment & Franchise Preferences → Submit Profile): required fields stop empty submit; email / phone / PIN code checked; success message shows"
      },
      {
        "type": "Test",
        "item": "List Your Brand form",
        "details": "Fill Company & Contact, Business History, Investment Details, Franchise Partner Support, Expansion Regions: validation, Back / Next, success message"
      },
      {
        "type": "Test",
        "item": "Contact page",
        "details": "Submit the contact form with and without required fields; Chat with us opens; thank-you message shows"
      },
      {
        "type": "Test",
        "item": "Register and Sign in",
        "details": "Create Your Account with each account type; Password / Confirm Password mismatch blocked; Sign in, Forgot password?, Back to sign in, 'Please sign in to continue' redirect"
      },
      {
        "type": "Test",
        "item": "User dashboard (/account)",
        "details": "Your Dashboard shows enquiries and applications; search works; Save changes on profile; note says preview-only"
      },
      {
        "type": "Test",
        "item": "Franchisor dashboard",
        "details": "/franchisor/dashboard: leads list, Status / Priority, Create a unique referral link, copy link, Clicks count, update outcome"
      },
      {
        "type": "Test",
        "item": "Referral link (/referral/:code)",
        "details": "Open a generated referral link in a private window: right page opens, the referral is counted, a wrong code shows a clear message"
      },
      {
        "type": "Test",
        "item": "Support ticket",
        "details": "Describe your issue › Topic, Priority › submit: ticket appears in the list (currently demo — no email sent)"
      },
      {
        "type": "Test",
        "item": "Chat widget",
        "details": "Open the chat bubble on every page: greeting shows, can type and close, does not cover buttons on phone"
      },
      {
        "type": "Test",
        "item": "404 page",
        "details": "Open a wrong URL: Page not found, 5-second redirect to Home works"
      },
      {
        "type": "Test",
        "item": "Phone and tablet",
        "details": "Every page at 375px and 768px: no sideways scroll, menu opens, forms usable, images not stretched"
      },
      {
        "type": "Test",
        "item": "Speed and SEO",
        "details": "Lighthouse on Home + All Franchises: note Performance / Accessibility / SEO scores; page title and description on every page (the site sends an empty HTML shell — note it)"
      },
      {
        "type": "Design",
        "item": "Design system",
        "details": "One set of colours, fonts, button styles, card styles, spacing (8/16/24px) for the whole site; match Career Lab branding (logo, colours)"
      },
      {
        "type": "Design",
        "item": "Home page redesign",
        "details": "Strong hero with one clear call to action, brand logos strip, trust numbers, how-it-works steps, testimonials, FAQ, final CTA"
      },
      {
        "type": "Design",
        "item": "Franchise listing and detail",
        "details": "Clean brand cards (logo, sector, investment range, ROI, area needed), filter sidebar, detail drawer / page with gallery and Enquire button"
      },
      {
        "type": "Design",
        "item": "Forms",
        "details": "Multi-step forms with a progress bar, clear labels, inline errors, saved progress; same style for Become a Franchisee, List Your Brand, Contact, Register"
      },
      {
        "type": "Design",
        "item": "Dashboards",
        "details": "User and franchisor dashboards with sidebar, KPI cards, tables with filters, empty states, status badges"
      },
      {
        "type": "Design",
        "item": "Copy and wording",
        "details": "Fix spelling (e.g. 'Hii, how may I help you?'), same words for the same thing everywhere, short clear headings"
      },
      {
        "type": "Design",
        "item": "Accessibility",
        "details": "Contrast, alt text on images, keyboard use, focus outlines, form labels"
      },
      {
        "type": "Feature",
        "item": "Real backend and database",
        "details": "Replace demo / preview-only data: save registrations, profiles, enquiries, brands and tickets in a database (API)"
      },
      {
        "type": "Feature",
        "item": "Login and accounts",
        "details": "Real sign up / sign in, email verification, Forgot password email, roles: investor, franchisor, admin"
      },
      {
        "type": "Feature",
        "item": "Enquiries to CRM",
        "details": "Every Become a Franchisee / Contact / consultation form creates a lead in our CRM with source = FranchiseX, and an email to the person + team"
      },
      {
        "type": "Feature",
        "item": "Brand listing approval",
        "details": "List Your Brand submissions go to an admin review queue; approved brands appear on All Franchises"
      },
      {
        "type": "Feature",
        "item": "Franchisor lead management",
        "details": "Franchisor sees only their leads, changes status, adds notes, gets email for new leads"
      },
      {
        "type": "Feature",
        "item": "Referral tracking",
        "details": "Real referral codes, click + signup tracking, referral report in the dashboard"
      },
      {
        "type": "Feature",
        "item": "Support tickets",
        "details": "Tickets saved, email to support, status updates visible to the user"
      },
      {
        "type": "Feature",
        "item": "Admin panel",
        "details": "Admin manages brands, users, leads, tickets, site numbers and content"
      },
      {
        "type": "Feature",
        "item": "Chat",
        "details": "Chat widget answers common questions (AI) and hands over to WhatsApp / a person"
      },
      {
        "type": "Feature",
        "item": "SEO and analytics",
        "details": "Server-side rendering or prerender for page content, meta tags, sitemap, Google Analytics / Meta pixel events on forms"
      },
      {
        "type": "Report",
        "item": "Final report",
        "details": "Short report: what was tested (pass / fail with screenshots), design changes with before/after, features built and what is still pending"
      }
    ]
  }
];

export default TASK_TEMPLATES;
