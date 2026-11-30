import { API_ORIGIN } from "@/config/runtime";
import { cachedManagementRead, clearManagementReads } from "./managementReadCache";
const API_BASE = API_ORIGIN;
const BASE = `${API_BASE.replace(/\/$/, "")}/api`;

function getClientToken(preferManagement = false): string | null {
 if (typeof window === "undefined") return null;
 let localToken: string | null = null;
 try { localToken = window.localStorage.getItem("sm_token"); } catch {}
 if (!localToken) {
  try { localToken = window.sessionStorage.getItem("sm_token"); } catch {}
 }
 const cookieToken = document.cookie
 .split("; ")
 .find((row) => row.startsWith("management_client_token="))
 ?.split("=")[1];
 const managementToken = cookieToken ? decodeURIComponent(cookieToken) : null;
 return preferManagement ? managementToken || localToken : localToken;
}

async function request<T>(url: string, init: RequestInit = {}, preferManagement = false): Promise<T> {
 const token = getClientToken(preferManagement);
 const headers = new Headers(init.headers);
 if (!headers.has("Content-Type") && init.body) headers.set("Content-Type", "application/json");
 if (token) headers.set("Authorization", `Bearer ${token}`);
 const res = await fetch(url, { ...init, headers });
 if (!res.ok) {
  const payload = await res.json().catch(() => null) as { message?: string | string[] } | null;
  const detail = Array.isArray(payload?.message) ? payload.message.join(" ") : payload?.message;
  throw new Error(detail || `API error ${res.status}`);
 }
 if (preferManagement && init.method && !["GET", "HEAD"].includes(init.method.toUpperCase())) clearManagementReads();
 return res.json();
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
 return request<T>(`${BASE}${path}`, init, true);
}

export async function directFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
 // Member-facing APIs must always use the currently logged-in user's token.
 // A stale management cookie previously shadowed sm_token, causing a brand-new
 // account to inherit another account's plan usage and hit the limit instantly.
  return request<T>(`${API_BASE.replace(/\/$/, "")}${path}`, init, false);
}

/** Management endpoints that intentionally live outside the /api prefix. */
export async function managementFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
 return request<T>(`${API_BASE.replace(/\/$/, "")}${path}`, init, true);
}

export type CampaignRecord = {
 id: string;
 campaign: string;
 description: string;
 type: string;
 audience: string;
 discountPercent?: number | null;
 ctaLabel: string;
 ctaUrl: string;
 status: "draft" | "pending_approval" | "active" | "scheduled" | "sent" | "paused" | "rejected" | "expired";
 createdByRole?: string | null;
 rejectionReason?: string | null;
 startsAt?: string | null;
 endsAt?: string | null;
 impressions: number;
 clicks: number;
 dismissals: number;
 ctr: number;
 createdAt: string;
 updatedAt: string;
};

export type CampaignInput = {
 campaign: string;
 description: string;
 type?: string;
 audience: string;
 discountPercent?: number;
 ctaLabel?: string;
 ctaUrl?: string;
 startsAt?: string;
 endsAt?: string;
 status?: "draft" | "active";
};

export type DashboardData = { stats: { label: string; value: string; delta: string }[]; growth?: { month?: string; m: string; users: number; matches: number }[]; access?: { activeSessions: number; permissions: number | null } };
export type AdminLogsData = { logs: { id: string; user?: string; activity: string; ipAddress?: string; action?: string; module?: string; role?: string; device?: string; loginAt?: string; lastActivityAt?: string; logoutAt?: string; durationSeconds?: number | null; createdAt?: string }[]; total?: number; page?: number; limit?: number; hasMore?: boolean; summary?: { totalSessions: number; activeSessions: number; completedSessions: number; totalUsageSeconds: number } };

export const api = {
 dashboard: () => cachedManagementRead("/dashboard", signal => apiFetch<DashboardData>("/dashboard", { signal, cache: "no-store" })),
 users: (search = "", page = 1, limit = 100, filter?: "premium", gender?: "all" | "male" | "female") => {
   const params = new URLSearchParams({ page: String(page), limit: String(limit) });
   if (search.trim()) params.set("search", search.trim());
   if (filter) params.set("filter", filter);
   if (gender && gender !== "all") params.set("gender", gender);
   return apiFetch<{ total: number; page: number; limit: number; hasMore: boolean; users: { id: string; name: string; email: string; mobile?: string; phone?: string; role: string; plan: string; gender?: string; account: string; city: string; joined: string; lastActive: string; isVerified: boolean; status: string; registrationSource?: string; createdByAgentId?: string | null; createdByAgent?: { id: string; name: string; email: string } | null }[] }>(`/users?${params.toString()}`);
 },
 verification: () => apiFetch<{ queue: { id: string; name: string; email?: string; idType: string; priority: string; status: string; date?: string; documents?: string[]; photo?: string | null; birthDate?: string | null; matchScore?: number }[] }>("/verification"),
 payments: () => apiFetch<{
 plans: { id?: string; key?: string; name: string; price: string; rawPrice?: number; currency?: string; period?: string; features?: string[]; subscribers?: number; status: string }[];
 transactions?: { id: string; user: string; plan: string; amount: number; status: string; date: string }[];
 }>("/payments"),
 reports: () => apiFetch<{ reports: { type: string; count: number }[] }>("/reports"),
 notifications: () => apiFetch<{ notifications: CampaignRecord[] }>("/notifications"),
 security: () => apiFetch<{ loginActivity: { day: string; success: number; failed: number }[]; loginAttempts: number; failedLogins: number; activeSessions: number; blockedAccounts: number }>("/security"),
 settings: () => apiFetch<{ settings: { maintenanceMode: boolean; userRegistrations: boolean; matchingSystem: boolean; premiumMemberships: boolean } }>("/settings"),
 roles: () => apiFetch<{ roles: { role: string; assignedUsers: number; permissions: number; status: string }[] }>("/roles"),
 logs: (options: { view?: "recent" | "full"; limit?: number; page?: number; search?: string; status?: "All" | "Active" | "Completed" } = {}) => {
   const query = new URLSearchParams();
   for (const [name, value] of Object.entries(options)) if (value !== undefined && value !== "") query.set(name, String(value));
   const path = "/logs" + (query.size ? "?" + query.toString() : "");
   return cachedManagementRead(path, signal => apiFetch<AdminLogsData>(path, { signal, cache: "no-store" }), options.view === "recent" ? 15000 : 5000);
 },
 superAdmin: () => apiFetch<{
 superAdmin: {
 profile: {
 id: string; name: string; email: string; phone: string; role: string; status: string;
 initials: string; joinedAt: string; lastLogin: string; lastActive: string;
 twoFactorEnabled: boolean; ipWhitelist: string[]; timezone: string; sessionTimeout: string;
 };
 accessLevel: { level: string; totalPermissions: number; modulesAccessible: number; description: string };
 modules: { name: string; icon: string; route: string; access: boolean; actions: { label: string; allowed: boolean }[] }[];
 activityLog: { action: string; time: string; module: string }[];
 };
 }>("/super-admin"),
 salesOverview: () => apiFetch<{
 kpis: { label: string; value: string; delta: number }[];
 revenueData: { day: string; revenue: number; signups: number }[];
 planSplit: { name: string; value: number }[];
 recentUpgrades: { name: string; plan: string; amt: string; t: string }[];
 }>("/sales/overview"),
 salesRetention: () => apiFetch<{ totalUsers: number; premiumUsers: number; activePremium: number; plans: { key: string; label: string; total: number; active: number; verified: number }[] }>("/sales/retention"),
 salesTrends: () => apiFetch<{
 kpis: { todaySales: number; weekSales: number; monthSales: number; threeMonthGrowth: number };
 monthly: { m: string; sales: number; growth: number }[];
 weekly: { w: string; sales: number }[];
 }>("/sales/trends"),
 salesPlans: () => apiFetch<{ plans: { id: string; key?: string; name: string; price: number; currency?: string; subscribers: number; status: string; features: string[] }[]; topMarkets: { city: string; value: number }[] }>("/sales/plans"),
 supportOverview: () => managementFetch<{
 stats: { totalTickets: number; resolvedToday: number; openTickets: number; escalated: number };
 ticketTrend: { day: string; received: number; resolved: number }[];
 complaintMix: { name: string; value: number }[];
 recent: { id: number; name: string; email: string; phone?: string; photoDataUrl?: string; subject: string; message: string; status: string; createdAt: string }[];
 }>("/support/overview"),
 supportTickets: (status = "all") => managementFetch<any[]>(`/support/tickets?status=${encodeURIComponent(status)}`),
 updateTicketStatus: (id: number, status: string) => managementFetch(`/support/tickets/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
 deleteTicket: (id: number) => managementFetch<{ success: true; id: number }>(`/support/tickets/${id}`, { method: "DELETE" }),
 refundPayment: (id: string) => apiFetch(`/payments/${id}/refund`, { method: "PATCH" }),
 createPlan: (body: { displayName: string; price: number; features?: string[]; status?: string }) => apiFetch("/plans", { method: "POST", body: JSON.stringify(body) }),
 updatePlan: (id: string, body: { displayName: string; price: number; features?: string[]; status?: string }) => apiFetch(`/plans/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
 updateSettings: (settings: Record<string, boolean>) => apiFetch<{ settings: Record<string, boolean> }>("/settings", { method: "PATCH", body: JSON.stringify(settings) }),
 createRole: (body: { role: string; permissions?: number; status?: string }) => apiFetch("/roles", { method: "POST", body: JSON.stringify(body) }),
 createUser: (body: { name: string; email: string; password: string; role: string }) => apiFetch<{ user: unknown; message?: string }>("/users", { method: "POST", body: JSON.stringify(body) }),
 createManagementUser: (body: { name: string; email: string; password: string; role: "user" | "admin" | "sales" | "support" | "agent" | "super_admin" }) => managementFetch<{ user: unknown; message: string; loginPath: string; dashboardPath: string }>("/admin/management-users", { method: "POST", body: JSON.stringify(body) }),
 banUser: (id: string, banned: boolean) => apiFetch<{ success: boolean }>(`/users/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: banned ? "banned" : "active" }) }),
 updateUserStatus: (id: string, status: "active" | "suspended" | "banned" | "pending_verification") => apiFetch<{ success: boolean; user: any }>(`/users/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
 deleteUser: (id: string) => apiFetch<{ success: boolean }>(`/users/${id}`, { method: "DELETE" }),
 userDetails: (id: string) => apiFetch<{ user: any }>(`/users/${id}`),
 updateUser: (id: string, body: Record<string, unknown>) => apiFetch<{ success: boolean; user: any; message?: string }>(`/users/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
 removeUserPhoto: (id: string, photo: string) =>
   apiFetch<{ photos: string[]; avatarUrl: string | null; isVerified: boolean }>(`/users/${encodeURIComponent(id)}/photos/remove`, { method: "POST", body: JSON.stringify({ photo }) }),
 updateVerification: (id: string, status: "approved" | "rejected" | "under_review" | "pending") => apiFetch(`/verification/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
 createNotification: (body: CampaignInput) => apiFetch<CampaignRecord>("/notifications", { method: "POST", body: JSON.stringify(body) }),
 updateNotification: (id: string, body: Partial<CampaignInput>) => apiFetch<CampaignRecord>(`/notifications/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
 submitNotification: (id: string) => apiFetch<CampaignRecord>(`/notifications/${id}/submit`, { method: "POST" }),
 approveNotification: (id: string) => apiFetch<CampaignRecord>(`/notifications/${id}/approve`, { method: "POST" }),
 rejectNotification: (id: string, reason: string) => apiFetch<CampaignRecord>(`/notifications/${id}/reject`, { method: "POST", body: JSON.stringify({ reason }) }),
 updateNotificationStatus: (id: string, status: string) => apiFetch(`/notifications/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }),
 deleteNotification: (id: string) => apiFetch(`/notifications/${id}`, { method: "DELETE" }),
 activeCampaigns: () => request<{ campaigns: { id: string; title: string; description: string; discountPercent?: number | null; ctaLabel: string; ctaUrl: string; startsAt?: string | null; endsAt?: string | null }[] }>(`${BASE}/campaigns/active`, {}, false),
 recordCampaignEvent: (id: string, event: "impression" | "click" | "dismiss") => request(`${BASE}/campaigns/${id}/${event}`, { method: "POST" }, false),
};
