import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Counter } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:58080';
const WORKSPACE = __ENV.WORKSPACE_ID || 'chat';
const ROOM_ID = __ENV.ROOM_ID || 'load-room-0004';

const headers = {
  'Content-Type': 'application/json',
  'Connect-Protocol-Version': '1',
};

const trends = {
  login: new Trend('lat_login_ms', true),
  search_jp: new Trend('lat_search_jp_ms', true),
  search_load: new Trend('lat_search_load_ms', true),
  search_tasks: new Trend('lat_search_tasks_ms', true),
  history: new Trend('lat_history_ms', true),
  presence: new Trend('lat_presence_ms', true),
  send_message: new Trend('lat_send_message_ms', true),
  mark_read: new Trend('lat_mark_read_ms', true),
  get_project: new Trend('lat_get_project_ms', true),
  list_tasks: new Trend('lat_list_tasks_ms', true),
  get_task: new Trend('lat_get_task_ms', true),
};
const ops = new Counter('rpc_ops_total');

function rpc(path, body, token, tag, trend) {
  const res = http.post(`${BASE}${path}`, JSON.stringify(body), {
    headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
    tags: { endpoint: tag },
    timeout: '10s',
  });
  if (trend) trends[trend].add(res.timings.duration);
  ops.add(1, { endpoint: tag });
  let json = null;
  try { json = res.json(); } catch (_) {}
  return { res, json };
}

function ok(res, json, expectField) {
  return check(res, {
    [`status 200 (${expectField || 'response'})`]: (r) => r.status === 200,
    [`json has ${expectField || 'body'}`]: () => json !== null,
    [`has ${expectField}`]: () => !expectField || (json && json[expectField] !== undefined && json[expectField] !== null),
  });
}

export function setup() {
  const t0 = Date.now();
  const sessionCount = Math.max(1, Number(__ENV.SESSIONS || 8));
  const tokens = [];
  for (let i = 0; i < sessionCount; i++) {
    const login = rpc('/chat.v1.AuthService/LoginEmail', {
      email: __ENV.USER_EMAIL || 'alex@example.com',
      password: __ENV.USER_PASSWORD || 'demo-password',
      deviceId: `k6-load-setup-${i}`,
      deviceName: `k6 load setup ${i}`,
    }, null, 'login', 'login');
    if (!ok(login.res, login.json, 'session')) {
      throw new Error(`login failed: status=${login.res.status} body=${login.res.body?.slice(0, 300)}`);
    }
    tokens.push(login.json.session.token);
  }
  const token = tokens[0];

  // Discover an active project and task for realistic PM reads.
  let projectId = __ENV.PROJECT_ID || '';
  let taskId = __ENV.TASK_ID || '';
  if (!projectId) {
    const lp = rpc('/chat.v1.ProjectService/ListProjects', { workspaceId: WORKSPACE, limit: 20 }, token, 'setup_list_projects');
    const projects = Array.isArray(lp.json?.projects) ? lp.json.projects : [];
    const project = projects.find((p) => p.status !== 'PROJECT_STATUS_ARCHIVED') || projects[0];
    if (project) projectId = project.id;
  }
  if (projectId) {
    const lt = rpc('/chat.v1.ProjectService/ListTasks', {
      projectId,
      status: 'TASK_STATUS_FILTER_ALL',
      sort: 'TASK_SORT_BOARD',
      limit: 50,
    }, token, 'setup_list_tasks');
    const tasks = Array.isArray(lt.json?.tasks) ? lt.json.tasks : [];
    if (!taskId && tasks.length > 0) taskId = tasks[0].id;
  }
  const hist = rpc('/chat.v1.MessageService/GetHistory', { roomId: ROOM_ID, limit: 50 }, token, 'setup_history');
  const readSeq = String(hist.json?.lastSeq || hist.json?.last_seq || '1');
  console.log(`setup ok in ${Date.now() - t0}ms project=${projectId} task=${taskId} room=${ROOM_ID} seq=${readSeq}`);
  return { tokens, token, projectId, taskId, readSeq };
}

function uuidv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const JP_QUERIES = ['東京', '日本語', '検索テスト', 'Fast Chat'];

export default function (data) {
  // Spread RPCs across sessions so per-session rate limits behave like real clients.
  const token = data.tokens[(__VU - 1) % data.tokens.length];
  // Weighted mix approximating an active chat workspace session.
  const roll = Math.random() * 100;
  if (roll < 22) {
    const q = JP_QUERIES[Math.floor(Math.random() * JP_QUERIES.length)];
    const { res, json } = rpc('/chat.v1.SearchService/SearchMessages', { query: q, limit: 25 }, token, 'search_jp', 'search_jp');
    check(res, { 'search hits array': () => Array.isArray(json?.hits) && json.hits.length > 0 });
    ok(res, json, 'hits');
  } else if (roll < 27) {
    const { res, json } = rpc('/chat.v1.SearchService/SearchMessages', { query: 'load', limit: 25 }, token, 'search_load', 'search_load');
    check(res, { 'load search hits array': () => Array.isArray(json?.hits) && json.hits.length > 0 });
    ok(res, json, 'hits');
  } else if (roll < 49) {
    const limit = [25, 50, 100, 200][Math.floor(Math.random() * 4)];
    const { res, json } = rpc('/chat.v1.MessageService/GetHistory', { roomId: ROOM_ID, limit }, token, 'history', 'history');
    check(res, { 'history messages array': () => Array.isArray(json?.messages) });
    ok(res, json, 'messages');
  } else if (roll < 59) {
    const { res, json } = rpc('/chat.v1.RealtimeService/GetPresence', { roomId: ROOM_ID }, token, 'presence', 'presence');
    ok(res, json, 'roomId');
  } else if (roll < 65) {
    const text = `k6 load message ${Date.now()} ${uuidv4().slice(0, 8)}`;
    const { res, json } = rpc('/chat.v1.MessageService/SendMessage', {
      roomId: ROOM_ID,
      clientMessageId: uuidv4(),
      kind: 'MESSAGE_KIND_TEXT',
      text,
    }, token, 'send_message', 'send_message');
    ok(res, json, 'id');
  } else if (roll < 75) {
    const { res, json } = rpc('/chat.v1.RoomService/MarkRead', {
      roomId: ROOM_ID,
      upToSeq: data.readSeq,
    }, token, 'mark_read', 'mark_read');
    ok(res, json);
  } else if (roll < 83) {
    if (data.projectId) {
      const { res, json } = rpc('/chat.v1.ProjectService/GetProject', { projectId: data.projectId }, token, 'get_project', 'get_project');
      ok(res, json, 'project');
    }
  } else if (roll < 93) {
    if (data.projectId) {
      const { res, json } = rpc('/chat.v1.ProjectService/ListTasks', {
        projectId: data.projectId,
        status: 'TASK_STATUS_FILTER_ALL',
        sort: 'TASK_SORT_BOARD',
        limit: 100,
      }, token, 'list_tasks', 'list_tasks');
      ok(res, json, 'tasks');
    }
  } else if (roll < 97) {
    if (data.taskId) {
      const { res, json } = rpc('/chat.v1.ProjectService/GetTask', { taskId: data.taskId }, token, 'get_task', 'get_task');
      ok(res, json, 'task');
    }
  } else {
    const { res, json } = rpc('/chat.v1.SearchService/SearchTasks', {
      query: 'Real', workspaceId: WORKSPACE, limit: 25,
    }, token, 'search_tasks', 'search_tasks');
    ok(res, json, 'hits');
  }
  sleep(0.25 + Math.random() * 0.55);
}

export const options = {
  scenarios: {
    mixed_load: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '20s', target: 30 },
        { duration: '20s', target: 100 },
        { duration: '45s', target: 100 },
        { duration: '10s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{endpoint:search_jp}': ['p(95)<300', 'p(99)<800'],
    'http_req_duration{endpoint:search_load}': ['p(95)<350', 'p(99)<800'],
    'http_req_duration{endpoint:history}': ['p(95)<200', 'p(99)<500'],
    'http_req_duration{endpoint:send_message}': ['p(95)<300', 'p(99)<800'],
    'http_req_duration{endpoint:get_project}': ['p(95)<200'],
    'http_req_duration{endpoint:list_tasks}': ['p(95)<200'],
    'http_req_duration{endpoint:get_task}': ['p(95)<200'],
    'http_req_duration{endpoint:search_tasks}': ['p(95)<200'],
  },
};
