import { relations } from "drizzle-orm";
import { conversations } from "./conversations";
import { messages } from "./messages";
import { agentTasks, agentSteps } from "./agent";

export const conversationsRelations = relations(conversations, ({ many }) => ({
  messages: many(messages),
  agentTasks: many(agentTasks),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
}));

export const agentTasksRelations = relations(agentTasks, ({ one, many }) => ({
  conversation: one(conversations, {
    fields: [agentTasks.conversationId],
    references: [conversations.id],
  }),
  steps: many(agentSteps),
}));

export const agentStepsRelations = relations(agentSteps, ({ one }) => ({
  task: one(agentTasks, {
    fields: [agentSteps.taskId],
    references: [agentTasks.id],
  }),
}));
