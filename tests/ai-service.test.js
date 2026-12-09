const test = require('node:test');
const assert = require('node:assert');
const AiService = require('../ai-service.js');

test('AiService exports required configuration and task profiles', () => {
    assert.strictEqual(AiService.NVIDIA_MODEL_ID, 'nvidia/nemotron-3-ultra-253b-a30b');
    assert.strictEqual(AiService.NVIDIA_NIM_ENDPOINT, 'https://integrate.api.nvidia.com/v1/chat/completions');

    assert.ok(AiService.TASK_PROFILES.teacher_assistant);
    assert.strictEqual(AiService.TASK_PROFILES.teacher_assistant.temperature, 0.5);

    assert.ok(AiService.TASK_PROFILES.grading);
    assert.strictEqual(AiService.TASK_PROFILES.grading.temperature, 0.2);

    assert.ok(AiService.TASK_PROFILES.math_science);
    assert.strictEqual(AiService.TASK_PROFILES.math_science.temperature, 0.2);

    assert.ok(AiService.TASK_PROFILES.quiz);
    assert.strictEqual(AiService.TASK_PROFILES.quiz.temperature, 0.2);

    assert.ok(AiService.TASK_PROFILES.notes);
    assert.strictEqual(AiService.TASK_PROFILES.notes.temperature, 0.3);
});

test('AiService.composeSystemPrompt includes strict Arabic rules and profile description', () => {
    const prompt = AiService.composeSystemPrompt('grading', 'صحح حل الطالب من 20');
    assert.ok(prompt.includes('NVIDIA Nemotron 3 Ultra'));
    assert.ok(prompt.includes('الصياغة بالعربية الفصحى المبسطة'));
    assert.ok(prompt.includes('سلامة المعادلات والرموز العلمية'));
    assert.ok(prompt.includes('صحح حل الطالب من 20'));
});

test('AiService.ask validates empty prompt', async () => {
    await assert.rejects(async () => {
        await AiService.ask('');
    }, /الرجاء إدخال نص السؤال/);
});

test('AiService.generateQuiz generates structured JSON when mock response is returned', async () => {
    // Mock global fetch for this test
    const origFetch = global.fetch;
    global.fetch = async () => ({
        ok: true,
        json: async () => ({
            text: '[{"q":"ما هو ناتج 2+2؟","options":["3","4","5","6"],"answer":1,"explanation":"2 زائد 2 يساوي 4"}]',
            provider: 'nvidia-nemotron-3-ultra',
            model: 'nvidia/nemotron-3-ultra-253b-a30b'
        })
    });

    try {
        const questions = await AiService.generateQuiz('الرياضيات البسيطة', 1, 'easy');
        assert.strictEqual(Array.isArray(questions), true);
        assert.strictEqual(questions.length, 1);
        assert.strictEqual(questions[0].q, 'ما هو ناتج 2+2؟');
        assert.strictEqual(questions[0].answer, 1);
    } finally {
        global.fetch = origFetch;
    }
});

test('AiService.teacherAssist, gradeExercise, and summarizeNote route with correct task profiles', async () => {
    const origFetch = global.fetch;
    let capturedBody = null;

    global.fetch = async (url, opts) => {
        capturedBody = JSON.parse(opts.body);
        return {
            ok: true,
            json: async () => ({
                text: 'إجابة اختبارية واضحة.',
                provider: 'nvidia-nemotron-3-ultra',
                model: 'nvidia/nemotron-3-ultra-253b-a30b'
            })
        };
    };

    try {
        // 1. Teacher Assistant
        await AiService.teacherAssist('اشرح لي مبرهنة فيثاغورس');
        assert.strictEqual(capturedBody.taskProfile, 'teacher_assistant');
        assert.strictEqual(capturedBody.temperature, 0.5);

        // 2. Grade Exercise
        await AiService.gradeExercise('حل تمرين الجبر الخطي', [], 'الحل المرجعي');
        assert.strictEqual(capturedBody.taskProfile, 'grading');
        assert.strictEqual(capturedBody.temperature, 0.2);
        assert.ok(capturedBody.prompt.includes('الحل المرجعي المطلوب مطابقته'));

        // 3. Summarize Note
        await AiService.summarizeNote('ملاحظات محاضرة التحليل الرياضي');
        assert.strictEqual(capturedBody.taskProfile, 'notes');
        assert.strictEqual(capturedBody.temperature, 0.3);
    } finally {
        global.fetch = origFetch;
    }
});

test('AiService.ask formats user-friendly Arabic error on 401 unauthorized key', async () => {
    const origFetch = global.fetch;
    global.fetch = async () => ({
        ok: false,
        status: 401,
        json: async () => ({ error: 'Unauthorized: Invalid API key' })
    });

    try {
        await assert.rejects(async () => {
            await AiService.ask('سؤال اختباري');
        }, /مفتاح NVIDIA API غير صالح أو غير معتمد/);
    } finally {
        global.fetch = origFetch;
    }
});

test('AiService.ask distinguishes 503 MISSING_API_KEY from 401 invalid key', async () => {
    const origFetch = global.fetch;
    global.fetch = async () => ({
        ok: false,
        status: 503,
        headers: { get: () => 'application/json' },
        json: async () => ({
            code: 'MISSING_API_KEY',
            error: 'لم يتم العثور على مفتاح NVIDIA_API_KEY أو GEMINI_API_KEY على الخادم.'
        })
    });

    try {
        await assert.rejects(async () => {
            await AiService.ask('سؤال اختباري');
        }, /غير مفعّل حالياً على الخادم/);
    } finally {
        global.fetch = origFetch;
    }
});

test('AiService.ask handles empty completion text gracefully', async () => {
    const origFetch = global.fetch;
    global.fetch = async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ text: '   ' })
    });

    try {
        await assert.rejects(async () => {
            await AiService.ask('سؤال اختباري');
        }, /لم يرسل نموذج الذكاء الاصطناعي إجابة نصية/);
    } finally {
        global.fetch = origFetch;
    }
});
