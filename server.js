const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const express = require('express');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');
const { GoogleGenAI } = require('@google/genai');

const app = express();
const server = http.createServer(app);
const PORT = (process.env.PORT && process.env.PORT !== process.env.NGINX_PORT)
  ? Number(process.env.PORT)
  : (Number(process.env.DEFAULT_APP_PORT) || 3000);
const HOST = '0.0.0.0';

app.use(express.json({ limit: '20mb' }));
app.use('/api', (req, res, next) => applyImageCors(req, res, next));

/* ---------- AI Engines: NVIDIA Nemotron 3 Ultra (Primary) + Gemini SDK (Secondary) ---------- */
const AI_HTTP_OPTIONS = {
  headers: { 'User-Agent': 'aistudio-build' }
};

const NVIDIA_ENDPOINT = process.env.NVIDIA_API_ENDPOINT || 'https://integrate.api.nvidia.com/v1/chat/completions';
const NVIDIA_MODEL_ID = process.env.NVIDIA_MODEL || 'nvidia/nemotron-3-ultra-550b-a55b';
const NVIDIA_FALLBACK_MODELS = [
  NVIDIA_MODEL_ID,
  'nvidia/llama-3.1-nemotron-ultra-253b-v1',
  'nvidia/nemotron-3-super-120b-a12b'
].filter((v, i, a) => v && a.indexOf(v) === i);

const NVIDIA_VISION_MODELS = [
  process.env.NVIDIA_VISION_MODEL,
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
  'nvidia/nemotron-nano-12b-v2-vl',
  'meta/llama-3.2-90b-vision-instruct',
  'meta/llama-3.2-11b-vision-instruct'
].filter((v, i, a) => v && a.indexOf(v) === i);

function getNvidiaApiKey(req) {
  return (
    process.env.NVIDIA_API_KEY ||
    process.env.VITE_NVIDIA_API_KEY ||
    (req && req.headers && (req.headers['x-nvidia-api-key'] || (typeof req.headers['authorization'] === 'string' && req.headers['authorization'].replace(/^Bearer\s+/i, '')))) ||
    ''
  ).trim();
}

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey, httpOptions: AI_HTTP_OPTIONS });
}

function getTtsClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey, apiVersion: 'v1beta', httpOptions: AI_HTTP_OPTIONS });
}

const TASK_PROFILES = {
  teacher_assistant: {
    temperature: 0.5,
    top_p: 0.95,
    max_tokens: 3500,
    deepReasoning: false,
    roleDescription: 'مساعد أكاديمي ومرافق دراسي ذكي للطلاب في الحصص والمذاكرة اليومية، يقدم إجابات تربوية وشروحات سريعة ومبسطة.'
  },
  chat: {
    temperature: 0.5,
    top_p: 0.95,
    max_tokens: 3500,
    deepReasoning: false,
    roleDescription: 'مساعد ذكي للحوار الدراسي المباشر مع الطلاب.'
  },
  grading: {
    temperature: 0.2,
    top_p: 0.90,
    max_tokens: 4096,
    deepReasoning: true,
    roleDescription: 'أستاذ أكاديمي خبير ومصحح دقيق لأوراق الامتحانات والتمارين، يركز على التحليل الرياضي والمنطقي العميق والتصحيح المنصف خطوة بخطوة من 20 درجة.'
  },
  math_science: {
    temperature: 0.2,
    top_p: 0.90,
    max_tokens: 4096,
    deepReasoning: true,
    roleDescription: 'خبير في الاستدلال الرياضي والعلمي والهندسي، يحلل المعادلات والمسائل المعقدة بدقة متناهية.'
  },
  quiz: {
    temperature: 0.2,
    top_p: 0.90,
    max_tokens: 3000,
    deepReasoning: true,
    roleDescription: 'مختص في تصميم اختبارات ومسابقات تعليمية وبطاقات مراجعة بصيغة JSON مهيكلة ومنضبطة.'
  },
  notes: {
    temperature: 0.3,
    top_p: 0.92,
    max_tokens: 3500,
    deepReasoning: false,
    roleDescription: 'مساعد في تلخيص وتنظيم وتوسيع الملاحظات الدراسية وصياغتها بلغة أكاديمية رصينة.'
  }
};

const ARABIC_FIRST_BASE_SYSTEM = `أنت المساعد الأكاديمي الذكي المعتمد في منصة الطالب الذكية، تعمل بمحرك الذكاء الاصطناعي فائق الدقة NVIDIA Nemotron 3 Ultra.
التزم دائماً بالقواعد الصارمة التالية:
1. الصياغة باللغة العربية الفصحى المبسطة: يجب أن تكون الإجابات بالعربية الفصحى الواضحة والمنظمة، المناسبة للطلاب، دون خلط لغوي عشوائي.
2. سلامة المعادلات والرموز العلمية: اكتب الرموز والمعادلات الرياضية بصيغ واضحة (مثل LaTeX أو صيغ رياضية منضبطة مثل $f(x)$) مع المحافظة على اتجاه الرموز والمعادلات دون تشويه.
3. المنهجية التربوية خطوة بخطوة: اشرح بأسلوب تفصيلي وسلس يعتمد الترتيب المنطقي والنقاط الواضحة.
4. الأمانة والدقة: لا تختلق إجابات غير مؤكدة، والتزم بالمعطيات بدقة.`;

function buildSystemPrompt(taskProfileKey, customInstruction) {
  const profile = TASK_PROFILES[taskProfileKey] || TASK_PROFILES.teacher_assistant;
  const parts = [
    ARABIC_FIRST_BASE_SYSTEM,
    `طبيعة المهمة الحالية: ${profile.roleDescription}`
  ];
  if (customInstruction && typeof customInstruction === 'string' && customInstruction.trim()) {
    parts.push(`تعليمات إضافية خاصة بالمهمة:\n${customInstruction.trim()}`);
  }
  return parts.join('\n\n');
}

async function callNvidiaSingleModel({ modelId, messages, profile, apiKey, withThinkingKwargs }) {
  const payload = {
    model: modelId,
    messages,
    temperature: profile.temperature,
    top_p: profile.top_p,
    max_tokens: profile.max_tokens
  };
  if (withThinkingKwargs && typeof profile.deepReasoning === 'boolean') {
    payload.chat_template_kwargs = { enable_thinking: profile.deepReasoning };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 35000);

  try {
    const response = await fetch(NVIDIA_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Accept': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      const errObj = new Error(`NVIDIA NIM (${modelId}) returned ${response.status}: ${errBody.slice(0, 300)}`);
      errObj.status = response.status;
      errObj.isNvidiaError = true;
      throw errObj;
    }

    const data = await response.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      const parseErr = new Error(`NVIDIA NIM (${modelId}) returned non-JSON response`);
      parseErr.status = 502;
      parseErr.code = 'UPSTREAM_NON_JSON';
      throw parseErr;
    }
    const rawMsg = data?.choices?.[0]?.message || {};
    const text = String(rawMsg.content || '').trim();
    if (!text) {
      const emptyErr = new Error(`NVIDIA NIM (${modelId}) returned empty completion text`);
      emptyErr.status = 502;
      emptyErr.code = 'EMPTY_COMPLETION';
      throw emptyErr;
    }

    return {
      text,
      provider: 'nvidia-nemotron-3-ultra',
      model: modelId
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function callNvidiaNemotron({ prompt, systemPrompt, taskProfile, history, images, apiKey }) {
  const profile = TASK_PROFILES[taskProfile] || TASK_PROFILES.teacher_assistant;
  const messages = [];

  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }

  if (Array.isArray(history)) {
    for (const h of history) {
      if (!h || !h.text) continue;
      messages.push({
        role: h.role === 'model' || h.role === 'assistant' ? 'assistant' : 'user',
        content: String(h.text).slice(0, 3000)
      });
    }
  }

  const hasImages = Array.isArray(images) && images.length > 0;
  let userContent = prompt;
  if (hasImages) {
    userContent = [{ type: 'text', text: prompt }];
    for (const img of images) {
      if (img && img.mime && img.data) {
        userContent.push({
          type: 'image_url',
          image_url: {
            url: `data:${img.mime};base64,${img.data}`
          }
        });
      }
    }
  }

  messages.push({
    role: 'user',
    content: userContent
  });

  const modelCandidates = hasImages ? NVIDIA_VISION_MODELS : NVIDIA_FALLBACK_MODELS;
  let lastErr = null;
  for (const modelId of modelCandidates) {
    try {
      return await callNvidiaSingleModel({
        modelId,
        messages,
        profile,
        apiKey,
        withThinkingKwargs: !hasImages || modelId.startsWith('nvidia/')
      });
    } catch (err) {
      lastErr = err;
      if (err.status === 401 || err.status === 403) {
        throw err;
      }
      if (err.status === 400 || err.status === 422) {
        try {
          return await callNvidiaSingleModel({
            modelId,
            messages,
            profile,
            apiKey,
            withThinkingKwargs: false
          });
        } catch (retryErr) {
          lastErr = retryErr;
        }
      }
      if (lastErr && (lastErr.status === 404 || lastErr.status === 400 || lastErr.status === 422 || lastErr.code === 'EMPTY_COMPLETION')) {
        continue;
      }
      throw lastErr;
    }
  }
  throw lastErr || new Error('NVIDIA NIM models unavailable');
}

async function callGeminiFallback({ prompt, systemPrompt, history, images }) {
  const ai = getAiClient();
  if (!ai) {
    throw new Error('Neither NVIDIA_API_KEY nor GEMINI_API_KEY is configured on the server.');
  }

  const userParts = [{ text: prompt }];
  if (Array.isArray(images)) {
    for (const img of images) {
      if (img && typeof img.mime === 'string' && typeof img.data === 'string') {
        userParts.push({
          inlineData: {
            mimeType: img.mime,
            data: img.data
          }
        });
      }
    }
  }

  const contents = [];
  if (Array.isArray(history)) {
    for (const turn of history) {
      if (!turn || typeof turn.text !== 'string' || !turn.text.trim()) continue;
      contents.push({
        role: turn.role === 'model' || turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.text.slice(0, 3000) }]
      });
    }
  }
  contents.push({ role: 'user', parts: userParts });

  const model = process.env.AI_MODEL || 'gemini-4-hydrogen';
  const response = await ai.models.generateContent({
    model,
    contents,
    config: systemPrompt ? { systemInstruction: systemPrompt } : undefined
  });

  const text = String(response.text || '').trim();
  if (!text) {
    throw new Error('Gemini returned empty completion text');
  }

  return {
    text,
    provider: 'gemini-fallback',
    model
  };
}

function formatAiError(err) {
  const status = Number(err && (err.status || err.statusCode)) || 502;
  const code = String((err && err.code) || '');
  const msg = String((err && err.message) || 'AI request failed');
  if (err && err.name === 'AbortError') {
    return { status: 504, code: 'AI_TIMEOUT', error: 'استغرق محرك الذكاء الاصطناعي وقتاً طويلاً للرد. حاول بسؤال أقصر أو أعد المحاولة.' };
  }
  if (code === 'INVALID_AI_JSON') {
    return { status: 502, code: 'INVALID_AI_JSON', error: 'أعاد محرك التصحيح تنسيقاً غير مكتمل للنتيجة. يرجى المحاولة مرة أخرى.' };
  }
  if (status === 413 || err && err.type === 'entity.too.large') {
    return { status: 413, code: 'PAYLOAD_TOO_LARGE', error: 'حجم صورة الورقة كبير جداً بالنسبة للخادم. يرجى تقليل دقة الصورة والمحاولة مجدداً.' };
  }
  if (/API_KEY_INVALID|invalid api key|incorrect api key/i.test(msg)) {
    return { status: 401, code: 'INVALID_API_KEY', error: 'مفتاح الذكاء الاصطناعي غير صالح أو مرفوض. تحقق من الإعدادات.' };
  }
  if (status === 400 || status === 422) {
    return { status: 400, code: 'BAD_AI_REQUEST', error: 'تعذر قبول صيغة الطلب أو الصورة لدى نموذج الذكاء الاصطناعي. تحقق من صيغة البيانات أو جرّب صورة أوضح.' };
  }
  if (status === 401 || status === 403 || /PERMISSION_DENIED/i.test(msg)) {
    return { status: 403, code: 'INVALID_API_KEY', error: 'تم رفض الصلاحية لمفتاح الذكاء الاصطناعي. تحقق من صحة المفتاح في الإعدادات.' };
  }
  if (status === 404) {
    return { status: 502, code: 'MODEL_NOT_FOUND', error: 'معرّف نموذج الذكاء الاصطناعي غير متوفر حالياً على المزود. تحقق من إعدادات النموذج.' };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(msg)) {
    return { status: 429, code: 'RATE_LIMITED', error: 'تم تجاوز حد الاستخدام المؤقت للذكاء الاصطناعي. حاول بعد قليل.' };
  }
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(msg)) {
    return { status: 502, code: 'UPSTREAM_UNREACHABLE', error: 'تعذر الوصول إلى خادم الذكاء الاصطناعي الخارجي حالياً.' };
  }
  return { status: status >= 400 && status < 600 ? status : 502, code: code || 'AI_UPSTREAM_ERROR', error: 'تعذر إتمام طلب الذكاء الاصطناعي حالياً.' };
}

// Lightweight status check for AI availability (never leaks keys)
app.get('/api/ai-status', (req, res) => {
  const hasNvidia = Boolean(getNvidiaApiKey(req));
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  res.json({
    ok: true,
    configured: hasNvidia || hasGemini,
    hasNvidia,
    hasGemini,
    primary: 'nvidia-nemotron-3-ultra',
    model: NVIDIA_MODEL_ID
  });
});

// Unified AI generation endpoint (NVIDIA Nemotron 3 Ultra primary with Gemini fallback)
app.post('/api/ai-proxy', async (req, res) => {
  const prompt = String((req.body && req.body.prompt) || '').slice(0, 16000).trim();
  if (!prompt) {
    return res.status(400).json({ error: 'الرجاء إدخال نص السؤال أو الملاحظة' });
  }

  const taskProfile = String((req.body && req.body.taskProfile) || 'teacher_assistant').trim();
  const customInstruction = req.body && typeof req.body.systemInstruction === 'string'
    ? req.body.systemInstruction.slice(0, 3000)
    : undefined;

  const systemPrompt = buildSystemPrompt(taskProfile, customInstruction);
  const images = Array.isArray(req.body && req.body.images) ? req.body.images.slice(0, 4) : [];
  const history = Array.isArray(req.body && req.body.history) ? req.body.history.slice(-12) : [];
  const nvidiaKey = getNvidiaApiKey(req);
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);

  if (!nvidiaKey && !geminiConfigured) {
    console.warn('[ai-service] Neither NVIDIA_API_KEY nor GEMINI_API_KEY is configured on the server.');
    return res.status(503).json({
      code: 'MISSING_API_KEY',
      error: 'محرك الذكاء الاصطناعي غير مفعّل حالياً على الخادم. يرجى إضافة مفتاح NVIDIA_API_KEY أو GEMINI_API_KEY في متغيرات البيئة (Secrets).'
    });
  }

  // 1. Primary Engine: NVIDIA Nemotron 3 Ultra
  let nvidiaErr = null;
  if (nvidiaKey) {
    try {
      const result = await callNvidiaNemotron({
        prompt,
        systemPrompt,
        taskProfile,
        history,
        images,
        apiKey: nvidiaKey
      });
      return res.json({
        ok: true,
        text: result.text,
        provider: result.provider,
        model: result.model,
        taskProfile
      });
    } catch (err) {
      nvidiaErr = err;
      console.warn('[ai-service: nvidia-fallback]', err && err.message ? err.message : err);
      if ((err.status === 401 || err.status === 403) && !geminiConfigured) {
        return res.status(401).json({
          code: 'INVALID_API_KEY',
          error: 'مفتاح NVIDIA API غير صالح أو غير مصرح به. يرجى التحقق من المفتاح في الإعدادات.'
        });
      }
    }
  } else {
    console.info('[ai-service] NVIDIA_API_KEY not configured, falling back to secondary Gemini model.');
  }

  // 2. Secondary Engine: Gemini Fallback (only when GEMINI_API_KEY is configured)
  if (geminiConfigured) {
    try {
      const result = await callGeminiFallback({
        prompt,
        systemPrompt,
        history,
        images
      });
      return res.json({
        ok: true,
        text: result.text,
        provider: result.provider,
        model: result.model,
        taskProfile,
        notice: !nvidiaKey ? 'يعمل بالمزود الاحتياطي (NVIDIA_API_KEY غير مضبوط)' : 'تم الانتقال تلقائياً للمزود الاحتياطي'
      });
    } catch (fallbackErr) {
      console.warn('[ai-service: all providers failed]', fallbackErr && fallbackErr.message ? fallbackErr.message : fallbackErr);
      const formatted = formatAiError(fallbackErr);
      return res.status(formatted.status).json({
        code: formatted.code,
        error: formatted.error || 'تعذر إتمام طلب الذكاء الاصطناعي حالياً من المزودين.'
      });
    }
  }

  const formattedNvidia = formatAiError(nvidiaErr);
  return res.status(formattedNvidia.status).json({
    code: formattedNvidia.code,
    error: formattedNvidia.error
  });
});

// Dedicated AI exam & test paper grading with error breakdown and visual coordinates
app.post('/api/ai-grade-paper', async (req, res) => {
  const rawImages = Array.isArray(req.body && req.body.images)
    ? req.body.images
    : (req.body && req.body.image ? [req.body.image] : []);

  const imageParts = [];
  for (const it of rawImages) {
    if (!it) continue;
    let mime = '';
    let data = '';

    if (typeof it === 'string' && it.startsWith('data:image/')) {
      const match = it.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        mime = match[1];
        data = match[2];
      }
    } else if (typeof it === 'object' && it.mime && it.data) {
      mime = String(it.mime).toLowerCase().split(';')[0].trim();
      data = String(it.data).replace(/^data:[^;]+;base64,/, '').trim();
    } else if (typeof it === 'string' && (it.startsWith('/api/images/') || it.startsWith('/api/chat-images/'))) {
      const imgId = path.basename(it);
      const stored = readStoredImage(imgId);
      if (stored && stored.buffer) {
        mime = stored.mime;
        data = stored.buffer.toString('base64');
      }
    }

    if (mime && data && /^image\/(png|jpeg|jpg|webp)$/i.test(mime)) {
      imageParts.push({
        inlineData: {
          mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime,
          data
        }
      });
    }
  }

  if (imageParts.length === 0) {
    return res.status(400).json({ error: 'يرجى تقديم صورة ورقة الامتحان بصيغة صحيحة (JPG, PNG, WEBP)' });
  }

  const exerciseTitle = String((req.body && req.body.exerciseTitle) || 'امتحان / تمرين جامعي').slice(0, 150).trim();
  const exercisePrompt = String((req.body && req.body.exercisePrompt) || '').slice(0, 2000).trim();
  const referenceSolution = String((req.body && req.body.referenceSolution) || '').slice(0, 2000).trim();
  const studentName = String((req.body && req.body.studentName) || 'طالب').slice(0, 50).trim();
  const teacherId = String((req.body && req.body.teacherId) || '').slice(0, 30).trim();

  const promptText = `أنت أستاذ أكاديمي خبير ومصحح دقيق لأوراق الامتحانات والتمارين الجامعية في الجزائر.
مهمتك: فحص صورة ورقة إجابة الطالب المرفقة بخط اليد وتحليل كل خطوة وحساب بدقة متناهية، ثم تقييمها من 20 درجة، وتحديد الأخطاء ونقاط القوة مع إحداثيات كل موضع على الورقة.

بيانات الامتحان/التمرين:
- عنوان التمرين: ${exerciseTitle}
${exercisePrompt ? '- نص التمرين المطلوب: ' + exercisePrompt : ''}
${referenceSolution ? '- الحل المرجعي للأستاذ: ' + referenceSolution : ''}
- اسم الطالب: ${studentName}
${teacherId ? '- معرّف الأستاذ المصحح: ' + teacherId : ''}

المطلوب: أخرج كائن JSON بالصيغة التالية تماماً دون أي نص إضافي:
{
  "grade": 15.5,
  "maxGrade": 20,
  "summary": "ملاحظات وتوجيهات عامة وشاملة للطالب تبين مستواه العام أين أجاد وأين قصر.",
  "mistakes": [
    {
      "itemNumber": "1",
      "title": "عنوان موجز للخطأ (مثال: خطأ في إشارة النقل أو قانون غير مكتمل)",
      "mistake": "شرح دقيق لما كتبه الطالب في الورقة ولماذا يعتبر خاطئاً",
      "correction": "الصيغة والخطوة الرياضية أو المنطقية الصحيحة الواجب كتابتها",
      "penalty": 1.5,
      "box_2d": [ymin, xmin, ymax, xmax]
    }
  ],
  "annotations": [
    {
      "type": "wrong",
      "label": "❌ خطأ في الإشارة (-1.5)",
      "comment": "خطوة خاطئة",
      "box_2d": [ymin, xmin, ymax, xmax]
    },
    {
      "type": "check",
      "label": "✅ تبسيط صحيح",
      "comment": "صحيح",
      "box_2d": [ymin, xmin, ymax, xmax]
    }
  ]
}

قواعد مهمة جداً:
1. box_2d عبارة عن [ymin, xmin, ymax, xmax] بأعداد صحيحة مقيسة من 0 إلى 1000 تمثل موقع الخطوة أو الخطأ على ورقة الطالب.
2. قيّم بإنصاف ومنهجية أكاديمية واضحة من 20 (يمكن أن تحوي فواصل مثل 14.5، 17.25، 18.75).
3. إذا كان الحل ممتازاً وبدون أي أخطاء، امنح 20 واجعل mistakes فارغة وضع إشارات صح في annotations.
4. أجب بكائن JSON صالح ومباشر.`;

  const nvidiaKey = getNvidiaApiKey(req);
  const ai = getAiClient();
  if (!nvidiaKey && !ai) {
    return res.status(503).json({
      ok: false,
      code: 'MISSING_API_KEY',
      error: 'لم يتم العثور على مفتاح NVIDIA_API_KEY أو GEMINI_API_KEY على الخادم.'
    });
  }

  const { extractAiJsonObject, normalizeAiGradingResult } = require('./exams-utils.js');

  // 1. Primary Engine: NVIDIA Nemotron 3 Ultra for Exercise Grading
  if (nvidiaKey) {
    try {
      const imagesForNvidia = imageParts.map(p => ({
        mime: p.inlineData.mimeType,
        data: p.inlineData.data
      }));
      const nResult = await callNvidiaNemotron({
        prompt: promptText,
        systemPrompt: buildSystemPrompt('grading', 'أعد كائن JSON خالص وصحيح فقط وفق الحقول والمواصفات المحددة بدون أي نص خارجي.'),
        taskProfile: 'grading',
        images: imagesForNvidia,
        apiKey: nvidiaKey
      });

      let parsed = extractAiJsonObject(nResult.text);
      let usedModel = nResult.model || NVIDIA_MODEL_ID;
      if (!parsed && nResult.text) {
        // Two-stage rescue: let Nemotron 3 Ultra text reasoning structure the vision observation into grading JSON
        const structuredRetry = await callNvidiaNemotron({
          prompt: `حوّل تحليل ورقة الطالب التالي إلى كائن JSON صالح تماماً للتصحيح:\n\n${String(nResult.text).slice(0, 8000)}\n\n${promptText}`,
          systemPrompt: buildSystemPrompt('grading', 'أعد كائن JSON خالص وصحيح فقط وفق الحقول والمواصفات المحددة بدون أي نص خارجي.'),
          taskProfile: 'grading',
          images: [],
          apiKey: nvidiaKey
        });
        parsed = extractAiJsonObject(structuredRetry.text);
        usedModel = structuredRetry.model || usedModel;
      }
      if (!parsed) {
        const jsonErr = new Error('NVIDIA Nemotron returned invalid grading JSON');
        jsonErr.status = 502;
        jsonErr.code = 'INVALID_AI_JSON';
        throw jsonErr;
      }

      const result = normalizeAiGradingResult(parsed);
      return res.json({ ok: true, provider: 'nvidia-nemotron-3-ultra', model: usedModel, ...result });
    } catch (nvidiaErr) {
      console.warn('[ai-grade-paper: nvidia-fallback]', nvidiaErr && nvidiaErr.message ? nvidiaErr.message : nvidiaErr);
      if (!ai) {
        const formattedNvidia = formatAiError(nvidiaErr);
        return res.status(formattedNvidia.status).json({
          ok: false,
          code: formattedNvidia.code,
          error: formattedNvidia.error || 'تعذر تصحيح الورقة عبر NVIDIA Nemotron 3 Ultra، والمزود الاحتياطي غير متاح.'
        });
      }
    }
  }

  // 2. Secondary Engine: Gemini Fallback
  const contents = [
    {
      role: 'user',
      parts: [
        ...imageParts,
        { text: promptText }
      ]
    }
  ];

  const model = process.env.AI_MODEL || 'gemini-4-hydrogen';
  try {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        responseMimeType: 'application/json'
      }
    });

    const parsed = extractAiJsonObject(response.text);
    if (!parsed) {
      const jsonErr = new Error('Gemini fallback returned invalid grading JSON');
      jsonErr.status = 502;
      jsonErr.code = 'INVALID_AI_JSON';
      throw jsonErr;
    }

    const result = normalizeAiGradingResult(parsed);
    return res.json({ ok: true, provider: 'gemini-fallback', ...result });
  } catch (err) {
    console.error('[ai-grade-paper]', err && err.message ? err.message : err);
    const formatted = formatAiError(err);
    return res.status(formatted.status).json({
      ok: false,
      code: formatted.code,
      error: formatted.error
    });
  }
});

// AI Video Project Enhancement endpoint powered by NVIDIA NIM (Nemotron)
app.post('/api/ai-video-assist', async (req, res) => {
  const { generateHeuristicVideoAssistance, normalizeVideoAssistResult } = require('./img2vid-utils.js');
  const { extractAiJsonObject } = require('./exams-utils.js');

  const currentTitle = String((req.body && req.body.title) || '').slice(0, 150).trim();
  const userPrompt = String((req.body && req.body.userPrompt) || '').slice(0, 500).trim();
  const rawSlides = Array.isArray(req.body && req.body.slides) ? req.body.slides.slice(0, 30) : [];
  const currentMotion = String((req.body && req.body.currentMotion) || 'zoomIn').trim();
  const currentTransition = String((req.body && req.body.currentTransition) || 'crossfade').trim();
  const currentRatio = String((req.body && req.body.currentRatio) || '16:9').trim();
  const currentDuration = parseFloat(req.body && req.body.currentDuration) || 2.5;

  const slidesMeta = rawSlides.map((s, idx) => ({
    index: idx + 1,
    name: String((s && s.name) || `شريحة ${idx + 1}`).slice(0, 80),
    currentCaption: String((s && s.caption) || '').slice(0, 100)
  }));

  const fallbackResult = generateHeuristicVideoAssistance({
    title: currentTitle,
    userPrompt,
    slides: slidesMeta,
    currentMotion,
    currentTransition,
    currentDuration
  });

  const nvidiaKey = getNvidiaApiKey(req);
  const ai = getAiClient();

  if (!nvidiaKey && !ai) {
    return res.json({
      ok: true,
      provider: 'heuristic-local',
      model: 'local-smart-rule',
      notice: 'يعمل بالنظام الذكي المحلي (لم يتم ضبط مفتاح خارجي)',
      ...fallbackResult
    });
  }

  const promptText = `أنت مخرج ومحرر وسائط تعليمية أكاديمية ذكي لمنصة "طلاب الأمين"، وتعمل بمحرك NVIDIA NIM (Nemotron).
مهمتك تحسين إخراج وتنسيق مشروع الفيديو التقديمي القائم على الصور المعطاة:
بيانات المشروع:
- عنوان المشروع الحالي: ${currentTitle || 'مشروع غير معنون'}
${userPrompt ? `- توجيه وتفضيلات الطالب: ${userPrompt}` : ''}
- الحركة الحالية: ${currentMotion}
- نمط الانتقال: ${currentTransition}
- نسبة العرض: ${currentRatio}
- المدة الحالية للشريحة: ${currentDuration} ثانية
- عدد الشرائح: ${slidesMeta.length}
- أسماء الشرائح وتعليقاتها:
${slidesMeta.map(s => `  ${s.index}. [${s.name}]: ${s.currentCaption || 'بدون تعليق'}`).join('\n')}

المطلوب:
1. صياغة عنوان أكاديمي جذاب وموجز للمشروع (title).
2. نص شريحة افتتاحية موجز (introTitle) لا يتجاوز 50 حرفاً.
3. اقتراح تعليق دقيق وموجز (slideCaptions) لكل شريحة من الشرائح المعطاة بحيث يكون مناسباً لمحتواها وتسلسل العرض (لا يتجاوز 60 حرفاً لكل شريحة بالعربية الفصحى).
4. اقتراح أفضل حركة مناسبة (recommendedMotion) من بين: ["zoomIn", "zoomOut", "kenBurns", "panRight", "panLeft", "none"].
5. اقتراح أفضل نمط انتقال (recommendedTransition) من بين: ["crossfade", "slideLeft", "slideUp", "zoomThrough", "fadeBlack", "none"].
6. اقتراح مدة مناسبة لكل شريحة بالثواني (recommendedDuration) بين 2.0 و 4.0 ثوانٍ.
7. تقديم ملخص سريع لما تم تحسينه في جملة واحدة (summary).

أجب بكائن JSON صالح خالص فقط بالصيغة التالية دون أي نص إضافي:
{
  "title": "عنوان المشروع المحسن",
  "introTitle": "عنوان شريحة المقدمة",
  "recommendedMotion": "kenBurns",
  "recommendedTransition": "crossfade",
  "recommendedDuration": 2.5,
  "slideCaptions": [
    "تعليق الشريحة 1",
    "تعليق الشريحة 2"
  ],
  "summary": "تم تحسين العناوين وتنسيق الانتقالات والحركات لتناسب العرض الأكاديمي."
}`;

  // 1. Primary Engine: NVIDIA Nemotron
  if (nvidiaKey) {
    try {
      const nResult = await callNvidiaNemotron({
        prompt: promptText,
        systemPrompt: 'أنت مخرج وسائط أكاديمية ذكي. أجب دائماً بصيغة JSON خالصة وصحيحة فقط وفق المعطيات.',
        taskProfile: 'teacher_assistant',
        apiKey: nvidiaKey
      });
      const parsed = extractAiJsonObject(nResult.text);
      if (parsed && typeof parsed === 'object') {
        const normalized = normalizeVideoAssistResult(parsed, fallbackResult, slidesMeta.length);
        return res.json({
          ok: true,
          provider: 'nvidia-nemotron',
          model: nResult.model || NVIDIA_MODEL_ID,
          ...normalized
        });
      }
    } catch (nvidiaErr) {
      console.warn('[ai-video-assist: nvidia-fallback]', nvidiaErr && nvidiaErr.message ? nvidiaErr.message : nvidiaErr);
    }
  }

  // 2. Secondary Engine: Gemini Fallback
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: process.env.AI_MODEL || 'gemini-4-hydrogen',
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        config: { responseMimeType: 'application/json' }
      });
      const parsed = extractAiJsonObject(response.text);
      if (parsed && typeof parsed === 'object') {
        const normalized = normalizeVideoAssistResult(parsed, fallbackResult, slidesMeta.length);
        return res.json({
          ok: true,
          provider: 'gemini-fallback',
          model: process.env.AI_MODEL || 'gemini-4-hydrogen',
          ...normalized
        });
      }
    } catch (geminiErr) {
      console.warn('[ai-video-assist: gemini-fallback]', geminiErr && geminiErr.message ? geminiErr.message : geminiErr);
    }
  }

  // 3. Fallback to smart heuristic if external providers failed
  return res.json({
    ok: true,
    provider: 'smart-heuristic-fallback',
    model: 'heuristic-engine',
    notice: 'تم تطبيق التنسيق الذكي المحلي',
    ...fallbackResult
  });
});

/* ---------- Bounded in-memory voice notes store ---------- */
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/webm;codecs=opus',
  'audio/ogg',
  'audio/ogg;codecs=opus',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav'
]);
const MAX_VOICE_NOTE_BYTES = 2 * 1024 * 1024;
const MAX_STORED_CLIPS = 150;
const voiceNotesStore = new Map(); // id -> { buffer, mime, durationSec, createdAt }
const VOICE_ID_RE = /^[a-zA-Z0-9_-]{8,40}$/;

function saveVoiceClip(buffer, mime, durationSec) {
  const id = 'vn_' + crypto.randomBytes(8).toString('hex');
  if (voiceNotesStore.size >= MAX_STORED_CLIPS) {
    const oldestKey = voiceNotesStore.keys().next().value;
    if (oldestKey) voiceNotesStore.delete(oldestKey);
  }
  voiceNotesStore.set(id, { buffer, mime, durationSec, createdAt: Date.now() });
  return id;
}

app.post('/api/voice-notes', (req, res) => {
  const rawMime = String((req.body && req.body.mime) || 'audio/webm').toLowerCase().trim();
  const baseMime = rawMime.split(';')[0].trim();
  if (!ALLOWED_AUDIO_MIMES.has(rawMime) && !ALLOWED_AUDIO_MIMES.has(baseMime)) {
    return res.status(400).json({ error: 'Unsupported audio mime type' });
  }
  const dataBase64 = String((req.body && req.body.dataBase64) || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!dataBase64) {
    return res.status(400).json({ error: 'Empty audio data' });
  }
  const buffer = Buffer.from(dataBase64, 'base64');
  if (!buffer.length || buffer.length > MAX_VOICE_NOTE_BYTES) {
    return res.status(413).json({ error: 'Audio clip too large or empty' });
  }
  const durationSec = Math.max(1, Math.min(300, Math.round(Number(req.body && req.body.durationSec) || 1)));
  const id = saveVoiceClip(buffer, baseMime, durationSec);
  return res.json({ id, url: '/api/voice-notes/' + id, durationSec });
});

app.get('/api/voice-notes/:id', (req, res) => {
  const id = String(req.params.id || '');
  if (!VOICE_ID_RE.test(id)) {
    return res.status(400).json({ error: 'Invalid voice note ID' });
  }
  const clip = voiceNotesStore.get(id);
  if (!clip) {
    return res.status(404).json({ error: 'Voice note not found or expired' });
  }
  res.setHeader('Content-Type', clip.mime);
  res.setHeader('Content-Length', String(clip.buffer.length));
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.send(clip.buffer);
});

/* ---------- Persistent disk-backed instant image upload server ---------- */
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
};
const EXT_TO_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif'
};
const MAX_CHAT_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_PERSISTED_IMAGES = 1000;
const MAX_HOT_CACHE_IMAGES = 250;
const IMG_ID_RE = /^(im|img)_[a-zA-Z0-9_-]{8,40}$/;

const IMAGE_STORE_DIR = path.resolve(
  process.env.IMAGE_STORE_DIR || path.join(os.tmpdir(), 'ssp-image-store')
);
try {
  fs.mkdirSync(IMAGE_STORE_DIR, { recursive: true });
} catch (err) {
  console.error('[image-server] mkdir failed:', err && err.message ? err.message : err);
}

const imageHotCache = new Map(); // id -> { buffer, mime, scope, createdAt, ext, size }
const imageIndex = new Map(); // id -> { mime, scope, createdAt, ext, size, fileName }

function safeImageStorePath(fileName) {
  const cleanName = path.basename(String(fileName || ''));
  const resolved = path.resolve(IMAGE_STORE_DIR, cleanName);
  if (!resolved.startsWith(IMAGE_STORE_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

function hydrateImageIndexFromDisk() {
  try {
    const entries = fs.readdirSync(IMAGE_STORE_DIR);
    const recovered = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      const id = entry.slice(0, -5);
      if (!IMG_ID_RE.test(id)) continue;
      try {
        const metaRaw = fs.readFileSync(safeImageStorePath(entry), 'utf8');
        const meta = JSON.parse(metaRaw);
        if (!meta || !ALLOWED_IMAGE_MIMES.has(meta.mime) || !meta.fileName) continue;
        const binPath = safeImageStorePath(meta.fileName);
        if (!fs.existsSync(binPath)) continue;
        recovered.push({
          id,
          mime: meta.mime,
          scope: String(meta.scope || 'general'),
          createdAt: Number(meta.createdAt) || 0,
          ext: meta.ext || MIME_TO_EXT[meta.mime] || 'jpg',
          size: Number(meta.size) || 0,
          fileName: path.basename(meta.fileName)
        });
      } catch (_) {}
    }
    recovered.sort((a, b) => a.createdAt - b.createdAt);
    for (const rec of recovered.slice(-MAX_PERSISTED_IMAGES)) {
      imageIndex.set(rec.id, rec);
    }
  } catch (err) {
    console.error('[image-server] index load failed:', err && err.message ? err.message : err);
  }
}
hydrateImageIndexFromDisk();

function verifyImageMagicBytes(buf, mime) {
  if (!buf || buf.length < 12) return false;
  if (mime === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/gif') {
    const hdr = buf.slice(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  if (mime === 'image/webp') {
    return buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

function isAllowedImageOrigin(originHeader) {
  if (!originHeader) return false;
  try {
    const u = new URL(originHeader);
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h === '127.0.0.1' || h.endsWith('.run.app') || h.endsWith('.github.io')) {
      return true;
    }
    const extra = String(process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    return extra.includes(u.origin);
  } catch (_) {
    return false;
  }
}

function applyImageCors(req, res, next) {
  const origin = req.headers.origin;
  if (origin && isAllowedImageOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-nvidia-api-key, Authorization');
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
}

function persistUploadedImage(buffer, normalizedMime, scope) {
  const id = 'img_' + crypto.randomBytes(8).toString('hex');
  const ext = MIME_TO_EXT[normalizedMime] || 'jpg';
  const fileName = `${id}.${ext}`;
  const metaName = `${id}.json`;
  const createdAt = Date.now();
  const cleanScope = String(scope || 'general').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'general';

  while (imageIndex.size >= MAX_PERSISTED_IMAGES) {
    const oldestKey = imageIndex.keys().next().value;
    if (!oldestKey) break;
    const oldMeta = imageIndex.get(oldestKey);
    imageIndex.delete(oldestKey);
    imageHotCache.delete(oldestKey);
    try {
      if (oldMeta && oldMeta.fileName) fs.unlinkSync(safeImageStorePath(oldMeta.fileName));
      fs.unlinkSync(safeImageStorePath(`${oldestKey}.json`));
    } catch (_) {}
  }

  const record = {
    id,
    mime: normalizedMime,
    scope: cleanScope,
    createdAt,
    ext,
    size: buffer.length,
    fileName
  };

  fs.writeFileSync(safeImageStorePath(fileName), buffer);
  fs.writeFileSync(safeImageStorePath(metaName), JSON.stringify(record));
  imageIndex.set(id, record);

  if (imageHotCache.size >= MAX_HOT_CACHE_IMAGES) {
    const oldestHot = imageHotCache.keys().next().value;
    if (oldestHot) imageHotCache.delete(oldestHot);
  }
  imageHotCache.set(id, { ...record, buffer });

  return record;
}

function readStoredImage(id) {
  if (!IMG_ID_RE.test(id)) return null;
  const cached = imageHotCache.get(id);
  if (cached) return cached;

  let meta = imageIndex.get(id);
  if (!meta) {
    // Fallback check on disk in case file was written by another worker/restart
    try {
      const metaPath = safeImageStorePath(`${id}.json`);
      if (fs.existsSync(metaPath)) {
        meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (meta && ALLOWED_IMAGE_MIMES.has(meta.mime)) {
          imageIndex.set(id, meta);
        }
      }
    } catch (_) {
      meta = null;
    }
  }
  if (!meta || !meta.fileName) return null;

  try {
    const binPath = safeImageStorePath(meta.fileName);
    const buffer = fs.readFileSync(binPath);
    const mime = meta.mime || EXT_TO_MIME[meta.ext] || 'image/jpeg';
    const loaded = { ...meta, mime, buffer };
    if (imageHotCache.size >= MAX_HOT_CACHE_IMAGES) {
      const oldestHot = imageHotCache.keys().next().value;
      if (oldestHot) imageHotCache.delete(oldestHot);
    }
    imageHotCache.set(id, loaded);
    return loaded;
  } catch (_) {
    return null;
  }
}

function handleImageUploadRequest(req, res) {
  let buffer = null;
  let normalizedMime = '';
  let scope = 'general';

  if (Buffer.isBuffer(req.body)) {
    const ct = String(req.headers['content-type'] || '').toLowerCase().split(';')[0].trim();
    normalizedMime = ct === 'image/jpg' ? 'image/jpeg' : ct;
    buffer = req.body;
    scope = String((req.query && req.query.scope) || 'general');
  } else {
    const rawMime = String((req.body && req.body.mime) || '').toLowerCase().split(';')[0].trim();
    normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const dataBase64 = String((req.body && req.body.dataBase64) || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!dataBase64) {
      return res.status(400).json({ error: 'بيانات الصورة فارغة' });
    }
    buffer = Buffer.from(dataBase64, 'base64');
    scope = String((req.body && req.body.scope) || 'general');
  }

  if (!ALLOWED_IMAGE_MIMES.has(normalizedMime)) {
    return res.status(400).json({ error: 'نوع الصورة غير مدعوم (JPG, PNG, WEBP, GIF فقط)' });
  }
  if (!buffer || !buffer.length || buffer.length > MAX_CHAT_IMAGE_BYTES) {
    return res.status(413).json({ error: 'حجم الصورة يتجاوز الحد المسموح (4MB)' });
  }
  if (!verifyImageMagicBytes(buffer, normalizedMime)) {
    return res.status(400).json({ error: 'توقيع ملف الصورة غير صالح' });
  }

  try {
    const saved = persistUploadedImage(buffer, normalizedMime, scope);
    return res.json({
      ok: true,
      id: saved.id,
      url: '/api/images/' + saved.id,
      chatUrl: '/api/chat-images/' + saved.id,
      mime: saved.mime,
      size: saved.size,
      scope: saved.scope
    });
  } catch (err) {
    console.error('[image-server] save failed:', err && err.message ? err.message : err);
    return res.status(500).json({ error: 'تعذر حفظ الصورة على الخادم' });
  }
}

function handleImageGetRequest(req, res) {
  const id = String(req.params.id || '');
  if (!IMG_ID_RE.test(id)) {
    return res.status(400).json({ error: 'Invalid image ID' });
  }
  const item = readStoredImage(id);
  if (!item) {
    return res.status(404).json({ error: 'Image not found or expired' });
  }
  res.setHeader('Content-Type', item.mime);
  res.setHeader('Content-Length', String(item.buffer.length));
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  return res.send(item.buffer);
}

app.use(['/api/images', '/api/chat-images', '/api/videos', '/api/media'], applyImageCors);
app.get('/api/images/health', (req, res) => {
  res.json({
    ok: true,
    count: imageIndex.size,
    videoCount: typeof videoIndex !== 'undefined' ? videoIndex.size : 0,
    maxPersisted: MAX_PERSISTED_IMAGES,
    maxBytes: MAX_CHAT_IMAGE_BYTES,
    capabilities: {
      aiGradePaper: true,
      mediaCheck: true
    }
  });
});

function checkRequestedMediaIds(rawIds) {
  const list = Array.isArray(rawIds) ? rawIds.slice(0, 60) : [];
  const available = {};
  for (const entry of list) {
    const clean = String(entry || '').trim();
    if (!clean) continue;
    if (IMG_ID_RE.test(clean)) {
      available[clean] = Boolean(readStoredImage(clean));
    } else if (typeof VID_ID_RE !== 'undefined' && VID_ID_RE.test(clean)) {
      available[clean] = Boolean(typeof resolveStoredVideoMeta === 'function' ? resolveStoredVideoMeta(clean) : false);
    } else {
      available[clean] = false;
    }
  }
  return available;
}

app.get('/api/media/exists', (req, res) => {
  const raw = String((req.query && req.query.ids) || '');
  const ids = raw.split(',').map((s) => s.trim()).filter(Boolean);
  return res.json({ ok: true, available: checkRequestedMediaIds(ids) });
});

app.post('/api/media/exists', (req, res) => {
  const ids = req.body && Array.isArray(req.body.ids) ? req.body.ids : [];
  return res.json({ ok: true, available: checkRequestedMediaIds(ids) });
});

const rawImageParser = express.raw({ type: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], limit: '4mb' });
app.post('/api/images', rawImageParser, handleImageUploadRequest);
app.post('/api/chat-images', rawImageParser, handleImageUploadRequest);
app.get('/api/images/:id', handleImageGetRequest);
app.get('/api/chat-images/:id', handleImageGetRequest);

/* ---------- Persistent disk-backed project video upload server ---------- */
const ALLOWED_VIDEO_MIMES = new Set(['video/webm', 'video/mp4', 'video/ogg']);
const VIDEO_MIME_TO_EXT = {
  'video/webm': 'webm',
  'video/mp4': 'mp4',
  'video/ogg': 'ogv'
};
const VIDEO_EXT_TO_MIME = {
  webm: 'video/webm',
  mp4: 'video/mp4',
  ogv: 'video/ogg'
};
const MAX_PROJECT_VIDEO_BYTES = 24 * 1024 * 1024;
const MAX_PERSISTED_VIDEOS = 120;
const VID_ID_RE = /^vid_[a-zA-Z0-9_-]{8,40}$/;

const VIDEO_STORE_DIR = path.resolve(
  process.env.VIDEO_STORE_DIR || path.join(os.tmpdir(), 'ssp-video-store')
);
try {
  fs.mkdirSync(VIDEO_STORE_DIR, { recursive: true });
} catch (err) {
  console.error('[video-server] mkdir failed:', err && err.message ? err.message : err);
}

const videoIndex = new Map(); // id -> { id, mime, scope, createdAt, ext, size, fileName }

function safeVideoStorePath(fileName) {
  const cleanName = path.basename(String(fileName || ''));
  const resolved = path.resolve(VIDEO_STORE_DIR, cleanName);
  if (!resolved.startsWith(VIDEO_STORE_DIR + path.sep)) {
    throw new Error('Invalid video storage path');
  }
  return resolved;
}

function hydrateVideoIndexFromDisk() {
  try {
    const entries = fs.readdirSync(VIDEO_STORE_DIR);
    const recovered = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      const id = entry.slice(0, -5);
      if (!VID_ID_RE.test(id)) continue;
      try {
        const meta = JSON.parse(fs.readFileSync(safeVideoStorePath(entry), 'utf8'));
        if (!meta || !ALLOWED_VIDEO_MIMES.has(meta.mime) || !meta.fileName) continue;
        const binPath = safeVideoStorePath(meta.fileName);
        if (!fs.existsSync(binPath)) continue;
        const stat = fs.statSync(binPath);
        recovered.push({
          id,
          mime: meta.mime,
          scope: String(meta.scope || 'projects'),
          createdAt: Number(meta.createdAt) || 0,
          ext: meta.ext || VIDEO_MIME_TO_EXT[meta.mime] || 'webm',
          size: Number(meta.size) || stat.size,
          fileName: path.basename(meta.fileName)
        });
      } catch (_) {}
    }
    recovered.sort((a, b) => a.createdAt - b.createdAt);
    for (const rec of recovered.slice(-MAX_PERSISTED_VIDEOS)) {
      videoIndex.set(rec.id, rec);
    }
  } catch (err) {
    console.error('[video-server] index load failed:', err && err.message ? err.message : err);
  }
}
hydrateVideoIndexFromDisk();

function verifyVideoMagicBytes(buf, mime) {
  if (!buf || buf.length < 12) return false;
  if (mime === 'video/webm') {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  if (mime === 'video/mp4') {
    return buf.slice(4, 8).toString('ascii') === 'ftyp';
  }
  if (mime === 'video/ogg') {
    return buf.slice(0, 4).toString('ascii') === 'OggS';
  }
  return false;
}

function persistUploadedVideo(buffer, normalizedMime, scope) {
  const id = 'vid_' + crypto.randomBytes(8).toString('hex');
  const ext = VIDEO_MIME_TO_EXT[normalizedMime] || 'webm';
  const fileName = `${id}.${ext}`;
  const metaName = `${id}.json`;
  const createdAt = Date.now();
  const cleanScope = String(scope || 'projects').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'projects';

  while (videoIndex.size >= MAX_PERSISTED_VIDEOS) {
    const oldestKey = videoIndex.keys().next().value;
    if (!oldestKey) break;
    const oldMeta = videoIndex.get(oldestKey);
    videoIndex.delete(oldestKey);
    try {
      if (oldMeta && oldMeta.fileName) fs.unlinkSync(safeVideoStorePath(oldMeta.fileName));
      fs.unlinkSync(safeVideoStorePath(`${oldestKey}.json`));
    } catch (_) {}
  }

  const record = {
    id,
    mime: normalizedMime,
    scope: cleanScope,
    createdAt,
    ext,
    size: buffer.length,
    fileName
  };

  fs.writeFileSync(safeVideoStorePath(fileName), buffer);
  fs.writeFileSync(safeVideoStorePath(metaName), JSON.stringify(record));
  videoIndex.set(id, record);
  return record;
}

function resolveStoredVideoMeta(id) {
  if (!VID_ID_RE.test(id)) return null;
  let meta = videoIndex.get(id);
  if (!meta) {
    try {
      const metaPath = safeVideoStorePath(`${id}.json`);
      if (fs.existsSync(metaPath)) {
        meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (meta && ALLOWED_VIDEO_MIMES.has(meta.mime)) {
          videoIndex.set(id, meta);
        }
      }
    } catch (_) {
      meta = null;
    }
  }
  if (!meta || !meta.fileName) return null;
  try {
    const binPath = safeVideoStorePath(meta.fileName);
    if (!fs.existsSync(binPath)) return null;
    const stat = fs.statSync(binPath);
    const mime = meta.mime || VIDEO_EXT_TO_MIME[meta.ext] || 'video/webm';
    return { ...meta, mime, size: stat.size, binPath };
  } catch (_) {
    return null;
  }
}

const rawVideoParser = express.raw({
  type: (req) => {
    const ct = String((req && req.headers && req.headers['content-type']) || '').toLowerCase().split(';')[0].trim();
    return ALLOWED_VIDEO_MIMES.has(ct);
  },
  limit: MAX_PROJECT_VIDEO_BYTES
});

app.post('/api/videos', rawVideoParser, (req, res) => {
  let buffer = null;
  let normalizedMime = '';
  let scope = 'projects';

  if (Buffer.isBuffer(req.body)) {
    normalizedMime = String(req.headers['content-type'] || '').toLowerCase().split(';')[0].trim();
    buffer = req.body;
    scope = String((req.query && req.query.scope) || 'projects');
  } else {
    normalizedMime = String((req.body && req.body.mime) || '').toLowerCase().split(';')[0].trim();
    const dataBase64 = String((req.body && req.body.dataBase64) || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!dataBase64) {
      return res.status(400).json({ error: 'بيانات الفيديو فارغة' });
    }
    buffer = Buffer.from(dataBase64, 'base64');
    scope = String((req.body && req.body.scope) || 'projects');
  }

  if (!ALLOWED_VIDEO_MIMES.has(normalizedMime)) {
    return res.status(400).json({ error: 'صيغة الفيديو غير مدعومة (WebM, MP4, OGG فقط)' });
  }
  if (!buffer || !buffer.length || buffer.length > MAX_PROJECT_VIDEO_BYTES) {
    return res.status(413).json({ error: 'حجم الفيديو يتجاوز الحد المسموح (24MB)' });
  }
  if (!verifyVideoMagicBytes(buffer, normalizedMime)) {
    return res.status(400).json({ error: 'توقيع ملف الفيديو غير صالح' });
  }

  try {
    const saved = persistUploadedVideo(buffer, normalizedMime, scope);
    return res.json({
      ok: true,
      id: saved.id,
      url: '/api/videos/' + saved.id,
      mime: saved.mime,
      size: saved.size,
      scope: saved.scope
    });
  } catch (err) {
    console.error('[video-server] save failed:', err && err.message ? err.message : err);
    return res.status(500).json({ error: 'تعذر حفظ الفيديو على الخادم' });
  }
});

app.get('/api/videos/:id', (req, res) => {
  const id = String(req.params.id || '');
  if (!VID_ID_RE.test(id)) {
    return res.status(400).json({ error: 'Invalid video ID' });
  }
  const item = resolveStoredVideoMeta(id);
  if (!item) {
    return res.status(404).json({ error: 'Video not found or expired' });
  }

  const total = item.size;
  const range = req.headers.range;
  res.setHeader('Content-Type', item.mime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');

  if (range) {
    const match = String(range).match(/^bytes=(\d*)-(\d*)$/);
    if (!match) {
      res.setHeader('Content-Range', `bytes */${total}`);
      return res.status(416).end();
    }
    const start = match[1] ? parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(total - 1, parseInt(match[2], 10)) : (total - 1);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
      res.setHeader('Content-Range', `bytes */${total}`);
      return res.status(416).end();
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(end - start + 1));
    return fs.createReadStream(item.binPath, { start, end }).pipe(res);
  }

  res.setHeader('Content-Length', String(total));
  return fs.createReadStream(item.binPath).pipe(res);
});

// Transcribe audio using gemini-3.5-transcribe
app.post('/api/ai-transcribe', async (req, res) => {
  const ai = getAiClient();
  if (!ai) {
    return res.status(503).json({ error: 'GEMINI_API_KEY غير مضبوط على الخادم' });
  }

  let mime = 'audio/webm';
  let dataBase64 = '';

  const voiceNoteId = req.body && typeof req.body.voiceNoteId === 'string' ? req.body.voiceNoteId.trim() : '';
  if (voiceNoteId) {
    if (!VOICE_ID_RE.test(voiceNoteId)) {
      return res.status(400).json({ error: 'Invalid voiceNoteId' });
    }
    const clip = voiceNotesStore.get(voiceNoteId);
    if (!clip) {
      return res.status(404).json({ error: 'التسجيل الصوتي غير موجود أو انتهت صلاحيته' });
    }
    mime = clip.mime;
    dataBase64 = clip.buffer.toString('base64');
  } else {
    const rawMime = String((req.body && req.body.mime) || 'audio/webm').toLowerCase().split(';')[0].trim();
    if (!ALLOWED_AUDIO_MIMES.has(rawMime)) {
      return res.status(400).json({ error: 'Unsupported audio mime type' });
    }
    mime = rawMime;
    dataBase64 = String((req.body && req.body.dataBase64) || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!dataBase64 || Buffer.byteLength(dataBase64, 'base64') > MAX_VOICE_NOTE_BYTES) {
      return res.status(400).json({ error: 'Invalid or oversized audio payload' });
    }
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          { inlineData: { mimeType: mime, data: dataBase64 } },
          { text: 'فرّغ هذا التسجيل الصوتي بدقة وبنفس اللغة المنطوقة (العربية أو الفرنسية أو الإنجليزية) دون إضافة شروحات.' }
        ]
      }
    });
    return res.json({ text: String(response.text || '').trim() });
  } catch (err) {
    console.error('[ai-transcribe]', err && err.message ? err.message : err);
    const formatted = formatAiError(err);
    return res.status(formatted.status).json({ error: formatted.error });
  }
});

// Text-to-speech using gemini-3.8-flash-lite-tts (unary WAV)
app.post('/api/ai-tts', async (req, res) => {
  const ttsAi = getTtsClient();
  if (!ttsAi) {
    return res.status(503).json({ error: 'GEMINI_API_KEY غير مضبوط على الخادم' });
  }
  const text = String((req.body && req.body.text) || '').trim().slice(0, 1800);
  if (!text) {
    return res.status(400).json({ error: 'Empty text' });
  }

  try {
    const response = await ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [{ role: 'user', parts: [{ text }] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' }
          }
        }
      }
    });
    const part = response && response.candidates && response.candidates[0] &&
      response.candidates[0].content && response.candidates[0].content.parts &&
      response.candidates[0].content.parts.find((p) => p.inlineData && p.inlineData.data);
    if (!part) {
      return res.status(502).json({ error: 'No audio returned from TTS model' });
    }
    return res.json({
      mime: part.inlineData.mimeType || 'audio/wav',
      dataBase64: part.inlineData.data
    });
  } catch (err) {
    console.error('[ai-tts]', err && err.message ? err.message : err);
    const formatted = formatAiError(err);
    return res.status(formatted.status).json({ error: formatted.error });
  }
});

/* ---------- Real-time WebSocket signaling & communication hub (/ws) ---------- */
const wss = new WebSocketServer({ server, path: '/ws' });
const rooms = new Map(); // roomId -> Map<peerId, { ws, peer }>
const peerRegistry = new Map(); // peerId -> { ws, state }
const uidRegistry = new Map(); // uid -> Set<peerId>
const whiteboards = new Map(); // roomId -> Array<stroke>
const MAX_WB_STROKES = 350;
const MAX_WB_POINTS = 180;
const ALLOWED_WB_TOOLS = new Set(['pen', 'highlighter', 'line', 'rect', 'eraser']);

function sanitizeRoomId(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 80);
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function registerPeerIdentity(clientState, uid, name, studentId) {
  const cleanUid = String(uid || '').replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 64);
  if (clientState.uid && clientState.uid !== cleanUid) {
    const prevSet = uidRegistry.get(clientState.uid);
    if (prevSet) {
      prevSet.delete(clientState.peerId);
      if (prevSet.size === 0) uidRegistry.delete(clientState.uid);
    }
  }
  clientState.uid = cleanUid;
  if (name) clientState.name = String(name).slice(0, 40);
  if (studentId) clientState.studentId = String(studentId).slice(0, 20);
  if (cleanUid) {
    if (!uidRegistry.has(cleanUid)) uidRegistry.set(cleanUid, new Set());
    uidRegistry.get(cleanUid).add(clientState.peerId);
  }
}

function sendToUid(targetUid, payload) {
  const cleanUid = String(targetUid || '').replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 64);
  if (!cleanUid) return 0;
  const set = uidRegistry.get(cleanUid);
  if (!set || set.size === 0) return 0;
  let delivered = 0;
  for (const pid of set) {
    const rec = peerRegistry.get(pid);
    if (rec && rec.ws && rec.ws.readyState === WebSocket.OPEN) {
      sendJson(rec.ws, payload);
      delivered++;
    }
  }
  return delivered;
}

function broadcastRoom(roomId, payload, excludePeerId = null) {
  const members = rooms.get(roomId);
  if (!members) return;
  const serialized = JSON.stringify(payload);
  for (const [pid, entry] of members.entries()) {
    if (excludePeerId && pid === excludePeerId) continue;
    if (entry.ws.readyState === WebSocket.OPEN) {
      entry.ws.send(serialized);
    }
  }
}

function getRoomSnapshot(roomId) {
  const members = rooms.get(roomId);
  if (!members) return [];
  return Array.from(members.values()).map((e) => e.peer);
}

function sanitizeWbStroke(raw, ownerPeerId) {
  if (!raw || typeof raw !== 'object') return null;
  const tool = ALLOWED_WB_TOOLS.has(raw.tool) ? raw.tool : 'pen';
  const color = typeof raw.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(raw.color.trim())
    ? raw.color.trim()
    : '#38bdf8';
  const size = Math.max(1, Math.min(32, Number(raw.size) || 3));
  const ptsRaw = Array.isArray(raw.points) ? raw.points.slice(0, MAX_WB_POINTS) : [];
  const points = [];
  for (const pt of ptsRaw) {
    if (!pt || typeof pt !== 'object') continue;
    const x = Number(pt.x);
    const y = Number(pt.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    points.push({
      x: Math.max(0, Math.min(1, Math.round(x * 10000) / 10000)),
      y: Math.max(0, Math.min(1, Math.round(y * 10000) / 10000))
    });
  }
  if (points.length === 0) return null;
  const id = typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{4,48}$/.test(raw.id)
    ? raw.id
    : 'wb_' + crypto.randomBytes(6).toString('hex');
  return { id, ownerPeerId, tool, color, size, points };
}

function leaveCurrentRoom(clientState) {
  const { roomId, peerId } = clientState;
  if (!roomId || !peerId) return;
  const members = rooms.get(roomId);
  if (members) {
    members.delete(peerId);
    if (members.size === 0) {
      rooms.delete(roomId);
    } else {
      broadcastRoom(roomId, {
        type: 'room:peer-left',
        room: roomId,
        peerId,
        peers: getRoomSnapshot(roomId)
      });
    }
  }
  clientState.roomId = '';
}

wss.on('connection', (ws) => {
  const peerId = 'p_' + crypto.randomBytes(6).toString('hex');
  const clientState = {
    peerId,
    roomId: '',
    uid: '',
    studentId: '',
    name: 'طالب',
    inVoice: false,
    muted: false,
    speaking: false,
    isAlive: true
  };
  peerRegistry.set(peerId, { ws, state: clientState });

  sendJson(ws, { type: 'ws:welcome', peerId });

  ws.on('pong', () => {
    clientState.isAlive = true;
  });

  ws.on('message', (raw) => {
    if (typeof raw === 'string' && raw.length > 65536) return;
    if (Buffer.isBuffer(raw) && raw.length > 65536) return;
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch (_) {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'ws:auth') {
      registerPeerIdentity(clientState, msg.uid, msg.name, msg.studentId);
      sendJson(ws, { type: 'ws:authed', peerId, uid: clientState.uid });
      return;
    }

    if (msg.type === 'room:join') {
      const nextRoom = sanitizeRoomId(msg.room);
      if (!nextRoom) return;
      if (clientState.roomId && clientState.roomId !== nextRoom) {
        leaveCurrentRoom(clientState);
      }
      clientState.roomId = nextRoom;
      registerPeerIdentity(clientState, msg.uid || clientState.uid, msg.name || clientState.name, msg.studentId || clientState.studentId);
      clientState.inVoice = Boolean(msg.inVoice);
      clientState.muted = Boolean(msg.muted);
      clientState.speaking = false;

      if (!rooms.has(nextRoom)) rooms.set(nextRoom, new Map());
      rooms.get(nextRoom).set(peerId, {
        ws,
        peer: {
          peerId,
          uid: clientState.uid,
          studentId: clientState.studentId,
          name: clientState.name,
          inVoice: clientState.inVoice,
          muted: clientState.muted,
          speaking: clientState.speaking
        }
      });

      const snapshot = getRoomSnapshot(nextRoom);
      sendJson(ws, { type: 'room:peers', room: nextRoom, peerId, peers: snapshot });
      const wbStrokes = whiteboards.get(nextRoom) || [];
      sendJson(ws, { type: 'wb:state', room: nextRoom, strokes: wbStrokes });
      broadcastRoom(nextRoom, { type: 'room:peer-joined', room: nextRoom, peerId, peers: snapshot }, peerId);
      return;
    }

    if (msg.type === 'room:leave') {
      leaveCurrentRoom(clientState);
      return;
    }

    // 1-on-1 DM voice call signaling across any section via uid or peerId
    if (
      msg.type === 'dm-call:ring' ||
      msg.type === 'dm-call:accept' ||
      msg.type === 'dm-call:reject' ||
      msg.type === 'dm-call:end' ||
      msg.type === 'dm-call:offer' ||
      msg.type === 'dm-call:answer' ||
      msg.type === 'dm-call:ice'
    ) {
      const targetUid = String(msg.targetUid || '').replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 64);
      const targetPeerId = String(msg.targetPeerId || '').slice(0, 40);
      const callId = String(msg.callId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
      const outPayload = {
        type: msg.type,
        callId,
        fromPeerId: peerId,
        fromUid: clientState.uid,
        fromName: clientState.name,
        sdp: msg.sdp,
        candidate: msg.candidate
      };
      let sent = 0;
      if (targetPeerId && peerRegistry.has(targetPeerId)) {
        sendJson(peerRegistry.get(targetPeerId).ws, outPayload);
        sent = 1;
      } else if (targetUid) {
        sent = sendToUid(targetUid, outPayload);
      }
      if (msg.type === 'dm-call:ring' && sent === 0) {
        sendJson(ws, { type: 'dm-call:offline', callId, targetUid });
      }
      return;
    }

    const roomId = clientState.roomId;
    if (!roomId || !rooms.has(roomId)) return;
    const entry = rooms.get(roomId).get(peerId);
    if (!entry) return;

    if (msg.type === 'voice:state') {
      entry.peer.inVoice = Boolean(msg.inVoice);
      entry.peer.muted = Boolean(msg.muted);
      entry.peer.speaking = Boolean(msg.speaking) && entry.peer.inVoice && !entry.peer.muted;
      broadcastRoom(roomId, {
        type: 'voice:peers',
        room: roomId,
        peerId,
        peers: getRoomSnapshot(roomId)
      });
      return;
    }

    if (msg.type === 'voice:speaking') {
      const nextSpeaking = Boolean(msg.speaking) && entry.peer.inVoice && !entry.peer.muted;
      if (entry.peer.speaking !== nextSpeaking) {
        entry.peer.speaking = nextSpeaking;
        broadcastRoom(roomId, {
          type: 'voice:speaking',
          room: roomId,
          peerId,
          speaking: nextSpeaking
        }, peerId);
      }
      return;
    }

    if (msg.type === 'voice:offer' || msg.type === 'voice:answer' || msg.type === 'voice:ice') {
      const targetId = String(msg.targetPeerId || '');
      const target = rooms.get(roomId).get(targetId);
      if (!target) return;
      sendJson(target.ws, {
        type: msg.type,
        room: roomId,
        fromPeerId: peerId,
        fromName: entry.peer.name,
        sdp: msg.sdp,
        candidate: msg.candidate
      });
      return;
    }

    if (msg.type === 'chat:typing') {
      broadcastRoom(roomId, {
        type: 'chat:typing',
        room: roomId,
        peerId,
        uid: entry.peer.uid,
        name: entry.peer.name,
        typing: Boolean(msg.typing)
      }, peerId);
      return;
    }

    // Real-time collaborative whiteboard (server-authoritative bounded history)
    if (msg.type === 'wb:sync-req') {
      sendJson(ws, { type: 'wb:state', room: roomId, strokes: whiteboards.get(roomId) || [] });
      return;
    }

    if (msg.type === 'wb:stroke') {
      const stroke = sanitizeWbStroke(msg.stroke, peerId);
      if (!stroke) return;
      if (!whiteboards.has(roomId)) {
        if (whiteboards.size >= 150) {
          const oldestRoom = whiteboards.keys().next().value;
          if (oldestRoom !== undefined) whiteboards.delete(oldestRoom);
        }
        whiteboards.set(roomId, []);
      }
      const list = whiteboards.get(roomId);
      const existingIdx = list.findIndex((s) => s.id === stroke.id);
      if (existingIdx >= 0) {
        list[existingIdx] = stroke;
      } else {
        list.push(stroke);
        if (list.length > MAX_WB_STROKES) {
          list.splice(0, list.length - MAX_WB_STROKES);
        }
      }
      broadcastRoom(roomId, { type: 'wb:stroke', room: roomId, stroke }, peerId);
      return;
    }

    if (msg.type === 'wb:undo') {
      const list = whiteboards.get(roomId);
      if (!list || !list.length) return;
      let idx = -1;
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].ownerPeerId === peerId) { idx = i; break; }
      }
      if (idx === -1) idx = list.length - 1;
      list.splice(idx, 1);
      broadcastRoom(roomId, { type: 'wb:state', room: roomId, strokes: list });
      return;
    }

    if (msg.type === 'wb:clear') {
      whiteboards.set(roomId, []);
      broadcastRoom(roomId, { type: 'wb:clear', room: roomId, by: entry.peer.name });
      return;
    }

    if (msg.type === 'arena:chat') {
      const text = String(msg.text || '').replace(/\s+/g, ' ').trim().slice(0, 180);
      if (!text) return;
      broadcastRoom(roomId, {
        type: 'arena:chat',
        room: roomId,
        peerId,
        uid: entry.peer.uid,
        name: entry.peer.name,
        text,
        at: Date.now()
      });
      return;
    }

    if (msg.type === 'arena:react') {
      const allowedEmojis = new Set(['🔥', '👏', '⚡', '🤯', '🏆', '💡']);
      const emoji = allowedEmojis.has(msg.emoji) ? msg.emoji : '';
      if (!emoji) return;
      broadcastRoom(roomId, {
        type: 'arena:react',
        room: roomId,
        peerId,
        name: entry.peer.name,
        emoji,
        at: Date.now()
      });
    }
  });

  ws.on('close', () => {
    leaveCurrentRoom(clientState);
    peerRegistry.delete(peerId);
    if (clientState.uid) {
      const set = uidRegistry.get(clientState.uid);
      if (set) {
        set.delete(peerId);
        if (set.size === 0) uidRegistry.delete(clientState.uid);
      }
    }
  });
});

const heartbeatInterval = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    ws.ping();
  }
}, 25000);

wss.on('close', () => clearInterval(heartbeatInterval));

// Serve static assets from root directory
app.use(express.static(__dirname, {
  extensions: ['html']
}));

// Ensure unknown /api/* paths always return structured JSON (never HTML fallback)
app.use('/api', (req, res) => {
  res.status(404).json({ ok: false, code: 'API_NOT_FOUND', error: 'مسار API غير موجود.' });
});

// Express JSON error middleware so body-parser/size/internal /api/* errors always return JSON
app.use((err, req, res, next) => {
  if (!err) return next();
  if (res.headersSent) return next(err);
  if (err.type === 'entity.too.large' || err.status === 413) {
    return res.status(413).json({
      ok: false,
      code: 'PAYLOAD_TOO_LARGE',
      error: 'حجم البيانات أو الصورة المرسلة كبير جداً (يتجاوز الحد المسموح على الخادم). يرجى تقليل حجم الصورة والمحاولة مجدداً.'
    });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      ok: false,
      code: 'BAD_JSON_BODY',
      error: 'تنسيق الطلب المرسل إلى الخادم غير صالح (JSON غير سليم).'
    });
  }
  console.error('[server error]', err && err.message ? err.message : err);
  if (req.originalUrl && req.originalUrl.startsWith('/api')) {
    return res.status(Number(err.status) || 500).json({
      ok: false,
      code: 'INTERNAL_SERVER_ERROR',
      error: 'حدث خطأ داخلي في الخادم أثناء معالجة الطلب.'
    });
  }
  return next(err);
});

// Fallback to index.html for root or unknown routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

server.listen(PORT, HOST, () => {
  console.log(`Student Platform server listening on http://${HOST}:${PORT}`);
});
