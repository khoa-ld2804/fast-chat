import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:58080';
const WORKSPACE = __ENV.WORKSPACE_ID || 'chat';
const ROOM_ID = __ENV.ROOM_ID || 'load-room-0004';
const ITERATIONS = Number(__ENV.ITERATIONS || 1000000);
const VUS = Number(__ENV.VUS || 300);
const headers = { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1' };
const tr = {
  history: new Trend('lat_history_ms', true),
  search_jp: new Trend('lat_search_jp_ms', true),
  search_load: new Trend('lat_search_load_ms', true),
  presence: new Trend('lat_presence_ms', true),
  get_project: new Trend('lat_get_project_ms', true),
  list_tasks: new Trend('lat_list_tasks_ms', true),
  get_task: new Trend('lat_get_task_ms', true),
  search_tasks: new Trend('lat_search_tasks_ms', true),
};
function rpc(path, body, token, tag, trend) {
  const res = http.post(`${BASE}${path}`, JSON.stringify(body), {
    headers: { ...headers, Authorization: `Bearer ${token}` },
    tags: { endpoint: tag },
    timeout: '10s',
  });
  if (trend) tr[trend].add(res.timings.duration);
  return res;
}
export function setup() {
  const count = Math.max(1, Number(__ENV.SESSIONS || 8));
  const tokens = [];
  for (let i = 0; i < count; i++) {
    const res = rpc('/chat.v1.AuthService/LoginEmail', {
      email: __ENV.USER_EMAIL || 'alex@example.com',
      password: __ENV.USER_PASSWORD || 'demo-password',
      deviceId: `k6-mil-setup-${i}`,
      deviceName: `k6 mil setup ${i}`,
    }, '', 'setup', null);
    if (res.status !== 200) throw new Error(`login ${i} failed: ${res.status} ${res.body?.slice(0, 200)}`);
    tokens.push(res.json().session.token);
  }
  const token = tokens[0];
  let projectId = __ENV.PROJECT_ID || '';
  let taskId = __ENV.TASK_ID || '';
  if (!projectId) {
    const lp = rpc('/chat.v1.ProjectService/ListProjects', { workspaceId: WORKSPACE, limit: 20 }, token, 'setup', null);
    const projects = lp.json().projects || [];
    const p = projects.find((x) => x.status !== 'PROJECT_STATUS_ARCHIVED') || projects[0];
    if (p) projectId = p.id;
  }
  if (projectId) {
    const lt = rpc('/chat.v1.ProjectService/ListTasks', { projectId, status: 'TASK_STATUS_FILTER_ALL', sort: 'TASK_SORT_BOARD', limit: 50 }, token, 'setup', null);
    const tasks = lt.json().tasks || [];
    if (tasks[0]) taskId = tasks[0].id;
  }
  console.log(`mil setup tokens=${tokens.length} project=${projectId} task=${taskId}`);
  return { tokens, projectId, taskId };
}
const JP = ['東京', '日本語', '検索テスト', 'Fast Chat'];
export default function (data) {
  const token = data.tokens[(__VU - 1) % data.tokens.length];
  const r = Math.random() * 100;
  if (r < 30) {
    const lim = [25, 50, 100, 200][Math.floor(Math.random() * 4)];
    const res = rpc('/chat.v1.MessageService/GetHistory', { roomId: ROOM_ID, limit: lim }, token, 'history', 'history');
    check(res, { 'history 200': (x) => x.status === 200 });
  } else if (r < 55) {
    const q = JP[Math.floor(Math.random() * JP.length)];
    const res = rpc('/chat.v1.SearchService/SearchMessages', { query: q, limit: 25 }, token, 'search_jp', 'search_jp');
    check(res, { 'search 200': (x) => x.status === 200 });
  } else if (r < 65) {
    const res = rpc('/chat.v1.SearchService/SearchMessages', { query: 'load', limit: 25 }, token, 'search_load', 'search_load');
    check(res, { 'load search 200': (x) => x.status === 200 });
  } else if (r < 75 && data.projectId) {
    const res = rpc('/chat.v1.ProjectService/GetProject', { projectId: data.projectId }, token, 'get_project', 'get_project');
    check(res, { 'get project 200': (x) => x.status === 200 });
  } else if (r < 85 && data.projectId) {
    const res = rpc('/chat.v1.ProjectService/ListTasks', { projectId: data.projectId, status: 'TASK_STATUS_FILTER_ALL', sort: 'TASK_SORT_BOARD', limit: 100 }, token, 'list_tasks', 'list_tasks');
    check(res, { 'list tasks 200': (x) => x.status === 200 });
  } else if (r < 90 && data.taskId) {
    const res = rpc('/chat.v1.ProjectService/GetTask', { taskId: data.taskId }, token, 'get_task', 'get_task');
    check(res, { 'get task 200': (x) => x.status === 200 });
  } else {
    const res = rpc('/chat.v1.SearchService/SearchTasks', { query: 'Real', workspaceId: WORKSPACE, limit: 25 }, token, 'search_tasks', 'search_tasks');
    check(res, { 'search tasks 200': (x) => x.status === 200 });
  }
}
export const options = {
  scenarios: {
    target_1000_rps: {
      executor: 'constant-arrival-rate',
      rate: Number(__ENV.RATE || 1000),
      timeUnit: '1s',
      duration: __ENV.DURATION || '90s',
      preAllocatedVUs: Number(__ENV.PRE_VUS || 1000),
      maxVUs: Number(__ENV.MAX_VUS || 3000),
      gracefulStop: '20s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    dropped_iterations: ['count<1'],
  },
};
