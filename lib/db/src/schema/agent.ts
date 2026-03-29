import { integer, pgEnum, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

import { conversations } from "./conversations";

export const agentTaskStatusEnum = pgEnum("agent_task_status", ["pending", "running", "completed", "failed"]);
export const agentStepTypeEnum = pgEnum("agent_step_type", ["think", "search", "code", "write", "analyze", "browse", "done"]);
export const agentStepStatusEnum = pgEnum("agent_step_status", ["pending", "running", "completed", "failed"]);

export const agentTasks = pgTable("agent_tasks", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  goal: text("goal").notNull(),
  status: agentTaskStatusEnum("status").notNull().default("pending"),
  result: text("result"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const agentSteps = pgTable("agent_steps", {
  id: serial("id").primaryKey(),
  taskId: integer("task_id")
    .notNull()
    .references(() => agentTasks.id, { onDelete: "cascade" }),
  type: agentStepTypeEnum("type").notNull(),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  status: agentStepStatusEnum("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const insertAgentTaskSchema = createInsertSchema(agentTasks).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertAgentStepSchema = createInsertSchema(agentSteps).omit({
  id: true,
  createdAt: true,
});

export type AgentTask = typeof agentTasks.$inferSelect;
export type InsertAgentTask = z.infer<typeof insertAgentTaskSchema>;
export type AgentStep = typeof agentSteps.$inferSelect;
export type InsertAgentStep = z.infer<typeof insertAgentStepSchema>;
