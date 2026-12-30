export type TenantStatus = 'enabled' | 'disabled';
export type PlatformRole = 'super_admin' | 'platform_operator';
export type TenantRole = 'tenant_admin' | 'tenant_viewer';
export type UserRole = PlatformRole | TenantRole;
export type AccountStatus = 'enabled' | 'disabled';

export interface CurrentUser {
  id: number;
  username: string;
  mobile: string | null;
  role: UserRole;
  mustChangePassword: boolean;
  tenantId?: number;
}

export interface Tenant {
  id: number;
  fullName: string;
  shortName: string;
  logoUrl: string;
  contactName: string;
  contactMobile: string;
  status: TenantStatus;
  remark: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformAccount {
  id: number;
  username: string;
  mobile: string | null;
  role: PlatformRole;
  status: AccountStatus;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: number;
  actorUserId: number | null;
  actorAccount: string;
  actorRole: PlatformRole;
  action: string;
  targetType: string;
  targetId: number | null;
  targetAccount: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface TenantListResponse {
  items: Tenant[];
}

export interface TenantDetailResponse {
  item: Tenant;
}

export interface LoginResponse {
  user: CurrentUser;
}

export interface MeResponse {
  user: CurrentUser;
}

export interface PlatformAccountListResponse {
  items: PlatformAccount[];
}

export interface PlatformAccountResponse {
  item: PlatformAccount;
}

export interface TenantAccount {
  id: number;
  tenantId: number;
  mobile: string;
  name: string;
  role: TenantRole;
  status: AccountStatus;
  platformDisabled: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TenantAccountResponse {
  item: TenantAccount;
}

export interface TenantAccountListResponse {
  items: TenantAccount[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface TenantWorkspaceResponse {
  tenant: Tenant;
  disclaimer: string;
}

export interface TenantWorkbenchSummary {
  deviceTotal: number;
  onlineDevices: number;
  todaySleepReports: number;
  unreadAbnormalEvents: number;
}

export interface TenantWorkbenchTrendPoint {
  date: string;
  count: number;
}

export interface TenantWorkbenchOverviewResponse {
  monitoringDate: string;
  summary: TenantWorkbenchSummary;
  latestUnreadEvents: AbnormalEventItem[];
  latestDevices: TenantDevice[];
  trend: TenantWorkbenchTrendPoint[];
  degraded: boolean;
  externalData: ExternalDataState;
  reportData: ExternalDataState;
}

export interface PlatformWorkbenchSummary {
  institutions: number;
  deviceTotal: number;
  onlineDevices: number;
  onlineRate: number | null;
  effectiveMonitoringPatients: number;
  unreadAbnormalEvents: number;
}

export interface PlatformTenantOverview {
  tenantId: number;
  fullName: string;
  shortName: string;
  status: TenantStatus;
  createdAt: string;
  deviceTotal: number;
  onlineDevices: number;
  onlineRate: number | null;
  boundPatients: number;
  unreadAbnormalEvents: number;
}

export interface PlatformWorkbenchTrendPoint {
  date: string;
  count: number;
}

export interface PlatformWorkbenchOverviewResponse {
  summary: PlatformWorkbenchSummary;
  topTenants: PlatformTenantOverview[];
  trend: PlatformWorkbenchTrendPoint[];
  degraded: boolean;
  externalData: ExternalDataState;
}

export interface AuditLogListResponse {
  items: AuditLog[];
}

export interface ImportedTenant {
  id: number;
  fullName: string;
  shortName: string;
}

export interface Device {
  id: number;
  mac: string;
  model: string;
  name: string;
  tenantId: number | null;
  tenantName: string | null;
  importedTenant: ImportedTenant | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeviceListResponse {
  items: Device[];
}

export interface DeviceResponse {
  item: Device;
}

export interface DeviceImportResponse {
  items: Device[];
  importedCount: number;
}

export interface TenantDevicePatient {
  id: number;
  name: string;
  mobile: string | null;
  isPlaceholder: boolean;
}

export type ExternalOnlineStatus = 'online' | 'offline' | 'unknown';

export interface ExternalDataState {
  status: 'ok' | 'unavailable';
  contractVersion: number | null;
  checkedAt: string;
  message: string | null;
}

export interface TenantDevice {
  id: number;
  deviceId: number;
  mac: string;
  model: string;
  name: string;
  patient: TenantDevicePatient | null;
  onlineStatus: ExternalOnlineStatus;
  lastOnlineAt: string | null;
  lastOnlineTime: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TenantDeviceListResponse {
  items: TenantDevice[];
  degraded: boolean;
  externalData: ExternalDataState;
}

export interface TenantDeviceDeleteResponse {
  id: number;
  deviceId: number;
  mac: string;
}

export interface DeviceDeleteResponse {
  id: number;
  mac: string;
}

export interface TenantDeviceIgnoredRow {
  line: number;
  mac: string;
  code: string;
  message: string;
}

export interface TenantDeviceImportResponse {
  items: TenantDevice[];
  importedCount: number;
  ignoredCount: number;
  ignoredRows: TenantDeviceIgnoredRow[];
  degraded: boolean;
  externalData: ExternalDataState;
}

export interface TenantAccountFilters {
  status?: AccountStatus | 'all';
  keyword?: string;
  role?: TenantRole | 'all';
  createdDate?: string;
  page?: number;
  pageSize?: number;
}

export type PatientDeviceLinkFilter = 'all' | 'linked' | 'unlinked';
export type PatientOnlineFilter = 'all' | ExternalOnlineStatus;
export type PatientSort =
  | 'boundAt_desc'
  | 'name_asc'
  | 'name_desc'
  | 'recentScore_desc'
  | 'recentScore_asc';

export interface TenantPatientDevice {
  id: number;
  deviceId: number;
  mac: string;
  model: string;
  name: string;
}

export interface PatientSleepReport {
  id: number;
  date: string;
  score: number;
}

export interface PatientPresetTag {
  id: number;
  name: string;
  color: PresetTagColor;
  sortOrder: number;
}

export interface TenantPatient {
  id: number;
  name: string;
  mobile: string | null;
  remark: string;
  isPlaceholder: boolean;
  presetTags: PatientPresetTag[];
  customTags: string[];
  deviceLinked: boolean;
  deviceMac: string | null;
  onlineStatus: ExternalOnlineStatus;
  lastOnlineAt: string | null;
  lastOnlineTime: string | null;
  recentScore: number | null;
  latestReport: PatientSleepReport | null;
  reportAvailable: boolean;
  reportMessage: string | null;
  boundAt: string | null;
  device: TenantPatientDevice | null;
  createdAt: string;
  updatedAt: string;
}

export interface TenantPatientSummary {
  total: number;
  linked: number;
  unlinked: number;
}

export interface TenantPatientListResponse {
  items: TenantPatient[];
  summary: TenantPatientSummary;
  tagOptions: PatientPresetTag[];
  page: number;
  pageSize: number;
  totalPages: number;
  degraded: boolean;
  externalData: ExternalDataState;
  reportData: ExternalDataState;
}

export interface TenantPatientFilters {
  reportOnly?: boolean;
  name?: string;
  mobile?: string;
  mac?: string;
  deviceLinked?: PatientDeviceLinkFilter;
  onlineStatus?: PatientOnlineFilter;
  presetTagId?: number;
  sort?: PatientSort;
  page?: number;
  pageSize?: number;
}

export interface TenantPatientResponse {
  item: TenantPatient;
}

export interface PatientTagUpdateInput {
  presetTagIds: number[];
  customTags: string[];
}

export interface TenantPatientDeleteResponse {
  id: number;
  deleted: boolean;
}
export interface PatientReportEntryResponse {
  patientId: number;
  available: boolean;
  reason: string | null;
  message: string | null;
  report: PatientSleepReport | null;
  reportData: ExternalDataState;
}

export type SleepReportPeriod = 'day' | 'week' | 'month';

export interface SleepStageSegment {
  stage: number;
  startMs: number;
  endMs: number;
  offsetMinutes: number;
  durationMinutes: number;
}

export interface SleepTracePoint {
  atMs: number;
  offsetMinutes: number;
  value: number | null;
}

export interface SleepTraceMetric {
  mean: number | null;
  validMinutes: number;
  coverage: number;
  points: SleepTracePoint[];
}

export interface SleepNightEvent {
  type: 'leave' | 'turn';
  startMs: number;
  endMs: number;
  durationMinutes: number;
}

export interface SleepNightEvents {
  leaveCount: number;
  turnCount: number;
  total: number;
  exits: SleepNightEvent[];
  turns: SleepNightEvent[];
  apneaRisk: string;
  sleepStress: number | null;
  respiratoryQuality: number | null;
}

export interface PatientSleepReportDetail extends PatientSleepReport {
  mac: string;
  deviceId: string;
  userId: number | null;
  grade: '优' | '良' | '中' | '差' | '—';
  goBedMs: number | null;
  leaveBedMs: number | null;
  sleepStartMs: number | null;
  sleepEndMs: number | null;
  inBedMinutes: number;
  sleepMinutes: number;
  wakeMinutes: number;
  deepMinutes: number;
  lightMinutes: number;
  remMinutes: number;
  sleepEfficiency: number | null;
  stages: SleepStageSegment[];
  stageDurations: number[];
  heartRate: SleepTraceMetric;
  respiratory: SleepTraceMetric;
  nightEvents: SleepNightEvents;
}

export interface SleepReportPeriodSummary {
  reportCount: number;
  averageScore: number;
  averageSleepMinutes: number;
  averageDeepMinutes: number;
  averageWakeCount: number;
}

export interface PatientSleepReportResponse {
  patientId: number;
  available: boolean;
  reason: string | null;
  message: string | null;
  period: SleepReportPeriod;
  anchorDate: string;
  rangeStart: string;
  rangeEnd: string;
  reports: PatientSleepReportDetail[];
  summary: SleepReportPeriodSummary | null;
  reportData: ExternalDataState;
}
export interface PlatformPatientDeleteResponse {
  id: number;
  deleted: boolean;
  tenantId: number;
}
export type PresetTagColor = 'green' | 'red';

export interface PresetTag {
  id: number;
  tenantId: number | null;
  name: string;
  color: PresetTagColor;
  sortOrder: number;
  enabled: boolean;
  used: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PresetTagListResponse {
  items: PresetTag[];
}

export interface PresetTagResponse {
  item: PresetTag;
}

export interface PresetTagDeleteResponse {
  id: number;
  deleted: boolean;
  tenantId: number;
}

export interface PresetTagInput {
  name: string;
  color: PresetTagColor;
  sortOrder: number;
  enabled: boolean;
}

export interface AbnormalRule {
  code: string;
  eventCode: string;
  name: string;
  logicSummary: string;
  metrics: string[];
  dataPrerequisites: string;
  triggerCondition: string;
  cautions: string;
  enabled: boolean;
  configured: boolean;
}

export interface AbnormalRuleSummary {
  total: number;
  enabled: number;
  disabled: number;
}

export interface AbnormalRuleListResponse {
  items: AbnormalRule[];
  summary: AbnormalRuleSummary;
}

export interface AbnormalRuleUpdateResponse {
  item: AbnormalRule;
  summary: AbnormalRuleSummary;
}

export type AbnormalEventStatusFilter = 'unread' | 'read';
export type AbnormalEventSort = 'latest' | 'earliest';

export interface AbnormalEventRuleOption {
  code: string;
  eventCode: string;
  name: string;
}

export interface AbnormalEventItem {
  id: number;
  tenantId: number;
  patientId: number | null;
  patientName: string;
  patientMobile: string | null;
  patientBoundAt: string | null;
  deviceId: number | null;
  tenantDeviceId: number | null;
  deviceName: string;
  deviceMac: string;
  ruleCode: string;
  eventCode: string;
  ruleName: string;
  hitStatus: string;
  isRead: boolean;
  evalDate: string;
  occurTime: string;
  detail: string;
  evidence: Record<string, unknown> | null;
  source: 'RULE_TASK';
  readByUserId: number | null;
  readByAccount: string | null;
  readByName: string | null;
  readAt: string | null;
  remark: string;
  remarkAuthor: string | null;
  remarkUpdatedAt: string | null;
}

export interface AbnormalEventSummary {
  total: number;
  unread: number;
  read: number;
}

export interface AbnormalEventFilters {
  status?: AbnormalEventStatusFilter;
  keyword?: string;
  ruleCode?: string;
  startDate?: string;
  endDate?: string;
  sort?: AbnormalEventSort;
  page?: number;
  pageSize?: number;
}

export interface AbnormalEventListResponse {
  items: AbnormalEventItem[];
  summary: AbnormalEventSummary;
  ruleOptions: AbnormalEventRuleOption[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AbnormalEventResponse {
  item: AbnormalEventItem;
}

export interface AbnormalEventReadResponse {
  item?: AbnormalEventItem;
  markedCount: number;
  processedIds?: number[];
}
