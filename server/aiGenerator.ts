import { GoogleGenAI, Type } from '@google/genai';
import type { QuestionInput } from '../src/shared/types';

export interface GenerateQuestionsParams {
  topic: string;
  count: number;
  vibe?: string;
}

export class AiGeneratorError extends Error {
  public readonly status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = 'AiGeneratorError';
    this.status = status;
  }
}

interface RawGeneratedQuestion {
  prompt?: unknown;
  options?: unknown;
  correctIndex?: unknown;
}

interface RawGeneratedPayload {
  questions?: RawGeneratedQuestion[];
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function stripOptionPrefix(opt: string): string {
  return opt.replace(/^[A-Da-d][).:\-]\s+/, '').trim();
}

function sanitizeGeneratedQuestions(
  rawList: RawGeneratedQuestion[],
  targetCount: number,
): QuestionInput[] {
  const seenPrompts = new Set<string>();
  const results: QuestionInput[] = [];

  for (const item of rawList) {
    const prompt = cleanText(item?.prompt, 180);
    if (!prompt || prompt.length < 8) continue;

    const promptKey = prompt.toLowerCase();
    if (seenPrompts.has(promptKey)) continue;

    if (!Array.isArray(item?.options)) continue;

    const rawOptions = item.options.slice(0, 4);
    const rawCorrect =
      typeof item.correctIndex === 'number' && Number.isInteger(item.correctIndex)
        ? item.correctIndex
        : 0;

    const dedupedOptions: string[] = [];
    const seenOptionKeys = new Set<string>();
    let mappedCorrect = -1;

    rawOptions.forEach((rawOpt, idx) => {
      const text = stripOptionPrefix(cleanText(rawOpt, 80));
      if (!text) return;
      const key = text.toLowerCase();
      if (seenOptionKeys.has(key)) return;
      seenOptionKeys.add(key);
      if (idx === rawCorrect) {
        mappedCorrect = dedupedOptions.length;
      }
      dedupedOptions.push(text);
    });

    if (dedupedOptions.length < 2) continue;
    if (mappedCorrect < 0 || mappedCorrect >= dedupedOptions.length) {
      mappedCorrect = 0;
    }

    seenPrompts.add(promptKey);
    results.push({
      prompt,
      options: dedupedOptions,
      correctIndex: mappedCorrect,
      timeLimitSec: 20,
      scoring: 'correct',
    });

    if (results.length >= targetCount) break;
  }

  return results;
}

export async function generateQuestionsByTopic(
  params: GenerateQuestionsParams,
): Promise<QuestionInput[]> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiGeneratorError(
      'AI question generation is not configured yet (missing GEMINI_API_KEY on the server).',
      503,
    );
  }

  const topic = cleanText(params.topic, 100);
  if (!topic || topic.length < 2) {
    throw new AiGeneratorError('Enter a topic first (at least 2 characters).', 400);
  }

  const vibe = cleanText(params.vibe ?? '', 120);
  const rawCount = Number(params.count);
  const count = Number.isFinite(rawCount)
    ? Math.max(10, Math.min(50, Math.round(rawCount)))
    : 15;

  // Request a tiny buffer when count < 50 in case a duplicate gets filtered out
  const requestCount = count < 50 ? Math.min(50, count + 2) : 50;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const vibeClause = vibe ? `\nAngle / vibe: ${vibe}` : '';
  const promptText = `You are writing fast-paced, crowd-pleasing trivia questions for a live party trivia game called Noggin.

Topic: ${topic}${vibeClause}
Requested count: ${requestCount} unique multiple-choice questions.

Strict rules:
- Write crisp, unambiguous questions people can read quickly (max ~130 characters per prompt).
- Every question must have 4 distinct, plausible answer options (short phrases, max ~60 characters each).
- Do NOT put "A)", "B.", "1." prefixes in the option strings.
- Avoid "All of the above" or "None of the above".
- Verify facts carefully so there is exactly one indisputably right answer, and set "correctIndex" (0, 1, 2, or 3) accurately.
- Spread the correct answer position evenly across indices 0, 1, 2, and 3.
- Do not repeat facts or questions.`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: promptText,
      config: {
        temperature: 0.7,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  prompt: { type: Type.STRING },
                  options: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  correctIndex: { type: Type.INTEGER },
                },
                required: ['prompt', 'options', 'correctIndex'],
              },
            },
          },
          required: ['questions'],
        },
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new AiGeneratorError('No questions came back. Try again in a moment.', 502);
    }

    let parsed: RawGeneratedPayload;
    try {
      parsed = JSON.parse(rawText) as RawGeneratedPayload;
    } catch {
      throw new AiGeneratorError('Could not read the generated questions. Try again.', 502);
    }

    const list = Array.isArray(parsed?.questions) ? parsed.questions : [];
    const cleaned = sanitizeGeneratedQuestions(list, count);

    if (cleaned.length < Math.min(5, count)) {
      throw new AiGeneratorError(
        'Too few usable questions came back for that topic. Try rephrasing or widening the topic.',
        502,
      );
    }

    return cleaned;
  } catch (err) {
    if (err instanceof AiGeneratorError) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : 'Generation failed.';
    if (/api key|permission|unauthorized|401|403/i.test(msg)) {
      throw new AiGeneratorError('AI generator key was rejected by the provider.', 503);
    }
    if (/quota|rate|429/i.test(msg)) {
      throw new AiGeneratorError('AI generator is busy right now. Wait a few seconds and retry.', 429);
    }
    throw new AiGeneratorError('Could not generate questions right now. Try again.', 502);
  }
}
