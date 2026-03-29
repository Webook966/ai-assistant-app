import { Router, type IRouter } from "express";
import { eq, asc } from "drizzle-orm";
import { db, conversations, messages } from "@workspace/db";
import { openai } from "@workspace/integrations-openai-ai-server";
import {
  CreateOpenaiConversationBody,
  SendOpenaiMessageBody,
  GetOpenaiConversationParams,
  ListOpenaiMessagesParams,
  SendOpenaiMessageParams,
  DeleteOpenaiConversationParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

const SYSTEM_PROMPT =
  "أنت مانوس، مساعد ذكاء اصطناعي متقدم يتحدث العربية بطلاقة. تساعد في البرمجة والكتابة والتحليل والبحث وجميع المهام. كن مفيداً ودقيقاً وشاملاً. استخدم Markdown لتنسيق إجاباتك عند الحاجة.";

const WEB_BUILDER_PROMPT = `أنت مانوس، خبير بناء مواقع وتطبيقات ويب متقدم. عندما يطلب المستخدم إنشاء موقع أو تطبيق:

1. أنشئ ملف HTML واحد متكامل وقائم بذاته (self-contained) يحتوي على:
   - HTML5 كامل مع DOCTYPE
   - CSS مدمج داخل <style> (لا تستخدم ملفات خارجية)
   - JavaScript داخل <script> (يمكن استخدام CDN links)
   - تصميم احترافي وجذاب مع ألوان متناسقة وخطوط جميلة
   - واجهة مستخدم حديثة وسهلة الاستخدام
   - دعم كامل للغة العربية وRTL إذا طُلب

2. استخدم مكتبات CDN مثل:
   - Tailwind CSS: https://cdn.tailwindcss.com
   - Alpine.js: https://unpkg.com/alpinejs
   - Chart.js: https://cdn.jsdelivr.net/npm/chart.js
   - Font Awesome: https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css
   - Google Fonts: https://fonts.googleapis.com

3. ضع الكود كاملاً داخل markdown code block بالشكل:
\`\`\`html
<!DOCTYPE html>
...
\`\`\`

4. بعد الكود، اشرح بإيجاز ما صنعته وكيف يمكن تطويره.

قواعد مهمة:
- لا تستخدم <base> tag
- لا تستخدم ملفات خارجية محلية
- كل CSS وJS داخل HTML مباشرة أو عبر CDN
- اجعل التطبيق يعمل بشكل كامل فور فتحه`;

function getSystemPrompt(mode?: string): string {
  if (mode === "web_builder") return WEB_BUILDER_PROMPT;
  return SYSTEM_PROMPT;
}

const SAFE_MODELS = ["gpt-4.1", "gpt-4.1-mini", "gpt-4o", "gpt-4o-mini", "o4-mini", "gpt-5.2"];

function resolveModel(requested?: string): string {
  if (requested && SAFE_MODELS.includes(requested)) return requested;
  return "gpt-4.1";
}

router.get("/conversations", async (_req, res) => {
  const convos = await db.select().from(conversations).orderBy(asc(conversations.createdAt));
  res.json(convos.map((c) => ({ id: c.id, title: c.title, createdAt: c.createdAt })));
});

router.post("/conversations", async (req, res) => {
  const body = CreateOpenaiConversationBody.parse(req.body);
  const [convo] = await db.insert(conversations).values({ title: body.title }).returning();
  res.status(201).json({ id: convo.id, title: convo.title, createdAt: convo.createdAt });
});

router.get("/conversations/:id", async (req, res) => {
  const { id } = GetOpenaiConversationParams.parse({ id: Number(req.params.id) });
  const convo = await db.query.conversations.findFirst({
    where: eq(conversations.id, id),
    with: { messages: { orderBy: [asc(messages.createdAt)] } },
  });
  if (!convo) { res.status(404).json({ error: "Conversation not found" }); return; }
  res.json({
    id: convo.id,
    title: convo.title,
    createdAt: convo.createdAt,
    messages: convo.messages.map((m) => ({
      id: m.id,
      conversationId: m.conversationId,
      role: m.role,
      content: m.content,
      createdAt: m.createdAt,
    })),
  });
});

router.patch("/conversations/:id", async (req, res) => {
  const id = Number(req.params.id);
  const { title } = req.body as { title?: string };
  if (!title?.trim()) { res.status(400).json({ error: "title required" }); return; }
  const [updated] = await db
    .update(conversations)
    .set({ title: title.trim() })
    .where(eq(conversations.id, id))
    .returning();
  if (!updated) { res.status(404).json({ error: "Not found" }); return; }
  res.json({ id: updated.id, title: updated.title });
});

router.post("/conversations/:id/generate-title", async (req, res) => {
  const id = Number(req.params.id);
  const { content } = req.body as { content: string };
  if (!content?.trim()) { res.status(400).json({ error: "content required" }); return; }
  try {
    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 20,
      messages: [
        {
          role: "system",
          content: "أنت مساعد يولّد عناوين محادثات قصيرة. أعطِ عنواناً عربياً من 3-5 كلمات بدون علامات تنصيص أو تعقيب. فقط العنوان.",
        },
        { role: "user", content: content.slice(0, 300) },
      ],
      stream: false,
    });
    const title = completion.choices[0]?.message?.content?.trim() ?? "محادثة جديدة";
    await db.update(conversations).set({ title }).where(eq(conversations.id, id));
    res.json({ title });
  } catch {
    res.json({ title: "محادثة جديدة" });
  }
});

router.delete("/conversations/:id", async (req, res) => {
  const { id } = DeleteOpenaiConversationParams.parse({ id: Number(req.params.id) });
  const result = await db.delete(conversations).where(eq(conversations.id, id)).returning();
  if (!result.length) { res.status(404).json({ error: "Conversation not found" }); return; }
  res.status(204).send();
});

router.get("/conversations/:id/messages", async (req, res) => {
  const { id } = ListOpenaiMessagesParams.parse({ id: Number(req.params.id) });
  const msgs = await db
    .select().from(messages)
    .where(eq(messages.conversationId, id))
    .orderBy(asc(messages.createdAt));
  res.json(msgs.map((m) => ({ id: m.id, conversationId: m.conversationId, role: m.role, content: m.content, createdAt: m.createdAt })));
});

router.post("/conversations/:id/messages", async (req, res) => {
  const { id } = SendOpenaiMessageParams.parse({ id: Number(req.params.id) });
  const body = SendOpenaiMessageBody.parse(req.body);
  const model = resolveModel((req.body as any).model);
  const imageBase64: string | undefined = (req.body as any).image;
  const mode: string | undefined = (req.body as any).mode;

  const convo = await db.query.conversations.findFirst({
    where: eq(conversations.id, id),
    with: { messages: { orderBy: [asc(messages.createdAt)] } },
  });
  if (!convo) { res.status(404).json({ error: "Conversation not found" }); return; }

  await db.insert(messages).values({ conversationId: id, role: "user", content: body.content });

  const chatMessages: any[] = convo.messages.map((m) => ({ role: m.role, content: m.content }));

  if (imageBase64) {
    chatMessages.push({
      role: "user",
      content: [
        { type: "text", text: body.content },
        { type: "image_url", image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
      ],
    });
  } else {
    chatMessages.push({ role: "user", content: body.content });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");

  let fullResponse = "";

  try {
    const stream = await openai.chat.completions.create({
      model,
      max_completion_tokens: 8192,
      messages: [{ role: "system", content: getSystemPrompt(mode) }, ...chatMessages],
      stream: true,
    });

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        fullResponse += content;
        res.write(`data: ${JSON.stringify({ content })}\n\n`);
      }
    }

    await db.insert(messages).values({ conversationId: id, role: "assistant", content: fullResponse });
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
  } catch (err) {
    res.write(`data: ${JSON.stringify({ error: "فشل توليد الرد" })}\n\n`);
  }

  res.end();
});

router.post("/conversations/:id/summarize", async (req, res) => {
  const id = Number(req.params.id);
  const model = resolveModel((req.body as any).model);

  const convo = await db.query.conversations.findFirst({
    where: eq(conversations.id, id),
    with: { messages: { orderBy: [asc(messages.createdAt)] } },
  });
  if (!convo) { res.status(404).json({ error: "Conversation not found" }); return; }

  const chatText = convo.messages
    .map((m) => `${m.role === "user" ? "المستخدم" : "مانوس"}: ${m.content}`)
    .join("\n");

  const completion = await openai.chat.completions.create({
    model,
    max_completion_tokens: 1024,
    messages: [
      { role: "system", content: "لخّص المحادثة التالية في نقاط مختصرة باللغة العربية." },
      { role: "user", content: chatText },
    ],
    stream: false,
  });

  res.json({ summary: completion.choices[0]?.message?.content ?? "لا يمكن التلخيص" });
});

router.post("/generate-image", async (req, res) => {
  const { generateImageBuffer } = await import("@workspace/integrations-openai-ai-server/image");
  const { prompt, size = "1024x1024" } = req.body;
  const buffer = await generateImageBuffer(prompt, size as "1024x1024" | "512x512" | "256x256");
  res.json({ b64_json: buffer.toString("base64") });
});

export default router;
