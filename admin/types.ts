export type Role = { name: string; permissions: string[]; scopes: string[] };
export type Session = { user_id: number; roles: Role[]; permissions: string[]; scopes: string[] };
export type Plan = {
    name: string; stages: number[]; stage: number; status: string;
    started_at: string; duration_seconds: number; approver_role: string;
};
export type Resource = {
    id: number; version: number; key: string; title: string; description: string; scopes: string[];
    active: boolean; archived: boolean; value: unknown; value_type: string; visibility: string;
    rollout_percent: number; allowlist: number[]; denylist: number[]; plan?: Plan; updated_at?: string;
};
export type Group = { name: string; roles: string[]; members: number[] };
export type Admin = { user_id: number; roles: string[] };
