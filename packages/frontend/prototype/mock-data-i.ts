// PROTOTYPE data for variant I: 100 invented schedules, to see whether the week grid still reads at scale.
export interface Job {
  id: string;
  name: string;
  folder: string;
  days: number[]; // 0=Mon .. 6=Sun
  times: [hour: number, minute: number][];
  always?: string; // set on jobs that run around the clock; these stay out of the grid
  active: boolean;
}

export const FOLDERS = ['Finance Ops', 'Customer Intake', 'Infrastructure', 'Growth', 'Branch Ops', 'People'] as const;

const ALL = [0, 1, 2, 3, 4, 5, 6];
const WEEKDAYS = [0, 1, 2, 3, 4];

/** "folder | name | days | times"; days: wd, all, or digits (0=Mon). A leading "-" means switched off. */
const LINES = `
Infrastructure|Nightly Database Backup|all|02:00
Infrastructure|Backup Integrity Check|all|02:45
Infrastructure|Vacuum Postgres Tables|all|02:15
Infrastructure|Rotate Access Logs|all|00:05
Infrastructure|Purge Expired Sessions|all|00:30
Infrastructure|Sync User Directory|all|05:00
Infrastructure|Certificate Expiry Check|0|06:00
Infrastructure|Disk Usage Report|0 3|07:00
Infrastructure|Stock Level Snapshot|wd|08:00
Infrastructure|Refresh Search Index|all|02:20
Infrastructure|Clean Temp Storage|6|03:00
Infrastructure|Mirror Container Images|5|01:30
Infrastructure|Weekly Restore Drill|6|04:30
Infrastructure|Uptime Summary|wd|09:00
Infrastructure|Queue Depth Report|wd|12:00 18:00
-Infrastructure|Legacy FTP Pull|wd|08:10
Infrastructure|Archive Old Executions|all|02:30
Finance Ops|Supplier Price Import|wd|08:05
Finance Ops|Invoice Reconciliation|wd|08:30 17:30
Finance Ops|Bank Statement Import|wd|07:15
Finance Ops|Daily Cash Position|wd|09:00
Finance Ops|Overdue Invoice Reminders|wd|10:00
Finance Ops|Payment Batch Export|wd|15:00
Finance Ops|VAT Report Draft|4|16:00
Finance Ops|Close Daily Ledger|wd|18:00
Finance Ops|Expense Approval Nudge|1 3|11:00
Finance Ops|Credit Limit Review|0|09:30
Finance Ops|Refund Queue Export|wd|17:00
Finance Ops|Match Card Settlements|all|06:30
Finance Ops|Exchange Gain and Loss|4|17:15
-Finance Ops|Weekly Executive Rollup|0|07:00
Finance Ops|Petty Cash Summary|4|17:45
Finance Ops|Purchase Order Sync|wd|09:10 14:00
Finance Ops|Aging Report Mailer|0|08:20
Finance Ops|Commission Calculation|0|10:30
Customer Intake|Support Ticket Summary|wd|08:15
Customer Intake|End of Day CRM Sync|wd|18:00
Customer Intake|New Lead Assignment|wd|09:05 13:00
Customer Intake|Missed Call Follow-up|wd|10:15 15:30
Customer Intake|Survey Invitations|1 4|11:00
Customer Intake|Duplicate Contact Merge|all|00:15
Customer Intake|Renewal Reminders|wd|09:15
Customer Intake|แจ้งเตือนนัดหมายลูกค้า|all|09:20
Customer Intake|สรุปเคสค้างประจำวัน|wd|17:10
Customer Intake|Chat Transcript Export|all|00:40
Customer Intake|Warranty Expiry Notices|0|10:00
Customer Intake|Address Validation Batch|2|14:30
Customer Intake|Onboarding Email Drip|wd|10:30
-Customer Intake|Old CRM Export|wd|18:20
Customer Intake|Escalation Digest|wd|16:45
Customer Intake|Weekend Inbox Summary|5 6|10:00
Growth|Morning Sales Digest|wd|08:00
Growth|Ad Spend Import|all|06:00
Growth|Campaign Performance|wd|09:30
Growth|Newsletter Send|3|10:00
Growth|Social Post Queue|all|12:00
Growth|Landing Page Checks|wd|07:45
Growth|Keyword Rank Tracker|0|05:30
Growth|Audience Sync|all|05:20
Growth|Coupon Usage Report|wd|17:20
Growth|Referral Payout List|4|15:15
Growth|A/B Test Readout|2|13:30
Growth|Competitor Price Scan|all|05:10
Growth|Weekly Growth Review|0|09:45
Growth|Abandoned Cart Emails|all|19:00
Growth|Evening Sales Digest|wd|18:10
-Growth|Holiday Banner Switch|all|00:00
Branch Ops|Branch Report Mailer|wd|08:45
Branch Ops|Opening Checklist|all|07:30
Branch Ops|Closing Checklist|all|19:30
Branch Ops|Branch Stock Transfer|wd|13:15
Branch Ops|Daily Sales by Branch|all|20:00
Branch Ops|Staff Roster Publish|4|14:00
Branch Ops|Queue Time Report|wd|17:40
Branch Ops|Delivery Route Plan|0 1 2 3 4 5|06:45
Branch Ops|Courier Status Pull|0 1 2 3 4 5|11:30 16:30
Branch Ops|ยอดขายรายสาขา|all|20:30
Branch Ops|ตรวจสต๊อกสินค้าใกล้หมด|wd|09:40
Branch Ops|Shelf Price Update|1|06:10
Branch Ops|Incident Log Digest|wd|16:15
Branch Ops|Cash Pickup Schedule|wd|14:20
Branch Ops|Weekend Sales Recap|0|08:50
People|Attendance Import|wd|09:25
People|Late Arrival Notice|wd|10:05
People|Leave Balance Sync|0|06:20
People|Birthday Messages|all|09:00
People|New Hire Accounts|0|08:10
People|Timesheet Reminder|4|16:00
People|Training Due List|2|11:15
People|Payroll Precheck|3|15:45
People|Shift Swap Digest|wd|17:05
People|Interview Reminders|wd|08:40
People|Exit Checklist|4|13:45
-People|Canteen Menu Post|wd|11:00
`;

const parsed: Job[] = LINES.trim()
  .split('\n')
  .map((line, i) => {
    const off = line.startsWith('-');
    const [folder, name, days, times] = line.slice(off ? 1 : 0).split('|');
    return {
      id: `job-${i + 1}`,
      name,
      folder,
      days: days === 'all' ? ALL : days === 'wd' ? WEEKDAYS : days.split(' ').map(Number),
      times: times.split(' ').map((t) => t.split(':').map(Number) as [number, number]),
      active: !off,
    };
  });

const always = (id: string, name: string, folder: string, label: string): Job => ({
  id,
  name,
  folder,
  days: ALL,
  times: [],
  always: label,
  active: true,
});

export const JOBS: Job[] = [
  ...parsed,
  always('job-a1', 'Sync Exchange Rates', 'Finance Ops', 'every 15 min'),
  always('job-a2', 'Queue Health Probe', 'Infrastructure', 'every hour'),
  always('job-a3', 'Retry Failed Webhooks', 'Infrastructure', 'every 5 min'),
  always('job-a4', 'Inbox Poller', 'Customer Intake', 'every 10 min'),
  always('job-a5', 'Order Status Sync', 'Branch Ops', 'every 30 min'),
  always('job-a6', 'Live Ad Budget Guard', 'Growth', 'every hour'),
];
