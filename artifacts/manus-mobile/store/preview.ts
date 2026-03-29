let _html: string | null = null;
let _title: string | null = null;

export function setPreviewContent(html: string, title?: string) {
  _html = html;
  _title = title ?? "تطبيق مانوس";
}

export function getPreviewContent(): { html: string; title: string } | null {
  if (!_html) return null;
  return { html: _html, title: _title ?? "تطبيق مانوس" };
}

export function clearPreviewContent() {
  _html = null;
  _title = null;
}

export function extractHtml(content: string): string | null {
  const codeBlockMatch = content.match(/```html\n([\s\S]*?)```/i);
  if (codeBlockMatch) return codeBlockMatch[1].trim();

  const rawHtmlMatch = content.match(/(<!DOCTYPE\s+html[\s\S]*?<\/html>)/i);
  if (rawHtmlMatch) return rawHtmlMatch[1].trim();

  return null;
}
