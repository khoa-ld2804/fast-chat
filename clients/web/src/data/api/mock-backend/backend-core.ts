/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unsafe-declaration-merging */
import type { ChatApi, RealtimeEvent } from "../../../core/api/types.ts";
import {
  createSeedProjectsState,
  MockProjectsBackend,
} from "../../projects/mock-backend.ts";
import type { BackendMethods } from "./backend-methods.ts";
import {
  DEFAULT_STORAGE_KEY,
  type ApiStorage,
  type MockBackendOptions,
  type MockState,
} from "./types.ts";
import { defaultNow, safeStorage } from "./utils.ts";

export interface MockChatBackendCore extends BackendMethods {}
export class MockChatBackendCore implements ChatApi {
  private state: MockState;
  private storage: ApiStorage | null;
  private readonly storageKey: string;
  private readonly nowFn: () => number;
  private latencyMs: number;
  private readonly projectsBackend: MockProjectsBackend;
  private readonly listeners = new Set<{
    rooms: Set<string>;
    projects: Set<string>;
    userId: string;
    onEvent: (event: RealtimeEvent) => void;
    active: boolean;
  }>();

  readonly auth: ChatApi["auth"];
  readonly session: ChatApi["session"];
  readonly rooms: ChatApi["rooms"];
  readonly messages: ChatApi["messages"];
  readonly forum: ChatApi["forum"];
  readonly documents: ChatApi["documents"];
  readonly attachments: ChatApi["attachments"];
  readonly realtime: ChatApi["realtime"];
  readonly search: ChatApi["search"];
  readonly workspaces: ChatApi["workspaces"];
  readonly projects: ChatApi["projects"];

  constructor(options: MockBackendOptions = {}) {
    this.nowFn = options.now ?? defaultNow;
    this.latencyMs = Math.max(0, options.latencyMs ?? 12);
    this.storage = safeStorage(options);
    this.storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY;
    this.state = this.loadOrSeed();
    if (!this.state.projects) {
      const userId = Object.keys(this.state.users)[0] ?? "alex";
      this.state.projects = createSeedProjectsState(
        {
          nowMs: () => this.nowFn(),
          currentUserId: () => userId,
          getUser: (id) => this.state.users[id],
        },
        { workspaceId: this.state.activeWorkspaceId },
      );
    }
    this.projectsBackend = new MockProjectsBackend(
      this.createProjectsHost(),
      this.state.projects,
    );
    const projectCall = <T>(fn: () => T): Promise<T> =>
      this.arrive().then(() => fn());
    this.projects = {
      createProject: (req) =>
        projectCall(() => this.projectsBackend.createProject(req)),
      getProject: (req) =>
        projectCall(() => this.projectsBackend.getProject(req)),
      listProjects: (req) =>
        projectCall(() => this.projectsBackend.listProjects(req)),
      updateProject: (req) =>
        projectCall(() => this.projectsBackend.updateProject(req)),
      archiveProject: (req) =>
        projectCall(() => this.projectsBackend.archiveProject(req)),
      unarchiveProject: (req) =>
        projectCall(() => this.projectsBackend.unarchiveProject(req)),
      deleteProject: (req) =>
        projectCall(() => this.projectsBackend.deleteProject(req)),
      joinProject: (req) =>
        projectCall(() => this.projectsBackend.joinProject(req)),
      listProjectMembers: (req) =>
        projectCall(() => this.projectsBackend.listProjectMembers(req)),
      setProjectMember: (req) =>
        projectCall(() => this.projectsBackend.setProjectMember(req)),
      removeProjectMember: (req) =>
        projectCall(() => this.projectsBackend.removeProjectMember(req)),
      createSection: (req) =>
        projectCall(() => this.projectsBackend.createSection(req)),
      updateSection: (req) =>
        projectCall(() => this.projectsBackend.updateSection(req)),
      moveSection: (req) =>
        projectCall(() => this.projectsBackend.moveSection(req)),
      deleteSection: (req) =>
        projectCall(() => this.projectsBackend.deleteSection(req)),
      createLabel: (req) =>
        projectCall(() => this.projectsBackend.createLabel(req)),
      updateLabel: (req) =>
        projectCall(() => this.projectsBackend.updateLabel(req)),
      deleteLabel: (req) =>
        projectCall(() => this.projectsBackend.deleteLabel(req)),
      createTask: (req) =>
        projectCall(() => this.projectsBackend.createTask(req)),
      getTask: (req) => projectCall(() => this.projectsBackend.getTask(req)),
      listTasks: (req) =>
        projectCall(() => this.projectsBackend.listTasks(req)),
      listMyTasks: (req) =>
        projectCall(() => this.projectsBackend.listMyTasks(req)),
      updateTask: (req) =>
        projectCall(() => this.projectsBackend.updateTask(req)),
      moveTask: (req) => projectCall(() => this.projectsBackend.moveTask(req)),
      deleteTask: (req) =>
        projectCall(() => this.projectsBackend.deleteTask(req)),
      toggleTaskWatch: (req) =>
        projectCall(() => this.projectsBackend.toggleTaskWatch(req)),
      addChecklistItem: (req) =>
        projectCall(() => this.projectsBackend.addChecklistItem(req)),
      updateChecklistItem: (req) =>
        projectCall(() => this.projectsBackend.updateChecklistItem(req)),
      deleteChecklistItem: (req) =>
        projectCall(() => this.projectsBackend.deleteChecklistItem(req)),
      listTaskComments: (req) =>
        projectCall(() => this.projectsBackend.listTaskComments(req)),
      createTaskComment: (req) =>
        projectCall(() => this.projectsBackend.createTaskComment(req)),
      updateTaskComment: (req) =>
        projectCall(() => this.projectsBackend.updateTaskComment(req)),
      deleteTaskComment: (req) =>
        projectCall(() => this.projectsBackend.deleteTaskComment(req)),
      bindTaskAttachment: (req) =>
        projectCall(() => this.projectsBackend.bindTaskAttachment(req)),
      unbindTaskAttachment: (req) =>
        projectCall(() => this.projectsBackend.unbindTaskAttachment(req)),
      addTaskLink: (req) =>
        projectCall(() => this.projectsBackend.addTaskLink(req)),
      removeTaskLink: (req) =>
        projectCall(() => this.projectsBackend.removeTaskLink(req)),
      createTaskFromMessage: (req) =>
        projectCall(() => this.projectsBackend.createTaskFromMessage(req)),
      resolveTaskRefs: (req) =>
        projectCall(() => this.projectsBackend.resolveTaskRefs(req)),
      syncProject: (req) =>
        projectCall(() => this.projectsBackend.syncProject(req)),
      listNotifications: (req) =>
        projectCall(() => this.projectsBackend.listNotifications(req)),
      markNotificationsRead: (req) =>
        projectCall(() => this.projectsBackend.markNotificationsRead(req)),
    };

    this.auth = {
      registerEmail: (req) => this.registerEmail(req),
      loginEmail: (req) => this.loginEmail(req),
      verifyEmail: (req) => this.verifyEmail(req),
      resendVerificationEmail: (req) => this.resendVerificationEmail(req),
      requestPasswordReset: (req) => this.requestPasswordReset(req),
      resetPassword: (req) => this.resetPassword(req),
      changePassword: (req) => this.changePassword(req),
      beginPasskeyRegistration: (req = {}) =>
        this.beginPasskeyRegistration(req),
      finishPasskeyRegistration: (req) => this.finishPasskeyRegistration(req),
      beginPasskeyAssertion: (req) => this.beginPasskeyAssertion(req),
      finishPasskeyAssertion: (req) => this.finishPasskeyAssertion(req),
      listPasskeys: () => this.listPasskeys(),
      deletePasskey: (req) => this.deletePasskey(req),
      listOidcProviders: () => this.listOidcProviders(),
      exchangeAuthCode: (req) => this.exchangeAuthCode(req),
      beginOidcLink: (req) => this.beginOidcLink(req),
      unlinkOidcIdentity: (req) => this.unlinkOidcIdentity(req),
      listIdentities: () => this.listIdentities(),
      completeMfa: (req) => this.completeMfa(req),
      getMfaStatus: () => this.getMfaStatus(),
      beginTotpEnrollment: () => this.beginTotpEnrollment(),
      confirmTotpEnrollment: (req) => this.confirmTotpEnrollment(req),
      disableTotp: (req) => this.disableTotp(req),
      regenerateRecoveryCodes: (req) => this.regenerateRecoveryCodes(req),
      stepUp: (req) => this.stepUp(req),
    };
    this.session = {
      getMe: () => this.getMe(),
      refreshSession: () => this.refreshSession(),
      logout: () => this.logout(),
      logoutAll: () => this.logoutAll(),
      listSessions: () => this.listSessions(),
      revokeSession: (req) => this.revokeSession(req),
      getPreferences: () => this.getPreferences(),
      updatePreferences: (req) => this.updatePreferences(req),
    };
    this.rooms = {
      createRoom: (req) => this.createRoom(req),
      listRooms: (req = {}) => this.listRooms(req),
      getRoom: (req) => this.getRoom(req),
      joinRoom: (req) => this.joinRoom(req),
      leaveRoom: (req) => this.leaveRoom(req),
      markRead: (req) => this.markRead(req),
      getReadStates: (req) => this.getReadStates(req),
    };
    this.messages = {
      sendMessage: (req) => this.sendMessage(req),
      editMessage: (req) => this.editMessage(req),
      deleteMessage: (req) => this.deleteMessage(req),
      getHistory: (req) => this.getHistory(req),
      toggleMessageReaction: (req) => this.toggleMessageReaction(req),
      pinMessage: (req) => this.pinMessage(req),
    };
    this.forum = {
      listForumPosts: (req) => this.listForumPosts(req),
      createForumPost: (req) => this.createForumPost(req),
      updateForumPost: (req) => this.updateForumPost(req),
      deleteForumPost: (req) => this.deleteForumPost(req),
      listForumComments: (req) => this.listForumComments(req),
      createForumComment: (req) => this.createForumComment(req),
      updateForumComment: (req) => this.updateForumComment(req),
      deleteForumComment: (req) => this.deleteForumComment(req),
      setForumVote: (req) => this.setForumVote(req),
    };
    this.documents = {
      getDocument: (req) => this.getDocument(req),
      updateDocument: (req) => this.updateDocument(req),
    };
    this.attachments = {
      createUpload: (req) => this.createUpload(req),
      completeUpload: (req) => this.completeUpload(req),
    };
    this.realtime = {
      subscribe: (rooms, onEvent, projectIds, hooks) =>
        this.subscribe(rooms, onEvent, projectIds, hooks),
      sendTyping: (req) => this.sendTyping(req),
      getPresence: (req) => this.getPresence(req),
    };
    this.workspaces = {
      list: () => this.listWorkspaces(),
      select: (req) => this.selectWorkspace(req),
      create: (req) => this.createWorkspace(req),
      updateGeneral: (req) => this.updateWorkspaceGeneral(req),
      rename: (req) => this.renameWorkspace(req),
      deleteWorkspace: (req) => this.deleteWorkspace(req),
      createChannel: (req) => this.createWorkspaceChannel(req),
      openDirectMessage: (req) => this.openWorkspaceDirectMessage(req),
      getAccess: (req) => this.getWorkspaceAccess(req),
      updateAccess: (req) => this.updateWorkspaceAccess(req),
      reset: () => this.resetWorkspaces(),
    };
    this.search = {
      searchMessages: (req) => this.searchMessages(req),
      searchTasks: (req) => this.searchTasks(req),
    };
  }
}
