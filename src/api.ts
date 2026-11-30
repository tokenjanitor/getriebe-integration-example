interface Model {
	id: string;
	bpmnIdentity: { processId: string };
	defaultVersionId?: string;
}

export interface Order {
	id: string;
	status: string;
	data: { amount: string; approved?: boolean; withdraw?: boolean };
}

export interface ReviewTask {
	currentAttempt?: { id: string; inputs: { amount?: string } };
}

async function read<T>(path: string, init?: RequestInit): Promise<T> {
	const response = await fetch("/api/v1" + path, {
		credentials: "same-origin",
		cache: "no-store",
		...init,
	});
	if (!response.ok)
		throw new Error("Getriebe returned HTTP " + response.status + ".");
	return (await response.json()) as T;
}

export async function startOrder(amount: string): Promise<Order> {
	const { items } = await read<{ items: Model[] }>("/models");
	const model = items.find(
		({ bpmnIdentity }) => bpmnIdentity.processId === "orderApproval",
	);
	if (!model?.defaultVersionId)
		throw new Error(
			"The demo server has no runnable Order approval model. Check that it started with the bundled examples enabled.",
		);
	return post("/models/" + encodeURIComponent(model.id) + "/instances", {
		versionId: model.defaultVersionId,
		data: { amount },
	});
}

export function findOrder(id: string): Promise<Order> {
	return read<Order>("/instances/" + encodeURIComponent(id));
}

export function reviewTask(id: string): Promise<ReviewTask> {
	return read<ReviewTask>("/tasks/" + encodeURIComponent(id));
}

export async function finishReview(
	id: string,
	result: Record<string, boolean | string>,
): Promise<void> {
	const { currentAttempt } = await reviewTask(id);
	if (!currentAttempt)
		throw new Error("Claim this task in the worklist before completing it.");
	await post("/tasks/" + encodeURIComponent(id) + "/complete", {
		attemptId: currentAttempt.id,
		result,
	});
}

async function post<T>(path: string, data: object): Promise<T> {
	const { csrfToken } = await read<{ csrfToken: string }>("/session/csrf");
	return read<T>(path, {
		method: "POST",
		headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
		body: JSON.stringify(data),
	});
}
