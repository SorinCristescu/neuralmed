import { describe, expect, it } from "vitest";

import { accountRights } from "@/lib/auth/capabilities";

// #171: the „Contul meu” rule. The subscription is every admin's; exporting
// the cabinet's data is the titular's; every member may delete their own
// account, except the titular, whose account closes with the cabinet.
describe("accountRights", () => {
  it("the titular: subscription and export, no self-delete", () => {
    expect(accountRights({ isAdmin: true, isOwner: true })).toEqual({
      billing: true,
      exportData: true,
      deleteOwnAccount: false,
    });
  });

  it("another admin: subscription, no export, may delete their account", () => {
    expect(accountRights({ isAdmin: true, isOwner: false })).toEqual({
      billing: true,
      exportData: false,
      deleteOwnAccount: true,
    });
  });

  it("a member: only their own account", () => {
    expect(accountRights({ isAdmin: false, isOwner: false })).toEqual({
      billing: false,
      exportData: false,
      deleteOwnAccount: true,
    });
  });
});
