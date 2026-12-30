// src/layout/MainLayout.tsx
import { setCompanyFormat } from '../utils/companyFormat';
import { ModuleOnRequest, ON_REQUEST_COMPONENTS } from '../components/billing/ModuleOnRequest';
import { AiActivityFab } from '../components/ai/AiActivityFab';
import React, { useEffect, useMemo, useReducer, useState, useRef } from 'react';
import { bookingNavItems } from '../pages/bookings/bookingNav';
import { useBookingBusinessType } from '../pages/bookings/useBookingVertical';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  getStoredUser,
  clearSession,
  isBillingLocked,
  getStoredTenantName,
  updateStoredTenantName,
  getTrialDaysLeft,
  SESSION_USER_UPDATED_EVENT,
} from '../auth/session';
import { WorkspaceSidebarBlock } from '../components/layout/WorkspaceSidebarBlock';
import { WorkspaceAreaSwitcher } from '../components/workspace/WorkspaceAreaSwitcher';
import { NAV_ICON_MAP, NavChevronDown, NavIconDots, type NavIconKey } from '../components/layout/NavSidebarIcons';
import { fetchChatSessions } from '../api/onlineChat';
import { fetchLeadsList, isLeadOmittedFromAnalytics } from '../api/leads';
import {
  fetchProject,
  fetchProjects,
  updateProject,
} from '../api/projects';
import { fetchStaff, type StaffRole, type StaffUser } from '../api/staff';
import type { Project, ProjectTask } from '../pages/projects/projectTypes';
import {
  readProjectTasksCache,
  writeProjectTasksCache,
} from '../pages/projects/projectTasksCache';
import {
  assigneeEntryDisplayLabel,
  isTaskAssigneeSelected,
  normalizeAssigneesToStaffIds,
  toggleTaskAssigneeIds,
} from '../pages/projects/taskAssignees';
import { isTextMentioning } from '../pages/projects/mentions';
import { fetchStaffPermissions, fetchUserPermissions, type PermissionKey, type RolePermissionMatrix, type UserPermissionMatrix } from '../api/rbac';
import { fetchDepartments } from '../api/departments';
import { fetchTenantComponents, type TenantComponent } from '../api/tenants';
import { fetchCustomObject } from '../api/customObjects';
import { fetchPendingApprovals } from '../api/automations';
import {
  fetchCompanySettings,
  TENANT_BRANDING_EVENT,
} from '../api/settings';
import { resolvePublicAssetUrl, readForbiddenNotice, clearForbiddenNotice, persistForbiddenNotice, fetchBillingAccess, type TenantAccessState } from '../api/client';
import { withTimeout, DEFAULT_FETCH_TIMEOUT_MS } from '../utils/withTimeout';
import { AiAssistantPanel } from '../components/ai/AiAssistantPanel';
import { CommandPalette } from '../components/CommandPalette';
import { AiAssistantTriggerIcon } from '../components/ai/AiAssistantTriggerIcon';
import { HelpdeskQuickRequestModal } from './HelpdeskQuickRequestModal';
import {
  fetchNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  type InAppNotification,
} from '../api/notifications';

const DEFAULT_SIDEBAR_LOGO = '/lumiva-default-logo.svg';
import { useTranslation } from 'react-i18next';
import { useTenantDomain } from '../auth/useTenantDomain';
import { setAppLanguage } from '../i18n';
import { auraApi, AURA_MENU_CHANGED_EVENT } from '../api/aura';
import { BillingPage } from '../pages/BillingPage';
import { TourHost } from '../components/help/tour/TourHost';
import { setToursBlocked } from '../components/help/tour/tourStore';
import { usePageTour } from '../components/help/PageHelpButton';
import {
  DASHBOARD_ADD_WIDGET_EVENT,
  DASHBOARD_LAYOUT_CHANGED_EVENT,
  applyDashboardAddWidgetDetail,
  type DashboardAddWidgetDetail,
  type DashboardLayoutChangedDetail,
} from '../dashboard/dashboardLayout';

interface MainLayoutProps {
  children: React.ReactNode;
  fullBleed?: boolean;
}

/**
 * Подпункт меню. С children — это папка третьего уровня (например «Отели → Ресепшн → Касса»):
 * сама никуда не ведёт, её path — путь первого доступного вложенного пункта (для ключей и поиска).
 */
type NavChild = { label: string; path: string; matchPaths?: string[]; countBadge?: NavCountBadge; children?: NavChild[]; locked?: boolean };
type NavSectionId =
  | 'main'
  | 'sales'
  | 'clients'
  | 'work'
  | 'communications'
  | 'marketing'
  | 'operations'
  | 'ai'
  | 'integrations'
  | 'settings'
  | 'tools';
type NavCountBadge = 'leads' | 'projects' | 'chat' | 'approvals';
type NavItem = {
  label: string;
  path: string;
  icon: NavIconKey;
  section: NavSectionId;
  countBadge?: NavCountBadge;
  children?: NavChild[];
  matchPaths?: string[];
  /** Пункт-контейнер («Мессенджеры», «Интеграции»): виден, если доступен хоть один вложенный пункт; ведёт на первый из них. */
  container?: boolean;
  /** Платный модуль «по запросу», не подключён у компании: виден в меню с пометкой, открывает ModuleOnRequest. */
  locked?: boolean;
};

/** Конечные пункты (без папок) — для подсветки, поиска по меню и заголовка шапки. */
function navLeaves(children?: NavChild[]): NavChild[] {
  return (children || []).flatMap((c) => (c.children?.length ? navLeaves(c.children) : [c]));
}

const NAV_SECTION_ORDER: NavSectionId[] = [
  'main',
  'sales',
  'clients',
  'work',
  'communications',
  'marketing',
  'operations',
  'ai',
  'integrations',
  'settings',
  'tools',
];

function normalizeLayoutPath(pathname: string): string {
  if (pathname.startsWith('/app/')) return pathname.slice(4);
  if (pathname === '/app' || pathname === '/app/') return '/dashboard';
  return pathname;
}

function toLegacyNavPath(navPath: string): string {
  if (navPath === '/app' || navPath === '/app/') return '/dashboard';
  if (navPath.startsWith('/app/')) return navPath.slice(4);
  return navPath;
}

function matchesNavPath(pathname: string, navPath: string): boolean {
  const stripQuery = (p: string) => p.split('?')[0];
  const candidates = [navPath, toLegacyNavPath(navPath)]
    .filter((v, i, a) => a.indexOf(v) === i)
    .map(stripQuery);
  return candidates.some(
    (c) => pathname === c || pathname.startsWith(`${c}/`),
  );
}

/**
 * Активный подпункт — самый длинный совпавший путь: иначе «Обзор» (/hotels) подсвечивался вместе с
 * любым подразделом (/hotels/reviews, /hotels/analytics…) и попадал в заголовок шапки.
 */
function bestChildPath(pathname: string, children: NavChild[] | undefined): string | null {
  let best: string | null = null;
  for (const c of navLeaves(children)) {
    if (matchesNavPath(pathname, c.path) && (!best || c.path.split('?')[0].length > best.split('?')[0].length)) best = c.path;
  }
  return best;
}

/** Сегменты /projects/:x, которые не являются карточкой одного проекта (списки, формы). */
const PROJECT_ROUTE_PREFIXES = new Set([
  'archive',
  'trash',
  'closed',
  'in-progress',
  'tasks',
  'analytics',
  'board',
  'calendar',
  'new',
  'create',
]);

function isProjectDetailPath(pathname: string): boolean {
  const m = pathname.match(/^\/projects\/([^/]+)/);
  if (!m) return false;
  return !PROJECT_ROUTE_PREFIXES.has(m[1]);
}

function itemMatchScore(pathname: string, item: NavItem): number {
  let best = 0;
  const paths = [
    item.path,
    ...(item.matchPaths ?? []),
    ...navLeaves(item.children).flatMap((c) => [c.path, ...(c.matchPaths ?? [])]),
  ];
  for (const p of paths) {
    if (!matchesNavPath(pathname, p)) continue;
    const leg = toLegacyNavPath(p);
    const candidates = [p, leg].filter((v, i, a) => a.indexOf(v) === i);
    for (const c of candidates) {
      if (pathname === c || pathname.startsWith(`${c}/`)) {
        if (c.length > best) best = c.length;
      }
    }
  }
  return best;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children, fullBleed = false }) => {
  useTenantDomain();
  const { t, i18n } = useTranslation();
  const [, bumpSessionUser] = useReducer((n: number) => n + 1, 0);
  const user = getStoredUser();
  const location = useLocation();

  // Мягкое проявление контента при смене раздела. Только opacity: translate на обёртке
  // сделал бы её containing block для fixed-окон страницы. Без сдвига вбок — по меню
  // кликают десятки раз в день, длинный переход начал бы раздражать.
  const pageContentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    pageContentRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 220,
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
    });
  }, [location.pathname]);
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unreadChats, setUnreadChats] = useState(0);
  const [navLeadCount, setNavLeadCount] = useState<number | null>(null);
  const [navProjectCount, setNavProjectCount] = useState<number | null>(null);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsPreviewOpen, setNotificationsPreviewOpen] = useState(false);
  const [helpdeskQuickRequestOpen, setHelpdeskQuickRequestOpen] = useState(false);
  const [aiAssistantOpen, setAiAssistantOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [taskNotifications, setTaskNotifications] = useState<
    Array<{
      projectId: string;
      projectName: string;
      taskId: string;
      task: ProjectTask;
      isAssigned: boolean;
      isMentioned: boolean;
      isDone: boolean;
      project: Project;
    }>
  >([]);
  const [staff, setStaff] = useState<StaffUser[]>([]);
  const DISMISSED_MENTIONS_KEY = 'lumiva_dismissed_mentions';
  const [dismissedMentions, setDismissedMentions] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(DISMISSED_MENTIONS_KEY);
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
      return new Set();
    }
  });
  const dismissMention = (key: string) => {
    setDismissedMentions((prev) => {
      const next = new Set(prev);
      next.add(key);
      try {
        localStorage.setItem(DISMISSED_MENTIONS_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // ignore
      }
      return next;
    });
  };
  const [commentMentions, setCommentMentions] = useState<
    Array<{
      entityKind: 'project' | 'lead';
      projectId: string;
      projectName: string;
      leadId?: string;
      commentId: string;
      text: string;
      author: string;
      createdAt: string;
    }>
  >([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [openAssigneeMenuId, setOpenAssigneeMenuId] = useState<string | null>(null);
  const [notificationsTab, setNotificationsTab] = useState<
    'assigned' | 'mentioned' | 'all' | 'system'
  >('all');
  const [inAppNotifications, setInAppNotifications] = useState<InAppNotification[]>([]);
  const [inAppUnread, setInAppUnread] = useState(0);
  const [inAppLoading, setInAppLoading] = useState(false);
  const [filterProjectId, setFilterProjectId] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<ProjectTask['status'] | ''>('');
  const notificationsRef = useRef<HTMLDivElement | null>(null);
  const notificationsPanelRef = useRef<HTMLDivElement | null>(null);
  const tasksByProjectRef = useRef<Record<string, ProjectTask[]>>({});
  const projectsByIdRef = useRef<Record<string, Project>>({});
  const [roleMatrix, setRoleMatrix] = useState<RolePermissionMatrix | null>(null);
  const [userMatrix, setUserMatrix] = useState<UserPermissionMatrix | null>(null);
  const [permsLoaded, setPermsLoaded] = useState(false);
  const [staffLoaded, setStaffLoaded] = useState(false);
  // «ai_employees» дополнительно открыт руководителям отделов (Department.managerId), не только
  // через обычную матрицу ролей/индивидуальные права — см. canAccess() и RbacGuard.isDepartmentHead
  // на бэкенде (то же правило, продублировано на фронте только для скрытия пункта меню/редиректа,
  // сам доступ к данным проверяет бэкенд).
  const [isDeptHead, setIsDeptHead] = useState(false);
  const [deptHeadLoaded, setDeptHeadLoaded] = useState(false);
  const [tenantComponents, setTenantComponents] = useState<TenantComponent[]>([]);
  const [componentsLoaded, setComponentsLoaded] = useState(false);
  const billingLocked = isBillingLocked();
  // финмодель 2026-11-22: просрочка = «только просмотр» на сервере; здесь только плашка с состоянием
  const [accessState, setAccessState] = useState<TenantAccessState | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetchBillingAccess().then((r) => alive && setAccessState(r.state)).catch(() => undefined);
    void load();
    const id = window.setInterval(load, 10 * 60_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);
  const billingOverlay = billingLocked && location.pathname !== '/app/billing';
  useEffect(() => {
    setToursBlocked('billing', billingOverlay);
  }, [billingOverlay]);
  const trialDaysLeft = getTrialDaysLeft();
  const [trialBannerDismissed, setTrialBannerDismissed] = useState(false);
  const [forbiddenNotice, setForbiddenNotice] = useState<{ path: string; ts: number } | null>(
    () => readForbiddenNotice(),
  );
  useEffect(() => {
    if (forbiddenNotice) clearForbiddenNotice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Используем useRef для хранения флага загрузки, чтобы он не сбрасывался при ре-рендерах
  const componentsLoadedRef = useRef<{ userId: string | null; loaded: boolean }>({ userId: null, loaded: false });
  const loadingInProgressRef = useRef(false);

  /** Подменю: явное сворачивание стрелкой (иначе activeRoot снова раскрывает раздел) */
  // Раскрыт может быть один модуль: ручной выбор действует, пока пользователь остаётся на той же странице-модуле
  const [moduleOverride, setModuleOverride] = useState<{ open: string | null; at: string } | null>(null);
  const SIDEBAR_COLLAPSED_KEY = 'lumiva_sidebar_rail_v1';
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [sidebarEdgeHover, setSidebarEdgeHover] = useState(false);
  const [tenantLogoUrl, setTenantLogoUrl] = useState<string | null>(null);
  const [tenantLogoFailed, setTenantLogoFailed] = useState(false);
  const [tenantNameDisplay, setTenantNameDisplay] = useState<string | null>(null);

  const LUMIVA_WS_AREA = 'lumiva_workspace_area_id';
  const [sidebarWorkspaceAreaId, setSidebarWorkspaceAreaId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LUMIVA_WS_AREA);
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const path = normalizeLayoutPath(location.pathname);
    const am = path.match(/^\/workspace\/areas\/([0-9a-f-]{36})/i);
    if (am) {
      setSidebarWorkspaceAreaId(am[1]);
      try {
        localStorage.setItem(LUMIVA_WS_AREA, am[1]);
      } catch {
        /* ignore */
      }
    }
  }, [location.pathname]);

  useEffect(() => {
    const path = normalizeLayoutPath(location.pathname);
    if (path.match(/^\/workspace\/areas\//i)) return;
    const tm = path.match(/^\/workspace\/([0-9a-f-]{36})\//i);
    if (!tm) return;
    let cancelled = false;
    void fetchCustomObject(tm[1])
      .then((o) => {
        if (cancelled || !o.workspaceAreaId) return;
        setSidebarWorkspaceAreaId(o.workspaceAreaId);
        try {
          localStorage.setItem(LUMIVA_WS_AREA, o.workspaceAreaId);
        } catch {
          /* ignore */
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [location.pathname]);

  useEffect(() => {
    setTenantLogoFailed(false);
  }, [tenantLogoUrl]);

  const sidebarBrandLogoSrc = useMemo(() => {
    if (!tenantLogoUrl?.trim()) return DEFAULT_SIDEBAR_LOGO;
    if (tenantLogoFailed) return DEFAULT_SIDEBAR_LOGO;
    return resolvePublicAssetUrl(tenantLogoUrl) || DEFAULT_SIDEBAR_LOGO;
  }, [tenantLogoUrl, tenantLogoFailed]);

  useEffect(() => {
    let cancelled = false;
    const loadBranding = async () => {
      try {
        const s = await fetchCompanySettings();
        setCompanyFormat({ weekStart: s.weekStart ?? null, dateFormat: s.dateFormat ?? null });
        if (!cancelled) {
          setTenantLogoUrl(s.logoUrl ?? null);
          const n = s.name?.trim();
          setTenantNameDisplay(n || null);
          if (n) updateStoredTenantName(n);
        }
      } catch {
        if (!cancelled) {
          setTenantLogoUrl(null);
          setTenantNameDisplay(null);
        }
      }
    };
    void loadBranding();
    const onBranding = () => void loadBranding();
    window.addEventListener(TENANT_BRANDING_EVENT, onBranding);
    return () => {
      cancelled = true;
      window.removeEventListener(TENANT_BRANDING_EVENT, onBranding);
    };
  }, []);

  useEffect(() => {
    const onUser = () => bumpSessionUser();
    window.addEventListener(SESSION_USER_UPDATED_EVENT, onUser);
    return () => window.removeEventListener(SESSION_USER_UPDATED_EVENT, onUser);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    setModuleOverride(null);
  }, [location.pathname]);

  /** «Добавить на главную» из аналитики: Dashboard не смонтирован — пишем layout здесь */
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<DashboardAddWidgetDetail>).detail;
      if (applyDashboardAddWidgetDetail(d)) {
        window.dispatchEvent(
          new CustomEvent<DashboardLayoutChangedDetail>(DASHBOARD_LAYOUT_CHANGED_EVENT, {
            detail: { addedWidget: true },
          }),
        );
      }
    };
    window.addEventListener(DASHBOARD_ADD_WIDGET_EVENT, h);
    return () => window.removeEventListener(DASHBOARD_ADD_WIDGET_EVENT, h);
  }, []);

  const handleLogout = () => {
    clearSession();
    window.location.href = '/login';
  };

  // Поллинг открытых чатов (условно непрочитанные)
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const sessions = await fetchChatSessions({ status: 'open' });
        if (!alive) return;
        const unread = sessions.filter((s: any) => s.unread || s.lastSender === 'visitor').length;
        setUnreadChats(unread);
      } catch {
        if (!alive) return;
        setUnreadChats(0);
      }
    };
    load();
    const timer = window.setInterval(load, 10000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  // Поллинг шагов автоматизаций, ожидающих подтверждения
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const items = await fetchPendingApprovals();
        if (!alive) return;
        setPendingApprovalsCount(items.length);
      } catch {
        if (!alive) return;
        setPendingApprovalsCount(0);
      }
    };
    void load();
    const timer = window.setInterval(load, 30000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  /** Счётчики лидов / проектов для бейджей в меню */
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [leads, projRes] = await Promise.all([fetchLeadsList(), fetchProjects()]);
        if (!alive) return;
        const leadCount = leads.filter((l) => !isLeadOmittedFromAnalytics(l)).length;
        setNavLeadCount(leadCount);
        setNavProjectCount(
          typeof projRes.total === 'number' ? projRes.total : projRes.items.length,
        );
      } catch {
        if (!alive) return;
        setNavLeadCount(null);
        setNavProjectCount(null);
      }
    };
    void load();
    const timer = window.setInterval(load, 60000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  const normalize = (value?: string | null) =>
    (value ?? '').toString().trim().toLowerCase();
  const currentStaff = useMemo(
    () => staff.find((u) => u.id === user?.id || u.email === user?.email),
    [staff, user],
  );
  // currentStaff.role — свежая запись из /staff-users, а не user.role из localStorage,
  // который фиксируется на момент логина и не меняется, пока сотрудник не перезайдёт (см.
  // canAccess() ниже — тот же принцип). Без этого шапка показывала старую роль ("Продажи")
  // ещё долго после того, как владелец сменил сотруднику роль на "Менеджер".
  const staffRoleLabel = useMemo(() => {
    const raw = String(currentStaff?.role ?? user?.role ?? 'owner').toLowerCase();
    const key = `crm.staff.roles.${raw}`;
    if (i18n.exists(key)) return t(key);
    return raw;
  }, [currentStaff?.role, user?.role, i18n, t]);
  const currentLabels = useMemo(
    () =>
      [user?.name, user?.email, currentStaff?.fullName]
        .filter(Boolean)
        .map((v) => normalize(v as string)),
    [user, currentStaff],
  );
  const statusOptions: ProjectTask['status'][] = [
    'К выполнению',
    'В работе',
    'На проверке',
    'Заблокировано',
    'Отложено',
    'Готово',
  ];
  const priorityOptions: ProjectTask['priority'][] = ['Обычный', 'Высокий', 'Низкий'];
  const progressValue = (project: Project) => {
    const total = project.tasks?.length ?? 0;
    if (!total) return 0;
    const done = project.tasks.filter((t) => isDoneStatus(t.status)).length;
    return Math.round((done / total) * 100);
  };
  const isDoneStatus = (status?: string | null) => {
    if (!status) return false;
    const normalized = status.toString().trim().toLowerCase();
    return (
      normalized.includes('готов') ||
      normalized.includes('done') ||
      normalized.includes('complete') ||
      normalized.includes('completed') ||
      normalized.includes('finished')
    );
  };

  const loadTaskNotifications = async () => {
    setNotificationsLoading(true);
    try {
      const [projectsRes, staffUsers, leadsForMentions] = await Promise.all([
        fetchProjects(),
        fetchStaff(),
        fetchLeadsList().catch(() => []),
      ]);
      setStaff(staffUsers);
      const freshStaff = staffUsers.find((u) => u.id === user?.id || u.email === user?.email);
      const freshLabels = [user?.name, user?.email, freshStaff?.fullName]
        .filter(Boolean)
        .map((v) => normalize(v as string));
      const detailed = await Promise.all(
        projectsRes.items.map((p) => fetchProject(p.id).catch(() => p)),
      );
      const result: Array<{
        projectId: string;
        projectName: string;
        taskId: string;
        task: ProjectTask;
        isAssigned: boolean;
        isMentioned: boolean;
        isDone: boolean;
        project: Project;
      }> = [];
      const mentionedComments: Array<{
        entityKind: 'project' | 'lead';
        projectId: string;
        projectName: string;
        leadId?: string;
        commentId: string;
        text: string;
        author: string;
        createdAt: string;
      }> = [];
      detailed.forEach((project) => {
        const cached = readProjectTasksCache(project.id);
        const source =
          project.tasks && project.tasks.length > 0 ? project.tasks : cached ?? [];
        if (source.length > 0) writeProjectTasksCache(project.id, source);
        tasksByProjectRef.current[project.id] = source;
        projectsByIdRef.current[project.id] = project as Project;
        source.forEach((task) => {
          const assignees = (task.assignees || []).map((a) => normalize(a));
          const isAssigned = assignees.some((a) => freshLabels.includes(a));
          const isMentioned = isTextMentioning(task.title || '', freshLabels);
          const isDone = isDoneStatus(task.status);
          result.push({
            projectId: project.id,
            projectName: project.name,
            taskId: task.id,
            task,
            isAssigned,
            isMentioned,
            isDone,
            project,
          });
        });
        (project.comments || []).forEach((c) => {
          if (!isTextMentioning(c.text || '', freshLabels)) return;
          mentionedComments.push({
            entityKind: 'project',
            projectId: project.id,
            projectName: project.name,
            commentId: c.id,
            text: c.text,
            author: c.author,
            createdAt: c.createdAt,
          });
        });
      });
      leadsForMentions.forEach((lead) => {
        (lead.comments || []).forEach((c) => {
          if (!isTextMentioning(c.text || '', freshLabels)) return;
          mentionedComments.push({
            entityKind: 'lead',
            projectId: '',
            projectName: lead.name || lead.email || lead.phone || t('crm.leads.calendar.fallbacks.lead', 'Лид'),
            leadId: lead.id,
            commentId: c.id,
            text: c.text,
            author: c.author,
            createdAt: c.createdAt,
          });
        });
      });
      setTaskNotifications(result);
      setCommentMentions(mentionedComments);
    } catch {
      setTaskNotifications([]);
      setCommentMentions([]);
    } finally {
      setNotificationsLoading(false);
    }
  };

  const filteredNotifications = useMemo(() => {
    const base = taskNotifications.filter((item) => {
      if (notificationsTab === 'assigned' && !item.isAssigned) return false;
      if (notificationsTab === 'mentioned' && !item.isMentioned) return false;
      if (
        notificationsTab === 'mentioned' &&
        dismissedMentions.has(`task:${item.taskId}`)
      )
        return false;
      if (filterProjectId && item.projectId !== filterProjectId) return false;
      if (filterStatus && item.task.status !== filterStatus) return false;
      return true;
    });
    const withOverdue = base.map((item) => {
      const deadline = item.task.deadline ? new Date(item.task.deadline) : null;
      const isOverdue =
        deadline && !item.isDone
          ? deadline.getTime() < new Date().setHours(0, 0, 0, 0)
          : false;
      return { ...item, isOverdue };
    });
    return withOverdue.sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      if (a.isDone !== b.isDone) return a.isDone ? 1 : -1;
      return 0;
    });
  }, [
    taskNotifications,
    notificationsTab,
    filterProjectId,
    filterStatus,
    currentLabels,
    dismissedMentions,
  ]);

  // Упоминания в комментариях проектов — отдельно от задач: своего статуса/приоритета
  // у комментария нет, поэтому фильтр по статусу к ним не применяем.
  const filteredCommentMentions = useMemo(() => {
    if (notificationsTab === 'assigned' || notificationsTab === 'system') return [];
    return commentMentions.filter(
      (item) =>
        (!filterProjectId || item.projectId === filterProjectId) &&
        !dismissedMentions.has(`comment:${item.commentId}`),
    );
  }, [commentMentions, notificationsTab, filterProjectId, dismissedMentions]);

  const systemNotificationLink = (notification: InAppNotification): string | null => {
    const meta = notification.meta && typeof notification.meta === 'object' ? notification.meta : {};
    const raw = String(meta.link || '').trim();
    if (!raw.startsWith('/')) return null;
    return raw.replace(/^\/app(?=\/|$)/, '') || '/dashboard';
  };

  const systemNotificationTypeLabel = (notification: InAppNotification): string => {
    const meta = notification.meta && typeof notification.meta === 'object' ? notification.meta : {};
    if (meta.type === 'email.message_received') return 'Почта';
    if (meta.type === 'email.calendar_invite_received') return 'Встреча';
    if (meta.type === 'helpdesk.ticket') return 'Хэлпдеск';
    if (meta.type === 'automation.approval_pending') return 'Автоматизация';
    if (meta.type === 'lead.assigned') return 'Лид';
    if (meta.type === 'project.assigned') return 'Проект';
    if (meta.type === 'company.assigned') return 'Компания';
    if (meta.type === 'company_task.assigned') return 'Задача';
    if (meta.type === 'reservation.assigned') return 'Бронь';
    if (meta.type === 'telegram.handoff') return 'Telegram';
    return 'Система';
  };

  const markSystemNotificationReadLocal = (id: string) => {
    setInAppNotifications((prev) => prev.map((x) => (x.id === id ? { ...x, isRead: true } : x)));
    setInAppUnread((prev) => Math.max(0, prev - 1));
  };

  const openSystemNotification = (notification: InAppNotification) => {
    if (!notification.isRead) {
      markNotificationRead(notification.id).catch(() => {});
      markSystemNotificationReadLocal(notification.id);
    }
    const link = systemNotificationLink(notification);
    if (link) {
      setNotificationsOpen(false);
      navigate(link);
    }
  };

  useEffect(() => {
    if (!notificationsOpen && !notificationsPreviewOpen) return;
    loadTaskNotifications();
  }, [notificationsOpen, notificationsPreviewOpen]);

  useEffect(() => {
    let alive = true;
    const refreshUnread = () => {
      fetchNotifications({ unread: true, limit: 1 })
        .then(({ unread }) => {
          if (alive) setInAppUnread(unread);
        })
        .catch(() => {});
    };
    refreshUnread();
    const timer = window.setInterval(refreshUnread, 30_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!notificationsOpen) return;
    let alive = true;
    const loadInAppNotifications = (showLoading: boolean) => {
      if (showLoading) setInAppLoading(true);
      fetchNotifications({ limit: 50 })
        .then(({ items, unread }) => {
          if (!alive) return;
          setInAppNotifications(items);
          setInAppUnread(unread);
        })
        .catch(() => {})
        .finally(() => {
          if (alive && showLoading) setInAppLoading(false);
        });
    };
    loadInAppNotifications(true);
    const timer = window.setInterval(() => loadInAppNotifications(false), 30_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [notificationsOpen]);

  useEffect(() => {
    if (!notificationsOpen) return;
    const handleClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        notificationsPanelRef.current &&
        !notificationsPanelRef.current.contains(target) &&
        notificationsRef.current &&
        !notificationsRef.current.contains(target)
      ) {
        setNotificationsOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClick);
    return () => window.removeEventListener('mousedown', handleClick);
  }, [notificationsOpen]);

  useEffect(() => {
    setNotificationsOpen(false);
    setNotificationsPreviewOpen(false);
    setOpenAssigneeMenuId(null);
  }, [location.pathname]);

  const updateProjectTasks = async (
    projectId: string,
    nextTasks: ProjectTask[],
  ) => {
    const target =
      projectsByIdRef.current[projectId] ?? (await fetchProject(projectId));
    writeProjectTasksCache(projectId, nextTasks);
    // target can come from a cached notifications snapshot (projectsByIdRef, refreshed on its
    // own schedule) rather than the live project — excludeStatus so this global, always-mounted
    // widget (present on every page) never has a chance to silently overwrite a status change
    // made elsewhere with a stale cached value.
    await updateProject({ ...target, tasks: nextTasks }, { includeEmptyTasks: true, excludeStatus: true });
    tasksByProjectRef.current[projectId] = nextTasks;
    projectsByIdRef.current[projectId] = {
      ...target,
      tasks: nextTasks,
    } as Project;
    await loadTaskNotifications();
  };


  const updateTaskField = async (
    projectId: string,
    taskId: string,
    patch: Partial<ProjectTask>,
  ) => {
    if (patch.status && filterStatus && patch.status !== filterStatus) {
      setFilterStatus('');
    }
    const baseTasks = tasksByProjectRef.current[projectId] ?? [];
    const nextTasks = baseTasks.map((t) =>
      t.id === taskId ? { ...t, ...patch } : t,
    );
    if (!nextTasks.length) {
      const fallback = await fetchProject(projectId);
      const fallbackTasks = fallback.tasks || [];
      tasksByProjectRef.current[projectId] = fallbackTasks;
      const recovered = fallbackTasks.map((t) =>
        t.id === taskId ? { ...t, ...patch } : t,
      );
      await updateProjectTasks(projectId, recovered);
      return;
    }
    await updateProjectTasks(projectId, nextTasks);
  };

  const closeMobile = () => setMobileOpen(false);
  /** Со страниц карточки проекта (в т.ч. после автосохранения задач) переход по меню иногда «залипал»; ведём на канонические пути через navigate. */
  const shouldForceNavFallback =
    location.pathname.startsWith('/app/projects/') || isProjectDetailPath(location.pathname);
  const handleNavClick = (
    event: React.MouseEvent,
    path: string,
    closeAfter?: () => void,
  ) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button === 1) {
      return;
    }
    const target = toLegacyNavPath(path);
    if (shouldForceNavFallback) {
      event.preventDefault();
      if (closeAfter) closeAfter();
      // Полная перезагрузка по каноническому пути: иначе в RR v7 иногда рассинхрон
      // адресной строки и внутреннего location (страница «замирает» на карточке проекта).
      if (window.location.pathname !== target) {
        window.location.assign(target);
      }
      return;
    }
    if (closeAfter) closeAfter();
  };

  // загрузка матрицы прав (для не-owner)
  //
  // Зависимость — user?.id/user?.role (примитивы), а НЕ сам объект user: getStoredUser()
  // делает JSON.parse(localStorage...) заново на каждый рендер MainLayout, так что user — новая
  // ссылка каждый раз, даже когда содержимое не изменилось. С [user] в зависимостях этот эффект
  // запускался на КАЖДЫЙ рендер: fetch → setRoleMatrix/setUserMatrix (тоже новые ссылки от
  // JSON-ответа) → ре-рендер → user снова новая ссылка → эффект снова — бесконечный цикл
  // повторных запросов без остановки. Sам по себе он не рвал данные (alive-guard не даёт устаревшему
  // ответу перезаписать состояние), но заливал бэкенд и очередь запросов браузера постоянными
  // дублями — отсюда и ощущение «то работает, то нет» при проверке ролей.
  useEffect(() => {
    if (!user || user.role === 'owner') {
      setPermsLoaded(true);
      return;
    }
    let alive = true;
    withTimeout(
      Promise.all([fetchStaffPermissions(), fetchUserPermissions()]),
      DEFAULT_FETCH_TIMEOUT_MS,
      'rbac permissions',
    )
      .then(([roles, users]) => {
        if (!alive) return;
        setRoleMatrix(roles);
        setUserMatrix(users);
      })
      .catch(() => {
        if (!alive) return;
        setRoleMatrix(null);
        setUserMatrix(null);
      })
      .finally(() => {
        if (alive) setPermsLoaded(true);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role]);

  // Свежий список сотрудников — единственный источник currentStaff (свежая роль/id для
  // canAccess(), см. комментарий там). Раньше `staff` заполнялся ТОЛЬКО как побочный эффект
  // открытия панели уведомлений (loadTaskNotifications) — то есть почти всегда оставался
  // пустым, currentStaff был undefined, и canAccess() молча откатывался на user?.role —
  // роль, зафиксированную в localStorage/сессии на момент логина. После смены роли сотруднику
  // (владелец меняет Продажи → Менеджер и т.п.) это давало «доступы как у старой роли» для всей
  // сессии, пока сотрудник случайно не откроет колокольчик уведомлений. Грузим здесь явно, на
  // каждую смену пользователя.
  useEffect(() => {
    if (!user || user.role === 'owner') {
      setStaffLoaded(true);
      return;
    }
    let alive = true;
    fetchStaff()
      .then((list) => {
        if (alive) setStaff(list);
      })
      .catch(() => {
        /* оставляем staff как есть — canAccess() безопасно откатится на user?.role */
      })
      .finally(() => {
        if (alive) setStaffLoaded(true);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role]);

  // Руководитель ли текущий сотрудник хоть какого-то отдела — для автодоступа к 'ai_employees'
  // (то же правило и на бэкенде, см. RbacGuard.isDepartmentHead). GET /departments открыт всем
  // авторизованным независимо от прав (см. комментарий в departments.controller.ts), так что
  // это безопасно грузить до того, как известно, есть ли у сотрудника право 'staff'.
  useEffect(() => {
    if (!user || user.role === 'owner') {
      setDeptHeadLoaded(true);
      return;
    }
    // Ждём, пока разрешится currentStaff (staffLoaded) — иначе при неразрешённом currentStaff
    // (редкий случай, когда сотрудника не нашли в /staff-users) deptHeadLoaded зависал бы false
    // навсегда, блокируя редирект-проверку ниже.
    if (!staffLoaded) return;
    if (!currentStaff?.id) {
      setDeptHeadLoaded(true);
      return;
    }
    let alive = true;
    fetchDepartments()
      .then((list) => {
        if (alive) setIsDeptHead(list.some((d) => d.managerId === currentStaff.id));
      })
      .catch(() => {
        /* оставляем isDeptHead=false — canAccess() безопасно откатится на обычную матрицу прав */
      })
      .finally(() => {
        if (alive) setDeptHeadLoaded(true);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role, staffLoaded, currentStaff?.id]);

  // загрузка компонентов тенанта - только один раз при монтировании или смене пользователя
  useEffect(() => {
    if (!user) {
      setComponentsLoaded(true);
      componentsLoadedRef.current = { userId: null, loaded: true };
      return;
    }
    
    const userId = user.id || user.sub || null;
    
    // Если уже загружали для этого пользователя, не загружаем снова
    if (componentsLoadedRef.current.loaded && componentsLoadedRef.current.userId === userId) {
      setComponentsLoaded(true);
      return;
    }
    
    // Если уже идет загрузка, не запускаем еще одну
    if (loadingInProgressRef.current) {
      return;
    }
    
    // Проверяем кеш в localStorage (TTL — 30 секунд, чтобы включение компонента в админке
    // отображалось сразу при следующем переходе, без долгого ожидания)
    const cacheKey = `tenant_components_v3_${userId}`;
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      try {
        const { components, timestamp } = JSON.parse(cached);
        if (Date.now() - timestamp < 30 * 1000) {
          setTenantComponents(components);
          componentsLoadedRef.current = { userId, loaded: true };
          setComponentsLoaded(true);
          return;
        }
      } catch {
        // Игнорируем ошибки парсинга кеша
      }
    }
    
    loadingInProgressRef.current = true;
    let alive = true;
    setComponentsLoaded(false);
    
    withTimeout(
      fetchTenantComponents(),
      DEFAULT_FETCH_TIMEOUT_MS,
      'tenant components',
    )
      .then((components) => {
        if (!alive) return;
        setTenantComponents(components);
        componentsLoadedRef.current = { userId, loaded: true };
        // Сохраняем в кеш
        try {
          localStorage.setItem(cacheKey, JSON.stringify({
            components,
            timestamp: Date.now(),
          }));
        } catch {
          // Игнорируем ошибки localStorage
        }
      })
      .catch((err) => {
        console.error('Failed to load tenant components:', err);
        if (!alive) return;
        // В случае ошибки считаем, что все компоненты включены
        setTenantComponents([]);
        componentsLoadedRef.current = { userId, loaded: true };
      })
      .finally(() => {
        if (alive) {
          setComponentsLoaded(true);
          loadingInProgressRef.current = false;
        }
      });
      
    return () => {
      alive = false;
      loadingInProgressRef.current = false;
    };
  }, [user?.id, user?.sub]); // Зависим только от ID пользователя

  // Опубликованные приложения Aura с галочкой «Показать в меню CRM»
  const [auraMenu, setAuraMenu] = useState<Array<{ id: string; name: string; kiosk: boolean }>>([]);
  useEffect(() => {
    let alive = true;
    const load = () =>
      auraApi
        .menu()
        .then((list) => alive && setAuraMenu(list))
        .catch(() => undefined);
    void load();
    window.addEventListener(AURA_MENU_CHANGED_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(AURA_MENU_CHANGED_EVENT, load);
    };
  }, []);

  // Тип бизнеса грузим только внутри модуля (GET /bookings/project авто-создаёт проект — не
  // хотим этого побочного эффекта у каждого тенанта на каждой странице); дальше — из кэша.
  const bookingBusinessType = useBookingBusinessType(normalizeLayoutPath(location.pathname).startsWith('/bookings'));

// Меню: раздел → пункт → подпункт → (папка → пункт). Видимость каждого конечного пункта — по
  // модулям тарифа и правам (filterNavChildren), пустые папки и контейнеры скрываются сами.
  const NAV = useMemo(
    (): NavItem[] => [
      /* ── Рабочий стол ── */
      { label: t('crm.nav.dashboard'), path: '/dashboard', icon: 'home', section: 'main', matchPaths: ['/app'] },
      { label: t('crm.nav.biDashboard'), path: '/bi', icon: 'analytics', section: 'main' },
      {
        label: 'Aura',
        path: '/aura',
        icon: 'aura',
        section: 'main',
        matchPaths: ['/aura'],
        children: [
          { label: t('crm.nav.auraCreate'), path: '/aura/new' },
          { label: t('crm.nav.auraTemplates'), path: '/aura/templates' },
          { label: t('crm.nav.auraApps'), path: '/aura/apps' },
          ...auraMenu.map((a) => ({ label: a.name, path: a.kiosk ? `/aura/app/${a.id}` : `/aura/view/${a.id}` })),
        ],
      },
      { label: t('crm.nav.teamCalendar'), path: '/calendar', icon: 'calendar', section: 'main' },

      /* ── Продажи ── */
      {
        label: t('crm.nav.leads'),
        path: '/app/leads',
        icon: 'leads',
        section: 'sales',
        countBadge: 'leads',
        children: [
          { label: t('crm.nav.leadsNew'), path: '/app/leads/new' },
          { label: t('crm.nav.leadsLost'), path: '/app/leads/lost' },
          {
            label: t('crm.nav.groupAnalytics'),
            path: '/app/leads/analytics',
            children: [
              { label: t('crm.nav.leadsAnalytics'), path: '/app/leads/analytics' },
              { label: t('crm.nav.leadsRoi'), path: '/app/leads/roi' },
            ],
          },
          {
            label: t('crm.nav.groupArchiveTrash'),
            path: '/app/leads/archive',
            children: [
              { label: t('crm.nav.leadsArchive'), path: '/app/leads/archive' },
              { label: t('crm.nav.leadsTrash'), path: '/app/leads/trash' },
            ],
          },
        ],
      },
      { label: t('crm.nav.deals'), path: '/deals', icon: 'deals', section: 'sales', matchPaths: ['/deals'] },
      {
        label: t('crm.nav.sales'),
        path: '/app/sales',
        icon: 'sales',
        section: 'sales',
        children: [
          { label: t('crm.nav.salesAll'), path: '/app/sales' },
          { label: t('crm.nav.salesPayments'), path: '/app/sales/payments' },
          { label: t('crm.nav.salesAnalytics'), path: '/app/sales/analytics' },
          {
            label: t('crm.nav.groupSalesSources'),
            path: '/app/sales/channels',
            children: [
              { label: t('crm.nav.salesChannels'), path: '/app/sales/channels' },
              { label: t('crm.nav.salesIntegrations'), path: '/app/sales/integrations' },
              { label: t('crm.nav.salesImport'), path: '/app/sales/import' },
            ],
          },
        ],
      },
      {
        label: t('crm.nav.products'),
        path: '/app/products',
        icon: 'products',
        section: 'sales',
        matchPaths: ['/app/products', '/products'],
        children: [
          { label: t('crm.nav.productsList'), path: '/app/products' },
          { label: t('crm.nav.productsCategories'), path: '/app/products/categories' },
          { label: t('crm.nav.productsStock'), path: '/app/products/stock' },
          {
            label: t('crm.nav.groupProductFields'),
            path: '/app/products/attributes',
            children: [
              { label: t('crm.nav.productsAttributes'), path: '/app/products/attributes' },
              { label: t('crm.nav.productsFieldTypes'), path: '/app/products/field-types' },
            ],
          },
          { label: t('crm.nav.productsAnalytics'), path: '/app/products/analytics' },
        ],
      },

      /* ── Клиенты ── */
      {
        label: t('crm.nav.contacts'),
        path: '/app/contacts',
        icon: 'contacts',
        section: 'clients',
        matchPaths: ['/app/contacts', '/contacts', '/app/companies', '/companies'],
        children: [
          { label: t('crm.nav.contactsList'), path: '/app/contacts' },
          { label: t('crm.nav.companies'), path: '/app/companies' },
          { label: t('crm.nav.companiesAnalytics'), path: '/app/companies/analytics' },
        ],
      },
      {
        label: t('crm.nav.clientAccounts'),
        path: '/app/client-accounts',
        icon: 'briefcase',
        section: 'clients',
        matchPaths: ['/app/client-accounts', '/client-accounts'],
        children: [
          { label: t('crm.nav.clientAccountsList'), path: '/app/client-accounts' },
          { label: t('crm.nav.clientAccountsOperations'), path: '/app/client-accounts/operations' },
          { label: t('crm.nav.clientAccountsSites'), path: '/app/client-accounts/sites' },
        ],
      },

      /* ── Проекты ── */
      {
        label: t('crm.nav.projects'),
        path: '/projects',
        icon: 'projects',
        section: 'work',
        countBadge: 'projects',
        matchPaths: ['/app/projects'],
        children: [
          { label: t('crm.nav.projectsAll'), path: '/projects' },
          { label: t('crm.nav.projectsInProgress'), path: '/projects/in-progress' },
          { label: t('crm.nav.projectsClosed'), path: '/projects/closed' },
          {
            label: t('crm.nav.projectsTasks'),
            path: '/projects/tasks',
            children: [
              { label: t('crm.nav.projectsTasksAll'), path: '/projects/tasks' },
              { label: t('crm.nav.projectsOverdue'), path: '/projects/tasks/overdue' },
            ],
          },
          {
            label: t('crm.nav.groupArchiveTrash'),
            path: '/projects/archive',
            children: [
              { label: t('crm.nav.projectsArchive'), path: '/projects/archive' },
              { label: t('crm.nav.projectsTrash'), path: '/projects/trash' },
            ],
          },
          { label: t('crm.nav.projectsAnalytics'), path: '/projects/analytics' },
        ],
      },

      /* ── Коммуникации ── */
      { label: t('crm.nav.chat'), path: '/app/chat', icon: 'chat', section: 'communications', countBadge: 'chat' },
      {
        label: t('crm.nav.messengers'),
        path: '/app/telegram/inbox',
        icon: 'send',
        section: 'communications',
        container: true,
        matchPaths: ['/app/telegram', '/telegram', '/app/whatsapp', '/whatsapp', '/app/instagram', '/instagram'],
        children: [
          {
            label: 'Telegram',
            path: '/app/telegram/inbox',
            children: [
              { label: t('crm.nav.messengerInbox'), path: '/app/telegram/inbox', matchPaths: ['/app/telegram/inbox', '/telegram/inbox'] },
              { label: t('crm.nav.telegramBots'), path: '/app/telegram' },
            ],
          },
          { label: 'WhatsApp', path: '/app/whatsapp/inbox', matchPaths: ['/app/whatsapp/inbox', '/whatsapp/inbox', '/app/whatsapp', '/whatsapp'] },
          { label: 'Instagram', path: '/app/instagram/inbox', matchPaths: ['/app/instagram/inbox', '/instagram/inbox', '/app/instagram', '/instagram'] },
        ],
      },
      {
        label: t('crm.nav.mail'),
        path: '/app/email/inbox',
        icon: 'mail',
        section: 'communications',
        matchPaths: ['/app/email', '/email', '/app/email/inbox', '/email/inbox'],
        children: [
          { label: t('crm.nav.mailInbox'), path: '/app/email/inbox' },
          { label: t('crm.nav.mailAccounts'), path: '/app/email' },
          { label: t('crm.nav.mailTemplates'), path: '/app/marketing/email-templates' },
        ],
      },
      {
        label: t('crm.nav.telephony'),
        path: '/app/telephony',
        icon: 'phone',
        section: 'communications',
        matchPaths: ['/app/telephony', '/telephony', '/app/sms', '/sms'],
        children: [
          { label: t('crm.nav.telephonyCalls'), path: '/app/telephony' },
          { label: t('crm.nav.smsMessages'), path: '/app/telephony/sms', matchPaths: ['/app/telephony/sms', '/telephony/sms', '/app/sms', '/sms'] },
          { label: t('crm.nav.telephonyAnalytics'), path: '/app/telephony/analytics' },
          { label: t('crm.nav.telephonySettings'), path: '/app/telephony/settings', matchPaths: ['/app/telephony/settings', '/telephony/settings', '/app/sms/settings', '/sms/settings'] },
        ],
      },
      { label: t('crm.nav.helpdesk'), path: '/helpdesk', icon: 'lifebuoy', section: 'communications' },
      { label: t('crm.nav.esign'), path: '/esign', icon: 'sign', section: 'communications' },
      { label: t('crm.nav.media'), path: '/media', icon: 'photo', section: 'communications' },

      /* ── Маркетинг ── */
      {
        label: t('crm.nav.marketing'),
        path: '/app/marketing/traffic',
        icon: 'marketing',
        section: 'marketing',
        container: true,
        matchPaths: ['/app/marketing', '/marketing'],
        children: [
          {
            label: t('crm.nav.groupAnalytics'),
            path: '/app/marketing/traffic',
            children: [
              { label: t('crm.nav.marketingTraffic'), path: '/app/marketing/traffic' },
              { label: t('crm.nav.marketingCampaigns'), path: '/app/marketing/campaigns' },
              { label: t('crm.nav.marketingRoi'), path: '/app/marketing/roi' },
            ],
          },
          {
            label: t('crm.nav.groupMailing'),
            path: '/app/marketing/broadcasts',
            children: [
              { label: t('crm.nav.marketingBroadcasts'), path: '/app/marketing/broadcasts', matchPaths: ['/app/marketing/broadcasts', '/marketing/broadcasts'] },
              { label: t('crm.nav.marketingSegments'), path: '/app/marketing/segments' },
            ],
          },
          {
            label: t('crm.nav.groupUtm'),
            path: '/app/marketing/utms',
            children: [
              { label: t('crm.nav.marketingUtms'), path: '/app/marketing/utms' },
              { label: t('crm.nav.marketingUtmLinks'), path: '/app/marketing/utm-links' },
            ],
          },
          {
            label: t('crm.nav.groupWebForms'),
            path: '/app/web-forms',
            children: [
              { label: t('crm.nav.toolsWebForms'), path: '/app/web-forms', matchPaths: ['/app/web-forms', '/web-forms'] },
              { label: t('crm.nav.toolsWebFormsSettings'), path: '/app/web-forms/settings', matchPaths: ['/app/web-forms/settings', '/web-forms/settings'] },
            ],
          },
          { label: t('crm.nav.marketingSeo'), path: '/app/marketing/seo' },
          { label: t('crm.nav.marketingSmm'), path: '/app/marketing/smm' },
          { label: t('crm.nav.marketingProspecting'), path: '/app/marketing/prospecting' },
        ],
      },

      /* ── Бизнес-модули ── */
      {
        label: t('crm.nav.booking'),
        path: '/bookings',
        icon: 'ticket',
        section: 'operations',
        matchPaths: ['/app/bookings'],
        // Разделы зависят от типа бизнеса проекта (ресторан: зал/меню/счета, фитнес: расписание/
        // абонементы, консультации: календарь/пакеты, аренда: выдача/инвентарь) — см. bookingNav.ts.
        children: bookingNavItems(t, bookingBusinessType)
          .filter((item) => item.key !== 'roles')
          .map((item) => ({ label: item.label, path: item.path })),
      },
      {
        label: t('crm.nav.hotels'),
        path: '/hotels',
        icon: 'hotel',
        section: 'operations',
        matchPaths: ['/app/hotels'],
        children: [
          { label: t('crm.nav.hotelsOverview'), path: '/hotels' },
          {
            label: t('crm.nav.groupHotelsRooms'),
            path: '/hotels/list',
            children: [
              { label: t('crm.nav.hotelsList'), path: '/hotels/list' },
              { label: t('crm.nav.hotelsReservations'), path: '/hotels/reservations' },
              { label: t('crm.hotels.nav.groups'), path: '/hotels/groups' },
              { label: t('crm.nav.hotelsRack'), path: '/hotels/rack' },
              { label: t('crm.nav.hotelsCalendar'), path: '/hotels/calendar' },
            ],
          },
          {
            label: t('crm.nav.groupHotelsFront'),
            path: '/hotels/frontdesk',
            children: [
              { label: t('crm.nav.hotelsFrontDesk'), path: '/hotels/frontdesk' },
              { label: t('crm.hotels.nav.precheckin'), path: '/hotels/precheckin' },
              { label: t('crm.nav.hotelsCashier'), path: '/hotels/cashier' },
              { label: t('crm.nav.hotelsNightAudit'), path: '/hotels/night-audit' },
            ],
          },
          {
            label: t('crm.nav.groupHotelsGuests'),
            path: '/hotels/guests',
            children: [
              { label: t('crm.hotels.nav.guests'), path: '/hotels/guests' },
              { label: t('crm.nav.hotelsGuestCare'), path: '/hotels/guest-care' },
              { label: t('crm.hotels.nav.loyalty'), path: '/hotels/loyalty' },
              { label: t('crm.hotels.nav.guestRegister'), path: '/hotels/guest-register' },
            ],
          },
          {
            label: t('crm.nav.groupHotelsOps'),
            path: '/hotels/housekeeping',
            children: [
              { label: t('crm.nav.hotelsHousekeeping'), path: '/hotels/housekeeping' },
              { label: t('crm.hotels.nav.pos'), path: '/hotels/pos' },
              { label: t('crm.hotels.nav.stock'), path: '/hotels/stock' },
              { label: t('crm.hotels.nav.inventory'), path: '/hotels/inventory' },
            ],
          },
          {
            label: t('crm.nav.groupHotelsSales'),
            path: '/hotels/pricing',
            children: [
              { label: t('crm.nav.hotelsPricing'), path: '/hotels/pricing' },
              { label: t('crm.hotels.nav.revenue'), path: '/hotels/revenue' },
              { label: t('crm.nav.hotelsChannels'), path: '/hotels/channels' },
              { label: t('crm.hotels.nav.website'), path: '/hotels/website' },
              { label: t('crm.hotels.nav.tourOperators'), path: '/hotels/tour-operators' },
              { label: t('crm.hotels.nav.partners'), path: '/hotels/partners' },
            ],
          },
          {
            label: t('crm.nav.groupHotelsReports'),
            path: '/hotels/reports',
            children: [
              { label: t('crm.nav.hotelsReports'), path: '/hotels/reports' },
              { label: t('crm.nav.hotelsAnalytics'), path: '/hotels/analytics' },
              { label: t('crm.nav.hotelsReviews'), path: '/hotels/reviews' },
            ],
          },
        ],
      },

      /* ── ИИ ── */
      {
        label: t('crm.nav.aiOffice'),
        path: '/app/ai-office',
        icon: 'sparkles',
        section: 'ai',
        matchPaths: ['/app/ai-office', '/ai-office'],
        children: [
          { label: t('crm.nav.aiOfficeOffice'), path: '/app/ai-office', matchPaths: ['/app/ai-office', '/ai-office', '/ai-office/departments'] },
          { label: t('crm.nav.aiOfficeBrain'), path: '/app/ai-office/brain' },
          { label: t('crm.nav.aiOfficeConnect'), path: '/app/ai-office/connect' },
          { label: t('crm.nav.aiOfficePlan'), path: '/app/ai-office/plan' },
        ],
      },
      {
        label: t('crm.nav.aiEmployees'),
        path: '/app/ai-employees',
        icon: 'sparkles',
        section: 'ai',
        matchPaths: ['/app/ai-employees', '/ai-employees'],
        children: [
          { label: t('crm.nav.aiEmployeesDashboard'), path: '/app/ai-employees' },
          { label: t('crm.nav.aiEmployeesChoose'), path: '/app/ai-employees/choose' },
          { label: t('crm.nav.aiEmployeesApprovals'), path: '/app/ai-employees/approvals' },
          { label: t('crm.nav.aiEmployeesKnowledge'), path: '/app/ai-employees/knowledge' },
          {
            label: t('crm.nav.groupAnalytics'),
            path: '/app/ai-employees/insights',
            children: [
              { label: t('crm.nav.aiEmployeesInsights'), path: '/app/ai-employees/insights' },
              { label: t('crm.nav.aiEmployeesReports'), path: '/app/ai-employees/reports' },
              { label: t('crm.nav.aiEmployeesLogs'), path: '/app/ai-employees/logs' },
            ],
          },
        ],
      },

      /* ── Автоматизации и интеграции ── */
      {
        label: t('crm.nav.toolsAutomations'),
        path: '/app/automations',
        icon: 'bolt',
        section: 'integrations',
        matchPaths: ['/app/automations', '/automations'],
        children: [
          { label: t('crm.nav.automationsList'), path: '/app/automations' },
          {
            label: t('crm.nav.pendingApprovals'),
            path: '/app/automations/pending-approvals',
            matchPaths: ['/app/automations/pending-approvals', '/automations/pending-approvals'],
            countBadge: 'approvals',
          },
        ],
      },
      {
        label: t('crm.nav.integrationsHub'),
        path: '/app/integrations-hub',
        icon: 'plug',
        section: 'integrations',
        container: true,
        matchPaths: ['/app/integrations-hub', '/integrations-hub', '/app/migration', '/migration'],
        children: [
          { label: t('crm.nav.integrationsAll'), path: '/app/integrations-hub' },
          { label: t('crm.nav.marketingIntegrations'), path: '/app/integrations-hub?tab=marketing' },
          { label: t('crm.nav.migration'), path: '/app/migration', matchPaths: ['/app/migration', '/migration'] },
          {
            label: 'API',
            path: '/app/settings/api',
            children: [
              { label: t('crm.nav.settingsApi'), path: '/app/settings/api' },
              { label: t('crm.nav.apiTokens'), path: '/app/settings/api-tokens' },
            ],
          },
        ],
      },

      /* ── Настройки ── */
      {
        label: t('crm.nav.settings'),
        path: '/app/settings',
        icon: 'settings',
        section: 'settings',
        matchPaths: [
          '/app/settings',
          '/settings',
          '/app/staff',
          '/staff',
          '/app/departments',
          '/departments',
          '/app/profile',
          '/profile',
          '/app/contacts/duplicates',
          '/contacts/duplicates',
        ],
        children: [
          { label: t('crm.nav.settingsCompany'), path: '/app/settings' },
          { label: t('crm.nav.settingsAccount'), path: '/app/profile/overview', matchPaths: ['/app/profile', '/profile'] },
          {
            label: t('crm.nav.groupTeam'),
            path: '/app/staff',
            children: [
              { label: t('crm.nav.staffList'), path: '/app/staff' },
              { label: t('crm.nav.staffPermissions'), path: '/app/staff/permissions' },
              { label: t('crm.nav.departments'), path: '/app/departments' },
            ],
          },
          {
            label: t('crm.nav.groupData'),
            path: '/app/contacts/duplicates',
            children: [
              { label: t('crm.nav.deduplication'), path: '/app/contacts/duplicates' },
              { label: t('crm.nav.auditLog'), path: '/app/settings/audit-log' },
              { label: t('crm.nav.exportBackup'), path: '/app/settings/export' },
            ],
          },
        ],
      },
    ],
    [t, auraMenu, bookingBusinessType],
  );



  // ⌘K / Ctrl+K — палитра команд (поиск по записям и разделам), ⌘J / Ctrl+J — ИИ-ассистент.
  // Глобальный слушатель, а не привязка к конкретному инпуту — работает с любой точки страницы.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (!meta) return;
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      } else if (e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setNotificationsOpen(false);
        setAiAssistantOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Маппинг путей к ключам компонентов (после редиректа /app → короткие пути)
  const componentKeyForPath = (path: string): string | null => {
    const p = normalizeLayoutPath(path);
    if (p.startsWith('/leads/new')) return 'leads_create';
    if (p.startsWith('/leads/lost')) return 'leads_lost';
    if (p.startsWith('/leads/archive')) return 'leads_archive';
    if (p.startsWith('/leads/trash')) return 'leads_trash';
    if (p.startsWith('/leads/analytics')) return 'leads_analytics';
    if (p.startsWith('/leads/roi')) return 'leads_roi';
    if (p.startsWith('/leads')) return 'leads';
    if (p.startsWith('/calendar')) return 'team_calendar';
    if (p.startsWith('/bi') || p.startsWith('/analytics')) return 'analytics';
    if (p.startsWith('/aura')) return 'aura';
    if (p.startsWith('/ai-office')) return 'ai_office';
    if (p.startsWith('/ai-employees')) return 'ai_employees';
    if (p.startsWith('/helpdesk')) return 'helpdesk';
    if (p.startsWith('/esign')) return 'esign';
    if (p.startsWith('/media')) return 'media';
    if (p.startsWith('/staff') || p.startsWith('/departments')) return 'team';
    if (p.startsWith('/projects/analytics')) return 'projects_analytics';
    if (p.startsWith('/projects/board')) return 'projects_kanban';
    if (p.startsWith('/projects/calendar')) return 'projects_calendar';
    if (p.startsWith('/projects')) return 'projects';
    if (p.startsWith('/deals')) return 'deals';
    if (p.startsWith('/sales')) return 'sales';
    if (p.startsWith('/marketing/smm')) return 'marketing_smm';
    if (p.startsWith('/marketing/prospecting')) return 'marketing_prospecting';
    if (p.startsWith('/marketing/traffic')) return 'marketing_traffic';
    if (p.startsWith('/marketing/campaigns')) return 'marketing_campaigns';
    if (p.startsWith('/marketing/roi')) return 'marketing_roi';
    if (p.startsWith('/marketing/broadcasts')) return 'marketing_broadcasts';
    if (p.startsWith('/marketing/utms')) return 'marketing_utms';
    if (p.startsWith('/marketing/utm-links')) return 'marketing_utm_links';
    if (p.startsWith('/marketing/segments')) return 'marketing_segments';
    if (p.startsWith('/marketing/seo')) return 'marketing_seo';
    if (p.startsWith('/marketing/smm')) return 'marketing_smm';
    if (p.startsWith('/marketing/prospecting')) return 'marketing_prospecting';
    if (p.startsWith('/marketing')) return 'marketing';
    if (p.startsWith('/integrations-hub?tab=marketing')) return 'marketing_integrations';
    if (p.startsWith('/contacts/duplicates')) return 'deduplication';
    if (p.startsWith('/contacts')) return 'contacts';
    if (p.startsWith('/companies')) return 'companies';
    if (p.startsWith('/automations/pending-approvals')) return 'tools_approvals';
    if (p.startsWith('/automations')) return 'tools_automation';
    if (p.startsWith('/web-forms/settings')) return 'tools_web_forms_settings';
    if (p.startsWith('/web-forms')) return 'tools_web_forms';
    if (p.startsWith('/integrations-hub')) return 'tools_integrations';
    if (p.startsWith('/migration')) return 'tools_integrations';
    if (p.startsWith('/email')) return 'email';
    if (p.startsWith('/telegram/inbox')) return 'tools_telegram_inbox';
    if (p.startsWith('/telegram')) return 'telegram';
    if (p.startsWith('/whatsapp')) return 'whatsapp';
    if (p.startsWith('/instagram')) return 'instagram';
    if (p.startsWith('/settings')) return 'tools_settings';
    if (p.startsWith('/profile')) return 'tools_settings';
    if (p.startsWith('/chat')) return 'chat';
    if (p.startsWith('/client-accounts')) return 'client_accounts';
    if (p.startsWith('/workspace')) return 'custom_objects';
    if (p.startsWith('/products')) return 'products';
    if (p.startsWith('/bookings')) return 'bookings';
    if (p.startsWith('/hotels/reservations')) return 'hotels_reservations';
    if (p.startsWith('/hotels/partners') || p.startsWith('/hotels/inventory')) return 'hotels_partners';
    if (p.startsWith('/hotels/groups')) return 'hotels_groups';
    if (p.startsWith('/hotels/guests')) return 'hotels_guests';
    if (p.startsWith('/hotels/frontdesk')) return 'hotels_frontdesk';
    if (p.startsWith('/hotels/rack')) return 'hotels_rack';
    if (p.startsWith('/hotels/housekeeping')) return 'hotels_housekeeping';
    if (p.startsWith('/hotels/guest-care')) return 'hotels_guest_care';
    if (p.startsWith('/hotels/precheckin')) return 'hotels_precheckin';
    if (p.startsWith('/hotels/cashier') || p.startsWith('/hotels/night-audit')) return 'hotels_cashier';
    if (p.startsWith('/hotels/pos')) return 'hotels_pos';
    if (p.startsWith('/hotels/stock')) return 'hotels_stock';
    if (p.startsWith('/hotels/tour-operators')) return 'hotels_tour_operators';
    if (p.startsWith('/hotels/loyalty')) return 'hotels_loyalty';
    if (p.startsWith('/hotels/guest-register')) return 'hotels_guest_register';
    if (p.startsWith('/hotels/reports')) return 'hotels_analytics';
    if (p.startsWith('/hotels/revenue')) return 'hotels_revenue';
    if (p.startsWith('/hotels/channels')) return 'hotels_channels';
    if (p.startsWith('/hotels/website')) return 'hotels';
    if (p.startsWith('/hotels/pricing')) return 'hotels_pricing';
    if (p.startsWith('/hotels/calendar')) return 'hotels_calendar';
    if (p.startsWith('/hotels/analytics')) return 'hotels_analytics';
    if (p.startsWith('/hotels/reviews')) return 'hotels_reviews';
    if (p.startsWith('/hotels')) return 'hotels';
    if (p.startsWith('/telephony/sms')) return 'sms';
    if (p.startsWith('/sms')) return 'sms';
    if (p.startsWith('/telephony')) return 'phone_system';
    return null;
  };

  // Проверка, включен ли компонент
  const isComponentEnabled = (componentKey: string | null): boolean => {
    if (!componentKey) return true; // Если нет ключа компонента, разрешаем доступ
    if (!componentsLoaded) return true; // Пока загружаются, разрешаем доступ
    if (tenantComponents.length === 0) return true; // Если компоненты не загружены (ошибка), разрешаем доступ
    if (componentKey.startsWith('hotels_')) {
      const hotels = tenantComponents.find((c) => c.key === 'hotels');
      if (hotels && !hotels.enabled) return false;
    }
    if (componentKey.startsWith('projects_')) {
      const projects = tenantComponents.find((c) => c.key === 'projects');
      if (projects && !projects.enabled) return false;
    }
    if (componentKey.startsWith('leads_')) {
      const leads = tenantComponents.find((c) => c.key === 'leads');
      if (leads && !leads.enabled) return false;
    }
    if (componentKey.startsWith('marketing_')) {
      const marketing = tenantComponents.find((c) => c.key === 'marketing');
      if (marketing && !marketing.enabled) return false;
    }
    if (
      ['tools_automation', 'tools_approvals', 'tools_web_forms', 'tools_web_forms_settings', 'tools_integrations', 'tools_telegram_inbox', 'telegram', 'whatsapp', 'instagram'].includes(componentKey)
    ) {
      const tools = tenantComponents.find((c) => c.key === 'tools');
      if (tools && !tools.enabled) return false;
    }
    const component = tenantComponents.find((c) => c.key === componentKey);
    // Если компонент не найден в списке, разрешаем доступ (новый компонент)
    // Если найден, проверяем его статус
    // Для новых модулей (contacts, companies, automations) разрешаем доступ по умолчанию
    if (!component && ['contacts', 'companies', 'tools_automation', 'email', 'telegram', 'whatsapp', 'instagram', 'notes', 'custom_objects', 'products', 'bookings', 'hotels'].includes(componentKey)) {
      return true;
    }
    return component ? component.enabled : true;
  };

  /**
   * Платные модули «по запросу» (2026-11-22): если не подключены, пункт меню остаётся видимым с
   * пометкой «платно», а страница показывает экран с кнопкой «Запросить подключение» (заявка в pl1).
   */
  const onRequestKeyFor = (componentKey: string | null): string | null => {
    if (!componentKey || !componentsLoaded || tenantComponents.length === 0) return null;
    // раздел отелей при выключенных «Отелях» — это запрос на сами отели
    const key = componentKey.startsWith('hotels_') && !isComponentEnabled('hotels') ? 'hotels' : componentKey;
    if (!ON_REQUEST_COMPONENTS.has(key)) return null;
    const c = tenantComponents.find((x) => x.key === key);
    return c && !c.enabled ? key : null;
  };

  const permissionForPath = (path: string): PermissionKey | null => {
    const p = normalizeLayoutPath(path);
    if (p.startsWith('/leads')) return 'leads';
    if (p.startsWith('/projects')) return 'projects';
    if (p.startsWith('/deals')) return 'projects';
    if (p.startsWith('/staff/permissions')) return 'settings';
    if (p.startsWith('/staff')) return 'staff';
    if (p.startsWith('/departments')) return 'staff';
    if (p.startsWith('/settings')) return 'settings';
    // /profile — личный аккаунт пользователя, не требует прав (доступен всем)
    if (p.startsWith('/profile')) return null;
    if (p.startsWith('/contacts')) return 'contacts';
    if (p.startsWith('/companies')) return 'companies';
    if (p.startsWith('/automations')) return 'tools_automation';
    if (p.startsWith('/web-forms')) return 'tools_automation';
    if (p.startsWith('/integrations-hub')) return 'tools_automation';
    if (p.startsWith('/migration')) return 'leads';
    if (p.startsWith('/email')) return 'email';
    if (p.startsWith('/telegram')) return 'telegram';
    if (p.startsWith('/whatsapp')) return 'whatsapp';
    if (p.startsWith('/instagram')) return 'instagram';
    if (p.startsWith('/chat')) return 'chat';
    if (p.startsWith('/online-chat')) return 'chat';
    if (p.startsWith('/helpdesk')) return 'helpdesk';
    if (p.startsWith('/esign')) return 'esign';
    if (p.startsWith('/media')) return 'media';
    if (p.startsWith('/ai-employees')) return 'ai_employees';
    if (p.startsWith('/ai-office')) return 'ai_office';
    if (p.startsWith('/aura')) return 'analytics';
    if (p.startsWith('/client-accounts')) return 'client_accounts';
    if (p.startsWith('/analytics')) return 'analytics';
    if (p.startsWith('/bi')) return 'analytics';
    if (p.startsWith('/sales')) return 'sales';
    if (p.startsWith('/marketing')) return 'marketing';
    if (p.startsWith('/workspace')) return 'custom_objects';
    if (p.startsWith('/products')) return 'products';
    if (p.startsWith('/bookings')) return 'bookings';
    if (p.startsWith('/hotels')) return 'hotels';
    if (p.startsWith('/sms')) return 'telephony';
    if (p.startsWith('/telephony')) return 'telephony';
    if (p.startsWith('/contacts/duplicates')) return 'settings';
    return null;
  };

  const canAccess = (perm: PermissionKey | null) => {
    if (!perm) return true;

    // Роль из localStorage фиксируется на момент логина и не обновляется, пока сотрудник не
    // перезайдёт — после смены роли (Менеджер → Продажи и т.п.) это давало ложное «прав нет,
    // хотя они уже выданы» в навигации. currentStaff — свежая запись из /staff-users
    // (перезапрашивается при каждой загрузке layout), берём роль из неё, если она есть.
    const freshRole = currentStaff?.role ?? user?.role;
    if (freshRole === 'owner') return true;

    // userMatrix ключуется id из /staff-users (staff_users.id), а не users.id из localStorage —
    // это тот же id, которым владелец выбирает сотрудника на вкладке «Индивидуальные права».
    const userId = currentStaff?.id;
    const rawRole = freshRole;
    const matrixRole: StaffRole | null =
      typeof rawRole === 'string' &&
      (
        [
          'owner',
          'manager',
          'viewer',
          'finance',
          'sales',
          'developer',
          'support',
        ] as const
      ).includes(rawRole as StaffRole)
        ? (rawRole as StaffRole)
        : null;

    // Если матрица прав ещё не загружена — разрешаем доступ (избегаем мигания)
    if (!roleMatrix) return true;

    // Индивидуальное разрешение/запрет для конкретного сотрудника побеждает роль в обе стороны —
    // если owner явно запретил этому человеку раздел, роль его больше не открывает, и наоборот.
    const override = userId && userMatrix ? userMatrix[userId]?.[perm] : undefined;
    if (override !== undefined) return override;

    // 'ai_employees': руководители отделов проходят автоматически, даже без записи в матрице
    // ролей — тот же порядок, что и в RbacGuard на бэкенде (индивидуальный override уже
    // проверен выше и побеждает это правило).
    if ((perm === 'ai_employees' || perm === 'ai_office') && isDeptHead) return true;

    const rolePerms = matrixRole ? roleMatrix[matrixRole] ?? [] : [];
    return rolePerms.includes(perm);
  };

  // Тот же критерий, что скрывает пункт меню, применённый к ТЕКУЩЕМУ пути — если сотруднику
  // нельзя видеть раздел в меню, прямой переход по ссылке на него тоже не должен открывать
  // страницу (и, тем более, слать её собственные API-запросы, которые вернут сырой 403).
  const currentRoutePerm = permissionForPath(location.pathname);
  const currentRouteComponentKey = componentKeyForPath(location.pathname + location.search);
  const routeOnRequestKey = onRequestKeyFor(currentRouteComponentKey);
  const routeAllowed =
    (isComponentEnabled(currentRouteComponentKey) || !!routeOnRequestKey) && canAccess(currentRoutePerm);

  useEffect(() => {
    // staffLoaded — иначе currentStaff ещё undefined (staff=[] не успел прийти) и canAccess()
    // на секунду откатывается на user?.role из localStorage/сессии — при быстрой навигации между
    // двумя обычными страницами (а не с Главной, где есть время на фоновую загрузку) это давало
    // ложное «нет доступа» и редирект, хотя реальные права уже были верными.
    if (!permsLoaded || !componentsLoaded || !staffLoaded || !deptHeadLoaded) return;
    if (routeAllowed) return;
    if (location.pathname === '/dashboard') return;
    persistForbiddenNotice(location.pathname);
    navigate('/dashboard', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeAllowed, permsLoaded, componentsLoaded, staffLoaded, deptHeadLoaded, location.pathname]);

  /** Фильтр подпунктов по модулям тарифа и правам; пустые папки исчезают, папка ведёт на первый доступный пункт. */
  const filterNavChildren = (list?: NavChild[]): NavChild[] | undefined =>
    list
      ?.map((child) => {
        if (child.children?.length) {
          const kids = filterNavChildren(child.children) ?? [];
          return kids.length ? { ...child, path: kids[0].path, children: kids } : null;
        }
        const childKey = componentKeyForPath(child.path);
        if (!isComponentEnabled(childKey)) {
          // интеграции внутри подключённых «Отелей» (Channex, туроператоры) — тоже «по запросу»
          if (onRequestKeyFor(childKey) && isComponentEnabled('hotels')) return canAccess(permissionForPath(child.path)) ? { ...child, locked: true } : null;
          return null;
        }
        return canAccess(permissionForPath(child.path)) ? child : null;
      })
      .filter(Boolean) as NavChild[];

  const filteredNav = NAV.map((item) => {
    if (item.container) {
      const kids = filterNavChildren(item.children) ?? [];
      if (!kids.length) return null;
      return { ...item, path: navLeaves(kids)[0].path, children: kids };
    }
    // Проверка компонента
    const componentKey = item.path === '/app/automations' ? 'tools_automation' : componentKeyForPath(item.path);
    if (!isComponentEnabled(componentKey)) {
      if (onRequestKeyFor(componentKey) && canAccess(permissionForPath(item.path))) return { ...item, children: undefined, locked: true };
      return null;
    }

    // Проверка прав доступа
    const perm = permissionForPath(item.path);
    if (!canAccess(perm)) return null;

    // Фильтрация дочерних элементов
    const children = filterNavChildren(item.children);

    // Если у родителя есть дочерние элементы, но все они отфильтрованы, скрываем родителя
    if (
      item.children &&
      item.children.length > 0 &&
      (!children || children.length === 0) &&
      componentKey !== 'leads' &&
      componentKey !== 'marketing'
    ) {
      return null;
    }

    return { ...item, children };
  }).filter(Boolean) as NavItem[];

  // поиск по меню (командная палитра и поле в сайдбаре) — только по доступным пунктам
  const commandPaletteNavItems = filteredNav.flatMap((item) => [
    { label: item.label, path: item.path },
    ...navLeaves(item.children).map((c) => ({ label: c.label, path: c.path })),
  ]);

  const groupedNav = useMemo(() => {
    const buckets = new Map<NavSectionId, NavItem[]>();
    for (const id of NAV_SECTION_ORDER) buckets.set(id, []);
    for (const item of filteredNav) {
      buckets.get(item.section)?.push(item);
    }
    return NAV_SECTION_ORDER.map((id) => ({
      id,
      items: buckets.get(id) ?? [],
    })).filter((g) => g.items.length > 0);
  }, [filteredNav]);

  const navSectionTitle = (id: NavSectionId) => {
    switch (id) {
      case 'main':
        return t('crm.sidebar.sectionMain');
      case 'clients':
        return t('crm.sidebar.sectionClients');
      case 'communications':
        return t('crm.sidebar.sectionCommunications');
      case 'sales':
        return t('crm.sidebar.sectionSales');
      case 'marketing':
        return t('crm.sidebar.sectionMarketing');
      case 'operations':
        return t('crm.sidebar.sectionOperations');
      case 'work':
        return t('crm.sidebar.sectionWork');
      case 'ai':
        return t('crm.sidebar.sectionAi');
      case 'integrations':
        return t('crm.sidebar.sectionIntegrations');
      case 'settings':
        return t('crm.sidebar.sectionSettings');
      case 'tools':
        return t('crm.sidebar.sectionTools');
      default:
        return '';
    }
  };

  /** Пометка закрытого раздела в меню: «платно», либо «в тарифе», если позиция уже входит в тариф (нужно только включить). */
  const lockedBadgeText = (path: string): string => {
    const key = onRequestKeyFor(componentKeyForPath(path));
    const comp = key ? tenantComponents.find((c) => c.key === key) : null;
    if (!comp?.includedInPlan) return t('crm.moduleOnRequest.badge');
    const l = (i18n.language || 'ru').slice(0, 2);
    return l === 'en' ? 'in plan' : l === 'tr' ? 'planda' : l === 'uk' ? 'у тарифі' : 'в тарифе';
  };

  const renderNavBadge = (
    item: NavItem,
    sectionActive: boolean,
    compact: boolean,
  ): React.ReactNode => {
    if (item.locked) {
      if (compact) return <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber-400 border border-[#fafafa] z-10" />;
      return (
        <span className={`ml-auto shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${sectionActive ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'}`}>
          {lockedBadgeText(item.path)}
        </span>
      );
    }
    if (!item.countBadge) return null;
    if (item.countBadge === 'chat' || item.countBadge === 'approvals') {
      const count = item.countBadge === 'chat' ? unreadChats : pendingApprovalsCount;
      if (count <= 0) return null;
      const txt = count > 99 ? '99+' : String(count);
      if (compact) {
        return (
          <span className="absolute -right-1 -top-0.5 min-w-[16px] h-4 px-0.5 rounded-full bg-rose-500 text-[9px] font-bold text-white flex items-center justify-center leading-none border-2 border-[#fafafa] z-10">
            {count > 9 ? '9+' : txt}
          </span>
        );
      }
      return (
        <span
          className={`ml-auto shrink-0 min-h-5 min-w-5 px-1 rounded-md text-[11px] font-semibold tabular-nums flex items-center justify-center ${
            sectionActive ? 'bg-white/20 text-white' : 'bg-rose-500 text-white'
          }`}
        >
          {txt}
        </span>
      );
    }
    const val = item.countBadge === 'leads' ? navLeadCount : navProjectCount;
    if (val == null) return null;
    const txt = val > 999 ? '999+' : String(val);
    if (compact) {
      return (
        <span className="absolute -right-1 -top-0.5 min-w-[15px] h-4 px-0.5 rounded-md bg-neutral-300/90 text-[9px] font-semibold text-neutral-800 flex items-center justify-center leading-none border-2 border-[#fafafa] z-10">
          {val > 99 ? '99' : txt}
        </span>
      );
    }
    return (
      <span
        className={`ml-auto shrink-0 min-h-5 min-w-[1.25rem] px-1.5 rounded-md text-[11px] font-medium tabular-nums flex items-center justify-center ${
          sectionActive ? 'bg-white/15 text-white' : 'bg-neutral-200/90 text-neutral-700'
        }`}
      >
        {txt}
      </span>
    );
  };

  /** Папки третьего уровня: открыта, если внутри активная страница, или если её открыли вручную. */
  const [navGroupOpen, setNavGroupOpen] = useState<Record<string, boolean>>({});
  const [navQuery, setNavQuery] = useState('');

  const renderNavChildren = (item: NavItem, closeAfter?: () => void): React.ReactNode => {
    const activeLeaf = bestChildPath(pathname, item.children);
    const leafLink = (child: NavChild, nested: boolean) => (
      <NavLink
        key={`${child.path}|${child.label}`}
        to={child.path}
        onClick={(event) => handleNavClick(event, child.path, closeAfter)}
        className={() =>
          [
            'flex items-center gap-2 rounded-lg transition-colors',
            nested ? 'text-[12.5px] px-2.5 py-1.5' : 'text-[13px] px-2.5 py-1.5',
            activeLeaf === child.path ? 'bg-[#f0f0f0] text-neutral-900 font-medium' : 'text-neutral-600 hover:bg-neutral-100',
          ].join(' ')
        }
      >
        <span className="truncate flex-1">{child.label}</span>
        {renderChildBadge(child)}
      </NavLink>
    );
    return (
      <div className="lv-reveal mt-0.5 mb-1.5 ml-[18px] pl-2 border-l border-neutral-200/90 space-y-0.5">
        {(item.children || []).map((child) => {
          if (!child.children?.length) return leafLink(child, false);
          const key = `${item.path}|${child.label}`;
          const hasActive = navLeaves(child.children).some((c) => c.path === activeLeaf);
          const open = navGroupOpen[key] ?? hasActive;
          return (
            <div key={key}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setNavGroupOpen((prev) => ({ ...prev, [key]: !open }))}
                className={[
                  'w-full flex items-center justify-between gap-2 text-[13px] px-2.5 py-1.5 rounded-lg transition-colors',
                  hasActive && !open ? 'text-neutral-900 font-medium' : 'text-neutral-600',
                  'hover:bg-neutral-100',
                ].join(' ')}
              >
                <span className="truncate">{child.label}</span>
                <span className="shrink-0 text-neutral-400">
                  <NavChevronDown expanded={open} />
                </span>
              </button>
              {open && (
                <div className="lv-reveal mt-0.5 mb-1 ml-2.5 pl-2 border-l border-neutral-200/90 space-y-0.5">
                  {child.children.map((leaf) => leafLink(leaf, true))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  /** Результаты поиска по меню: конечные пункты доступных разделов с путём «Раздел › Папка». */
  const navSearchResults = (() => {
    const raw = navQuery.trim().toLowerCase();
    if (!raw) return [];
    // «телег» находит «Telegram», «вотсап» — «WhatsApp»: запрос ещё и латиницей
    const RU = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';
    const LAT = ['a', 'b', 'v', 'g', 'd', 'e', 'e', 'zh', 'z', 'i', 'y', 'k', 'l', 'm', 'n', 'o', 'p', 'r', 's', 't', 'u', 'f', 'h', 'ts', 'ch', 'sh', 'sch', '', 'y', '', 'e', 'yu', 'ya'];
    const lat = raw.replace(/[а-яё]/g, (ch) => LAT[RU.indexOf(ch)] ?? ch);
    const hit = (text: string) => {
      const v = text.toLowerCase();
      return v.includes(raw) || (lat !== raw && v.includes(lat));
    };
    const out: Array<{ label: string; trail: string; path: string }> = [];
    const seen = new Set<string>();
    const push = (label: string, trail: string, path: string) => {
      const key = `${path}|${label}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ label, trail, path });
    };
    for (const item of filteredNav) {
      if (!item.children?.length) {
        if (hit(item.label) || hit(item.path)) push(item.label, navSectionTitle(item.section), item.path);
        continue;
      }
      const parentHit = hit(item.label);
      for (const child of item.children) {
        if (child.children?.length) {
          const groupHit = parentHit || hit(child.label);
          for (const leaf of child.children) {
            if (groupHit || hit(leaf.label) || hit(leaf.path)) push(leaf.label, `${item.label} › ${child.label}`, leaf.path);
          }
        } else if (parentHit || hit(child.label) || hit(child.path)) {
          push(child.label, item.label, child.path);
        }
      }
    }
    return out.slice(0, 40);
  })();

  const renderNavSearch = (closeAfter?: () => void): React.ReactNode =>
    sidebarCollapsed && !closeAfter ? (
      <button
        type="button"
        title={t('crm.sidebar.searchPlaceholder')}
        aria-label={t('crm.sidebar.searchPlaceholder')}
        onClick={() => setCommandPaletteOpen(true)}
        className="w-full mb-3 flex justify-center rounded-lg py-2 text-neutral-500 hover:bg-neutral-100"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </button>
    ) : (
      <div className={closeAfter ? 'mb-3' : 'sticky top-0 z-10 -mx-0.5 px-0.5 pb-3 bg-[#fafafa]'}>
        {/* flex, а не absolute: лупа, текст и кнопка очистки всегда на одной оси */}
        <label className="group flex h-9 items-center gap-2 rounded-[10px] border border-[#e7e7e7] bg-white pl-2.5 pr-1.5 transition-[border-color,box-shadow] duration-150 focus-within:border-[#222] focus-within:shadow-[0_0_0_3px_rgba(34,34,34,0.06)]">
          <svg className="shrink-0 text-neutral-400 group-focus-within:text-neutral-700" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="text"
            inputMode="search"
            autoComplete="off"
            spellCheck={false}
            value={navQuery}
            onChange={(e) => setNavQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setNavQuery('');
              if (e.key === 'Enter' && navSearchResults[0]) {
                navigate(toLegacyNavPath(navSearchResults[0].path));
                setNavQuery('');
                closeAfter?.();
              }
            }}
            placeholder={t('crm.sidebar.searchPlaceholder')}
            aria-label={t('crm.sidebar.searchPlaceholder')}
            className="min-w-0 flex-1 bg-transparent text-[13px] leading-none text-neutral-900 placeholder:text-neutral-400 outline-none border-0 p-0 focus:ring-0"
          />
          {navQuery ? (
            <button
              type="button"
              onClick={() => setNavQuery('')}
              aria-label={t('crm.sidebar.searchClear')}
              title={t('crm.sidebar.searchClear')}
              className="lv-press grid h-6 w-6 shrink-0 place-items-center rounded-[7px] border border-[#e7e7e7] bg-white text-neutral-500 transition-colors hover:border-[#cfcfcf] hover:text-neutral-900"
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          ) : !closeAfter ? (
            <kbd className="shrink-0 rounded-[6px] border border-[#e7e7e7] bg-[#fafafa] px-1.5 py-0.5 font-mono text-[10px] leading-none text-neutral-400">
              {typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}
            </kbd>
          ) : null}
        </label>
      </div>
    );

  /** Вместо меню — найденные пункты (пока в поле поиска есть текст). */
  const renderNavSearchResults = (closeAfter?: () => void): React.ReactNode => (
    <div className="space-y-0.5">
      {navSearchResults.length ? (
        navSearchResults.map((r) => (
          <NavLink
            key={`${r.path}|${r.label}|${r.trail}`}
            to={r.path}
            onClick={(event) => {
              setNavQuery('');
              handleNavClick(event, r.path, closeAfter);
            }}
            className="flex flex-col px-2.5 py-1.5 rounded-lg hover:bg-neutral-100"
          >
            <span className="text-[13px] text-neutral-900 truncate">{r.label}</span>
            <span className="text-[11px] text-neutral-500 truncate">{r.trail}</span>
          </NavLink>
        ))
      ) : (
        <div className="px-2.5 py-3 text-[12.5px] text-neutral-500">{t('crm.sidebar.searchEmpty')}</div>
      )}
    </div>
  );

  const renderChildBadge = (child: NavChild): React.ReactNode => {
    if (child.locked) {
      return <span className="ml-auto shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">{lockedBadgeText(child.path)}</span>;
    }
    if (child.countBadge !== 'approvals') return null;
    if (pendingApprovalsCount <= 0) return null;
    return (
      <span className="ml-auto shrink-0 min-h-5 min-w-5 px-1 rounded-md text-[11px] font-semibold tabular-nums flex items-center justify-center bg-rose-500 text-white">
        {pendingApprovalsCount > 99 ? '99+' : pendingApprovalsCount}
      </span>
    );
  };

  const pathname = location.pathname;
  const scored = filteredNav
    .map((item) => ({ item, score: itemMatchScore(pathname, item) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  /**
   * У Workspace нет обычного пункта в NAV (вместо него отдельный блок
   * WorkspaceAreaSwitcher/WorkspaceSidebarBlock под меню), поэтому scored
   * всегда пуст на /workspace/* — без этого фолбэка activeRoot тихо
   * откатывался на NAV[0] (Главная), путая и заголовок, и подсветку меню.
   */
  const isWorkspacePath = normalizeLayoutPath(pathname).startsWith('/workspace');
  const workspaceVirtualNavItem: NavItem = {
    label: t('crm.workspace.area.homeTitle'),
    path: '/workspace',
    icon: 'folder',
    section: 'main',
  };
  const activeRoot =
    scored[0]?.item ?? (isWorkspacePath ? workspaceVirtualNavItem : filteredNav[0] ?? NAV[0]);

  const isSectionOpen = (path: string) => {
    if (moduleOverride && moduleOverride.at === activeRoot?.path) return moduleOverride.open === path;
    return activeRoot?.path === path;
  };

  const toggleSection = (path: string) => {
    const at = activeRoot?.path ?? '';
    setModuleOverride({ open: isSectionOpen(path) ? null : path, at });
  };

  const activeChildPath = bestChildPath(pathname, activeRoot.children);
  const activeChild = navLeaves(activeRoot.children).find((child) => child.path === activeChildPath) || null;

  const headerSubtitle = activeChild
    ? `${activeRoot.label} · ${activeChild.label}`
    : activeRoot.label;
  const canOpenWorkspace = isComponentEnabled('custom_objects');
  const normPathForWs = normalizeLayoutPath(pathname);
  const workspaceAreaRouteMatch = normPathForWs.match(
    /^\/workspace\/areas\/([0-9a-f-]{36})/i,
  );
  const activeWorkspaceAreaIdForSwitcher =
    workspaceAreaRouteMatch?.[1] ?? sidebarWorkspaceAreaId;

  // инициалы для аватарки
  const initials = (() => {
    const raw = user?.name || user?.email || 'U';
    const safe = typeof raw === 'string' ? raw : String(raw);

    return safe
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join('');
  })();

  const headerAvatarSrc = resolvePublicAssetUrl(
    typeof user?.avatarUrl === 'string' && user.avatarUrl.trim()
      ? user.avatarUrl
      : null,
  );

  const sidebarTenantName = tenantNameDisplay ?? getStoredTenantName();

  return (
    <div className="lv-crm h-full flex bg-lumiva-bg text-lumiva-accent">
      {/* SIDEBAR — только на md+ (узкий режим: только иконки + кнопка на грани) */}
      <div
        className="relative hidden md:flex shrink-0"
        onMouseLeave={() => setSidebarEdgeHover(false)}
      >
        <aside
          className={`flex flex-col h-full min-h-0 bg-[#fafafa] border-r border-neutral-200/90 py-5 transition-[width,padding] duration-200 ease-out ${
            sidebarCollapsed ? 'w-[4.5rem] px-2' : 'w-[17.5rem] px-3'
          }`}
        >
        {/* Компания */}
        <div
          className={`flex items-center gap-3 mb-6 shrink-0 ${sidebarCollapsed ? 'justify-center' : ''}`}
        >
          <img
            src={sidebarBrandLogoSrc}
            alt=""
            onError={() => {
              if (tenantLogoUrl?.trim()) setTenantLogoFailed(true);
            }}
            className="h-9 w-9 rounded-2xl object-cover shadow-[0_10px_30px_rgba(34,34,34,0.18)] ring-1 ring-slate-200/80 bg-white"
          />
          <div className={`min-w-0 flex-1 ${sidebarCollapsed ? 'hidden' : ''}`}>
            <div className="text-[13px] font-semibold text-neutral-900 truncate tracking-tight">
              {sidebarTenantName || t('crm.sidebar.brandFallback')}
            </div>
            <div className="text-[11px] text-neutral-500">{t('crm.common.adminLabel')}</div>
          </div>
        </div>

        {/* Навигация (desktop) + рабочие области сразу под пунктами меню (общий скролл) */}
        <nav data-tour="app-nav" className="flex-1 min-h-0 overflow-y-auto text-[14px] leading-snug pr-0.5 text-neutral-800">
          {(!componentsLoaded || !permsLoaded || !staffLoaded || !deptHeadLoaded) ? (
            // Показываем скелетон загрузки вместо меню
            <div className="space-y-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="w-full h-10 rounded-xl bg-neutral-200/60 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
            {renderNavSearch()}
            {navQuery.trim() && !sidebarCollapsed ? renderNavSearchResults() : null}
            {!(navQuery.trim() && !sidebarCollapsed) && groupedNav.map(({ id: sectionId, items: secItems }, sectionIdx) => {
              return (
              <div key={sectionId} className={sectionIdx > 0 ? 'mt-1' : ''}>
                {!sidebarCollapsed && (
                  <div
                    className={`px-2.5 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500 ${
                      sectionIdx === 0 ? 'pt-0.5 pb-1.5' : 'pt-4 pb-1.5'
                    }`}
                  >
                    {navSectionTitle(sectionId)}
                  </div>
                )}
                <div className="space-y-0.5">
                  {secItems.map((item) => {
            const hasChildren = !!item.children?.length;
            const open = hasChildren && isSectionOpen(item.path);
            const sectionActive = activeRoot.path === item.path;
            const Icon = NAV_ICON_MAP[item.icon];

            return (
              <div key={item.path}>
                <NavLink
                  to={item.path}
                  title={sidebarCollapsed ? item.label : undefined}
                  onClick={(event) => handleNavClick(event, item.path)}
                  className={() =>
                    [
                      'w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2.5 transition-colors duration-150',
                      sidebarCollapsed ? 'justify-center' : 'justify-between',
                      sectionActive
                        ? 'bg-[#1a1a1a] text-white shadow-sm'
                        : 'text-neutral-700 hover:bg-neutral-100/90',
                    ].join(' ')
                  }
                >
                  <span
                    className={`flex items-center gap-2.5 min-w-0 ${sidebarCollapsed ? 'justify-center' : 'flex-1'}`}
                  >
                    <span className="relative inline-flex shrink-0">
                      <Icon
                        className={
                          sectionActive ? 'text-white' : 'text-neutral-500'
                        }
                      />
                      {sidebarCollapsed ? renderNavBadge(item, sectionActive, true) : null}
                    </span>
                    <span className={sidebarCollapsed ? 'sr-only' : 'truncate flex-1 text-left font-normal'}>
                      {item.label}
                    </span>
                    {!sidebarCollapsed ? renderNavBadge(item, sectionActive, false) : null}
                  </span>
                  {hasChildren && !sidebarCollapsed && (
                    <button
                      type="button"
                      className={`ml-1 shrink-0 inline-flex items-center justify-center rounded-md p-0.5 ${
                        sectionActive
                          ? 'text-white/70 hover:bg-white/10'
                          : 'text-neutral-400 hover:bg-neutral-200/70'
                      }`}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        toggleSection(item.path);
                      }}
                      aria-expanded={open}
                    >
                      <NavChevronDown expanded={open} />
                    </button>
                  )}
                </NavLink>

                {hasChildren && open && !sidebarCollapsed && renderNavChildren(item)}
              </div>
            );
                  })}
                </div>
              </div>
              );
            })}

          {canOpenWorkspace && !(navQuery.trim() && !sidebarCollapsed) && (
            <div className="mt-2 min-w-0 border-t border-neutral-200/90 pt-3">
              <WorkspaceAreaSwitcher
                compact={sidebarCollapsed}
                activeAreaId={activeWorkspaceAreaIdForSwitcher}
              />
              <WorkspaceSidebarBlock
                enabled
                compact={sidebarCollapsed}
                workspaceAreaIdFilter={sidebarWorkspaceAreaId}
                flushTop
              />
            </div>
          )}
            </>
          )}
        </nav>

        <div
          className={`mt-auto pt-5 shrink-0 border-t border-neutral-200/90 text-[11px] text-neutral-600 ${
            sidebarCollapsed ? 'flex flex-col items-center gap-2' : ''
          }`}
        >
          {!sidebarCollapsed && (
            <div className="flex items-center gap-3 mb-3 px-0.5">
              <button
                type="button"
                onClick={() => {
                  window.location.href = '/app/profile/overview';
                }}
                className="h-10 w-10 shrink-0 rounded-full bg-neutral-200/70 border border-neutral-200/90 overflow-hidden flex items-center justify-center hover:bg-neutral-200 transition-colors"
                aria-label={t('crm.nav.settingsAccount')}
              >
                {headerAvatarSrc ? (
                  <img src={headerAvatarSrc} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span className="text-[12px] font-semibold text-neutral-700">
                    {initials.slice(0, 2) || 'U'}
                  </span>
                )}
              </button>
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  className="text-left w-full min-w-0"
                  onClick={() => {
                    window.location.href = '/app/profile/overview';
                  }}
                >
                  <div className="text-[13px] font-semibold text-neutral-900 truncate">
                    {user?.name ?? t('crm.common.user')}
                  </div>
                  <div className="text-[10px] uppercase tracking-[0.14em] text-neutral-500 truncate">
                    {staffRoleLabel}
                  </div>
                </button>
              </div>
              <button
                type="button"
                className="shrink-0 p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-200/60 transition-colors"
                title={t('crm.nav.settingsAccount')}
                aria-label={t('crm.nav.settingsAccount')}
                onClick={() => {
                  window.location.href = '/app/profile/overview';
                }}
              >
                <NavIconDots className="text-neutral-600" />
              </button>
            </div>
          )}
          {sidebarCollapsed && (
            <button
              type="button"
              title={user?.name ?? t('crm.common.user')}
              onClick={() => (window.location.href = '/app/profile/overview')}
              className="inline-flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-slate-100 text-[11px] font-semibold text-lumiva-accent border border-slate-200 hover:bg-slate-200"
            >
              {headerAvatarSrc ? (
                <img src={headerAvatarSrc} alt="" className="h-full w-full object-cover" />
              ) : (
                initials.slice(0, 2) || 'U'
              )}
            </button>
          )}
        </div>
      </aside>

        <div
          className="absolute top-0 right-0 bottom-0 z-50 flex w-5 translate-x-1/2 items-center justify-center"
          onMouseEnter={() => setSidebarEdgeHover(true)}
        >
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            title={
              sidebarCollapsed
                ? t('crm.sidebar.expandSidebar')
                : t('crm.sidebar.collapseSidebar')
            }
            aria-label={
              sidebarCollapsed
                ? t('crm.sidebar.expandSidebar')
                : t('crm.sidebar.collapseSidebar')
            }
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-sky-200 bg-white text-slate-600 shadow-md transition-opacity hover:bg-sky-50 ${
              sidebarCollapsed || sidebarEdgeHover ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            {sidebarCollapsed ? (
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
              </svg>
            ) : (
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* MAIN */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="crm-main-header relative z-30 h-14 border-b border-slate-200 bg-white/95 backdrop-blur flex items-center justify-between px-3 md:px-6 shadow-[0_10px_30px_rgba(17,24,39,0.05)]">
          <div className="flex items-center gap-2">
            {/* Бургер — только на мобиле */}
            <button
              type="button"
              data-tour="app-nav"
              className="md:hidden mr-1 inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-lumiva-accent hover:-translate-y-[1px] hover:shadow-[0_12px_30px_rgba(17,24,39,0.08)] transition-all"
              onClick={() => setMobileOpen((v) => !v)}
            >
              <span className="sr-only">{t('crm.header.openMenu')}</span>
              <div className="space-y-0.5">
                <span className="block h-[2px] w-4 bg-lumiva-accent rounded-full" />
                <span className="block h-[2px] w-4 bg-lumiva-accent rounded-full" />
                <span className="block h-[2px] w-4 bg-lumiva-accent rounded-full" />
              </div>
            </button>

            <div>
              <div className="text-[11px] uppercase tracking-[0.2em] text-slate-500">
                {activeRoot?.label ?? t('crm.nav.dashboard')}
              </div>
              <div className="text-sm font-semibold text-lumiva-accent">
                {headerSubtitle}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>{t('crm.header.realtime')}</span>
            </div>

            <select
              value={(i18n.language || 'ru').slice(0, 2)}
              onChange={(e) => setAppLanguage(e.target.value as 'ru' | 'en' | 'tr')}
              className="hidden sm:inline-flex rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-200"
              aria-label={t('crm.common.language')}
              title={t('crm.common.language')}
            >
              <option value="ru">{t('lang.ru')}</option>
              <option value="en">{t('lang.en')}</option>
              <option value="tr">{t('lang.tr')}</option>
            </select>

            <button
              type="button"
              onClick={() => {
                setNotificationsOpen(false);
                setAiAssistantOpen(true);
              }}
              data-tour="app-ai"
              className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-300 bg-white shadow-sm transition hover:border-zinc-400 hover:bg-zinc-50 hover:shadow"
              title={t('crm.header.aiAssistant')}
              aria-label={t('crm.header.aiAssistant')}
            >
              <AiAssistantTriggerIcon className="h-5 w-5 text-zinc-900" />
            </button>

            <div className="hidden sm:flex items-center gap-2">
              <button
                type="button"
                onClick={() => (window.location.href = '/app/chat')}
                data-tour="app-messages"
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white shadow-sm hover:shadow transition"
                title={t('crm.header.newMessages')}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-5 w-5 text-slate-500"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.6}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M7 8h10M7 12h6m-6 4h4m8-2a4 4 0 0 1-4 4H8l-4 3V6a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v10Z"
                  />
                </svg>
                {unreadChats > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] flex items-center justify-center font-semibold shadow">
                    {unreadChats}
                  </span>
                )}
              </button>

              <div
                className="relative z-[1000]"
                ref={notificationsRef}
                onMouseEnter={() => setNotificationsPreviewOpen(true)}
                onMouseLeave={() => setNotificationsPreviewOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => setNotificationsOpen((v) => !v)}
                  data-tour="app-notifications"
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white shadow-sm hover:shadow transition"
                  title={t('crm.header.notifications')}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-5 w-5 text-slate-500"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={1.6}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15 17h-6a3 3 0 0 1-3-3v-2a6 6 0 1 1 12 0v2a3 3 0 0 1-3 3Z"
                    />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M10 21h4" />
                  </svg>
                  {(taskNotifications.some((n) => !n.isDone) || inAppUnread > 0) && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] flex items-center justify-center font-semibold shadow">
                      {taskNotifications.filter((n) => !n.isDone).length + inAppUnread}
                    </span>
                  )}
                </button>

                {notificationsPreviewOpen && (filteredNotifications.length > 0 || inAppUnread > 0) && (
                  <div className="lv-pop absolute right-0 z-[1000] mt-2 w-64 rounded-2xl border border-slate-200 bg-white shadow-xl p-3 text-xs text-slate-700">
                    <div className="text-[11px] uppercase tracking-[0.2em] text-slate-400 mb-2">
                      {t('crm.header.notifications')}
                    </div>
                    <div className="space-y-1">
                      {filteredNotifications.slice(0, 3).map((item) => (
                        <div key={item.taskId} className="truncate">
                          {item.task.title}
                        </div>
                      ))}
                      {inAppUnread > 0 && (
                        <div className="truncate font-medium text-slate-900">
                          Системные: {inAppUnread} новых
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Профиль — скрыт на самых маленьких, виден на sm+ */}
            <button
              onClick={() => (window.location.href = '/app/profile/overview')}
              data-tour="app-profile"
              className="hidden sm:flex items-center gap-2 text-xs text-slate-600 hover:text-lumiva-accent"
            >
              <span className="h-7 w-7 shrink-0 overflow-hidden rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-[11px] font-semibold text-lumiva-accent">
                {headerAvatarSrc ? (
                  <img src={headerAvatarSrc} alt="" className="h-full w-full object-cover" />
                ) : (
                  initials
                )}
              </span>
              <span className="flex flex-col items-start">
                <span className="text-[11px] leading-tight">
                  {user?.name || user?.email || t('crm.common.user')}
                </span>
                <span className="text-[10px] uppercase tracking-[0.16em] text-slate-400">
                  {staffRoleLabel}
                </span>
              </span>
            </button>

            <button
              onClick={handleLogout}
              className="hidden sm:inline-flex px-3 py-1.5 text-xs rounded-xl border border-slate-200 text-lumiva-accent hover:bg-slate-100 transition-colors"
            >
              {t('crm.common.logout')}
            </button>
          </div>
        </header>

        {(accessState === 'read_only' || accessState === 'grace') && !billingLocked && (
          <div
            className={`flex items-center justify-between gap-3 border-b px-3 py-2 text-xs md:px-6 ${
              accessState === 'read_only' ? 'border-[#f0c8cf] bg-[#fbecef] text-[#9a1f31]' : 'border-[#f0d9a8] bg-[#fbf2dc] text-[#7a4a09]'
            }`}
          >
            <span className="font-medium">{t(accessState === 'read_only' ? 'crm.billingState.readOnly' : 'crm.billingState.grace')}</span>
            <button
              type="button"
              onClick={() => navigate('/settings?tab=billing')}
              className="shrink-0 rounded-lg border border-current bg-white px-2.5 py-1 font-medium"
            >
              {t('crm.billingState.cta')}
            </button>
          </div>
        )}
        {trialDaysLeft !== null && !billingLocked && !trialBannerDismissed && (
          <div className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs md:px-6">
            <span className="font-medium text-amber-900">
              {t('crm.trial.banner', { count: trialDaysLeft })}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => navigate('/settings?tab=billing')}
                className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100 transition-colors"
              >
                {t('crm.trial.cta')}
              </button>
              <button
                type="button"
                onClick={() => setTrialBannerDismissed(true)}
                aria-label={t('crm.trial.dismiss')}
                className="text-amber-700 hover:text-amber-900"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {forbiddenNotice && (
          <div className="flex items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-3 py-2 text-xs md:px-6">
            <span className="text-rose-800">
              <span className="font-medium">{t('crm.errors.accessDeniedTitle')}.</span>{' '}
              {t('crm.errors.accessDeniedText')}
            </span>
            <button
              type="button"
              onClick={() => setForbiddenNotice(null)}
              aria-label={t('crm.trial.dismiss')}
              className="shrink-0 text-rose-700 hover:text-rose-900"
            >
              ×
            </button>
          </div>
        )}

        {notificationsOpen && (
          <div className="fixed inset-0 z-[3000]">
            <div
              className="lv-backdrop absolute inset-0 bg-black/20"
              onClick={() => setNotificationsOpen(false)}
            />
            <div
              ref={notificationsPanelRef}
              className="lv-sheet-right absolute right-0 top-0 h-full w-full max-w-md bg-white border-l border-slate-200 shadow-2xl flex flex-col"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
                <div>
                  <div className="text-[11px] uppercase tracking-[0.2em] text-slate-400">
                    {t('crm.header.notifications')}
                  </div>
                  <div className="text-sm font-semibold text-slate-900">
                    {t('crm.notifications.title')}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setHelpdeskQuickRequestOpen(true)}
                    className="px-3 py-1.5 text-[11px] font-semibold rounded-full bg-lumiva-accent text-white hover:bg-lumiva-accent-hover whitespace-nowrap"
                    title="Отправить обращение в поддержку"
                  >
                    + Заявка в поддержку
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotificationsOpen(false)}
                    className="h-8 w-8 rounded-full border border-slate-200 text-slate-500 hover:text-slate-900"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setNotificationsTab('assigned')}
                    className={`px-3 py-1.5 text-[11px] rounded-full border ${
                      notificationsTab === 'assigned'
                        ? 'border-slate-900 text-slate-900 bg-slate-100'
                        : 'border-slate-200 text-slate-500'
                    }`}
                  >
                    {t('crm.notifications.tabs.assigned')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotificationsTab('mentioned')}
                    className={`px-3 py-1.5 text-[11px] rounded-full border ${
                      notificationsTab === 'mentioned'
                        ? 'border-slate-900 text-slate-900 bg-slate-100'
                        : 'border-slate-200 text-slate-500'
                    }`}
                  >
                    {t('crm.notifications.tabs.mentioned')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotificationsTab('all')}
                    className={`px-3 py-1.5 text-[11px] rounded-full border ${
                      notificationsTab === 'all'
                        ? 'border-slate-900 text-slate-900 bg-slate-100'
                        : 'border-slate-200 text-slate-500'
                    }`}
                  >
                    {t('crm.notifications.tabs.all')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotificationsTab('system')}
                    className={`px-3 py-1.5 text-[11px] rounded-full border flex items-center gap-1.5 ${
                      notificationsTab === 'system'
                        ? 'border-slate-900 text-slate-900 bg-slate-100'
                        : 'border-slate-200 text-slate-500'
                    }`}
                  >
                    Системные
                    {inAppUnread > 0 && (
                      <span className="inline-flex items-center justify-center h-4 min-w-[16px] rounded-full bg-rose-500 text-white text-[9px] font-bold px-1">
                        {inAppUnread > 99 ? '99+' : inAppUnread}
                      </span>
                    )}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={filterProjectId}
                    onChange={(e) => setFilterProjectId(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-slate-200 text-[11px]"
                  >
                    <option value="">
                      {t('crm.notifications.filters.project')}
                    </option>
                    {Array.from(
                      new Map(
                        taskNotifications.map((item) => [
                          item.projectId,
                          item.projectName,
                        ]),
                      ),
                    ).map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={filterStatus}
                    onChange={(e) =>
                      setFilterStatus(e.target.value as ProjectTask['status'] | '')
                    }
                    className="px-2 py-1 rounded-lg border border-slate-200 text-[11px]"
                  >
                    <option value="">
                      {t('crm.notifications.filters.status')}
                    </option>
                    {statusOptions.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-slate-400">
                    {t('crm.notifications.sort.overdue')}
                  </span>
                </div>
                {notificationsTab === 'system' ? (
                  <div className="space-y-2">
                    {inAppLoading && <div className="text-xs text-slate-500">Загрузка…</div>}
                    {!inAppLoading && inAppNotifications.length === 0 && (
                      <div className="text-xs text-slate-500">Нет системных уведомлений</div>
                    )}
                    {!inAppLoading && inAppUnread > 0 && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => markAllNotificationsRead().then(() => {
                            setInAppNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
                            setInAppUnread(0);
                          })}
                          className="text-[11px] text-slate-400 hover:text-slate-700"
                        >
                          Отметить все прочитанными
                        </button>
                      </div>
                    )}
                    {inAppNotifications.map((n) => {
                      const link = systemNotificationLink(n);
                      const label = systemNotificationTypeLabel(n);
                      return (
                        <div
                          key={n.id}
                          onClick={() => openSystemNotification(n)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              openSystemNotification(n);
                            }
                          }}
                          className={`rounded-2xl border p-3 transition-colors ${
                            n.isRead ? 'border-slate-200 bg-white' : 'border-slate-300 bg-slate-50'
                          } ${link || !n.isRead ? 'cursor-pointer hover:border-slate-400' : 'cursor-default'}`}
                        >
                          <div className="flex items-start gap-2">
                            {!n.isRead && <span className="mt-1.5 h-2 w-2 rounded-full bg-rose-500 flex-shrink-0" />}
                            <div className="flex-1 min-w-0">
                              <div className="mb-1 flex items-center gap-2">
                                <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500">
                                  {label}
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  {new Date(n.createdAt).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                </span>
                              </div>
                              {n.title && (
                                <div className="text-xs font-semibold text-slate-900 mb-0.5">{n.title}</div>
                              )}
                              <div className="text-xs text-slate-700 whitespace-pre-wrap">{n.body}</div>
                              {link ? (
                                <div className="mt-2 text-[11px] font-semibold text-slate-900">
                                  Открыть
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <>
                {notificationsLoading && (
                  <div className="text-xs text-slate-500">
                    {t('crm.notifications.loading')}
                  </div>
                )}
                {!notificationsLoading &&
                  filteredNotifications.length === 0 &&
                  filteredCommentMentions.length === 0 && (
                    <div className="text-xs text-slate-500">
                      {t('crm.notifications.empty')}
                    </div>
                  )}
                {filteredCommentMentions.map((item) => (
                  <div
                    key={`comment-${item.entityKind}-${item.projectId || item.leadId}-${item.commentId}`}
                    className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm cursor-pointer hover:border-slate-300"
                    onClick={() =>
                      navigate(
                        item.entityKind === 'lead'
                          ? `/leads/${item.leadId}`
                          : `/projects/${item.projectId}?tab=comments`,
                      )
                    }
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-500">
                          {t('crm.notifications.commentMention', 'Упоминание в комментарии')}
                        </div>
                        <div className="mt-1 text-sm text-slate-800 line-clamp-2">{item.text}</div>
                        <div className="mt-1 inline-flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="inline-flex items-center rounded-full border border-slate-200 px-2 py-0.5">
                            {item.projectName}
                          </span>
                          <span>{item.author} · {item.createdAt}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        title={t('crm.notifications.dismiss', 'Скрыть')}
                        onClick={(e) => {
                          e.stopPropagation();
                          dismissMention(`comment:${item.commentId}`);
                        }}
                        className="shrink-0 h-6 w-6 flex items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
                {filteredNotifications.map((item) => (
                  <div
                    key={`${item.projectId}-${item.taskId}`}
                    className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          {item.task.title}
                        </div>
                        <div className="mt-1 inline-flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="inline-flex items-center rounded-full border border-slate-200 px-2 py-0.5">
                            {item.projectName}
                          </span>
                          {item.isOverdue && (
                            <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-rose-600">
                              {t('crm.notifications.overdue')}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-[11px] text-slate-500">
                          {progressValue(item.project)}%
                        </div>
                        {notificationsTab === 'mentioned' && (
                          <button
                            type="button"
                            title={t('crm.notifications.dismiss', 'Скрыть')}
                            onClick={() => dismissMention(`task:${item.taskId}`)}
                            className="h-6 w-6 flex items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                      <select
                        value={item.task.status}
                        onChange={(e) =>
                          updateTaskField(item.projectId, item.taskId, {
                            status: e.target.value as ProjectTask['status'],
                          })
                        }
                        className="px-2 py-1 rounded-lg border border-slate-200 text-[11px]"
                      >
                        {statusOptions.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                      <select
                        value={item.task.priority}
                        onChange={(e) =>
                          updateTaskField(item.projectId, item.taskId, {
                            priority: e.target.value as ProjectTask['priority'],
                          })
                        }
                        className="px-2 py-1 rounded-lg border border-slate-200 text-[11px]"
                      >
                        {priorityOptions.map((priority) => (
                          <option key={priority} value={priority}>
                            {priority}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-1">
                        {(item.task.assignees || []).map((assignee) => (
                          <span
                            key={assignee}
                            className="inline-flex items-center rounded-full border border-slate-200 px-2 py-0.5 text-[10px] text-slate-600"
                          >
                            {assigneeEntryDisplayLabel(staff, assignee)}
                          </span>
                        ))}
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenAssigneeMenuId((prev) =>
                                prev === `${item.projectId}:${item.taskId}`
                                  ? null
                                  : `${item.projectId}:${item.taskId}`,
                              )
                            }
                            className="h-6 w-6 rounded-full border border-slate-200 text-slate-500 hover:text-slate-900"
                            title={t('crm.notifications.assign')}
                          >
                            +
                          </button>
                          {openAssigneeMenuId ===
                            `${item.projectId}:${item.taskId}` && (
                            <div className="absolute z-20 mt-2 w-56 max-h-64 overflow-auto rounded-xl border border-slate-200 bg-white shadow-lg p-2">
                              {staff.map((u) => (
                                <label
                                  key={u.id}
                                  className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-slate-50"
                                >
                                  <input
                                    type="checkbox"
                                    checked={isTaskAssigneeSelected(item.task.assignees, u)}
                                    onChange={() => {
                                      const nextAssignees = normalizeAssigneesToStaffIds(
                                        toggleTaskAssigneeIds(item.task.assignees, u),
                                        staff,
                                      );
                                      updateTaskField(item.projectId, item.taskId, {
                                        assignees: nextAssignees,
                                      });
                                    }}
                                  />
                                  <span className="text-xs text-slate-700">
                                    {u.fullName}
                                  </span>
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
                  </>
                )}
              </div>
              {notificationsTab !== 'system' && (
                <div className="border-t border-slate-200 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => navigate('/projects/tasks')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    {t('crm.notifications.openTasks')}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* МОБИЛЬНОЕ МЕНЮ */}
        {mobileOpen && (
          <div className="md:hidden fixed inset-0 z-[2500]">
            {/* затемнение */}
            <div
              className="lv-backdrop absolute inset-0 bg-black/30 backdrop-blur-sm"
              onClick={closeMobile}
            />
            {/* панель */}
            <div className="lv-sheet-left absolute left-0 top-0 bottom-0 w-72 max-w-[80%] bg-[#fafafa] border-r border-neutral-200/90 px-4 py-4 flex flex-col shadow-[0_20px_60px_rgba(17,24,39,0.12)]">
              {/* шапка меню */}
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={sidebarBrandLogoSrc}
                    alt=""
                    onError={() => {
                      if (tenantLogoUrl?.trim()) setTenantLogoFailed(true);
                    }}
                    className="h-8 w-8 shrink-0 rounded-2xl object-cover shadow-[0_10px_30px_rgba(34,34,34,0.18)] ring-1 ring-slate-200/80 bg-white"
                  />
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-slate-900 truncate">
                      {sidebarTenantName || t('crm.sidebar.brandFallback')}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {user?.name || user?.email || t('crm.common.user')}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="h-7 w-7 inline-flex items-center justify-center rounded-full bg-slate-100 text-lumiva-accent border border-slate-200 hover:bg-slate-200"
                  onClick={closeMobile}
                >
                  <span className="sr-only">{t('crm.header.close')}</span>
                  ✕
                </button>
              </div>

              {/* Навигация (mobile) + workspace под меню */}
              <nav className="flex-1 min-h-0 overflow-y-auto text-[14px] leading-snug text-neutral-800">
                {(!componentsLoaded || !permsLoaded || !staffLoaded || !deptHeadLoaded) ? (
                  // Показываем скелетон загрузки вместо меню
                  <div className="space-y-2">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div
                        key={i}
                        className="w-full h-10 rounded-xl bg-neutral-200/60 animate-pulse"
                      />
                    ))}
                  </div>
                ) : (
                  <>
                  {renderNavSearch(closeMobile)}
                  {navQuery.trim() ? renderNavSearchResults(closeMobile) : null}
                  {!navQuery.trim() && groupedNav.map(({ id: sectionId, items: secItems }, sectionIdx) => {
                    return (
                    <div key={sectionId} className={sectionIdx > 0 ? 'mt-1' : ''}>
                      <div
                        className={`px-2.5 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500 ${
                          sectionIdx === 0 ? 'pt-0.5 pb-1.5' : 'pt-4 pb-1.5'
                        }`}
                      >
                        {navSectionTitle(sectionId)}
                      </div>
                      <div className="space-y-0.5">
                  {secItems.map((item) => {
                    const hasChildren = !!item.children?.length;
                    const open = hasChildren && isSectionOpen(item.path);
                    const sectionActive = activeRoot.path === item.path;
                    const Icon = NAV_ICON_MAP[item.icon];

                    return (
                      <div key={item.path}>
                        <NavLink
                          to={item.path}
                          onClick={(event) => handleNavClick(event, item.path, closeMobile)}
                          className={() =>
                            [
                              'w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2.5 transition-colors duration-150',
                              sectionActive
                                ? 'bg-[#1a1a1a] text-white shadow-sm'
                                : 'text-neutral-700 hover:bg-neutral-100/90',
                            ].join(' ')
                          }
                        >
                          <span className="flex items-center gap-2.5 min-w-0 flex-1">
                            <span className="relative inline-flex shrink-0">
                              <Icon
                                className={
                                  sectionActive ? 'text-white' : 'text-neutral-500'
                                }
                              />
                            </span>
                            <span className="truncate flex-1 text-left font-normal">{item.label}</span>
                            {renderNavBadge(item, sectionActive, false)}
                          </span>
                          {hasChildren && (
                            <button
                              type="button"
                              className={`ml-1 shrink-0 inline-flex items-center justify-center rounded-md p-0.5 ${
                                sectionActive
                                  ? 'text-white/70 hover:bg-white/10'
                                  : 'text-neutral-400 hover:bg-neutral-200/70'
                              }`}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                toggleSection(item.path);
                              }}
                              aria-expanded={open}
                            >
                              <NavChevronDown expanded={open} />
                            </button>
                          )}
                        </NavLink>

                        {hasChildren && open && renderNavChildren(item, closeMobile)}
                      </div>
                    );
                  })}
                      </div>
                    </div>
                    );
                  })}

                  {canOpenWorkspace && !navQuery.trim() && (
                    <div className="pt-3 mt-2 border-t border-slate-200">
                      <WorkspaceAreaSwitcher
                        activeAreaId={activeWorkspaceAreaIdForSwitcher}
                      />
                      <WorkspaceSidebarBlock
                        enabled
                        onMobileNavigate={closeMobile}
                        workspaceAreaIdFilter={sidebarWorkspaceAreaId}
                        flushTop
                      />
                    </div>
                  )}
                  </>
                )}
              </nav>

              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="text-[10px] uppercase tracking-[0.18em] text-slate-400">
                  {t('crm.common.language')}
                </div>
                <div className="mt-2">
                  <select
                    value={(i18n.language || 'ru').slice(0, 2)}
                    onChange={(e) => setAppLanguage(e.target.value as 'ru' | 'en' | 'tr')}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-600 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-200"
                    aria-label={t('crm.common.language')}
                  >
                    <option value="ru">{t('lang.ru')}</option>
                    <option value="en">{t('lang.en')}</option>
                    <option value="tr">{t('lang.tr')}</option>
                  </select>
                </div>
              </div>

              {/* Низ меню */}
              <div className="pt-3 mt-3 border-t border-slate-200 text-[11px] text-slate-500">
                <div className="flex items-center justify-between mb-2">
                  <span className="px-1.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10px] uppercase tracking-[0.16em] text-slate-500">
                    {staffRoleLabel}
                  </span>
                  <button
                    onClick={handleLogout}
                    className="text-slate-500 hover:text-lumiva-accent"
                  >
                    {t('crm.common.logout')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <main
          className={`flex-1 min-w-0 overflow-y-auto overflow-x-hidden bg-gradient-to-b from-white via-lumiva-bg to-lumiva-bg ${
            fullBleed ? 'px-0 py-0' : 'px-3 md:px-6 py-4 md:py-6'
          }`}
        >
          {(!componentsLoaded || !permsLoaded || !staffLoaded || !deptHeadLoaded || !routeAllowed) ? (
            // Показываем загрузку вместо контента (в т.ч. пока routeAllowed=false ведёт на /dashboard —
            // страница без доступа не должна успеть смонтироваться и выстрелить своими запросами)
            <div className="flex items-center justify-center h-full">
              <div className="text-center">
                <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-lumiva-accent border-r-transparent"></div>
                <p className="mt-4 text-sm text-slate-500">{t('crm.common.loading') || 'Загрузка...'}</p>
              </div>
            </div>
          ) : (
            <div className="relative">
              <div ref={pageContentRef} className={billingLocked ? 'pointer-events-none blur-[2px] select-none' : ''}>
                {routeOnRequestKey ? <ModuleOnRequest componentKey={routeOnRequestKey} /> : children}
              </div>
              {billingLocked && location.pathname !== '/app/billing' && (
                <div className="lv-backdrop fixed inset-0 z-[8500] flex items-start justify-center bg-slate-950/45 px-3 py-6 backdrop-blur-sm md:items-center md:px-6">
                  <button
                    type="button"
                    onClick={handleLogout}
                    aria-label={t('crm.common.logout') || 'Выйти'}
                    className="absolute right-4 top-4 z-20 h-9 w-9 rounded-full border border-white/70 bg-white/90 text-xl leading-none text-slate-700 shadow-[0_10px_24px_rgba(15,23,42,0.18)] transition hover:bg-white"
                  >
                    ×
                  </button>
                  <div className="relative max-h-[96vh] w-full max-w-[99vw] overflow-x-hidden overflow-y-auto rounded-[28px] bg-white/20 p-2 shadow-[0_28px_90px_rgba(15,23,42,0.35)] 2xl:max-w-[1700px] md:p-3">
                    <BillingPage embedded />
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      <AiAssistantPanel
        open={aiAssistantOpen}
        onClose={() => setAiAssistantOpen(false)}
        userName={user?.name?.trim() || null}
      />

      {canAccess('ai_employees') ? <AiActivityFab /> : null}

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        navItems={commandPaletteNavItems}
      />

      <HelpdeskQuickRequestModal open={helpdeskQuickRequestOpen} onClose={() => setHelpdeskQuickRequestOpen(false)} />

      {componentsLoaded && permsLoaded && staffLoaded && deptHeadLoaded && !billingLocked ? <WelcomeTourTrigger /> : null}
      <TourHost />
    </div>
  );
};

/** Тур «Первый вход» (меню, ИИ, сообщения, уведомления, профиль, «?») — раньше тура страницы. */
function WelcomeTourTrigger() {
  usePageTour('welcome', { auto: true, front: true });
  return null;
}
