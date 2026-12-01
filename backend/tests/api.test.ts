import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createKanbanApp } from "../src/server.js";

test("Kanban API CRUD, drag-reorder, simulated failure, and SSE stream", async () => {
  const { app, db, sse } = await createKanbanApp({ dbPath: null, simulateFailRate: 0 });
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. GET /api/board returns 4 columns in exact order and seeded tasks
    const boardRes = await fetch(`${baseUrl}/api/board`);
    assert.equal(boardRes.status, 200);
    const boardJson = (await boardRes.json()) as {
      columns: string[];
      tasks: Array<{ id: string; title: string; status: string; position: number }>;
    };
    assert.deepEqual(boardJson.columns, ["Backlog", "Todo", "In Progress", "Done"]);
    assert.ok(boardJson.tasks.length >= 4);

    // 2. Connect SSE /api/events and verify live event stream
    const sseController = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/events?clientId=tester-2`, {
      signal: sseController.signal,
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    async function readUntil(substr: string): Promise<string> {
      let buf = "";
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        if (buf.includes(substr)) return buf;
      }
      return buf;
    }

    const connectedChunk = await readUntil("event: connected");
    assert.ok(connectedChunk.includes("tester-2"));
    assert.ok(connectedChunk.includes('"clientCount":1'));

    // Validation check: empty title -> 400
    const badCreate = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "   ", status: "Todo" }),
    });
    assert.equal(badCreate.status, 400);

    // Unknown ID check -> 404
    const missingPatch = await fetch(`${baseUrl}/api/tasks/nonexistent-id`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Nope" }),
    });
    assert.equal(missingPatch.status, 404);

    // 3. POST /api/tasks creates task and emits task_created SSE
    const createRes = await fetch(`${baseUrl}/api/tasks`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Client-Id": "tester-1",
        "X-Mutation-Id": "mut-1",
      },
      body: JSON.stringify({
        title: "Verify SSE broadcast",
        description: "Ensure real-time updates arrive cleanly",
        priority: "high",
        assignee: "Hareram",
        status: "Todo",
      }),
    });
    assert.equal(createRes.status, 201);
    const createdJson = (await createRes.json()) as {
      task: { id: string; title: string; status: string; position: number };
    };
    assert.equal(createdJson.task.title, "Verify SSE broadcast");
    assert.equal(createdJson.task.status, "Todo");

    const createdEvent = await readUntil("event: task_created");
    assert.ok(createdEvent.includes(createdJson.task.id));
    assert.ok(createdEvent.includes('"mutationId":"mut-1"'));

    // 4. PATCH /api/tasks/:id moves task across columns & sets position
    const patchRes = await fetch(`${baseUrl}/api/tasks/${createdJson.task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Client-Id": "tester-1" },
      body: JSON.stringify({ status: "In Progress", position: 0 }),
    });
    assert.equal(patchRes.status, 200);
    const patchedJson = (await patchRes.json()) as {
      task: { id: string; status: string; position: number };
    };
    assert.equal(patchedJson.task.status, "In Progress");
    assert.equal(patchedJson.task.position, 0);

    const updatedEvent = await readUntil("event: task_updated");
    assert.ok(updatedEvent.includes("In Progress"));

    // 4b. Reorder within the SAME column (In Progress pos 0 -> pos 2)
    const reorderRes = await fetch(`${baseUrl}/api/tasks/${createdJson.task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Client-Id": "tester-1" },
      body: JSON.stringify({ status: "In Progress", position: 2 }),
    });
    assert.equal(reorderRes.status, 200);
    const reorderedJson = (await reorderRes.json()) as {
      task: { id: string; status: string; position: number };
      affectedTasks: Array<{ id: string; position: number }>;
    };
    assert.equal(reorderedJson.task.status, "In Progress");
    assert.equal(reorderedJson.task.position, 2);
    assert.deepEqual(
      reorderedJson.affectedTasks.map((t) => t.position),
      [0, 1, 2]
    );

    // 5. Simulated API failure returns 503 and leaves SQLite unchanged
    const failRes = await fetch(`${baseUrl}/api/tasks/${createdJson.task.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "X-Simulate-Failure": "true",
      },
      body: JSON.stringify({ status: "Done", title: "Should NOT persist" }),
    });
    assert.equal(failRes.status, 503);

    const checkAfterFail = db.getTaskById(createdJson.task.id);
    assert.equal(checkAfterFail?.status, "In Progress");
    assert.equal(checkAfterFail?.title, "Verify SSE broadcast");

    // 6. DELETE /api/tasks/:id removes task and emits task_deleted SSE
    const delRes = await fetch(`${baseUrl}/api/tasks/${createdJson.task.id}`, {
      method: "DELETE",
      headers: { "X-Client-Id": "tester-1" },
    });
    assert.equal(delRes.status, 200);
    const deletedEvent = await readUntil("event: task_deleted");
    assert.ok(deletedEvent.includes(createdJson.task.id));
    assert.equal(db.getTaskById(createdJson.task.id), null);

    sseController.abort();
  } finally {
    sse.close();
    db.close();
    server.close();
  }
});
