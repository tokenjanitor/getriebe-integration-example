import { createGetriebeClient, type TaskSummary } from "@getriebe/http-client";
import { Worklist } from "@getriebe/worklist";
import "@getriebe/worklist/functional.css";
import "@getriebe/worklist/theme.css";
import { type FormEvent, useState } from "react";
import { createRoot } from "react-dom/client";
import {
	findOrder,
	finishReview,
	type Order,
	reviewTask,
	startOrder,
} from "./api.js";
import "./style.css";

const client = createGetriebeClient();
const orderKey = "getriebe-example-order";

function App() {
	const [username, setUsername] = useState("");
	const [amount, setAmount] = useState("125.50");
	const [orderId, setOrderId] = useState(
		sessionStorage.getItem(orderKey) ?? "",
	);
	const [order, setOrder] = useState<Order>();
	const [selection, setSelection] = useState<{
		task: TaskSummary;
		amount?: string;
	}>();
	const [message, setMessage] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const [worklistRevision, setWorklistRevision] = useState(0);

	async function perform(operation: () => Promise<void>) {
		setBusy(true);
		setError("");
		setMessage("");
		try {
			await operation();
		} catch (failure) {
			setError(
				failure instanceof Error
					? failure.message
					: "The request failed. Refresh the task or order and try again.",
			);
		} finally {
			setBusy(false);
		}
	}

	function endSession() {
		setUsername("");
		setSelection(undefined);
		setOrder(undefined);
	}

	function signIn(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const user = String(data.get("username"));
		const password = String(data.get("password"));
		void perform(async () => {
			await client.login(user, password);
			setUsername(user);
		});
	}

	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		void perform(async () => {
			const started = await startOrder(amount);
			sessionStorage.setItem(orderKey, started.id);
			setOrderId(started.id);
			setOrder(started);
			setMessage("Order submitted for review.");
		});
	}

	function open(task: TaskSummary) {
		void perform(async () => {
			setSelection(undefined);
			if (
				task.bpmnElementId !== "reviewOrder" &&
				task.bpmnElementId !== "reviseOrder"
			) {
				throw new Error(
					"This example has forms for reviewing and revising orders.",
				);
			}
			const detail = await reviewTask(task.id);
			setSelection({
				task,
				...(detail.currentAttempt?.inputs.amount !== undefined
					? { amount: detail.currentAttempt.inputs.amount }
					: {}),
			});
		});
	}

	function complete(result: Record<string, boolean | string>) {
		if (!selection) return;
		void perform(async () => {
			await finishReview(selection.task.id, result);
			setSelection(undefined);
			setWorklistRevision((revision) => revision + 1);
			setMessage("Decision recorded.");
		});
	}

	return (
		<>
			<header>
				<strong>Getriebe</strong>
				<nav aria-label="Getriebe applications">
					<a href="/modeler/">Modeler</a>
					<a href="/backoffice/">Getriebe Admin</a>
					<a href="/order-approval.bpmn" download>
						Order BPMN
					</a>
				</nav>
			</header>
			<main>
				<h1>Order approval</h1>
				<div className="feedback">
					{error && <p role="alert">{error}</p>}
					{message && <p role="status">{message}</p>}
				</div>
				{!username ? (
					<section className="panel">
						<h2>Sign in</h2>
						<p>
							Use the requester or reviewer demo account. The demo password
							matches the account name.
						</p>
						<form onSubmit={signIn}>
							<label>
								Username{" "}
								<input name="username" autoComplete="username" required />
							</label>
							<label>
								Password{" "}
								<input
									name="password"
									type="password"
									autoComplete="current-password"
									required
								/>
							</label>
							<button disabled={busy}>Sign in</button>
						</form>
					</section>
				) : (
					<>
						<div className="session">
							<span>
								Signed in as <strong>{username}</strong>
							</span>
							<button
								disabled={busy}
								onClick={() =>
									void perform(async () => {
										await client.logout();
										endSession();
									})
								}
							>
								Sign out
							</button>
						</div>
						<div className="columns">
							<div>
								{username === "requester" && (
									<section className="panel">
										<h2>New order</h2>
										<form onSubmit={submit}>
											<label>
												Amount{" "}
												<input
													inputMode="decimal"
													required
													pattern="[0-9]+([.][0-9]{1,2})?"
													value={amount}
													onChange={(event) =>
														setAmount(event.currentTarget.value)
													}
												/>
											</label>
											<button disabled={busy}>Submit order</button>
										</form>
										{orderId && (
											<div className="order">
												<button
													disabled={busy}
													onClick={() =>
														void perform(async () =>
															setOrder(await findOrder(orderId)),
														)
													}
												>
													Refresh order status
												</button>
												{order && (
													<p role="status">
														{order.status === "completed"
															? order.data.approved
																? "Order approved"
																: "Order withdrawn"
															: "Order awaiting action"}
													</p>
												)}
											</div>
										)}
									</section>
								)}
								{selection && (
									<section className="panel">
										<h2>
											{selection.task.bpmnElementId === "reviewOrder"
												? "Review order"
												: "Revise order"}
										</h2>
										{selection.amount && (
											<p>
												Order amount <strong>{selection.amount}</strong>
											</p>
										)}
										{selection.task.bpmnElementId === "reviewOrder" && (
											<div className="actions">
												<button
													disabled={busy}
													onClick={() => complete({ approved: true })}
												>
													Approve order
												</button>
												<button
													disabled={busy}
													onClick={() => complete({ approved: false })}
												>
													Request changes
												</button>
											</div>
										)}
										{selection.task.bpmnElementId === "reviseOrder" && (
											<form
												onSubmit={(event) => {
													event.preventDefault();
													const data = new FormData(event.currentTarget);
													complete({
														amount: String(data.get("revisedAmount")),
														withdraw: false,
													});
												}}
											>
												<label>
													Revised amount{" "}
													<input
														name="revisedAmount"
														defaultValue={selection.amount}
														inputMode="decimal"
														required
														pattern="[0-9]+([.][0-9]{1,2})?"
													/>
												</label>
												<div className="actions">
													<button disabled={busy}>Resubmit order</button>
													<button
														type="button"
														disabled={busy}
														onClick={() =>
															complete({
																amount: selection.amount ?? amount,
																withdraw: true,
															})
														}
													>
														Withdraw order
													</button>
												</div>
											</form>
										)}
									</section>
								)}
							</div>
							<section aria-label="Your worklist" className="panel">
								<Worklist
									key={worklistRevision}
									client={client}
									onOpenTask={open}
									onSessionExpired={endSession}
								/>
							</section>
						</div>
					</>
				)}
			</main>
		</>
	);
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root.");
createRoot(root).render(<App />);
