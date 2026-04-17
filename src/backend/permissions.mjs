import { JOINT_WORKSPACE_ACTIVE_MEMBER_LIMIT } from "../domain/rules.mjs";
import { NotFoundError, PermissionError, ConflictError } from "./errors.mjs";

export function createPermissionService(store) {
  function getActiveMembership(userId, workspaceId) {
    return store.first(
      "workspaceMembers",
      (member) => member.userId === userId && member.workspaceId === workspaceId && member.status === "ACTIVE"
    );
  }

  function assertWorkspaceReadable(userId, workspaceId) {
    const workspace = store.requireById("workspaces", workspaceId, "Workspace");
    const membership = getActiveMembership(userId, workspaceId);
    if (!membership) throw new PermissionError("Only active workspace members can view this workspace.");
    return { workspace, membership };
  }

  function assertWorkspaceMutable(userId, workspaceId) {
    const access = assertWorkspaceReadable(userId, workspaceId);
    if (access.workspace.status !== "ACTIVE") throw new PermissionError("Archived workspaces cannot be changed.");
    return access;
  }

  function assertJointMemberCapacity(workspaceId) {
    const workspace = store.requireById("workspaces", workspaceId, "Workspace");
    if (workspace.type !== "JOINT") return;
    const activeCount = store.where(
      "workspaceMembers",
      (member) => member.workspaceId === workspaceId && member.status === "ACTIVE"
    ).length;
    if (activeCount >= JOINT_WORKSPACE_ACTIVE_MEMBER_LIMIT) {
      throw new ConflictError("A joint workspace can have at most two active members.");
    }
  }

  function assertNoOtherActiveJointWorkspace(userId, exceptWorkspaceId = undefined) {
    const active = store.where("workspaceMembers", (member) => {
      if (member.userId !== userId || member.status !== "ACTIVE") return false;
      if (exceptWorkspaceId && member.workspaceId === exceptWorkspaceId) return false;
      const workspace = store.findById("workspaces", member.workspaceId);
      return workspace?.type === "JOINT" && workspace.status === "ACTIVE";
    });
    if (active.length > 0) throw new ConflictError("User already has an active joint workspace.");
  }

  function assertAssetReadable(userId, asset) {
    if (!asset) throw new NotFoundError("Asset");
    assertWorkspaceReadable(userId, asset.workspaceId);
    return asset;
  }

  function assertAssetEditable(userId, asset) {
    assertWorkspaceMutable(userId, asset.workspaceId);
    if (asset.visibilityScope === "SHARED") return asset;
    if (asset.ownerUserId === userId) return asset;
    if (asset.accessMode === "UNLOCKED") return asset;
    throw new PermissionError("Personal records can only be edited by the owner unless unlocked.");
  }

  function assertDebtEditable(userId, debtId) {
    const debt = store.requireById("debts", debtId, "Debt");
    return assertAssetEditable(userId, debt);
  }

  function assertInvestmentEditable(userId, investmentId) {
    const investment = store.requireById("investments", investmentId, "Investment");
    return assertAssetEditable(userId, investment);
  }

  return {
    getActiveMembership,
    assertWorkspaceReadable,
    assertWorkspaceMutable,
    assertJointMemberCapacity,
    assertNoOtherActiveJointWorkspace,
    assertAssetReadable,
    assertAssetEditable,
    assertDebtEditable,
    assertInvestmentEditable
  };
}
