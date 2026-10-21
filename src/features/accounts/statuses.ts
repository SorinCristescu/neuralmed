// tier1.user_accounts.status (0025), with the labels the platform shows.
export const ACCOUNT_STATUSES = ["active", "invited", "suspended", "deactivated"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const ACCOUNT_STATUS_LABEL: Record<AccountStatus, string> = {
  active: "Activ",
  invited: "Invitat",
  suspended: "Suspendat",
  deactivated: "Dezactivat",
};
