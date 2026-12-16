export type TriggerKind =
  | 'schedule'
  | 'form'
  | 'webhook'
  | 'chat'
  | 'subworkflow'
  | 'error'
  | 'app-event';

export type DashboardCategory = 'dashboard' | 'docs' | 'other';

export interface ProtoTriggerEntry {
  id: string;
  workflowId: string;
  workflowName: string;
  folderName: string;
  active: boolean;
  tags: string[];
  nodeName: string;
  nodeType: string;
  kind: TriggerKind;
  // Schedule fields
  cron?: string;
  humanSchedule?: string;
  timezone?: string;
  nextRuns?: string[]; // e.g. ["16:30 (in 7m)", "16:45 (in 22m)", ...]
  nextRunMinutes?: number;
  hours?: number[]; // 0..23 hours when this job fires
  days?: number[]; // 0=Mon .. 6=Sun
  // Endpoint / Form fields
  httpMethod?: 'GET' | 'POST' | 'PUT';
  authType?: string;
  productionUrl?: string;
  testUrl?: string;
  formTitle?: string;
  formSummary?: string;
  lastTriggered?: string;
}

export interface ProtoDashboardLink {
  id: string;
  title: string;
  url: string;
  category: DashboardCategory;
  description: string;
  folderName?: string;
  pinned: boolean;
}

export const CURRENT_HOUR = 16;

export const INITIAL_TRIGGERS: ProtoTriggerEntry[] = [
  {
    id: 'tr-1',
    workflowId: 'wf-101',
    workflowName: 'Sync Exchange Rates',
    folderName: 'Finance Ops',
    active: true,
    tags: ['finance', 'core'],
    nodeName: 'Every 15 Minutes',
    nodeType: 'n8n-nodes-base.scheduleTrigger',
    kind: 'schedule',
    cron: '*/15 * * * *',
    humanSchedule: 'Every 15 min',
    timezone: 'Asia/Bangkok',
    nextRunMinutes: 7,
    nextRuns: ['16:30 (in 7m)', '16:45 (in 22m)', '17:00 (in 37m)', '17:15 (in 52m)'],
    hours: Array.from({ length: 24 }, (_, i) => i),
    days: [0, 1, 2, 3, 4, 5, 6],
    lastTriggered: '8m ago',
  },
  {
    id: 'tr-2',
    workflowId: 'wf-102',
    workflowName: 'Hourly Queue Health Probe',
    folderName: 'Infrastructure',
    active: true,
    tags: ['infra', 'monitoring'],
    nodeName: 'Hourly Cron',
    nodeType: 'n8n-nodes-base.scheduleTrigger',
    kind: 'schedule',
    cron: '0 * * * *',
    humanSchedule: 'Every hour at :00',
    timezone: 'Asia/Bangkok',
    nextRunMinutes: 37,
    nextRuns: ['17:00 (in 37m)', '18:00 (in 1h 37m)', '19:00 (in 2h 37m)', '20:00 (in 3h 37m)'],
    hours: Array.from({ length: 24 }, (_, i) => i),
    days: [0, 1, 2, 3, 4, 5, 6],
    lastTriggered: '23m ago',
  },
  {
    id: 'tr-3',
    workflowId: 'wf-103',
    workflowName: 'End-of-Day CRM Sync',
    folderName: 'Customer Intake',
    active: true,
    tags: ['crm', 'sync'],
    nodeName: 'Weekday Evening Sync',
    nodeType: 'n8n-nodes-base.scheduleTrigger',
    kind: 'schedule',
    cron: '0 18 * * 1-5',
    humanSchedule: 'Weekdays 18:00',
    timezone: 'Asia/Bangkok',
    nextRunMinutes: 97,
    nextRuns: ['18:00 (in 1h 37m)', 'Thu 18:00', 'Fri 18:00', 'Mon 18:00'],
    hours: [18],
    days: [0, 1, 2, 3, 4],
    lastTriggered: 'Yesterday',
  },
  {
    id: 'tr-4',
    workflowId: 'wf-104',
    workflowName: 'Invoice Reconciliation Run',
    folderName: 'Finance Ops',
    active: true,
    tags: ['finance', 'erp'],
    nodeName: 'Twice-Daily Ledger',
    nodeType: 'n8n-nodes-base.scheduleTrigger',
    kind: 'schedule',
    cron: '30 8,17 * * 1-5',
    humanSchedule: 'Weekdays 08:30, 17:30',
    timezone: 'Asia/Bangkok',
    nextRunMinutes: 67,
    nextRuns: ['17:30 (in 1h 7m)', 'Thu 08:30', 'Thu 17:30', 'Fri 08:30'],
    hours: [8, 17],
    days: [0, 1, 2, 3, 4],
    lastTriggered: 'Today 08:30',
  },
  {
    id: 'tr-5',
    workflowId: 'wf-105',
    workflowName: 'Daily Morning Ops Digest',
    folderName: 'Growth',
    active: true,
    tags: ['digest', 'slack'],
    nodeName: 'Morning 09:00 Trigger',
    nodeType: 'n8n-nodes-base.scheduleTrigger',
    kind: 'schedule',
    cron: '0 9 * * 1-5',
    humanSchedule: 'Weekdays 09:00',
    timezone: 'Asia/Bangkok',
    nextRunMinutes: 997,
    nextRuns: ['Thu 09:00', 'Fri 09:00', 'Mon 09:00', 'Tue 09:00'],
    hours: [9],
    days: [0, 1, 2, 3, 4],
    lastTriggered: 'Today 09:00',
  },
  {
    id: 'tr-6',
    workflowId: 'wf-106',
    workflowName: 'Nightly DB Vacuum & Backup',
    folderName: 'Infrastructure',
    active: true,
    tags: ['backup', 'postgres'],
    nodeName: 'Nightly Maintenance',
    nodeType: 'n8n-nodes-base.cron',
    kind: 'schedule',
    cron: '0 2 * * *',
    humanSchedule: 'Daily 02:00',
    timezone: 'Asia/Bangkok',
    nextRunMinutes: 577,
    nextRuns: ['Thu 02:00', 'Fri 02:00', 'Sat 02:00', 'Sun 02:00'],
    hours: [2],
    days: [0, 1, 2, 3, 4, 5, 6],
    lastTriggered: 'Today 02:00',
  },
  {
    id: 'tr-7',
    workflowId: 'wf-107',
    workflowName: 'Weekly Executive Rollup',
    folderName: 'Finance Ops',
    active: false,
    tags: ['reporting', 'draft'],
    nodeName: 'Monday Morning Cron',
    nodeType: 'n8n-nodes-base.scheduleTrigger',
    kind: 'schedule',
    cron: '0 7 * * 1',
    humanSchedule: 'Mondays 07:00',
    timezone: 'Asia/Bangkok',
    nextRunMinutes: 6637,
    nextRuns: ['Paused (Mon 07:00)'],
    hours: [7],
    days: [0],
    lastTriggered: '9d ago',
  },
  {
    id: 'tr-8',
    workflowId: 'wf-108',
    workflowName: 'Customer Onboarding Form',
    folderName: 'Customer Intake',
    active: true,
    tags: ['onboarding', 'public'],
    nodeName: 'Onboarding Intake Form',
    nodeType: 'n8n-nodes-base.formTrigger',
    kind: 'form',
    httpMethod: 'POST',
    authType: 'Public',
    formTitle: 'New Workspace Onboarding',
    formSummary: 'Collects company profile, billing contact & Slack channel',
    productionUrl: 'https://n8n.internal.company/form/customer-onboarding',
    testUrl: 'https://n8n.internal.company/form-test/customer-onboarding',
    lastTriggered: '42m ago',
  },
  {
    id: 'tr-9',
    workflowId: 'wf-109',
    workflowName: 'IT Access Request Form',
    folderName: 'Infrastructure',
    active: true,
    tags: ['security', 'it'],
    nodeName: 'Access Provision Form',
    nodeType: 'n8n-nodes-base.formTrigger',
    kind: 'form',
    httpMethod: 'POST',
    authType: 'Basic Auth',
    formTitle: 'VPN & Repo Access Request',
    formSummary: 'Routes manager approval to GitHub & Tailscale ACL',
    productionUrl: 'https://n8n.internal.company/form/it-access-request',
    testUrl: 'https://n8n.internal.company/form-test/it-access-request',
    lastTriggered: '3h ago',
  },
  {
    id: 'tr-10',
    workflowId: 'wf-110',
    workflowName: 'Expense Claim Submission',
    folderName: 'Finance Ops',
    active: false,
    tags: ['finance', 'form'],
    nodeName: 'Receipt Upload Form',
    nodeType: 'n8n-nodes-base.formTrigger',
    kind: 'form',
    httpMethod: 'POST',
    authType: 'Header Auth',
    formTitle: 'Monthly Expense Claim',
    formSummary: 'OCR receipt extraction + ERP journal staging',
    productionUrl: 'https://n8n.internal.company/form/expense-claim',
    testUrl: 'https://n8n.internal.company/form-test/expense-claim',
    lastTriggered: '5d ago',
  },
  {
    id: 'tr-11',
    workflowId: 'wf-111',
    workflowName: 'LINE OA Customer Webhook',
    folderName: 'Customer Intake',
    active: true,
    tags: ['line', 'webhook'],
    nodeName: 'LINE Messaging Webhook',
    nodeType: 'n8n-nodes-base.webhook',
    kind: 'webhook',
    httpMethod: 'POST',
    authType: 'X-Line-Signature',
    productionUrl: 'https://n8n.internal.company/webhook/line-oa-events',
    testUrl: 'https://n8n.internal.company/webhook-test/line-oa-events',
    lastTriggered: '1m ago',
  },
  {
    id: 'tr-12',
    workflowId: 'wf-112',
    workflowName: 'Stripe Payment Hook',
    folderName: 'Finance Ops',
    active: true,
    tags: ['billing', 'stripe'],
    nodeName: 'Stripe Webhook',
    nodeType: 'n8n-nodes-base.webhook',
    kind: 'webhook',
    httpMethod: 'POST',
    authType: 'Stripe HMAC',
    productionUrl: 'https://n8n.internal.company/webhook/stripe-billing-v2',
    testUrl: 'https://n8n.internal.company/webhook-test/stripe-billing-v2',
    lastTriggered: '14m ago',
  },
  {
    id: 'tr-13',
    workflowId: 'wf-113',
    workflowName: 'ERP Invoice Callback',
    folderName: 'Finance Ops',
    active: true,
    tags: ['erp', 'api'],
    nodeName: 'ERP Status Callback',
    nodeType: 'n8n-nodes-base.webhook',
    kind: 'webhook',
    httpMethod: 'GET',
    authType: 'Bearer Token',
    productionUrl: 'https://n8n.internal.company/webhook/erp-invoice-status',
    testUrl: 'https://n8n.internal.company/webhook-test/erp-invoice-status',
    lastTriggered: '1h ago',
  },
  {
    id: 'tr-14',
    workflowId: 'wf-114',
    workflowName: 'Internal Ops Assistant',
    folderName: 'Infrastructure',
    active: true,
    tags: ['ai', 'chat'],
    nodeName: 'When Chat Message Received',
    nodeType: '@n8n/n8n-nodes-langchain.chatTrigger',
    kind: 'chat',
    httpMethod: 'POST',
    authType: 'n8n Auth',
    productionUrl: 'https://n8n.internal.company/webhook/ops-assistant/chat',
    testUrl: 'https://n8n.internal.company/webhook-test/ops-assistant/chat',
    lastTriggered: '19m ago',
  },
  {
    id: 'tr-15',
    workflowId: 'wf-115',
    workflowName: 'Global Error Alert Router',
    folderName: 'Infrastructure',
    active: true,
    tags: ['alerting', 'ops'],
    nodeName: 'On Workflow Error',
    nodeType: 'n8n-nodes-base.errorTrigger',
    kind: 'error',
    authType: 'Internal',
    lastTriggered: 'Yesterday',
  },
  {
    id: 'tr-16',
    workflowId: 'wf-116',
    workflowName: 'PDF Normalizer Subflow',
    folderName: 'Finance Ops',
    active: true,
    tags: ['utility', 'subflow'],
    nodeName: 'Called by Parent Workflow',
    nodeType: 'n8n-nodes-base.executeWorkflowTrigger',
    kind: 'subworkflow',
    authType: 'Internal',
    lastTriggered: '14m ago',
  },
  {
    id: 'tr-17',
    workflowId: 'wf-117',
    workflowName: 'Telegram Support Bot',
    folderName: 'Customer Intake',
    active: true,
    tags: ['support', 'bot'],
    nodeName: 'Telegram Update Trigger',
    nodeType: 'n8n-nodes-base.telegramTrigger',
    kind: 'app-event',
    authType: 'Bot Secret',
    lastTriggered: '6m ago',
  },
];

export const INITIAL_DASHBOARD_LINKS: ProtoDashboardLink[] = [
  {
    id: 'dash-1',
    title: 'Grafana — n8n Workers & Queue',
    url: 'https://grafana.internal.company/d/n8n-workers',
    category: 'dashboard',
    description: 'Worker CPU, Redis queue depth & execution latency',
    folderName: 'Infrastructure',
    pinned: true,
  },
  {
    id: 'dash-2',
    title: 'Metabase — Daily Revenue & Billing',
    url: 'https://bi.internal.company/dashboard/14',
    category: 'dashboard',
    description: 'Live Stripe & ERP reconciliation metrics',
    folderName: 'Finance Ops',
    pinned: true,
  },
  {
    id: 'dash-3',
    title: 'Uptime Kuma — Self-Hosted Fleet',
    url: 'https://status.internal.company/status/prod',
    category: 'dashboard',
    description: 'Endpoint health probes across Caddy, n8n & Postgres',
    folderName: 'Infrastructure',
    pinned: true,
  },
  {
    id: 'dash-4',
    title: 'ERP Admin Portal',
    url: 'https://erp.internal.company/admin/invoices',
    category: 'other',
    description: 'Manual invoice approval & settlement portal',
    folderName: 'Finance Ops',
    pinned: false,
  },
  {
    id: 'dash-5',
    title: 'Internal Webhook Contract Docs',
    url: 'https://docs.internal.company/n8n/webhooks',
    category: 'docs',
    description: 'Payload schemas & HMAC signing guide for teams',
    folderName: 'Customer Intake',
    pinned: false,
  },
];

export const SIDEBAR_FOLDERS = [
  { id: 'f-fin', name: 'Finance Ops', count: 6 },
  { id: 'f-cust', name: 'Customer Intake', count: 4 },
  { id: 'f-infra', name: 'Infrastructure', count: 5 },
  { id: 'f-growth', name: 'Growth', count: 2 },
];

export const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
