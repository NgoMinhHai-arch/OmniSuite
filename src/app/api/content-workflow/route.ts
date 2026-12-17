import { NextResponse } from 'next/server';
import { requestWorkflow } from '@/shared/lib/content-engine-client';
import { analyzeContentSeo } from '@/shared/utils/seo-analyzer';
import type { ContentWorkflowRequest, WorkflowImageSuggestion } from '@/shared/contracts/content-engine';
import { pythonBridgeErrorResponse } from '@/shared/lib/server/python-bridge';

export const maxDuration = 120;

function slugify(value: string): string {
  return (value || 'workflow')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'workflow';
}

function extractHeadings(markdown: string): string[] {
  return (markdown || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^##+\s+/.test(line))
    .map((line) => line.replace(/^##+\s+/, '').replace(/\*\*/g, '').trim())
    .filter(Boolean)
    .slice(0, 4);
}

function buildImageSuggestion(input: {
  topic?: string;
  keyword: string;
  outline: string;
}): WorkflowImageSuggestion {
  const title = (input.topic || input.keyword || '').trim();
  const headings = extractHeadings(input.outline);
  const visualAnchors = headings.length ? headings.join(', ') : input.keyword;

  return {
    prompt:
      `Ảnh hero editorial hiện đại cho bài SEO về "${title}". ` +
      `Nhấn mạnh các ý: ${visualAnchors}. ` +
      `Bố cục sạch, ánh sáng tự nhiên, cảm giác chuyên nghiệp, không chèn chữ, không watermark, tỉ lệ ngang 16:9.`,
    altText: `Ảnh minh họa cho ${title}`,
    fileName: `${slugify(input.keyword)}-hero.webp`,
  };
}

function buildWorkflowReport(params: {
  topic?: string;
  keyword: string;
  secondaryKeywords?: string;
  outline: string;
  article: string;
  quality: { passed: boolean; issues: Array<{ severity: string; message: string; type: string }> };
  seoAnalysis: ReturnType<typeof analyzeContentSeo>;
  imageSuggestion: WorkflowImageSuggestion;
  sources: Array<{ title: string; url: string; snippet: string }>;
}): string {
  const headingCount = extractHeadings(params.outline).length;
  const wordCount = params.article.trim().split(/\s+/).filter(Boolean).length;
  const secondary = params.secondaryKeywords?.trim() || 'Không có';
  const qualityLines =
    params.quality.issues.length > 0
      ? params.quality.issues.map((issue) => `- [${issue.severity}] ${issue.message}`).join('\n')
      : '- Không phát hiện lỗi chất lượng nghiêm trọng.';
  const sourceLines =
    params.sources.length > 0
      ? params.sources
          .slice(0, 5)
          .map((source) => `- [${source.title}](${source.url})`)
          .join('\n')
      : '- Không có nguồn research ngoài.';

  return [
    `# Báo cáo workflow nội dung: ${params.topic || params.keyword}`,
    '',
    '## 1. Từ khóa',
    `- Từ khóa chính: ${params.keyword}`,
    `- Từ khóa phụ: ${secondary}`,
    '',
    '## 2. Dàn ý',
    `- Số heading H2/H3 đã tạo: ${headingCount}`,
    '',
    '## 3. Bài viết',
    `- Độ dài ước tính: ${wordCount} từ`,
    '',
    '## 4. Kiểm tra',
    `- Quality gate: ${params.quality.passed ? 'Đạt' : 'Cần chỉnh sửa'}`,
    `- SEO score: ${params.seoAnalysis.score}/100`,
    qualityLines,
    '',
    '## 5. Ảnh',
    `- Alt text đề xuất: ${params.imageSuggestion.altText}`,
    `- Tên file đề xuất: ${params.imageSuggestion.fileName}`,
    `- Prompt ảnh: ${params.imageSuggestion.prompt}`,
    '',
    '## 6. Báo cáo nguồn',
    sourceLines,
    '',
    '## Hành động tiếp theo',
    ...(params.seoAnalysis.quickFixes?.slice(0, 4).map((tip) => `- ${tip}`) || ['- Rà lại SEO score và bổ sung hình minh họa.']),
  ].join('\n');
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as ContentWorkflowRequest;
    if (!body.keyword?.trim()) {
      return NextResponse.json({ error: 'Keyword is required' }, { status: 400 });
    }

    const workflow = await requestWorkflow(body);
    const seoAnalysis = analyzeContentSeo(
      workflow.article || '',
      body.keyword || '',
      body.secondaryKeywords || '',
    );
    const imageSuggestion = buildImageSuggestion({
      topic: body.topic,
      keyword: body.keyword,
      outline: workflow.outline,
    });
    const reportMarkdown = buildWorkflowReport({
      topic: body.topic,
      keyword: body.keyword,
      secondaryKeywords: body.secondaryKeywords,
      outline: workflow.outline,
      article: workflow.article,
      quality: workflow.quality,
      seoAnalysis,
      imageSuggestion,
      sources: workflow.research?.sources || [],
    });

    return NextResponse.json({
      ...workflow,
      seoAnalysis,
      imageSuggestion,
      reportMarkdown,
    });
  } catch (error: unknown) {
    return pythonBridgeErrorResponse(error);
  }
}
