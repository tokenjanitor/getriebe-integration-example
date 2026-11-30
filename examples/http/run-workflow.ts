import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

const port = Number(process.env.GETRIEBE_DEMO_PORT ?? '8080');
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('GETRIEBE_DEMO_PORT must be a TCP port number.');
}
const origin = 'http://127.0.0.1:' + port;
const reviewRoles = {
  budget: 'budget-reviewer', einkauf: 'purchasing-reviewer', compliance: 'compliance-reviewer',
} as const;
type ReviewKind = keyof typeof reviewRoles;
type DemoUser = 'admin' | 'requester' | 'reviewer' | 'senior-reviewer' | ReviewKind;

async function send(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set('Origin', origin);
  const response = await fetch(origin + '/api/v1' + path, {
    ...init,
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(path + ' returned ' + response.status + ': ' + await response.text());
  return response;
}

async function read<T>(response: Response): Promise<T> {
  return await response.json() as T;
}

function cookieFrom(response: Response): string {
  const cookie = response.headers.get('Set-Cookie')?.split(';')[0];
  assert.ok(cookie, 'Expected a session cookie');
  return cookie;
}

async function signIn(username: DemoUser) {
  const handshake = await send('/session/csrf');
  const anonymous = await read<{ csrfToken: string }>(handshake);
  const login = await send('/login', {
    method: 'POST',
    headers: {
      Cookie: cookieFrom(handshake),
      'X-CSRF-Token': anonymous.csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ username, password: username }),
  });
  const Cookie = cookieFrom(login);
  const { csrfToken } = await read<{ csrfToken: string }>(
    await send('/session/csrf', { headers: { Cookie } }),
  );

  return {
    async get<T>(path: string): Promise<T> {
      return read<T>(await send(path, { headers: { Cookie } }));
    },
    async post(path: string, data?: object): Promise<Response> {
      const headers = new Headers({ Cookie, 'X-CSRF-Token': csrfToken });
      if (data) headers.set('Content-Type', 'application/json');
      return send(path, {
        method: 'POST',
        headers,
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      });
    },
  };
}

type Client = Awaited<ReturnType<typeof signIn>>;
type Instance = {
  id: string;
  status: string;
  versionId: string;
  data: Record<string, unknown>;
  userTasks?: readonly {
    bpmnElementId: string;
    multiInstance?: { item: string; index: number };
  }[];
  decisionHistory?: readonly {
    ruleId: string;
    executionId: string;
    scopePath?: Task["scopePath"];
  }[];
};
type Model = { id: string; bpmnIdentity: { processId: string }; defaultVersionId: string };
type Task = {
  id: string;
  instanceId: string;
  bpmnElementId: string;
  dueAt?: string;
  scopePath?: readonly { id: string; bpmnElementId: string }[];
  multiInstance?: { item: string; roundId: string; index: number };
  state: string;
  currentAttempt: { id: string; inputs: Record<string, unknown> };
};

async function start(client: Client, processId: string, data: object): Promise<Instance> {
  const { items } = await client.get<{ items: Model[] }>('/models');
  const model = items.find(({ bpmnIdentity }) => bpmnIdentity.processId === processId);
  assert.ok(model?.defaultVersionId, 'No startable version of ' + processId);
  const instance = await read<Instance>(await client.post('/models/' + model.id + '/instances', {
    versionId: model.defaultVersionId,
    data,
  }));
  console.log('Started', processId, instance.id);
  return instance;
}

async function complete(client: Client, instance: Instance, element: string, result: object = {}, item?: ReviewKind) {
  const { items } = await client.get<{ items: Task[] }>('/worklist?instanceId=' + instance.id);
  const task = items.find(({ bpmnElementId, multiInstance }) =>
    bpmnElementId === element && (item === undefined || multiInstance?.item === item));
  assert.ok(task, 'Expected ' + element + ' on the reviewer worklist');
  await client.post('/tasks/' + task.id + '/claim');
  const claimed = await client.get<Task>('/tasks/' + task.id);
  console.log('Claimed', element, 'with inputs', claimed.currentAttempt.inputs);
  await client.post('/tasks/' + task.id + '/complete', { attemptId: claimed.currentAttempt.id, result });
  console.log('Completed', element);
  return task;
}

async function status(client: Client, instance: Instance): Promise<Instance> {
  return client.get<Instance>('/instances/' + instance.id);
}

async function finish(client: Client, instance: Instance): Promise<Instance> {
  for (let retry = 0; retry < 30; retry++) {
    const current = await status(client, instance);
    if (current.status === 'completed') {
      console.log('Process completed with data', JSON.stringify(current.data));
      return current;
    }
    await sleep(100);
  }
  throw new Error('The process did not complete: ' + instance.id);
}

const stages = ['linear', 'choice', 'parallel', 'service'] as const;
type Stage = typeof stages[number];

async function tutorial(requester: Client, reviewer: Client, stage: Stage, detailed: boolean, fileFirst: boolean) {
  const data = stage === 'linear' ? {} : { detailed, ...(stage === 'service' ? { amount: '125.50' } : {}) };
  const instance = await start(requester, 'documentReview', data);
  await complete(reviewer, instance, stage === 'linear' || !detailed ? 'reviewSummary' : 'reviewFull');
  if (stage === 'parallel' || stage === 'service') {
    const [first, second] = fileFirst ? ['fileDocument', 'checkReferences'] : ['checkReferences', 'fileDocument'];
    await complete(reviewer, instance, first);
    assert.equal((await status(requester, instance)).status, 'active');
    console.log('The join is waiting for', second);
    await complete(reviewer, instance, second);
  }
  const completed = await finish(requester, instance);
  if (stage === 'service') assert.equal(completed.data.eligible, true);
}

async function prepareRoles(assignments: Readonly<Record<string, string>>) {
  const admin = await signIn('admin');
  try {
    const { items: roles } = await admin.get<{ items: { key: string }[] }>('/roles');
    const { items: users } = await admin.get<{ items: { username: string; roles: string[] }[] }>('/users');
    for (const [username, key] of Object.entries(assignments)) {
      if (!roles.some(role => role.key === key))
        await admin.post('/roles', { key, name: key });
      const user = users.find(account => account.username === username);
      if (user === undefined) {
        await admin.post('/users', { username, password: username, roles: [key] });
      } else {
        assert.ok(user.roles.includes(key), 'Assign ' + username + ' to ' + key + '.');
      }
      console.log('Ready', username, 'in', key);
    }
  } finally {
    await admin.post('/logout');
  }
}

async function waitForReviewOutcome(client: Client, instance: Instance, approved: boolean) {
  const expected = approved ? 'confirmOrder' : 'reviseOrder';
  for (let retry = 0; retry < 60; retry++) {
    const current = await status(client, instance);
    assert.equal(current.data.reviewVotes, undefined);
    if (current.data.approved === approved &&
        current.userTasks?.length === 1 && current.userTasks[0]?.bpmnElementId === expected) {
      console.log('Review result', approved, '→', expected);
      return;
    }
    await sleep(100);
  }
  throw new Error('Review outcome did not enable ' + expected + ' for ' + instance.id);
}

async function runParallel(requester: Client, confirmer: Client, revise: boolean) {
  const standard = ['budget', 'einkauf'] as const;
  const extended = [...standard, 'compliance'] as const;
  const instance = await start(requester, 'combinedOrderApproval', { amount: '9500' });
  const sessions = new Map<ReviewKind, Client>();
  async function checkRound(kinds: readonly ReviewKind[], rules: readonly string[]) {
    const current = await status(requester, instance);
    assert.equal(current.id, instance.id);
    assert.equal(current.versionId, instance.versionId);
    assert.equal(current.data.reviewKinds, undefined);
    assert.equal(current.data.reviewVotes, undefined);
    const activeKinds = (current.userTasks ?? []).map(task => {
      assert.equal(task.bpmnElementId, 'reviewOrder');
      assert.ok(task.multiInstance, 'Expected a review-round member');
      return task.multiInstance;
    }).sort((a, b) => a.index - b.index).map(({ item }) => item);
    assert.deepEqual(activeKinds, kinds);
    assert.deepEqual(current.decisionHistory?.map(({ ruleId }) => ruleId), rules);
    const decision = current.decisionHistory?.at(-1);
    assert.ok(decision, 'Expected a stored decision');
    console.log('Matched', decision.ruleId, 'for', activeKinds.join(', '), 'in execution', decision.executionId);
    return decision;
  }
  try {
    for (const kind of revise ? extended : standard) sessions.set(kind, await signIn(kind));
    const vote = (kind: ReviewKind, reviewVote: boolean) => {
      const actor = sessions.get(kind);
      assert.ok(actor);
      return complete(actor, instance, 'reviewOrder', { reviewVote }, kind);
    };
    const firstDecision = await checkRound(standard, ['standardReviews']);
    const first = await vote('einkauf', !revise);
    const partial = await status(requester, instance);
    assert.equal(partial.data.reviewVotes, undefined);
    assert.equal(partial.data.approved, undefined);
    assert.deepEqual(partial.userTasks?.map(task => task.bpmnElementId), ['reviewOrder']);
    await vote('budget', true);
    await waitForReviewOutcome(requester, instance, !revise);
    if (revise) {
      await complete(requester, instance, 'reviseOrder', { amount: '10000' });
      const secondDecision = await checkRound(extended, ['standardReviews', 'extendedReviews']);
      assert.notEqual(firstDecision.executionId, secondDecision.executionId);
      const next = await vote('einkauf', true);
      assert.ok(first.multiInstance && next.multiInstance);
      assert.notEqual(first.multiInstance.roundId, next.multiInstance.roundId);
      const oldScope = first.scopePath?.[0];
      const newScope = next.scopePath?.[0];
      assert.equal(oldScope?.bpmnElementId, 'reviewRound');
      assert.equal(newScope?.bpmnElementId, 'reviewRound');
      assert.notEqual(oldScope?.id, newScope?.id);
      assert.deepEqual(firstDecision.scopePath, first.scopePath);
      assert.deepEqual(secondDecision.scopePath, next.scopePath);
      console.log('Resubmitted in a new review round', newScope?.id);
      await vote('budget', true);
      await vote('compliance', true);
      await waitForReviewOutcome(requester, instance, true);
    }
    const confirmation = await complete(confirmer, instance, 'confirmOrder');
    assert.ok(confirmation.dueAt, 'Expected a confirmation deadline');
    const approved = await finish(requester, instance);
    assert.equal(approved.data.approved, true);
    assert.equal(approved.data.reviewKinds, undefined);
    assert.equal(approved.data.reviewVotes, undefined);
  } finally {
    await Promise.allSettled([...sessions.values()].map(client => client.post('/logout')));
  }
}

async function runDeadline(requester: Client, reviewer: Client, step: string, id?: string, taskId?: string) {
  if (step === 'resume') {
    assert.ok(id && taskId);
    const instance = await requester.get<Instance>('/instances/' + encodeURIComponent(id));
    const senior = await signIn('senior-reviewer');
    try {
      const worklist = '/worklist?instanceId=' + encodeURIComponent(id);
      for (let retry = 0; retry < 150; retry++) {
        const { items } = await senior.get<{ items: Task[] }>(worklist);
        if (items.some(({ bpmnElementId }) => bpmnElementId === 'seniorReview')) {
          const taskPath = '/tasks/' + encodeURIComponent(taskId);
          const previous = await reviewer.get<Task>(taskPath);
          assert.equal(previous.instanceId, id);
          assert.equal(previous.bpmnElementId, 'reviewOrder');
          assert.equal(previous.state, 'withdrawn');
          const { items: history } = await reviewer.get<{ items: { event: string; at: string; dueAt?: string }[] }>(
            taskPath + '/history',
          );
          const withdrawal = history.find(({ event }) => event === 'withdrawn');
          assert.ok(withdrawal);
          console.log('Review order was withdrawn at', withdrawal.at, '(due', withdrawal.dueAt + ').');
          await complete(senior, instance, 'seniorReview', { approved: true });
          assert.equal((await finish(requester, instance)).data.approved, true);
          return;
        }
        await sleep(500);
      }
      throw new Error('No Senior review arrived for instance ' + id + '. Check the stored deadline and the server capability.');
    } finally {
      await senior.post('/logout');
    }
  }

  const { user } = await requester.get<{ user: { id: string } }>('/profile');
  const process = step === 'normal' ? 'orderApprovalWithDeadline' : 'orderApprovalDeadlineDemo';
  const instance = await start(requester, process, { amount: '125.50', requesterId: user.id });
  if (step === 'normal') {
    await complete(reviewer, instance, 'reviewOrder', { approved: true });
    assert.equal((await finish(requester, instance)).data.approved, true);
    return;
  }
  const { items } = await reviewer.get<{ items: Task[] }>('/worklist?instanceId=' + instance.id);
  const task = items.find(({ bpmnElementId }) => bpmnElementId === 'reviewOrder');
  assert.ok(task?.dueAt, 'Expected reviewOrder with a deadline');
  await reviewer.post('/tasks/' + task.id + '/claim');
  console.log('Claimed reviewOrder. Due at', task.dueAt);
  console.log('Resume with: npm start -- deadline resume', instance.id, task.id);
}

async function main() {
  const args = process.argv.slice(2);
  const [command = 'order', stage, route = 'summary', order = 'references-first', ...extra] = args;
  const selected = stages.find((value) => value === stage);
  const validTutorial = command === 'tutorial' && selected &&
    ['summary', 'detailed'].includes(route) && ['references-first', 'file-first'].includes(order);
  const validDeadline = command === 'deadline' &&
    (stage === 'resume' ? args.length === 4 : ['prepare', 'normal', 'wait'].includes(stage ?? '') && args.length === 2);
  const validParallel = command === 'parallel-review' && args.length === 2 &&
    ['prepare', 'approve', 'revise'].includes(stage ?? '');
  if (extra.length || !(validTutorial || validDeadline || validParallel || (command === 'order' && stage === undefined))) {
    throw new Error('Usage: npm start -- order | tutorial <linear|choice|parallel|service> [summary|detailed] [references-first|file-first] | deadline <prepare|normal|wait|resume INSTANCE_ID TASK_ID> | parallel-review <prepare|approve|revise>');
  }

  const ready = await read<{ ready: boolean }>(await send('/health/ready'));
  assert.equal(ready.ready, true);
  if (command === 'deadline' && stage === 'prepare') {
    await prepareRoles({ 'senior-reviewer': 'senior-reviewer' });
    return;
  }
  if (command === 'parallel-review' && stage === 'prepare') {
    await prepareRoles({ ...reviewRoles, 'senior-reviewer': 'senior-reviewer' });
    return;
  }
  const requester = await signIn('requester');
  const reviewer = await signIn('reviewer');
  try {
    if (command === 'deadline' && stage !== undefined) {
      await runDeadline(requester, reviewer, stage, args[2], args[3]);
    } else if (command === 'parallel-review') {
      await runParallel(requester, reviewer, stage === 'revise');
    } else if (command === 'order') {
      const { user } = await requester.get<{ user: { id: string } }>('/profile');
      const instance = await start(requester, 'orderApproval', { amount: '125.50', requesterId: user.id });
      await complete(reviewer, instance, 'reviewOrder', { approved: true });
      assert.equal((await finish(requester, instance)).data.approved, true);
    } else {
      assert.ok(selected);
      await tutorial(requester, reviewer, selected, route === 'detailed', order === 'file-first');
    }
  } finally {
    await Promise.allSettled([requester.post('/logout'), reviewer.post('/logout')]);
  }
}

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
