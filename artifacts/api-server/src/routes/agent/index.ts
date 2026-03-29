import { Router, type IRouter } from "express";
import { eq, asc } from "drizzle-orm";
import { db, agentTasks, agentSteps, messages } from "@workspace/db";
import { openai } from "@workspace/integrations-openai-ai-server";
import {
  CreateAgentTaskBody,
  GetAgentTaskParams,
  DeleteAgentTaskParams,
  StreamAgentTaskParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/tasks", async (_req, res) => {
  const tasks = await db.select().from(agentTasks).orderBy(asc(agentTasks.createdAt));
  res.json(
    tasks.map((t) => ({
      id: t.id,
      conversationId: t.conversationId,
      goal: t.goal,
      status: t.status,
      result: t.result,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }))
  );
});

router.post("/tasks", async (req, res) => {
  const body = CreateAgentTaskBody.parse(req.body);
  const [task] = await db
    .insert(agentTasks)
    .values({ conversationId: body.conversationId, goal: body.goal, status: "pending" })
    .returning();
  res.status(201).json({
    id: task.id,
    conversationId: task.conversationId,
    goal: task.goal,
    status: task.status,
    result: task.result,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  });
});

router.get("/tasks/:id", async (req, res) => {
  const { id } = GetAgentTaskParams.parse({ id: Number(req.params.id) });
  const task = await db.query.agentTasks.findFirst({
    where: eq(agentTasks.id, id),
    with: { steps: { orderBy: [asc(agentSteps.createdAt)] } },
  });
  if (!task) {
    res.status(404).json({ error: "Task not found" });
    return;
  }
  res.json({
    id: task.id,
    conversationId: task.conversationId,
    goal: task.goal,
    status: task.status,
    result: task.result,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    steps: task.steps.map((s) => ({
      id: s.id,
      taskId: s.taskId,
      type: s.type,
      title: s.title,
      content: s.content,
      status: s.status,
      createdAt: s.createdAt,
    })),
  });
});

router.delete("/tasks/:id", async (req, res) => {
  const { id } = DeleteAgentTaskParams.parse({ id: Number(req.params.id) });
  const result = await db.delete(agentTasks).where(eq(agentTasks.id, id)).returning();
  if (!result.length) {
    res.status(404).json({ error: "Task not found" });
    return;
  }
  res.status(204).send();
});

router.get("/tasks/:id/stream", async (req, res) => {
  const { id } = StreamAgentTaskParams.parse({ id: Number(req.params.id) });

  const task = await db.query.agentTasks.findFirst({ where: eq(agentTasks.id, id) });
  if (!task) {
    res.status(404).json({ error: "Task not found" });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");

  const sendEvent = (data: unknown) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  await db.update(agentTasks).set({ status: "running" }).where(eq(agentTasks.id, id));

  try {
    const planStream = await openai.chat.completions.create({
      model: "gpt-5.2",
      max_completion_tokens: 1024,
      messages: [
        {
          role: "system",
          content: `You are a planning agent. Given a goal, return a JSON array of 3-5 steps to accomplish it.
Each step must have: { "type": one of "think"|"search"|"code"|"write"|"analyze"|"browse", "title": string }
Return ONLY valid JSON array, no markdown, no explanation.`,
        },
        { role: "user", content: `Goal: ${task.goal}` },
      ],
      stream: false,
    });

    let planJson: { type: string; title: string }[] = [];
    try {
      planJson = JSON.parse(planStream.choices[0]?.message?.content ?? "[]");
    } catch {
      planJson = [
        { type: "think", title: "Analyzing the request" },
        { type: "write", title: "Preparing response" },
        { type: "done", title: "Finalizing answer" },
      ];
    }

    const stepResults: string[] = [];

    for (const planStep of planJson) {
      const [step] = await db
        .insert(agentSteps)
        .values({
          taskId: id,
          type: (planStep.type as AgentStepType) || "think",
          title: planStep.title,
          content: "",
          status: "running",
        })
        .returning();

      sendEvent({ type: "step_start", step: formatStep(step) });

      let stepContent = "";

      const stepStream = await openai.chat.completions.create({
        model: "gpt-5.2",
        max_completion_tokens: 2048,
        messages: [
          {
            role: "system",
            content: `You are executing the "${planStep.type}" step of an AI agent task. 
Be concise but thorough. Show your work for this specific step.`,
          },
          {
            role: "user",
            content: `Overall goal: ${task.goal}\nCurrent step: ${planStep.title}\nExecute this step and provide the output.`,
          },
        ],
        stream: true,
      });

      for await (const chunk of stepStream) {
        const content = chunk.choices[0]?.delta?.content;
        if (content) {
          stepContent += content;
          sendEvent({
            type: "step_update",
            step: formatStep({ ...step, content: stepContent, status: "running" }),
          });
        }
      }

      await db
        .update(agentSteps)
        .set({ content: stepContent, status: "completed" })
        .where(eq(agentSteps.id, step.id));

      const updatedStep = { ...step, content: stepContent, status: "completed" as const };
      sendEvent({ type: "step_complete", step: formatStep(updatedStep) });
      stepResults.push(`[${planStep.title}]: ${stepContent}`);
    }

    const finalStream = await openai.chat.completions.create({
      model: "gpt-5.2",
      max_completion_tokens: 4096,
      messages: [
        {
          role: "system",
          content:
            "You are Manus, an advanced AI agent. Synthesize the step results into a clear, comprehensive final answer for the user.",
        },
        {
          role: "user",
          content: `Goal: ${task.goal}\n\nStep results:\n${stepResults.join("\n\n")}\n\nProvide the final comprehensive answer:`,
        },
      ],
      stream: false,
    });

    const finalResult = finalStream.choices[0]?.message?.content ?? "Task completed.";

    await db.update(agentTasks).set({ status: "completed", result: finalResult }).where(eq(agentTasks.id, id));

    await db.insert(messages).values({
      conversationId: task.conversationId,
      role: "assistant",
      content: `**Agent Task Complete**\n\n${finalResult}`,
    });

    sendEvent({ type: "task_complete", result: finalResult });
  } catch (err) {
    await db.update(agentTasks).set({ status: "failed" }).where(eq(agentTasks.id, id));
    sendEvent({ type: "error", error: "Agent execution failed" });
  }

  res.end();
});

type AgentStepType = "think" | "search" | "code" | "write" | "analyze" | "browse" | "done";

function formatStep(step: {
  id: number;
  taskId: number;
  type: string;
  title: string;
  content: string;
  status: string;
  createdAt: Date;
}) {
  return {
    id: step.id,
    taskId: step.taskId,
    type: step.type,
    title: step.title,
    content: step.content,
    status: step.status,
    createdAt: step.createdAt,
  };
}

export default router;
